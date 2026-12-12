// DSK-06 : vérification d'intégrité de la base au démarrage de l'app installée.
// Base jetable `inko_test_integ` ; ignoré si MySQL est absent.
'use strict';
process.env.DB_NAME = 'inko_test_integ';
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, admin, I, disponible = false;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_integ');
        await admin.query('CREATE DATABASE inko_test_integ CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_integ');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        I = require('../lib/integrite-base');
        disponible = true;
    } catch (e) {
        // TST-08 : en CI (REQUIRE_DB_TESTS=1), une base absente est un échec, pas un saut.
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_integ'); await admin.end(); } } catch (e) { /* rien */ }
});

test('une base saine : aucune table signalée', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const e = await I.verifier();
    assert.ok(e.verifieLe);
    assert.deepStrictEqual(e.abimees, []);
    assert.deepStrictEqual(I.dernierEtat().abimees, []);
});

test('une table absente n\'est pas prise pour une corruption', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query('DROP TABLE IF EXISTS list_items');
    const e = await I.verifier();
    assert.ok(!e.abimees.some(a => a.table === 'list_items'));
});

test('hors application installée, rien n\'est planifié', () => {
    const avant = process.env.APP_VERSION;
    delete process.env.APP_VERSION;
    try { assert.strictEqual(require('../lib/integrite-base').planifier(1), undefined); }
    finally { if (avant !== undefined) process.env.APP_VERSION = avant; }
});
