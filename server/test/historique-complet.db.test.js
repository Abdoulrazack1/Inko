// test/historique-complet.db.test.js — STA-04 : on remonte tout, sans trou ni
// doublon, et chacun ne voit que le sien.
process.env.DB_NAME = 'inko_test_historique';
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, lire, disponible = false, uid;
before(async () => {
    try {
        const admin = await require('mysql2/promise').createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_historique');
        await admin.query('CREATE DATABASE inko_test_historique CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_historique');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        await admin.end();
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        ({ lireHistorique: lire } = require('../controllers/compte/historique'));
        const compte = async (n) => (await pool.query('INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)', [n, n + '@exemple.test', 'x']))[0].insertId;
        uid = await compte('lectrice');
        const autre = await compte('voisin');
        await pool.query("INSERT INTO favorites (user_id, manga_id, source, title) VALUES (?, 'suivie', 'mangadex', '100% Pur'), (?, 'suivie', 'mangadex', 'Secret')", [uid, autre]);
        await pool.query("INSERT INTO events (user_id, type, manga_id, source) VALUES (?, 'read', 'orpheline', 'royalroad')", [uid]);
        // 130 chapitres cochés d'un coup : même seconde, deux coupures de page dedans.
        const v = Array.from({ length: 130 }, (_, i) => [uid, 'suivie', 'c' + i, i, '2026-05-02 10:00:00']);
        v.push([uid, 'orpheline', 'o1', 1.5, '2026-05-03 10:00:00'], [autre, 'suivie', 'v1', 1, '2026-05-04 10:00:00']);
        await pool.query('INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number, read_at) VALUES ?', [v]);
        disponible = true;
    } catch (e) { if (process.env.REQUIRE_DB_TESTS) throw e; }
});
after(async () => { if (pool) { if (disponible) await pool.query('DROP DATABASE inko_test_historique'); await pool.end(); } });

async function appel(query = {}) {
    let code = 200, corps;
    const res = { status: (c) => { code = c; return res; }, json: (j) => { corps = j; } };
    await lire({ user: { id: uid }, query }, res, (e) => { throw e; });
    return { code, ...corps };
}

test('on remonte jusqu’au premier chapitre, sans trou ni doublon', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    const vus = [];
    let suite = {}, pages = 0;
    while (suite) {
        const r = await appel(Object.fromEntries(Object.entries(suite).map(([k, v]) => [k, String(v)])));
        vus.push(...r.lectures.map((l) => l.chapterId));
        suite = r.suite;
        assert.ok(++pages < 9);
    }
    assert.equal(pages, 3);
    assert.equal(vus.length, 131);
    assert.equal(new Set(vus).size, 131);
    assert.equal(vus[0], 'o1');
});

test('source retrouvée, recherche littérale, saut à une date', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    const [o] = (await appel()).lectures;
    assert.deepEqual([o.source, o.titre, o.chapitre], ['royalroad', null, 1.5]);
    assert.equal((await appel({ q: '100%' })).lectures[0].titre, '100% Pur');
    assert.equal((await appel({ q: '100_' })).lectures.length, 0, '_ et % ne sont pas des jokers');
    assert.equal((await appel({ q: 'secret' })).lectures.length, 0, 'le titre du voisin');
    const av = String(Math.floor(o.luLe / 1000));
    assert.ok((await appel({ avant: av })).lectures.every((l) => l.mangaId === 'suivie'));
    assert.equal((await appel({ avant: 'hier' })).code, 400);
    assert.equal((await appel({ avant: '1', apres: ['a', 'b'] })).lectures.length, 0);
});
