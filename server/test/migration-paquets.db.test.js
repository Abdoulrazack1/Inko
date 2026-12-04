// API-06 : migrer puis annuler une série longue ne fait plus une requête par
// chapitre lu. Base jetable, obligatoire en CI.
'use strict';
process.env.DB_NAME = 'inko_test_migrpaq';
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const N = 1200;
let pool, admin, M, disponible = false, uid, requetes = 0, vraiGetConnection;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_migrpaq');
        await admin.query('CREATE DATABASE inko_test_migrpaq CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_migrpaq');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        M = require('../lib/migration-sources');
        const [u] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Paq', 'paq@exemple.test', 'x')");
        uid = u.insertId;
        await pool.query("INSERT INTO favorites (user_id, manga_id, source, title, status) VALUES (?, 'longue', 'depart', 'Série longue', 'reading')", [uid]);
        const lus = [];
        for (let i = 1; i <= N; i++) lus.push([uid, 'longue', 'd-' + i, i]);
        await pool.query('INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES ?', [lus]);
        await pool.query(`INSERT INTO bookmarks (user_id, manga_id, chapter_id, source, title, chapter_num, page, label) VALUES
            (?, 'longue', 'd-10', 'depart', 'Série longue', 10, 3, 'a'), (?, 'longue', 'd-500', 'depart', 'Série longue', 500, 1, 'b')`, [uid, uid]);
        // On compte les requêtes passées par la connexion de la transaction.
        vraiGetConnection = pool.getConnection.bind(pool);
        pool.getConnection = async () => {
            const c = await vraiGetConnection();
            if (!c._compte) {
                const q = c.query.bind(c);
                c.query = (...a) => { requetes++; return q(...a); };
                c._compte = true;
            }
            return c;
        };
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (pool) { if (vraiGetConnection) pool.getConnection = vraiGetConnection; await pool.end(); } } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_migrpaq'); await admin.end(); } } catch (e) { /* rien */ }
});

const compter = async (sql, params) => (await pool.query(sql, params))[0][0].n;

test(`migrer ${N} chapitres lus : tout est reporté, en quelques requêtes`, async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const cible = [];
    for (let i = 1; i <= N; i++) cible.push({ id: 'a-' + i, number: i });
    requetes = 0;
    const r = await M.migrer(uid, { source: 'depart', mangaId: 'longue' },
        { source: 'arrivee', mangaId: 'longue-a', titre: 'Série longue' },
        ['favori', 'chapitres_lus', 'signets'], cible);
    assert.ok(r, 'la migration aboutit');
    assert.ok(requetes < 60, `${requetes} requêtes pour ${N} chapitres (une par chapitre avant)`);
    assert.strictEqual(await compter("SELECT COUNT(*) AS n FROM read_chapters WHERE user_id = ? AND manga_id = 'longue-a'", [uid]), N);
    assert.strictEqual(await compter("SELECT COUNT(*) AS n FROM read_chapters WHERE user_id = ? AND manga_id = 'longue'", [uid]), 0);
    assert.strictEqual(await compter("SELECT COUNT(*) AS n FROM bookmarks WHERE user_id = ? AND manga_id = 'longue-a' AND chapter_id IN ('a-10', 'a-500')", [uid]), 2);
});

test('annuler : les chapitres et les signets reviennent tels quels, en quelques requêtes', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const [[m]] = await pool.query('SELECT id FROM source_migrations WHERE user_id = ? ORDER BY id DESC LIMIT 1', [uid]);
    requetes = 0;
    await M.annuler(uid, m.id);
    assert.ok(requetes < 60, `${requetes} requêtes pour rétablir ${N} chapitres`);
    assert.strictEqual(await compter("SELECT COUNT(*) AS n FROM read_chapters WHERE user_id = ? AND manga_id = 'longue'", [uid]), N);
    assert.strictEqual(await compter("SELECT COUNT(*) AS n FROM read_chapters WHERE user_id = ? AND manga_id = 'longue-a'", [uid]), 0);
    const [signets] = await pool.query("SELECT chapter_id, page, label FROM bookmarks WHERE user_id = ? AND manga_id = 'longue' ORDER BY chapter_id", [uid]);
    assert.deepStrictEqual(signets.map(s => [s.chapter_id, s.page, s.label]), [['d-10', 3, 'a'], ['d-500', 1, 'b']]);
});
