// ============================================================
// CPT-11 : profils enfants, éprouvés en HTTP sur une base jetable —
// réglage par l'administrateur, limites appliquées par le hub, code pour
// quitter le profil sur un appareil partagé.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_parental';
process.env.NODE_ENV = 'test';
process.env.LOCAL_MODE = '0';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-parental-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false;
const comptes = {};

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_parental');
        await admin.query('CREATE DATABASE inko_test_parental CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_parental');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const express = require('express');
        const app = express();
        app.use(require('cookie-parser')());
        app.use(express.json({ limit: '2mb' }));
        app.use('/api', require('../routes'));
        const { notFound, errorHandler } = require('../middleware/errorHandler');
        app.use('/api', notFound);
        app.use(errorHandler);
        await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
        BASE = `http://127.0.0.1:${serveur.address().port}/api`;
        const mdp = () => 'Phrase-' + require('crypto').randomBytes(12).toString('hex');
        for (const nom of ['Maman', 'Lina', 'Sam']) {
            const r = await (await fetch(BASE + '/auth/register', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: nom, email: nom.toLowerCase() + '@exemple.test', password: mdp() }),
            })).json();
            comptes[nom] = { id: r.user.id, jeton: r.token };
        }
        // Trois sources factices : classée, autre, pour adultes.
        const reg = require('../extensions/loader').loadAll();
        const oeuvres = [
            { id: 'cp-1', title: 'Tous publics', contentRating: 'safe' },
            { id: 'cp-2', title: 'Suggestif', contentRating: 'suggestive' },
            { id: 'cp-3', title: 'Adulte', contentRating: 'erotica' },
        ];
        const fausse = (id, nsfw = false) => ({
            id, name: id, lang: 'fr', nsfw, version: '1.0.0', capabilities: ['popular', 'search', 'manga', 'chapters', 'pages'],
            popular: async () => ({ results: oeuvres, hasMore: false }),
            search: async () => ({ results: oeuvres, hasMore: false }),
            getManga: async (m) => ({ ...oeuvres.find((o) => o.id === m), chapters: [] }),
            getChapters: async () => [],
            getPages: async () => ({ pages: [] }),
        });
        for (const [id, n] of [['cp-ok', false], ['cp-autre', false], ['cp-adulte', true]]) reg.set(id, fausse(id, n));
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_parental'); await admin.end(); } } catch (e) { /* rien */ }
    try { const reg = require('../extensions/loader').loadAll(); for (const id of ['cp-ok', 'cp-autre', 'cp-adulte']) reg.delete(id); } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

/** Un navigateur minimal : il garde ses cookies d'une requête à l'autre. */
function navigateur() {
    const jar = new Map();
    return {
        jar,
        async post(chemin, corps = {}) {
            const r = await fetch(BASE + chemin, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Cookie: [...jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ') },
                body: JSON.stringify(corps),
            });
            for (const c of r.headers.getSetCookie()) {
                const [paire] = c.split(';');
                const i = paire.indexOf('=');
                const k = paire.slice(0, i), v = decodeURIComponent(paire.slice(i + 1));
                if (!v || /Expires=Thu, 01 Jan 1970/i.test(c)) jar.delete(k); else jar.set(k, v);
            }
            return { statut: r.status, corps: await r.json() };
        },
    };
}

async function api(methode, chemin, jeton, corps) {
    const r = await fetch(BASE + chemin, {
        method: methode,
        headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}) },
        body: corps ? JSON.stringify(corps) : undefined,
    });
    return { statut: r.status, corps: await r.json().catch(() => null) };
}

