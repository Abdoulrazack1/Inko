// ============================================================
// CPT-16 : le journal des connexions, éprouvé en HTTP sur une
// base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_journal_cx';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-journal-cx-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false, A, B, idA, idB;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_journal_cx');
        await admin.query('CREATE DATABASE inko_test_journal_cx CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_journal_cx');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const express = require('express');
        const app = express();
        app.use(express.json({ limit: '2mb' }));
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
        })).json());
        const a = await inscrire('Abonnee'); A = a.token; idA = a.user.id;
        const b = await inscrire('Voisine'); B = b.token; idB = b.user.id;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_journal_cx'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps, ua) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}), ...(ua ? { 'User-Agent': ua } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};

test('inscription, échec et réussite sont notés chez le bon compte', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const mauvais = 'Faux-' + require('crypto').randomBytes(8).toString('hex');
    const echec = await app('POST', '/auth/login', null, { email: 'abonnee@exemple.test', password: mauvais }, 'Mozilla/5.0 (Windows NT 10.0) Firefox/130.0');
    assert.strictEqual(echec.statut, 401);
    const j = (await app('GET', '/auth/connexions', A)).json;
    assert.strictEqual(j[0].reussie, false);
    assert.strictEqual(j[0].methode, 'mot-de-passe');
    assert.strictEqual(j[0].device, 'Firefox sur Windows');
    assert.strictEqual(j[1].methode, 'inscription');
    assert.strictEqual(j[1].reussie, true);
    // Rien chez la voisine, et rien sans être connecté.
    assert.ok((await app('GET', '/auth/connexions', B)).json.every((l) => l.methode === 'inscription'));
    assert.strictEqual((await app('GET', '/auth/connexions', null)).statut, 401);
});

test('le journal garde les 100 dernières', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const journal = require('../lib/journal-connexions');
    for (let i = 0; i < 105; i++) await journal.noter(idB, { headers: {}, ip: '10.0.0.' + (i % 250) }, { methode: 'appairage' });
    const [[c]] = await pool.query('SELECT COUNT(*) AS n FROM connexions_journal WHERE user_id = ?', [idB]);
    assert.strictEqual(Number(c.n), 100);
    const l = (await app('GET', '/auth/connexions', B)).json;
    assert.strictEqual(l.length, 100);
    assert.strictEqual(l[0].ip, '10.0.0.104');
    // Une méthode inconnue n'est pas notée.
    await journal.noter(idB, {}, { methode: 'inventee' });
    assert.strictEqual((await app('GET', '/auth/connexions', B)).json[0].ip, '10.0.0.104');
});
