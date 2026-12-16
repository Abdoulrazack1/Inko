// ============================================================
// CPT-08 : plusieurs comptes ouverts sur un appareil partagé, éprouvés en
// HTTP sur une base jetable — par cookie (navigateur) et par le corps
// (application, autre origine).
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_profils';
process.env.NODE_ENV = 'test';
process.env.LOCAL_MODE = '0';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-profils-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_profils');
        await admin.query('CREATE DATABASE inko_test_profils CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_profils');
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
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_profils'); await admin.end(); } } catch (e) { /* rien */ }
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
const noms = (r) => r.corps.profils.map((p) => p.username + (p.actuel ? '*' : ''));

test('par cookie : ajouter un profil, en changer, en retirer — sans jamais exposer les jetons garés', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const nav = navigateur();
    nav.jar.set('inko_token', comptes.Maman.jeton);
    assert.deepStrictEqual(noms(await nav.post('/auth/profils')), ['Maman*']);

    // « Ajouter un profil » : Maman est garée, plus personne n'est actif.
    const g = await nav.post('/auth/profils/garder');
    assert.strictEqual(g.statut, 200);
    assert.ok(!nav.jar.has('inko_token'), 'le compte actif est mis de côté');
    assert.ok(nav.jar.get('inko_profils').includes(comptes.Maman.jeton));
    assert.strictEqual(g.corps.jetons, undefined, 'les jetons garés ne passent pas par la page');
    assert.deepStrictEqual(noms(await nav.post('/auth/profils')), ['Maman']);

    // Lina se connecte (simulé : son jeton devient l'actif).
    nav.jar.set('inko_token', comptes.Lina.jeton);
    assert.deepStrictEqual(noms(await nav.post('/auth/profils')), ['Lina*', 'Maman']);

    // Retour sur Maman sans mot de passe ; Lina est garée à sa place.
    const c = await nav.post('/auth/profils/choisir', { id: comptes.Maman.id });
    assert.strictEqual(c.statut, 200);
    assert.strictEqual(c.corps.user.username, 'Maman');
    assert.strictEqual(nav.jar.get('inko_token'), comptes.Maman.jeton);
    assert.deepStrictEqual(noms(await nav.post('/auth/profils')), ['Maman*', 'Lina']);

    // Un profil qui n'est pas ouvert ici ne se choisit pas.
    const refus = await nav.post('/auth/profils/choisir', { id: comptes.Sam.id });
    assert.strictEqual(refus.statut, 404);
    assert.strictEqual(refus.corps.code, 'PROFIL_ABSENT');

    // Retirer Lina ferme sa session : son jeton ne vaut plus rien.
    await nav.post('/auth/profils/oublier', { id: comptes.Lina.id });
    assert.deepStrictEqual(noms(await nav.post('/auth/profils')), ['Maman*']);
    const me = await fetch(BASE + '/auth/me', { headers: { Authorization: 'Bearer ' + comptes.Lina.jeton } });
    assert.strictEqual(me.status, 401);
});

test('par le corps (application) : les jetons garés reviennent dans la réponse', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const appel = async (jeton, chemin, corps) => {
        const r = await fetch(BASE + chemin, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}) }, body: JSON.stringify(corps) });
        return { statut: r.status, corps: await r.json() };
    };
    const g = await appel(comptes.Sam.jeton, '/auth/profils/garder', { jetons: [] });
    assert.deepStrictEqual(g.corps.jetons, [comptes.Sam.jeton]);
    // Un jeton falsifié ou en double est écarté.
    const l = await appel(comptes.Maman.jeton, '/auth/profils', { jetons: [comptes.Sam.jeton, comptes.Sam.jeton, 'faux.jeton.x', comptes.Maman.jeton] });
    assert.deepStrictEqual(noms(l), ['Maman*', 'Sam']);
    assert.deepStrictEqual(l.corps.jetons, [comptes.Sam.jeton]);
    const c = await appel(comptes.Maman.jeton, '/auth/profils/choisir', { id: comptes.Sam.id, jetons: l.corps.jetons });
    assert.strictEqual(c.corps.token, comptes.Sam.jeton);
    assert.deepStrictEqual(c.corps.jetons, [comptes.Maman.jeton]);
});

test('un compte suspendu disparaît des profils', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query('UPDATE users SET banned = 1 WHERE id = ?', [comptes.Sam.id]);
    const r = await fetch(BASE + '/auth/profils', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + comptes.Maman.jeton }, body: JSON.stringify({ jetons: [comptes.Sam.jeton] }) });
    const corps = await r.json();
    assert.deepStrictEqual(corps.profils.map((p) => p.username), ['Maman']);
    assert.deepStrictEqual(corps.jetons, []);
});