test('réglage : réservé à l’administrateur, code obligatoire, jamais sur un administrateur', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const M = comptes.Maman.jeton, L = comptes.Lina.id;
    assert.strictEqual((await api('PUT', `/admin/users/${L}/parental`, comptes.Sam.jeton, { classification: 'enfant', code: '1234' })).statut, 403);
    const sansCode = await api('PUT', `/admin/users/${L}/parental`, M, { classification: 'enfant' });
    assert.strictEqual(sansCode.statut, 400);
    assert.strictEqual(sansCode.corps.champ, 'code');
    assert.strictEqual((await api('PUT', `/admin/users/${L}/parental`, M, { classification: 'enfant', code: '12' })).statut, 400);
    assert.strictEqual((await api('PUT', `/admin/users/${comptes.Maman.id}/parental`, M, { classification: 'enfant', code: '1234' })).statut, 400);
    const ok = await api('PUT', `/admin/users/${L}/parental`, M, { classification: 'enfant', sources: ['cp-ok', 'cp-adulte'], code: '2468' });
    assert.strictEqual(ok.statut, 200);
    assert.deepStrictEqual(ok.corps, { actif: true, classification: 'enfant', sources: ['cp-ok', 'cp-adulte'], plage: null, fuseau: null });
    const liste = await api('GET', '/admin/users', M);
    assert.strictEqual(liste.corps.find((u) => u.id === L).enfant, true);
    // Un profil enfant ne devient pas administrateur.
    assert.strictEqual((await api('PUT', `/admin/users/${L}/role`, M, { role: 'admin' })).corps.code, 'PROFIL_ENFANT');
    // Le compte enfant lit ses limites, sans pouvoir les changer.
    const moi = await api('GET', '/me/parental', comptes.Lina.jeton);
    assert.strictEqual(moi.corps.actif, true);
    assert.strictEqual(moi.corps.ouvert, true);
    assert.strictEqual((await api('DELETE', `/admin/users/${L}/parental`, comptes.Lina.jeton)).statut, 403);
});

test('limites : sources, classification, recherche partout, horaires, visiteur', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const J = comptes.Lina.jeton;
    const src = await api('GET', '/sources', J);
    assert.ok(src.corps.some((s) => s.id === 'cp-ok'));
    assert.ok(!src.corps.some((s) => ['cp-autre', 'cp-adulte'].includes(s.id)), 'source hors liste ou pour adultes masquée');
    const pop = await api('GET', '/sources/cp-ok/mangas/popular', J);
    assert.deepStrictEqual(pop.corps.results.map((m) => m.id), ['cp-1']);
    assert.strictEqual((await api('GET', '/sources/cp-autre/mangas/popular', J)).corps.code, 'SOURCE_INTERDITE');
    assert.strictEqual((await api('GET', '/sources/cp-adulte/mangas/popular', J)).corps.code, 'SOURCE_INTERDITE');
    assert.strictEqual((await api('GET', '/sources/cp-ok/mangas/cp-1', J)).statut, 200);
    const fiche = await api('GET', '/sources/cp-ok/mangas/cp-2', J);
    assert.strictEqual(fiche.statut, 403);
    assert.strictEqual(fiche.corps.code, 'CLASSIFICATION');
    // « Rechercher partout » sur les seules sources factices : pas d'appel aux vrais sites.
    const reg = require('../extensions/loader').loadAll();
    const mises = [...reg].filter(([id]) => !id.startsWith('cp-'));
    mises.forEach(([id]) => reg.delete(id));
    let partout;
    try { partout = await api('GET', '/search-all?q=essai', J); } finally { mises.forEach(([id, v]) => reg.set(id, v)); }
    const g = partout.corps.groups.filter((x) => x.source.startsWith('cp-'));
    assert.deepStrictEqual(g.map((x) => [x.source, x.items.map((m) => m.id)]), [['cp-ok', ['cp-1']]]);
    // Les autres comptes ne voient aucune différence.
    assert.strictEqual((await api('GET', '/sources/cp-ok/mangas/popular', comptes.Sam.jeton)).corps.results.length, 3);
    // Tant qu'un profil enfant existe, lire demande un compte.
    const visiteur = await api('GET', '/sources/cp-ok/mangas/popular');
    assert.strictEqual(visiteur.statut, 401);
    assert.strictEqual(visiteur.corps.code, 'COMPTE_REQUIS');
    // Hors des heures : une plage d'une heure qui vient de passer.
    const h = new Date().getUTCHours();
    const plage = `${(h + 2) % 24}-${(h + 2) % 24 + 1}`;
    assert.strictEqual((await api('PUT', `/admin/users/${comptes.Lina.id}/parental`, comptes.Maman.jeton, { classification: 'enfant', sources: ['cp-ok'], plage, fuseau: 'UTC' })).statut, 200);
    const ferme = await api('GET', '/sources/cp-ok/mangas/popular', J);
    assert.strictEqual(ferme.statut, 403);
    assert.strictEqual(ferme.corps.code, 'HORS_HORAIRE');
    await api('PUT', `/admin/users/${comptes.Lina.id}/parental`, comptes.Maman.jeton, { classification: 'enfant', sources: ['cp-ok'], plage: null });
});

