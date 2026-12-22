// Une installation de bureau restée bloquée avant l'étape 12 (DROP CHECK,
// inconnu de MariaDB) se débloque, et ses notes gardent leur sens.
process.env.DB_NAME = 'inko_test_notes12';
process.env.NODE_ENV = 'test';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, uid, disponible = false;

before(async () => {
    try {
        const admin = await require('mysql2/promise').createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_notes12; CREATE DATABASE inko_test_notes12 CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_notes12');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        await admin.end();
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const [r] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('nuit', 'n@exemple.test', 'x')");
        uid = r.insertId;
        disponible = true;
    } catch (e) { if (process.env.REQUIRE_DB_TESTS) throw e; }
});
after(async () => {
    if (!disponible) return;
    await pool.query('DROP DATABASE IF EXISTS inko_test_notes12');
    await pool.end();
});

test('étape 12 rejouée : les notes sur 5 sont doublées, celles déjà sur 10 gardées', async (t) => {
    if (!disponible) return t.skip('pas de base');
    // L'état d'une installation bloquée : contrainte 1-5, étape 12 absente.
    await pool.query('ALTER TABLE ratings DROP CONSTRAINT chk_rating_range');
    await pool.query('ALTER TABLE ratings ADD CONSTRAINT chk_rating_range CHECK (rating BETWEEN 1 AND 5)');
    await pool.query('DELETE FROM schema_migrations WHERE version = 12');
    await pool.query("UPDATE schema_migrations SET applied_at = '2026-08-20 12:00:00' WHERE version = 11");
    await pool.query(`INSERT INTO ratings (user_id, manga_id, rating, updated_at) VALUES
        (?, 'avant', 4, '2026-08-01 12:00:00'), (?, 'apres', 5, '2026-09-01 12:00:00')`, [uid, uid]);

    await require('../db/migrate').ensureSchema();

    const [notes] = await pool.query('SELECT manga_id, rating FROM ratings ORDER BY rating');
    assert.deepStrictEqual(notes.map((n) => [n.manga_id, n.rating]), [['apres', 5], ['avant', 8]]);
    const [[v]] = await pool.query('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 12');
    assert.equal(v.n, 1, 'étape enregistrée');
    await pool.query("UPDATE ratings SET rating = 10 WHERE manga_id = 'avant'");   // accepté : bornée à 10
});

test('un réglage s’enregistre, et un second ne l’efface pas', async (t) => {
    if (!disponible) return t.skip('pas de base');
    const { setSettings } = require('../controllers/compte/reglages');
    const envoyer = (body) => new Promise((ok, ko) => setSettings({ user: { id: uid }, body }, { status() { return this; }, json: ok }, ko));
    await envoyer({ lecteur: { mode: 'rtl', texte: 'L\'été "à" \\ Paris' } });
    assert.deepStrictEqual(await envoyer({ lecteur: { zoom: 2 } }), { lecteur: { mode: 'rtl', texte: 'L\'été "à" \\ Paris', zoom: 2 } });
});
