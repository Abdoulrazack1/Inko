// BIB-09 : une série sur plusieurs sources — liste propre, chapitres complétés,
// relais quand la sienne se tait, fusion et annulation. Base jetable, obligatoire en CI.
'use strict';
process.env.DB_NAME = 'inko_test_liees';
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const liees = require('../lib/sources-liees');

let pool, admin, F, M, updates, loader, vrai, disponible = false, uid;
const muettes = new Set();
const SOURCES = {
    sienne: [2, 1].map((n) => ({ id: `s${n}`, chapter: n })),
    ailleurs: [4, 3, 2, 1].map((n) => ({ id: `a${n}`, chapter: n })),
    tomes: [9].map((n) => ({ id: `t${n}`, chapter: n })),
};

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_liees');
        await admin.query('CREATE DATABASE inko_test_liees CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_liees');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        loader = require('../extensions/loader');
        vrai = loader.get;
        loader.get = (id) => (SOURCES[id] ? {
            id, name: id, unit: id === 'tomes' ? 'volume' : 'chapter',
            async getChapters() { if (muettes.has(id)) throw new Error(`${id} muette`); return { results: SOURCES[id] }; },
        } : vrai(id));
        F = require('../controllers/compte/favoris');
        M = require('../controllers/migration.controller');
        updates = require('../lib/updates');
        const [u] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Liees', 'liees@exemple.test', 'x')");
        uid = u.insertId;
        await pool.query("INSERT INTO favorites (user_id, manga_id, source, title, status, last_chapter) VALUES (?, 'm-1', 'sienne', 'Œuvre', 'reading', 2)", [uid]);
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});
after(async () => {
    if (loader && vrai) loader.get = vrai;
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_liees'); await admin.end(); } } catch (e) { /* rien */ }
});
const appeler = (fn, req) => new Promise((ok) => {
    const res = { statut: 200, status(c) { this.statut = c; return this; }, json(b) { ok({ statut: this.statut, corps: b }); } };
    fn({ user: { id: uid }, headers: {}, query: {}, ...req }, res, (err) => ok({ statut: 500, erreur: err }));
});
const favori = async (id) => (await appeler(F.getFavorites, {})).corps.find((f) => f.mangaId === id);
// Une langue par essai : les listes de chapitres sont mémorisées par langue.
const verifier = (lang) => updates.scanUserUpdates(uid, { mangaId: 'm-1', force: true, lang });

test('la liste est nettoyée', () => {
    const n = (v, p) => liees.normaliser(v, p);
    assert.deepStrictEqual(n([{ source: 'a', id: 1 }, { source: 'a', id: 2 }, { source: 'moi', id: 3 }, { source: '../x', id: 4 }, { source: 'b', id: '' }, null, 'x'], 'moi'), [{ source: 'a', id: '1' }]);
    assert.strictEqual(n(Array.from({ length: 9 }, (_, i) => ({ source: 's' + i, id: 'x' }))).length, liees.MAX);
    assert.deepStrictEqual(liees.lire('pas du JSON'), []);
});

test('seuls les chapitres manquants s’ajoutent, à leur place', () => {
    const r = liees.completer([{ id: 'x3', chapter: 3 }, { id: 'x1', chapter: '1' }], [{ source: 'a', chapitres: [{ id: 'a3', chapter: 3 }, { id: 'a2', chapter: 2 }, { id: 'long'.repeat(60), chapter: 9 }, { id: 'nul', chapter: null }] }]);
    assert.deepStrictEqual(r.map((c) => c.id), ['x3', '@a~a2', 'x1']);
});

test('lier, vérifier, puis lire ailleurs quand la sienne se tait', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await appeler(F.definirSources, { params: { mangaId: 'inconnue' }, body: { sources: [] } })).statut, 404);
    const r = await appeler(F.definirSources, { params: { mangaId: 'm-1' }, body: { sources: [{ source: 'ailleurs', id: 'z' }, { source: 'tomes', id: 'y' }, { source: 'sienne', id: 'm-1' }] } });
    assert.deepStrictEqual(r.corps.liees, [{ source: 'ailleurs', id: 'z' }, { source: 'tomes', id: 'y' }]);
    assert.deepStrictEqual((await favori('m-1')).liees, r.corps.liees);

    // Les 3 et 4 n'existent qu'ailleurs ; le tome 9 ne se mélange pas aux chapitres.
    const [u] = (await verifier('fr')).updates;
    assert.strictEqual(u.latest.id, '@ailleurs~a4');
    assert.strictEqual(u.hasNew, true);
    assert.strictEqual(u.source, 'sienne');
    assert.strictEqual(u.unreadCount, 4);
    assert.strictEqual(u.resume.id, 's1');

    muettes.add('sienne');
    try {
        let s = await verifier('en');
        assert.deepStrictEqual(s.failures, []);
        assert.strictEqual(s.updates[0].resume.id, '@ailleurs~a1');
        muettes.add('ailleurs');
        s = await verifier('ja');
        assert.match(s.failures[0].error, /sienne muette/);
    } finally { muettes.clear(); }
});

test('fusionner garde la source quittée ; annuler rend les deux fiches', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query("INSERT INTO favorites (user_id, manga_id, source, title) VALUES (?, 'a-1', 'ailleurs', 'Œuvre')", [uid]);
    const r = await appeler(M.migrer, { body: { de: { source: 'sienne', mangaId: 'm-1' }, vers: { source: 'ailleurs', mangaId: 'a-1' }, conserver: ['favori', 'progression', 'chapitres_lus'], lier: true } });
    assert.strictEqual(r.statut, 200, JSON.stringify(r.corps || r.erreur?.message));
    assert.deepStrictEqual((await favori('a-1')).liees, [{ source: 'sienne', id: 'm-1' }, { source: 'tomes', id: 'y' }]);
    assert.strictEqual(await favori('m-1'), undefined);
    await appeler(M.annuler, { params: { id: String(r.corps.id) } });
    assert.deepStrictEqual((await favori('a-1')).liees, []);
    assert.deepStrictEqual((await favori('m-1')).liees.map((l) => l.source), ['ailleurs', 'tomes']);
});
