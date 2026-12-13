// BIB-07/08 : la fiche personnelle, du nettoyage à la base.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const P = require('../lib/fiche-perso');
const { pool } = require('../config/db');
const F = require('../controllers/compte/favoris');

const JPEG = 'data:image/jpeg;base64,/9j/4AAQ';
let uid = null, disponible = false;

const appeler = (fn, req) => new Promise((ok, ko) => {
    const res = { statut: 200, status(s) { this.statut = s; return this; }, json(corps) { ok({ statut: this.statut, corps }); }, set() { return this; }, setHeader() {}, end() { ok({ statut: this.statut }); } };
    Promise.resolve(fn({ user: { id: uid }, headers: {}, query: {}, params: {}, get: () => undefined, ...req }, res, ko)).catch(ko);
});

before(async () => {
    try {
        await require('../db/migrate').ensureSchema();
        const [r] = await pool.query('INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)', ['perso' + Date.now(), `perso${Date.now()}@exemple.test`, 'x']);
        uid = r.insertId; disponible = true;
        await pool.query("INSERT INTO favorites (user_id, manga_id, source, title, cover) VALUES (?, 'p-1', 'mangadex', 'Titre source', 'https://ex.test/a.jpg')", [uid]);
    } catch (e) { if (process.env.CI) throw e; }
});
after(async () => { if (uid) await pool.query('DELETE FROM users WHERE id = ?', [uid]).catch(() => {}); await pool.end().catch(() => {}); });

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
