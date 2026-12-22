// BIB-07/08 : la fiche personnelle, du nettoyage à la base.
// Base MySQL jetable `inko_test_fiche`, jamais celle de l'application.
'use strict';
process.env.DB_NAME = 'inko_test_fiche';
process.env.NODE_ENV = 'test';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const P = require('../lib/fiche-perso');
const fs = require('fs');
const path = require('path');

const JPEG = 'data:image/jpeg;base64,/9j/4AAQ';
let pool, F, uid = null, disponible = false;

const appeler = (fn, req) => new Promise((ok, ko) => {
    const res = { statut: 200, status(s) { this.statut = s; return this; }, json(corps) { ok({ statut: this.statut, corps }); }, set() { return this; }, setHeader() {}, end() { ok({ statut: this.statut }); } };
    Promise.resolve(fn({ user: { id: uid }, headers: {}, query: {}, params: {}, get: () => undefined, ...req }, res, ko)).catch(ko);
});

before(async () => {
    try {
        const admin = await require('mysql2/promise').createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_fiche; CREATE DATABASE inko_test_fiche CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_fiche');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        await admin.end();
        ({ pool } = require('../config/db'));
        F = require('../controllers/compte/favoris');
        await require('../db/migrate').ensureSchema();
        const [r] = await pool.query('INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)', ['perso' + Date.now(), `perso${Date.now()}@exemple.test`, 'x']);
        uid = r.insertId; disponible = true;
        await pool.query("INSERT INTO favorites (user_id, manga_id, source, title, cover) VALUES (?, 'p-1', 'mangadex', 'Titre source', 'https://ex.test/a.jpg')", [uid]);
    } catch (e) { if (process.env.REQUIRE_DB_TESTS === '1') throw e; }
});
after(async () => {
    if (!pool) return;
    try { await pool.query('DROP DATABASE IF EXISTS inko_test_fiche'); } catch (e) { /* déjà fermée */ }
    await pool.end().catch(() => {});
});

test('un champ vide suit la source ; rien de personnel vaut null', () => {
    assert.deepStrictEqual(P.normaliser({ title: '  Mon titre ', author: '  ', tags: ['a', 'a', ' b '], inconnu: 1 }), { title: 'Mon titre', tags: ['a', 'b'] });
    assert.strictEqual(P.normaliser({ title: ' ', tags: [] }), null);
    assert.strictEqual(P.lire('{cassé'), null);
});

test('couverture : image légère ou adresse web, jamais de script', () => {
    assert.strictEqual(P.image(JPEG), JPEG);
    assert.strictEqual(P.image('http://127.0.0.1:8088/api/img?u=' + encodeURIComponent('https://ex.test/b.jpg')), 'https://ex.test/b.jpg');
    for (const v of ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:text/html,x', 'b.jpg', 'data:image/jpeg;base64,' + 'A'.repeat(P.IMAGE_MAX)]) assert.strictEqual(P.image(v), null, v.slice(0, 30));
});

test('enregistrer, relire, survivre à une mise à jour de la source, revenir', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    const un = async () => (await pool.query("SELECT title, cover, perso FROM favorites WHERE user_id = ? AND manga_id = 'p-1'", [uid]))[0][0];
    const r = await appeler(F.definirPerso, { params: { mangaId: 'p-1' }, body: { title: 'Le mien', cover: JPEG } });
    assert.deepStrictEqual(r.corps, { ok: true, perso: { title: 'Le mien', cover: JPEG } });
    await pool.query("UPDATE favorites SET title = 'Titre source v2' WHERE user_id = ? AND manga_id = 'p-1'", [uid]);
    assert.equal((await un()).title, 'Titre source v2');
    assert.equal(P.lire((await un()).perso).title, 'Le mien');

    await appeler(F.definirPerso, { params: { mangaId: 'absente' }, body: { title: 'x' } }).then((x) => assert.equal(x.statut, 404));
    assert.equal((await appeler(F.definirPerso, { params: { mangaId: 'p-1' }, body: { cover: 'javascript:x' } })).statut, 400);
    await appeler(F.definirPerso, { params: { mangaId: 'p-1' }, body: {} });
    assert.equal((await un()).perso, null);
});
