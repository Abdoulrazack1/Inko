// DAT-10 : un compte ne garde jamais plus de 10 sessions de navigateur ; les
// sessions d'appareils appairés ne sont pas coupées. Base jetable.
'use strict';
process.env.DB_NAME = 'inko_test_sess';
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let pool, admin, S, disponible = false, uid, uid2, appareil;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_sess');
        await admin.query('CREATE DATABASE inko_test_sess CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_sess');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        S = require('../lib/sessions');
        const [a] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Un', 'un@exemple.test', 'x')");
        const [b] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Deux', 'deux@exemple.test', 'x')");
        uid = a.insertId; uid2 = b.insertId;
        disponible = true;
    } catch (e) {
        // TST-08 : en CI (REQUIRE_DB_TESTS=1), une base absente est un échec, pas un saut.
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_sess'); await admin.end(); } } catch (e) { /* rien */ }
});

async function semer(userId, n, deviceId = null) {
    const ids = [];
    for (let i = 0; i < n; i++) {
        const id = crypto.randomUUID();
        await pool.query(
            'INSERT INTO sessions (id, user_id, expires_at, last_seen_at, device_id) VALUES (?, ?, NOW() + INTERVAL 30 DAY, NOW() - INTERVAL ? MINUTE, ?)',
            [id, userId, n - i, deviceId]);
        ids.push(id);   // le dernier semé est le plus récent
    }
    return ids;
}

test('15 sessions de navigateur → les 10 plus récentes restent', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const ids = await semer(uid, 15);
    const retirees = await S.borner(uid, 10);
    assert.strictEqual(retirees, 5);
    const [rows] = await pool.query('SELECT id FROM sessions WHERE user_id = ? AND device_id IS NULL', [uid]);
    const restent = new Set(rows.map(r => r.id));
    assert.strictEqual(restent.size, 10);
    for (const id of ids.slice(5)) assert.ok(restent.has(id), 'une session récente a été coupée');
});

test('une session d\'appareil appairé n\'est jamais coupée', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    appareil = crypto.randomUUID();
    await pool.query("INSERT INTO devices (id, user_id, nom, plateforme, empreinte) VALUES (?, ?, 'Téléphone', 'android', ?)",
        [appareil, uid, crypto.createHash('sha256').update(appareil).digest('hex')]);
    await semer(uid, 1, appareil);
    await semer(uid, 3);
    await S.borner(uid, 10);
    const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND device_id IS NOT NULL', [uid]);
    assert.strictEqual(n.n, 1);
});

test('le passage quotidien borne chaque compte séparément', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await semer(uid2, 12);
    await semer(uid, 4);
    await S.bornerTous(10);
    const [rows] = await pool.query('SELECT user_id, COUNT(*) AS n FROM sessions WHERE device_id IS NULL GROUP BY user_id');
    for (const r of rows) assert.ok(r.n <= 10, `compte ${r.user_id} : ${r.n} sessions`);
    assert.strictEqual(rows.find(r => r.user_id === uid2).n, 10);
});
