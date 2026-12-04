// DAT-08 / API-02 : un import ne perd plus de lignes en silence.
// Base jetable `inko_test_import` ; obligatoire en CI (REQUIRE_DB_TESTS=1).
'use strict';
process.env.DB_NAME = 'inko_test_import';
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, admin, User, C, disponible = false, uid;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_import');
        await admin.query('CREATE DATABASE inko_test_import CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_import');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        User = require('../controllers/user.controller');
        C = require('../lib/compte-donnees');
        const [r] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Imp', 'imp@exemple.test', 'x')");
        uid = r.insertId;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_import'); await admin.end(); } } catch (e) { /* rien */ }
});

function appeler(corps) {
    return new Promise((ok) => {
        const res = { statut: 200, status(c) { this.statut = c; return this; }, json(b) { ok({ statut: this.statut, corps: b }); } };
        User.importData({ user: { id: uid }, body: corps, headers: {} }, res, (err) => ok({ statut: err.status || 500, erreur: err }));
    });
}

test('ancien format : un paquet refusé annule TOUT l\'import, et le dit', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await appeler({
        favorites: [{ manga_id: 'imp-1', source: 'mangadex', title: 'Un' }, { manga_id: 'imp-2', source: 'mangadex', title: 'Deux' }],
        // avis de 70 000 caractères : refusé par la base (colonne bornée)
        ratings: [{ manga_id: 'imp-1', rating: 4, review: 'x'.repeat(70000) }],
    });
    assert.strictEqual(r.statut, 400, JSON.stringify(r.corps || r.erreur?.message));
    assert.strictEqual(r.erreur.code, 'IMPORT_REFUSE');
    assert.match(r.erreur.message, /rien n’a été modifié/);
    assert.match(r.erreur.message, /notes/);
    const [[n]] = await pool.query("SELECT COUNT(*) AS n FROM favorites WHERE user_id = ? AND manga_id LIKE 'imp-%'", [uid]);
    assert.strictEqual(n.n, 0, 'les favoris du même fichier ne sont pas restés');
});

test('ancien format valide : tout est importé', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await appeler({ favorites: [{ manga_id: 'imp-3', source: 'mangadex', title: 'Trois' }], ratings: [{ manga_id: 'imp-3', rating: 4 }] });
    assert.strictEqual(r.statut, 200);
    assert.strictEqual(r.corps.imported.favorites, 1);
    assert.strictEqual(r.corps.imported.ratings, 1);
});

test('import complet : une ligne abîmée est écartée ET nommée, le reste passe', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await appeler({
        inkoVersion: 4,
        tables: {
            favorites: [
                { manga_id: 'imp-4', source: 'mangadex', title: 'Quatre' },
                { manga_id: 'imp-5', source: 'mangadex', title: 'T'.repeat(5000) },
            ],
        },
    });
    assert.strictEqual(r.statut, 200, JSON.stringify(r.erreur?.message || r.corps));
    assert.strictEqual(r.corps.imported.favorites, 1);
    assert.strictEqual(r.corps.imported.favorites_ignorees, 1);
    assert.deepStrictEqual(r.corps.imported.ignores, [{ table: 'favorites', index: 1, raison: 'valeur trop longue' }]);
});

test('les raisons restent lisibles', () => {
    assert.strictEqual(require('../lib/compte-donnees').raisonLisible({ code: 'ER_BAD_NULL_ERROR' }), 'champ obligatoire vide');
    assert.strictEqual(require('../lib/compte-donnees').raisonLisible({ code: 'QUELQUE_CHOSE' }), 'ligne refusée par la base');
});
