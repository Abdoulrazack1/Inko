// ============================================================
// SAU-08 : revenir à la bibliothèque d'un jour précis, sur une base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_retour';
process.env.NODE_ENV = 'test';
process.env.BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-retour-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, User, bk, disponible = false;
const moi = { id: 1, username: 'lea', email: 'lea@exemple.test' };
const appel = async (f, nom, corps = {}) => {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    await User[f]({ user: moi, params: { file: nom }, body: corps }, res, (e) => { if (e) throw e; });
    return res;
};

before(async () => {
    try {
        admin = await require('mysql2/promise').createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_retour; CREATE DATABASE inko_test_retour CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_retour');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        for (const [id, n] of [[1, 'lea'], [2, 'tom']]) await pool.query('INSERT INTO users (id, username, email, password_hash) VALUES (?, ?, ?, ?)', [id, n, n + '@exemple.test', 'x']);
        User = require('../controllers/user.controller');
        bk = require('../lib/backup');
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS) throw e;
    }
});
after(async () => {
    try { await pool?.end(); await admin?.query('DROP DATABASE IF EXISTS inko_test_retour'); await admin?.end(); } catch (e) { /* déjà fermé */ }
    fs.rmSync(process.env.BACKUP_DIR, { recursive: true, force: true });
});

test('la bibliothèque redevient celle du jour choisi, et on peut en revenir', async (t) => {
    if (!disponible) return t.skip('base de données injoignable');
    await pool.query("INSERT INTO favorites (user_id, manga_id, title, status, category) VALUES (1, 'a', 'Alpha', 'reading', 'Shonen'), (1, 'b', 'Bêta', 'planned', NULL), (2, 'a', 'Alpha', 'reading', NULL)");
    await pool.query("INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES (1, 'a', 'a1', 1)");
    await pool.query("INSERT INTO ratings (user_id, manga_id, rating) VALUES (1, 'a', 9)");
    const jour = path.basename((await bk.runBackup()).file);

    // Depuis : une série retirée, une ajoutée, un statut changé, un chapitre lu en trop, une note changée.
    await pool.query("DELETE FROM favorites WHERE user_id = 1 AND manga_id = 'b'");
    await pool.query("INSERT INTO favorites (user_id, manga_id, title) VALUES (1, 'c', 'Gamma'), (2, 'c', 'Gamma')");
    await pool.query("UPDATE favorites SET status = 'dropped', category = 'Vrac' WHERE user_id = 1 AND manga_id = 'a'");
    await pool.query("INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES (1, 'a', 'a2', 2)");
    await pool.query("UPDATE ratings SET rating = 2 WHERE user_id = 1");
    await pool.query("INSERT INTO lists (user_id, name) VALUES (1, 'Ma liste')");

    const p = await appel('previewBackup', jour);
    assert.deepEqual(p.body.depart, { favorites: 1, modifiees: 1, apercu: ['Gamma'] });
    assert.deepEqual(p.body.retour.apercu, ['Bêta']);

    const r = await appel('revenirBackup', jour);
    assert.equal(r.body.ok, true);
    const etat = async () => ({
        series: (await pool.query('SELECT manga_id, status, category FROM favorites WHERE user_id = 1 ORDER BY manga_id'))[0].map((l) => [l.manga_id, l.status, l.category]),
        lus: (await pool.query('SELECT chapter_id FROM read_chapters WHERE user_id = 1 ORDER BY chapter_id'))[0].map((l) => l.chapter_id),
        note: Number((await pool.query('SELECT rating FROM ratings WHERE user_id = 1'))[0][0].rating),
    });
    assert.deepEqual(await etat(), { series: [['a', 'reading', 'Shonen'], ['b', 'planned', null]], lus: ['a1'], note: 9 });
    // Le reste du compte et l'autre compte n'ont pas bougé.
    assert.equal((await pool.query('SELECT COUNT(*) AS n FROM lists WHERE user_id = 1'))[0][0].n, 1);
    assert.equal((await pool.query('SELECT COUNT(*) AS n FROM favorites WHERE user_id = 2'))[0][0].n, 2);

    // L'état d'avant a été gardé : on y retourne de la même façon.
    assert.match(r.body.sauvegarde, /^inko-avant-retour-/);
    await appel('revenirBackup', r.body.sauvegarde);
    assert.deepEqual(await etat(), { series: [['a', 'dropped', 'Vrac'], ['c', null, null]], lus: ['a1', 'a2'], note: 2 });
});

test('une sauvegarde trop ancienne est refusée, une ligne abîmée n’efface rien', async (t) => {
    if (!disponible) return t.skip('base de données injoignable');
    const ecrire = (nom, compte) => fs.writeFileSync(path.join(bk.BACKUP_DIR, nom), JSON.stringify({ inkoBackup: 1, createdAt: '2026-01-01T00:00:00Z', accounts: [{ user: moi, ...compte }] }));
    ecrire('inko-backup-2026-01-01.json', { favorites: [{ manga_id: 'z' }] });
    assert.equal((await appel('previewBackup', 'inko-backup-2026-01-01.json')).body.depart, null);
    assert.equal((await appel('revenirBackup', 'inko-backup-2026-01-01.json')).statusCode, 409);

    const avant = (await pool.query('SELECT manga_id FROM favorites WHERE user_id = 1 ORDER BY manga_id'))[0];
    ecrire('inko-backup-2026-01-02.json', { tables: { favorites: [{ manga_id: 'z', title: 'T'.repeat(5000) }], progress: [], read_chapters: [], ratings: [] } });
    const r = await appel('revenirBackup', 'inko-backup-2026-01-02.json');
    assert.equal(r.statusCode, 400);
    assert.match(r.body.error, /rien n’a été modifié/);
    assert.deepEqual((await pool.query('SELECT manga_id FROM favorites WHERE user_id = 1 ORDER BY manga_id'))[0], avant);
});
