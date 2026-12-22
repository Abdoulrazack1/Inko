// En local, chaque page se connecte toute seule. Une page quittée avant la
// réponse n'est pas une tentative ratée : feuilleter vite ne doit pas
// déconnecter l'application.
'use strict';
const BASE_TEST = 'inko_test_connexion_locale';
process.env.DB_NAME = BASE_TEST;
process.env.NODE_ENV = 'test';
process.env.LOCAL_MODE = '1';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const net = require('net');
const path = require('path');

let pool, admin, serveur, port, disponible = false;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query(`DROP DATABASE IF EXISTS ${BASE_TEST}; CREATE DATABASE ${BASE_TEST} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE ${BASE_TEST}`);
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const app = require('express')();
        app.use(require('express').json());
        app.use('/api', require('../routes'));
        await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
        port = serveur.address().port;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise((ok) => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query(`DROP DATABASE IF EXISTS ${BASE_TEST}`); await admin.end(); } } catch (e) { /* rien */ }
});

const connexion = () => fetch(`http://127.0.0.1:${port}/api/auth/local`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });

/** Une page qui se connecte, puis disparaît avant d'avoir la réponse. */
const pageQuittee = () => new Promise((ok) => {
    const s = net.connect(port, '127.0.0.1', () => {
        s.write('POST /api/auth/local HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}', () => { s.destroy(); ok(); });
    });
    s.on('error', ok);
});

test('trente pages quittées avant la réponse ne déconnectent pas', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    for (let i = 0; i < 30; i++) await pageQuittee();
    await new Promise((ok) => setTimeout(ok, 300));
    const r = await connexion();
    assert.strictEqual(r.status, 200, await r.text());
});

test('un vrai mot de passe raté reste compté', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const essai = () => fetch(`http://127.0.0.1:${port}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"email":"a@exemple.test","password":"non"}' });
    const codes = [];
    for (let i = 0; i < 13; i++) codes.push((await essai()).status);
    assert.strictEqual(codes[12], 429, codes.join(' '));
    assert.strictEqual((await connexion()).status, 200, 'et la connexion locale garde son propre compte');
});
