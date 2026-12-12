// TST-07 : le contrôleur de migration de source (opération qui réécrit
// quatre tables) n'avait pas de test nommé. La bibliothèque est couverte par
// integration.db.test.js ; ici, la couche HTTP : validation, source d'arrivée
// inconnue ou muette, migration puis annulation. Base jetable, obligatoire en CI.
'use strict';
process.env.DB_NAME = 'inko_test_migrctl';
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, admin, M, loader, vrai, disponible = false, uid;
let cibleMuette = false;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_migrctl');
        await admin.query('CREATE DATABASE inko_test_migrctl CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_migrctl');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        loader = require('../extensions/loader');
        vrai = loader.get;
        loader.get = (id) => (id === 'arrivee' ? {
            id: 'arrivee', name: 'Arrivée',
            async getChapters() {
                if (cibleMuette) throw new Error('Command failed: curl -m 30 https://arrivee.exemple/x — timed out');
                return { results: [{ id: 'a-c1', chapter: 1 }, { id: 'a-c2', chapter: 2 }] };
            },
        } : vrai(id));
        M = require('../controllers/migration.controller');
        const [u] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Migr', 'migr@exemple.test', 'x')");
        uid = u.insertId;
        await pool.query("INSERT INTO favorites (user_id, manga_id, source, title, status) VALUES (?, 'd-1', 'depart', 'Œuvre', 'reading')", [uid]);
        await pool.query("INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES (?, 'd-1', 'd-c1', 1), (?, 'd-1', 'd-c2', 2)", [uid, uid]);
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    if (loader && vrai) loader.get = vrai;
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_migrctl'); await admin.end(); } } catch (e) { /* rien */ }
});

function appeler(fn, req) {
    return new Promise((ok) => {
        const res = { statut: 200, status(c) { this.statut = c; return this; }, json(b) { ok({ statut: this.statut, corps: b }); } };
        fn({ user: { id: uid }, headers: {}, ...req }, res, (err) => ok({ statut: 500, erreur: err }));
    });
}
const DEMANDE = { de: { source: 'depart', mangaId: 'd-1' }, vers: { source: 'arrivee', mangaId: 'a-1', titre: 'Œuvre' }, conserver: ['favori', 'chapitres_lus'] };

test('une demande incomplète est refusée avant tout appel', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await appeler(M.migrer, { body: { de: { source: 'depart' } } });
    assert.strictEqual(r.statut, 400);
});

test('une source d\'arrivée inconnue répond 404', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await appeler(M.migrer, { body: { ...DEMANDE, vers: { source: 'nulle-part', mangaId: 'x' } } });
    assert.strictEqual(r.statut, 404);
});

test('une source d\'arrivée muette : 502 lisible, rien n\'est migré', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    cibleMuette = true;
    const avant = console.warn; console.warn = () => {};
    let r;
    try { r = await appeler(M.migrer, { body: DEMANDE }); } finally { console.warn = avant; cibleMuette = false; }
    assert.strictEqual(r.statut, 502);
    assert.strictEqual(r.corps.code, 'CIBLE_INJOIGNABLE');
    assert.ok(!/curl|https?:/.test(r.corps.error), r.corps.error);
    const [[n]] = await pool.query("SELECT COUNT(*) AS n FROM favorites WHERE user_id = ? AND manga_id = 'a-1'", [uid]);
    assert.strictEqual(n.n, 0);
});

test('migrer puis annuler : l\'œuvre change de source, puis revient', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await appeler(M.migrer, { body: DEMANDE });
    assert.strictEqual(r.statut, 200, JSON.stringify(r.corps || r.erreur?.message));
    assert.strictEqual(r.corps.migre, true);
    assert.strictEqual(r.corps.chapitresReportes, 2);
    const [[apres]] = await pool.query("SELECT source FROM favorites WHERE user_id = ? AND manga_id = 'a-1'", [uid]);
    assert.strictEqual(apres.source, 'arrivee');

    const liste = await appeler(M.liste, {});
    const id = liste.corps.migrations[0].id;
    const a = await appeler(M.annuler, { params: { id: String(id) } });
    assert.strictEqual(a.statut, 200, JSON.stringify(a.corps || a.erreur?.message));
    const [[retour]] = await pool.query("SELECT source FROM favorites WHERE user_id = ? AND manga_id = 'd-1'", [uid]);
    assert.strictEqual(retour.source, 'depart');
    const [[lus]] = await pool.query("SELECT COUNT(*) AS n FROM read_chapters WHERE user_id = ? AND manga_id = 'd-1'", [uid]);
    assert.strictEqual(lus.n, 2, 'les chapitres lus reviennent avec l’œuvre');
});
