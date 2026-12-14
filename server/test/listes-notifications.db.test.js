// PAGE-06, PAGE-08, PAGE-10 : copier et fusionner des listes, effacer ses notifications.
// Base jetable `inko_test_listes` ; sautés si la base est injoignable, obligatoires en CI.
'use strict';
process.env.DB_NAME = 'inko_test_listes';
process.env.NODE_ENV = 'test';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

let pool, Listes, Profil, Notif, dispo = false, moi, elle;
const listes = {};

function appeler(fn, { uid, body = {}, params = {}, query = {} } = {}) {
    return new Promise((ok, ko) => {
        const res = { code: 200, status(c) { this.code = c; return this; }, json(d) { ok({ code: this.code, d }); } };
        fn({ user: { id: uid }, body, params, query }, res, ko);
    });
}

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        const admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_listes');
        await admin.query('CREATE DATABASE inko_test_listes CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_listes');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        await admin.end();
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        Listes = require('../controllers/compte/listes');
        Profil = require('../controllers/profile.controller');
        Notif = require('../controllers/notif.controller');
        const compte = async (n) => (await pool.query("INSERT INTO users (username, email, password_hash) VALUES (?, ?, 'x')", [n, n + '@exemple.test']))[0].insertId;
        moi = await compte('Moi'); elle = await compte('Elle');
        const liste = async (uid, nom, publique, titres, regles) => {
            const [r] = await pool.query('INSERT INTO lists (user_id, name, is_public, rules) VALUES (?, ?, ?, ?)', [uid, nom, publique, regles ? JSON.stringify(regles) : null]);
            for (const [i, t] of titres.entries()) await pool.query("INSERT INTO list_items (list_id, manga_id, source, title, position) VALUES (?, ?, 's', ?, ?)", [r.insertId, t, 'T' + t, i]);
            listes[nom] = r.insertId;
        };
        await liste(moi, 'A', 0, ['3', '1']);
        await liste(moi, 'B', 0, ['1', '2']);
        await liste(elle, 'Publique', 1, ['9']);
        await liste(elle, 'Secrète', 0, ['8']);
        await liste(elle, 'Futée', 1, [], { status: ['reading'] });
        await pool.query("INSERT INTO favorites (user_id, manga_id, source, title, status) VALUES (?, 'f1', 's', 'En cours', 'reading'), (?, 'f2', 's', 'Finie', 'completed')", [elle, elle]);
        dispo = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.log('  (base injoignable — tests sautés :', e.code || e.message, ')');
    }
});
after(async () => {
    if (!pool) return;
    try { await pool.query('DROP DATABASE IF EXISTS inko_test_listes'); } catch (e) { /* déjà fermée */ }
    await pool.end().catch(() => {});
});
const avecBase = (nom, fn) => test(nom, async (t) => { if (!dispo) return t.skip('base injoignable'); await fn(); });
const contenu = async (id) => (await pool.query('SELECT manga_id FROM list_items WHERE list_id = ? ORDER BY position', [id]))[0].map((r) => r.manga_id);

avecBase('fusionner : sans doublon, dans l’ordre, en liste privée, sans toucher aux originales', async () => {
    const { code, d } = await appeler(Listes.copierListes, { uid: moi, body: { depuis: [listes.A, listes.B], name: ' A + B ' } });
    assert.equal(code, 200);
    assert.deepEqual(await contenu(d.id), ['3', '1', '2']);
    const [[l]] = await pool.query('SELECT name, is_public, user_id FROM lists WHERE id = ?', [d.id]);
    assert.deepEqual({ ...l }, { name: 'A + B', is_public: 0, user_id: moi });
    assert.deepEqual(await contenu(listes.A), ['3', '1']);
});

avecBase('la liste d’un autre : publique oui, privée ou profil privé non', async () => {
    const copier = (depuis) => appeler(Listes.copierListes, { uid: moi, body: { depuis, name: 'x' } });
    assert.deepEqual(await contenu((await copier([listes.Publique])).d.id), ['9']);
    assert.equal((await copier([listes['Secrète']])).code, 404);
    assert.equal((await copier([listes.A, listes['Secrète']])).code, 404, 'une seule liste interdite suffit à refuser');
    await pool.query("INSERT INTO user_settings (user_id, data) VALUES (?, '{\"privacy\": {\"privateProfile\": true}}')", [elle]);
    assert.equal((await copier([listes.Publique])).code, 404);
    await pool.query('DELETE FROM user_settings WHERE user_id = ?', [elle]);
});

avecBase('une liste intelligente partagée montre son contenu, et se copie telle qu’elle est', async () => {
    const { d } = await appeler(Profil.publicList, { params: { id: String(listes['Futée']) } });
    assert.deepEqual(d.items.map((i) => i.id), ['f1']);
    assert.equal('rules' in d || 'user_id' in d, false, 'ni les règles ni le compte ne sortent');
    const c = await appeler(Listes.copierListes, { uid: moi, body: { depuis: [listes['Futée']], name: 'Copie' } });
    assert.deepEqual(await contenu(c.d.id), ['f1']);
});

avecBase('saisies absurdes : refusées, rien n’est créé', async () => {
    const [[avant]] = await pool.query('SELECT COUNT(*) n FROM lists');
    for (const body of [{}, { depuis: [], name: 'x' }, { depuis: ['1 OR 1=1'], name: 'x' }, { depuis: [listes.A], name: ' ' }, { depuis: [{ a: 1 }], name: 'x' }, { depuis: Array.from({ length: 51 }, (_, i) => i + 1), name: 'x' }])
        assert.equal((await appeler(Listes.copierListes, { uid: moi, body })).code, 400, JSON.stringify(body).slice(0, 60));
    const [[apres]] = await pool.query('SELECT COUNT(*) n FROM lists');
    assert.equal(apres.n, avant.n);
});

avecBase('effacer les notifications lues : les non lues et celles des autres restent', async () => {
    await pool.query("INSERT INTO notifications (user_id, type, title, is_read) VALUES (?, 'system', 'lue', 1), (?, 'system', 'neuve', 0), (?, 'system', 'à elle', 1)", [moi, moi, elle]);
    assert.equal((await appeler(Notif.effacer, { uid: moi })).code, 400, 'sans portée, rien n’est effacé');
    assert.equal((await appeler(Notif.effacer, { uid: moi, query: { portee: 'lues' } })).d.count, 1);
    const [r] = await pool.query('SELECT title FROM notifications ORDER BY id');
    assert.deepEqual(r.map((x) => x.title), ['neuve', 'à elle']);
});
