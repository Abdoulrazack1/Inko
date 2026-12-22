// TST-02 : après le découpage d'ARC-03, les deux domaines les moins testés
// étaient les réglages (26 %) et les nouveautés (27 %). Interrogés ici en
// HTTP, par la vraie table de routes, sur une base jetable ; la source est
// simulée (aucun réseau). Obligatoire en CI.
'use strict';
process.env.DB_NAME = 'inko_test_reglages';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, admin, serveur, BASE, loader, vrai, disponible = false;
let jeton, jetonB;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_reglages');
        await admin.query('CREATE DATABASE inko_test_reglages CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_reglages');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        loader = require('../extensions/loader');
        vrai = loader.get;
        loader.get = (id) => (id === 'faussemaj' ? {
            id: 'faussemaj', name: 'Fausse',
            async getChapters(mangaId) {
                return { results: [{ id: mangaId + '-c2', chapter: 2, title: 'Deux' }, { id: mangaId + '-c1', chapter: 1, title: 'Un' }] };
            },
        } : vrai(id));

        const express = require('express');
        const app = express();
        app.use(express.json({ limit: '2mb' }));
        app.use('/api', require('../routes'));
        const { notFound, errorHandler } = require('../middleware/errorHandler');
        app.use('/api', notFound);
        app.use(errorHandler);
        await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
        BASE = `http://127.0.0.1:${serveur.address().port}/api`;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    if (loader && vrai) loader.get = vrai;
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_reglages'); await admin.end(); } } catch (e) { /* rien */ }
});

async function api(methode, chemin, { corps, j = jeton, brut } = {}) {
    const r = await fetch(BASE + chemin, {
        method: methode,
        headers: { 'Content-Type': 'application/json', ...(j ? { Authorization: 'Bearer ' + j } : {}) },
        body: brut !== undefined ? brut : (corps !== undefined ? JSON.stringify(corps) : undefined),
    });
    let json = null;
    try { json = await r.json(); } catch (e) { /* vide */ }
    return { statut: r.status, json };
}
const mdp = () => 'Phrase-' + require('crypto').randomBytes(12).toString('hex');

test('deux comptes', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const a = await api('POST', '/auth/register', { corps: { username: 'Reglages', email: 'reglages@exemple.test', password: mdp() }, j: null });
    const b = await api('POST', '/auth/register', { corps: { username: 'Autre', email: 'autre@exemple.test', password: mdp() }, j: null });
    assert.strictEqual(a.statut, 200, JSON.stringify(a.json));
    jeton = a.json.token; jetonB = b.json.token;
});

// ── Réglages ──
test('les réglages fusionnent en profondeur, sans écraser l’écriture voisine', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await api('PUT', '/me/settings', { corps: { lecture: { sens: 'rtl' }, theme: 'sombre' } });
    const r = await api('PUT', '/me/settings', { corps: { lecture: { zoom: 2 } } });
    assert.strictEqual(r.statut, 200);
    assert.deepStrictEqual(r.json, { lecture: { sens: 'rtl', zoom: 2 }, privacy: { privateProfile: true }, theme: 'sombre' });
    assert.deepStrictEqual((await api('GET', '/me/settings')).json, r.json);
});

test('réglages : un tableau ou un blob trop gros est refusé', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await api('PUT', '/me/settings', { corps: [1, 2] })).statut, 400);
    assert.strictEqual((await api('PUT', '/me/settings', { corps: { gros: 'x'.repeat(300 * 1024) } })).statut, 413);
});

test('les réglages d’un compte ne se voient pas depuis un autre', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.deepStrictEqual((await api('GET', '/me/settings', { j: jetonB })).json, { privacy: { privateProfile: true } });   // SOC-01 : rien d'autre que le défaut
});

