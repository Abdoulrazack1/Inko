// test/liste-en-queue.db.test.js — PAGE-07 : ce qu'on ajoute arrive à la fin,
// même dans une liste déjà rangée à la main.
process.env.DB_NAME = 'inko_test_liste_queue';
process.env.NODE_ENV = 'test';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, L, disponible = false, uid, liste;
before(async () => {
    try {
        const admin = await require('mysql2/promise').createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_liste_queue');
        await admin.query('CREATE DATABASE inko_test_liste_queue CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_liste_queue');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        await admin.end();
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        L = require('../controllers/compte/listes');
        uid = (await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('l', 'l@exemple.test', 'x')"))[0].insertId;
        liste = (await pool.query("INSERT INTO lists (user_id, name) VALUES (?, 'x')", [uid]))[0].insertId;
        disponible = true;
    } catch (e) { if (process.env.REQUIRE_DB_TESTS) throw e; }
});
after(async () => { if (pool) { if (disponible) await pool.query('DROP DATABASE inko_test_liste_queue'); await pool.end(); } });

const appel = async (f, body) => {
    let corps;
    const res = { status: () => res, json: (j) => { corps = j; } };
    await f({ user: { id: uid }, params: { id: String(liste) }, body, query: {} }, res, (e) => { throw e; });
    return corps;
};
const ordre = async () => (await appel(L.getLists))[0].mangaIds.join('');

test('ajouter met en queue, avant comme après un rangement', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    for (const m of ['c', 'a', 'b']) await appel(L.addToList, { mangaId: m, title: m });
    assert.equal(await ordre(), 'cab');
    await appel(L.reorderList, { mangaIds: ['b', 'c', 'a'] });
    await appel(L.addToList, { mangaId: 'd', title: 'd' });
    assert.equal(await ordre(), 'bcad');
    await appel(L.addToList, { mangaId: 'b', title: 'B revu' });
    assert.equal(await ordre(), 'bcad', 'remise à jour, pas déplacée');
});

test('plusieurs ajouts d’un coup : aucun refusé, aucun doublon, une place chacun', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    const series = Array.from({ length: 24 }, (_, i) => `s${i}`);
    await Promise.all([...series, ...series].map((m) => appel(L.addToList, { mangaId: m, title: m })));
    const [lignes] = await pool.query("SELECT manga_id, position FROM list_items WHERE list_id = ? AND manga_id LIKE 's%'", [liste]);
    assert.equal(lignes.length, 24);
    assert.equal(new Set(lignes.map((l) => l.position)).size, 24, 'deux séries à la même place');
});
