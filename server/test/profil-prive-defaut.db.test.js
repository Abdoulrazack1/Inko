// SOC-01 : un compte neuf naît privé, un compte existant garde son réglage. Base jetable `inko_test_prive`.
'use strict';
process.env.DB_NAME = 'inko_test_prive';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(48);
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
let pool, A, P, disponible = false;

before(async () => {
    try {
        const admin = await require('mysql2/promise').createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_prive; CREATE DATABASE inko_test_prive CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_prive');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        await admin.end();
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        A = require('../controllers/auth.controller'); P = require('../controllers/profile.controller');
        disponible = true;
    } catch (e) { if (process.env.REQUIRE_DB_TESTS === '1') throw e; }
});
after(async () => {
    if (!pool) return;
    try { await pool.query('DROP DATABASE IF EXISTS inko_test_prive'); } catch (e) { /* déjà fermée */ }
    await pool.end().catch(() => {});
});
const appeler = (fn, req) => new Promise((ok, ko) => {
    const res = { statut: 200, status(s) { this.statut = s; return this; }, cookie() { return this; }, set() { return this; }, json(corps) { ok({ statut: this.statut, corps }); } };
    Promise.resolve(fn({ query: {}, params: {}, headers: {}, get: () => '', ...req }, res, ko)).catch(ko);
});

test('inscription : le profil n’est visible de personne tant qu’on ne l’ouvre pas', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    const r = await appeler(A.register, { body: { username: 'neuf', email: 'neuf@exemple.test', password: require('crypto').randomBytes(12).toString('base64url') + 'a1A' } });
    assert.equal(r.statut, 200, JSON.stringify(r.corps));
    const vu = (await appeler(P.publicProfile, { params: { username: 'neuf' } })).corps;
    assert.equal(vu.private, true);
    assert.equal(vu.memberSince, null);
});

test('un compte d’avant, sans réglage, garde son profil public', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('ancien', 'ancien@exemple.test', 'x')");
    assert.equal((await appeler(P.publicProfile, { params: { username: 'ancien' } })).corps.private, false);
});
