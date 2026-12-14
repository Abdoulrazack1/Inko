// MAJ-04 : chaque catégorie à son rythme. Base MySQL jetable `inko_test_freq`.
'use strict';
process.env.DB_NAME = 'inko_test_freq';
process.env.NODE_ENV = 'test';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Q = require('../lib/frequences-categories');
let pool, U, C, F, uid, disponible = false;

before(async () => {
    try {
        const admin = await require('mysql2/promise').createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_freq; CREATE DATABASE inko_test_freq CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_freq');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        await admin.end();
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        U = require('../lib/updates'); C = require('../controllers/notif.controller'); F = require('../controllers/compte/favoris');
        uid = (await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('freq', 'freq@exemple.test', 'x')"))[0].insertId;
        disponible = true;
    } catch (e) { if (process.env.REQUIRE_DB_TESTS === '1') throw e; }
});
after(async () => {
    if (!pool) return;
    try { await pool.query('DROP DATABASE IF EXISTS inko_test_freq'); } catch (e) { /* déjà fermée */ }
    await pool.end().catch(() => {});
});
const appeler = (fn, body) => new Promise((ok, ko) => {
    const res = { statut: 200, status(s) { this.statut = s; return this; }, json(corps) { ok({ statut: this.statut, corps }); } };
    Promise.resolve(fn({ user: { id: uid }, query: {}, params: {}, body }, res, ko)).catch(ko);
});

test('seules les fréquences proposées sont gardées', () => {
    assert.deepStrictEqual(Q.normaliser({ A: 24, B: 0, C: 5, D: null, '': 24 }), { A: 24, B: 0 });
    assert.deepStrictEqual(Q.lire('{cassé'), {});
    assert.equal(Q.ecrire({ A: 7 }), null);
});

test('le scan respecte le rythme, le bouton seulement « jamais »', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    const loader = require('../extensions/loader'), vrai = loader.get;
    const vues = [];
    loader.get = (id) => (id === 'faux' ? { getChapters: async (m) => { vues.push(m); return { results: [{ id: m + '-1', chapter: 1 }] }; } } : vrai(id));
    try {
        const ilYA = (h) => new Date(Date.now() - h * 3600000);
        await pool.query('INSERT INTO favorites (user_id, manga_id, source, category, checked_at) VALUES ?', [[
            [uid, 'libre', 'faux', null, ilYA(5)], [uid, 'recent', 'faux', 'Hebdo', ilYA(48)],
            [uid, 'ancien', 'faux', 'Hebdo', ilYA(168)], [uid, 'exclu', 'faux', 'Archive', ilYA(999)]]]);
        assert.equal((await appeler(C.setPrefs, { categories: { Hebdo: 168, Archive: 0 } })).statut, 200);
        assert.deepStrictEqual((await appeler(C.getPrefs)).corps.categories, { Hebdo: 168, Archive: 0 });

        await U.scanUserUpdates(uid, { scope: 'active', notifyOnly: true });
        assert.deepStrictEqual(vues.sort(), ['ancien', 'libre']);
        const bouton = await U.scanUserUpdates(uid, { scope: 'active' });
        assert.deepStrictEqual(bouton.updates.map((u) => u.mangaId).sort(), ['ancien', 'libre', 'recent']);
        const une = await U.scanUserUpdates(uid, { mangaId: 'exclu' });
        assert.deepStrictEqual(une.updates.map((u) => u.mangaId), ['exclu'], 'la fiche d’une série vérifie toujours sa série');
    } finally { loader.get = vrai; }
});

test('renommer une catégorie garde son rythme, la supprimer l’oublie', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    await appeler(F.renameCategory, { from: 'Hebdo', to: 'Lent' });
    assert.deepStrictEqual(await Q.duCompte(uid), { Archive: 0, Lent: 168 });
    await Q.renommer(uid, 'Archive', null);
    assert.deepStrictEqual(await Q.duCompte(uid), { Lent: 168 });
});