// ── Liens AniList ──
test('liens AniList : écrire, ignorer l’invalide, relire, retirer', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const w = await api('PUT', '/me/anilist-links', { corps: { 'one piece': { id: 21, exact: true }, 'berserk': { id: 'x' } } });
    assert.deepStrictEqual(w.json, { ok: true, updated: 1, removed: 0 });
    assert.deepStrictEqual((await api('GET', '/me/anilist-links')).json, { 'one piece': { id: 21, exact: true } });
    const d = await api('PUT', '/me/anilist-links', { corps: { 'one piece': null } });
    assert.deepStrictEqual(d.json, { ok: true, updated: 0, removed: 1 });
    assert.deepStrictEqual((await api('GET', '/me/anilist-links')).json, {});
    assert.strictEqual((await api('PUT', '/me/anilist-links', { corps: [1] })).statut, 400);
});

// ── Nouveautés ──
test('vérifier UNE série rend ses chapitres, sans ouvrir le délai de 15 min', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const [[u]] = await pool.query("SELECT id FROM users WHERE email = 'reglages@exemple.test'");
    // `last_chapter` : le dernier chapitre connu au relevé précédent. Sans lui,
    // c'est un premier relevé, et rien n'est « nouveau ».
    await pool.query("INSERT INTO favorites (user_id, manga_id, source, title, status, last_chapter) VALUES (?, 'n-1', 'faussemaj', 'Une', 'reading', 1), (?, 'n-2', 'faussemaj', 'Deux', 'reading', NULL)", [u.id, u.id]);
    await pool.query("INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES (?, 'n-1', 'n-1-c1', 1)", [u.id]);
    const r = await api('GET', '/me/updates?manga=n-1');
    assert.strictEqual(r.statut, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.frais, true);
    const s = (r.json.updates || []).find(x => x.mangaId === 'n-1');
    assert.ok(s, JSON.stringify(r.json).slice(0, 300));
    assert.strictEqual(s.hasNew, true, 'le chapitre 2 est paru depuis le relevé précédent');
    const premierReleve = (await api('GET', '/me/updates?manga=n-2')).json.updates.find(x => x.mangaId === 'n-2');
    assert.strictEqual(premierReleve.hasNew, false, 'premier relevé : rien n’est « nouveau »');
});

test('un scan complet, puis le suivant rend le dernier résultat sans redemander les sources', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const premier = await api('GET', '/me/updates');
    assert.strictEqual(premier.statut, 200, JSON.stringify(premier.json));
    assert.strictEqual(premier.json.frais, true);
    const second = await api('GET', '/me/updates');
    assert.strictEqual(second.statut, 200);
    assert.strictEqual(second.json.frais, false, 'délai de 15 min : le résultat est daté, pas recalculé');
    assert.ok(second.json.prochainScanDansMs > 0);
});

test('scan en tâche de fond : lancé (202), suivi jusqu’au bout ; « Arrêter » ensuite ne change rien', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const l = await api('POST', '/me/updates/scan', { corps: { scope: 'all', force: true }, j: jetonB });
    assert.strictEqual(l.statut, 202, JSON.stringify(l.json));
    let etat;
    for (let i = 0; i < 50; i++) {
        etat = (await api('GET', '/me/updates/scan', { j: jetonB })).json;
        if (etat.etat === 'fini') break;
        await new Promise(r => setTimeout(r, 50));
    }
    assert.strictEqual(etat.etat, 'fini', JSON.stringify(etat));
    const arret = (await api('DELETE', '/me/updates/scan', { j: jetonB })).json;
    assert.strictEqual(arret.etat, 'fini', 'un scan terminé reste terminé');
    assert.strictEqual(arret.id, etat.id);
});

test('API-04 : le balayage synchrone complet s’annonce déprécié, pas la vérification d’une série', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const complet = await fetch(BASE + '/me/updates', { headers: { Authorization: 'Bearer ' + jeton } });
    assert.strictEqual(complet.headers.get('deprecation'), '@1796428800');
    assert.match(complet.headers.get('link') || '', /<\/api\/me\/updates\/scan>; rel="successor-version"/);
    const une = await fetch(BASE + '/me/updates?manga=n-1', { headers: { Authorization: 'Bearer ' + jeton } });
    assert.strictEqual(une.headers.get('deprecation'), null);
});
