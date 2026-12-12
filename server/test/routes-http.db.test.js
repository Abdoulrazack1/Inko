// TST-02 : la table des routes (routes/index.js) n'était chargée par AUCUN
// test — la couverture la comptait à 0 % — et les routes de session,
// de déconnexion et de santé des extensions n'étaient citées nulle part.
// Ici, la vraie table de routes, montée sur une application Express
// minimale (app.js démarre l'écoute et les tâches planifiées : on ne le
// charge pas), interrogée en HTTP réel. Base jetable, obligatoire en CI.
'use strict';
process.env.DB_NAME = 'inko_test_routes';
process.env.NODE_ENV = 'test';
// Jamais de secret écrit dans le profil de la machine pendant un test.
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, admin, serveur, BASE, disponible = false;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_routes');
        await admin.query('CREATE DATABASE inko_test_routes CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_routes');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();

        const express = require('express');
        const app = express();
        app.use(express.json({ limit: '2mb' }));
        // Pas de cookie-parser : le test s'authentifie par jeton Bearer seulement.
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
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_routes'); await admin.end(); } } catch (e) { /* rien */ }
});

async function api(methode, chemin, { jeton, corps } = {}) {
    const r = await fetch(BASE + chemin, {
        method: methode,
        headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}) },
        body: corps ? JSON.stringify(corps) : undefined,
    });
    let json = null;
    try { json = await r.json(); } catch (e) { /* corps vide */ }
    return { statut: r.status, json };
}

// Mot de passe tiré à l'exécution : aucun identifiant écrit en dur dans le dépôt.
const COMPTE = { username: 'Routes', email: 'routes@exemple.test', password: 'Phrase-' + require('crypto').randomBytes(12).toString('hex') };
let jetonA, jetonB;

test('/health annonce la santé et le contrat d’API', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await api('GET', '/health');
    assert.strictEqual(r.statut, 200);
    assert.strictEqual(r.json.ok, true);
    assert.strictEqual(r.json.api, require('../lib/contrat-api').API);
});

test('inscription puis connexion : deux sessions, chacune avec son jeton', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const ins = await api('POST', '/auth/register', { corps: COMPTE });
    assert.strictEqual(ins.statut, 200, JSON.stringify(ins.json));
    jetonA = ins.json.token;
    const con = await api('POST', '/auth/login', { corps: { email: COMPTE.email, password: COMPTE.password } });
    assert.strictEqual(con.statut, 200, JSON.stringify(con.json));
    jetonB = con.json.token;
    assert.notStrictEqual(jetonA, jetonB);
    const moi = await api('GET', '/auth/me', { jeton: jetonA });
    assert.strictEqual(moi.statut, 200);
});

test('un mauvais mot de passe est refusé sans dire lequel des deux est faux', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await api('POST', '/auth/login', { corps: { email: COMPTE.email, password: 'pas-le-bon-du-tout' } });
    assert.strictEqual(r.statut, 401);
    assert.strictEqual(r.json.error, 'Identifiants incorrects');
});

test('/auth/sessions liste les deux sessions et marque la courante', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await api('GET', '/auth/sessions', { jeton: jetonB });
    assert.strictEqual(r.statut, 200);
    assert.strictEqual(r.json.length, 2);
    assert.strictEqual(r.json.filter(s => s.current).length, 1);
});

test('fermer les autres sessions : l’autre jeton cesse de marcher, le mien reste', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await api('DELETE', '/auth/sessions/others', { jeton: jetonB });
    assert.strictEqual(r.statut, 200);
    assert.strictEqual(r.json.closed, 1);
    assert.strictEqual((await api('GET', '/auth/me', { jeton: jetonA })).statut, 401);
    assert.strictEqual((await api('GET', '/auth/me', { jeton: jetonB })).statut, 200);
});

test('/extensions/health exige un compte, puis répond', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await api('GET', '/extensions/health')).statut, 401);
    const r = await api('GET', '/extensions/health', { jeton: jetonB });
    assert.strictEqual(r.statut, 200);
    assert.ok(r.json && typeof r.json === 'object');
});

test('se déconnecter ferme la session côté serveur (SEC-17)', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await api('POST', '/auth/logout', { jeton: jetonB });
    assert.strictEqual(r.statut, 200);
    assert.strictEqual((await api('GET', '/auth/me', { jeton: jetonB })).statut, 401,
        'un jeton copié avant la déconnexion ne doit plus être accepté');
});

test('une route inconnue répond 404 en JSON', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await api('GET', '/pas-une-route');
    assert.strictEqual(r.statut, 404);
    assert.ok(r.json && r.json.error);
});

// ── SEC-10 : paramètres de chemin validés au bord ──
test('un identifiant démesuré ou piégé est refusé avant d’atteindre la base', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const con = await api('POST', '/auth/login', { corps: { email: COMPTE.email, password: COMPTE.password } });
    const j = con.json.token;
    const long = await api('PUT', '/me/progress/' + 'x'.repeat(10000), { jeton: j, corps: {} });
    assert.strictEqual(long.statut, 400);
    assert.strictEqual(long.json.code, 'PARAM_INVALIDE');
    assert.strictEqual((await api('PUT', '/me/progress/' + encodeURIComponent('<script>'), { jeton: j, corps: {} })).statut, 400);
    assert.strictEqual((await api('GET', '/sources/' + encodeURIComponent('../etc') + '/mangas/popular')).statut, 400);
    assert.strictEqual((await api('POST', '/comments/abc/report', { jeton: j, corps: {} })).statut, 400);
    assert.strictEqual((await api('GET', '/chapters/' + encodeURIComponent('a\u0001b') + '/pages')).statut, 400);
    // Une valeur ordinaire passe toujours.
    assert.notStrictEqual((await api('DELETE', '/me/progress/une-oeuvre-ordinaire', { jeton: j })).statut, 400);
});
