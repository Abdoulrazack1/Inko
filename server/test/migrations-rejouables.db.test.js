// DAT-17 / DAT-18 : les migrations doivent se rejouer sans erreur sur une
// base déjà à jour (le fichier l'annonce, la migration 5 le démentait), et
// une installation neuve doit avoir le même schéma qu'une base ancienne
// réalignée. Base jetable `inko_test_migr` ; ignoré si MySQL est absent.
'use strict';
process.env.DB_NAME = 'inko_test_migr';
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const BASE = 'inko_test_migr';
let pool, migrate, admin, disponible = false;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query(`DROP DATABASE IF EXISTS ${BASE}`);
        await admin.query(`CREATE DATABASE ${BASE} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
        await admin.query(`USE ${BASE}`);
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        migrate = require('../db/migrate');
        await migrate.ensureSchema();
        disponible = true;
    } catch (e) {
        // TST-08 : en CI (REQUIRE_DB_TESTS=1), une base absente est un échec, pas un saut.
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible, tests de migration ignorés :', e.code || e.message);
    }
});

after(async () => {
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query(`DROP DATABASE IF EXISTS ${BASE}`); await admin.end(); } } catch (e) { /* rien */ }
});

test('rejouer TOUTES les migrations sur une base à jour ne lève rien', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query('DELETE FROM schema_migrations');
    await migrate.ensureSchema();
    const [[r]] = await pool.query('SELECT COUNT(*) AS n FROM schema_migrations');
    assert.ok(r.n >= 29, 'toutes les versions sont de nouveau enregistrées');
});

test('une base ancienne est réalignée sur une installation neuve (DAT-18)', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    // État constaté sur une base réelle : index manquant, table orpheline.
    await pool.query('ALTER TABLE favorites DROP INDEX idx_status');
    await pool.query('CREATE TABLE IF NOT EXISTS spotify_accounts (user_id INT PRIMARY KEY, access_token TEXT)');
    await pool.query('DELETE FROM schema_migrations WHERE version = 29');
    await migrate.ensureSchema();
    const [idx] = await pool.query("SHOW INDEX FROM favorites WHERE Key_name = 'idx_status'");
    assert.ok(idx.length > 0, "l'index favorites (user_id, status) est posé");
    const [[t1]] = await pool.query(
        "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'spotify_accounts'");
    assert.strictEqual(t1.n, 0, 'la table vide est retirée');
});

test('une table orpheline NON vide est conservée', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query('CREATE TABLE IF NOT EXISTS spotify_accounts (user_id INT PRIMARY KEY, access_token TEXT)');
    await pool.query("INSERT INTO spotify_accounts VALUES (1, 'x')");
    await pool.query('DELETE FROM schema_migrations WHERE version = 29');
    const avant = console.warn; console.warn = () => {};
    try { await migrate.ensureSchema(); } finally { console.warn = avant; }
    const [[r]] = await pool.query('SELECT COUNT(*) AS n FROM spotify_accounts');
    assert.strictEqual(r.n, 1, 'aucune donnée perdue');
});