test('appareil partagé : quitter le profil enfant demande son code, et le verrou ne s’arrache pas', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const nav = navigateur();
    nav.jar.set('inko_token', comptes.Maman.jeton);
    await nav.post('/auth/profils/garder');
    nav.jar.set('inko_token', comptes.Lina.jeton);
    const l = await nav.post('/auth/profils');
    assert.strictEqual(l.corps.verrou, true);
    assert.strictEqual(l.corps.profils.find((p) => p.username === 'Lina').enfant, true);
    // Sans code, puis avec un faux : refusé.
    let r = await nav.post('/auth/profils/choisir', { id: comptes.Maman.id });
    assert.strictEqual(r.statut, 403);
    assert.strictEqual(r.corps.code, 'CODE_PARENTAL');
    r = await nav.post('/auth/profils/choisir', { id: comptes.Maman.id, code: '0000' });
    assert.strictEqual(r.corps.code, 'CODE_PARENTAL');
    // Se déconnecter (le jeton actif disparaît) ne lève pas le verrou.
    nav.jar.delete('inko_token');
    r = await nav.post('/auth/profils/choisir', { id: comptes.Maman.id });
    assert.strictEqual(r.corps.code, 'CODE_PARENTAL');
    // Retirer le verrou du cookie casse le sceau : la liste entière est ignorée.
    const brut = JSON.parse(nav.jar.get('inko_profils'));
    assert.ok(brut.v && brut.s);
    const triche = navigateur();
    triche.jar.set('inko_profils', JSON.stringify({ j: brut.j, v: comptes.Sam.id, s: brut.s }));
    assert.strictEqual((await triche.post('/auth/profils/choisir', { id: comptes.Maman.id })).corps.code, 'PROFIL_ABSENT');
    // L'ancien format (tableau sans sceau) n'est plus cru tant qu'un profil enfant existe.
    triche.jar.set('inko_profils', JSON.stringify(brut.j));
    assert.strictEqual((await triche.post('/auth/profils/choisir', { id: comptes.Maman.id })).corps.code, 'PROFIL_ABSENT');
    // Le bon code ouvre le profil de Maman, et le verrou tombe.
    r = await nav.post('/auth/profils/choisir', { id: comptes.Maman.id, code: '2468' });
    assert.strictEqual(r.statut, 200);
    assert.strictEqual(r.corps.user.username, 'Maman');
    assert.ok(!nav.jar.has('inko_profils'), 'plus rien de garé, plus de verrou');
});

test('retirer le contrôle parental rend un compte ordinaire', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await api('DELETE', `/admin/users/${comptes.Lina.id}/parental`, comptes.Maman.jeton);
    assert.deepStrictEqual(r.corps, { actif: false });
    assert.strictEqual((await api('GET', '/sources/cp-autre/mangas/popular', comptes.Lina.jeton)).statut, 200);
    assert.strictEqual((await api('GET', '/sources/cp-ok/mangas/popular')).statut, 200, 'les visiteurs reviennent');
});
