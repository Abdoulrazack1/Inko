// OPS-04 : métriques au format Prometheus, par motif de route, réservées à
// l'administrateur ou à un collecteur muni de METRICS_TOKEN. Base jetable.
'use strict';
process.env.DB_NAME = 'inko_test_metriques';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.METRICS_TOKEN = 'jeton-collecteur-' + require('crypto').randomBytes(8).toString('hex');

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, admin, serveur, BASE, disponible = false, A, B;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_metriques');
        await admin.query('CREATE DATABASE inko_test_metriques CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_metriques');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const express = require('express');
        const app = express();
        app.use(express.json());
        app.use('/api', require('../routes'));
        const { notFound, errorHandler } = require('../middleware/errorHandler');
        app.use('/api', notFound);
        app.use(errorHandler);
        await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
        BASE = `http://127.0.0.1:${serveur.address().port}/api`;
        const mdp = () => 'Phrase-' + require('crypto').randomBytes(12).toString('hex');
        const inscrire = async (u) => (await (await fetch(BASE + '/auth/register', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: u, email: u.toLowerCase() + '@exemple.test', password: mdp() }),
        })).json()).token;
        A = await inscrire('Admin'); B = await inscrire('Membre');
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_metriques'); await admin.end(); } } catch (e) { /* rien */ }
});

const lire = async (j) => {
    const r = await fetch(BASE + '/instance/metrics', { headers: j ? { Authorization: 'Bearer ' + j } : {} });
    return { statut: r.status, type: r.headers.get('content-type'), texte: await r.text() };
};

test('accès : collecteur avec son jeton, administrateur ; pas un membre, pas un anonyme', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await lire(null)).statut, 401);
    assert.strictEqual((await lire(B)).statut, 403);
    assert.strictEqual((await lire('mauvais-jeton-de-collecteur')).statut, 401);
    const c = await lire(process.env.METRICS_TOKEN);
    assert.strictEqual(c.statut, 200);
    assert.match(c.type, /^text\/plain; version=0\.0\.4/);
    assert.strictEqual((await lire(A)).statut, 200);
});

test('les requêtes sont comptées par MOTIF de route, sans identifiant', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    for (const id of ['secret-1', 'secret-2']) {
        await fetch(BASE + '/me/progress/' + id, { headers: { Authorization: 'Bearer ' + B } });
    }
    await fetch(BASE + '/me/favorites', { headers: { Authorization: 'Bearer ' + B } });
    const { texte } = await lire(A);
    assert.match(texte, /inko_http_requetes_total\{methode="GET",route="\/me\/favorites",statut="2xx"\} 1/);
    assert.ok(!/secret-1|secret-2/.test(texte), 'aucun identifiant d’œuvre dans les métriques');
    assert.match(texte, /inko_http_duree_secondes_bucket\{route="\/me\/favorites",le="\+Inf"\} 1/);
    assert.match(texte, /inko_http_duree_secondes_count\{route="\/me\/favorites"\} 1/);
    assert.match(texte, /^inko_depuis_secondes \d+$/m);
    assert.match(texte, /^inko_memoire_octets \d+$/m);
});

test('le format est lisible ligne à ligne par Prometheus', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const { texte } = await lire(A);
    for (const ligne of texte.trim().split('\n')) {
        assert.match(ligne, /^(# (HELP|TYPE) \w+ .+|\w+(\{[^}]*\})? [-+0-9.eE]+)$/, ligne);
    }
});

test('un jeton de collecteur trop court n’ouvre rien', async () => {
    const M = require('../lib/metriques');
    const avant = process.env.METRICS_TOKEN;
    process.env.METRICS_TOKEN = 'court';
    try { assert.strictEqual(M.jetonCollecteur({ get: () => 'Bearer court' }), false); }
    finally { process.env.METRICS_TOKEN = avant; }
});
