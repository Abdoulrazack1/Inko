// SAU-11 : chaque sauvegarde relue et restaurée à blanc, sans rien écrire.
// Base jetable ; dossiers temporaires. Obligatoire en CI.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_verif';
process.env.NODE_ENV = 'test';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-verif-'));
process.env.APPDATA = TMP;   // jamais le vrai profil (clés locales)
delete process.env.APP_VERSION;

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, disponible = false, uid;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_verif');
        await admin.query('CREATE DATABASE inko_test_verif CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_verif');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const [u] = await pool.query("INSERT INTO users (username, email, password_hash, role) VALUES ('Gardienne', 'gardienne@exemple.test', 'x', 'admin')");
        uid = u.insertId;
        await pool.query("INSERT INTO favorites (user_id, manga_id, source, title, status) VALUES (?, 'v1', 'mangadex', 'Une', 'reading'), (?, 'v2', 'mangadex', 'Deux', 'completed')", [uid, uid]);
        await pool.query("INSERT INTO read_chapters (user_id, manga_id, chapter_id) VALUES (?, 'v1', 'c1'), (?, 'v1', 'c2')", [uid, uid]);
        const [l] = await pool.query("INSERT INTO lists (user_id, name) VALUES (?, 'À lire')", [uid]);
        await pool.query("INSERT INTO list_items (list_id, manga_id, source, title, position) VALUES (?, 'v2', 'mangadex', 'Deux', 0)", [l.insertId]);
        await pool.query("INSERT INTO user_settings (user_id, data) VALUES (?, '{\"theme\":\"dark\"}')", [uid]);
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_verif'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(TMP, { recursive: true, force: true });
});

/** Recharge lib/backup.js avec une configuration donnée (elle est lue au chargement). */
function backupAvec(env) {
    for (const k of ['BACKUP_DIR', 'BACKUP_COPIE_DIR', 'BACKUP_PASSPHRASE', 'BACKUP_KEEP']) delete process.env[k];
    Object.assign(process.env, env);
    for (const m of ['../lib/backup', '../lib/dossiers']) delete require.cache[require.resolve(m)];
    return require('../lib/backup');
}
const dossier = (nom) => { const d = path.join(TMP, nom); fs.mkdirSync(d, { recursive: true }); return d; };
let n = 0;
const neuf = () => `cas${++n}`;

const compter = async () => {
    const o = {};
    for (const t of ['users', 'favorites', 'read_chapters', 'lists', 'list_items', 'user_settings', 'notifications']) o[t] = Number((await pool.query(`SELECT COUNT(*) AS n FROM \`${t}\``))[0][0].n);
    return o;
};

test('la sauvegarde du jour est relue et restaurée à blanc : tout revient, rien ne reste', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const B = backupAvec({ BACKUP_DIR: dossier(neuf()) });
    const avant = await compter();
    const r = await B.runBackup();
    assert.ok(r.verification, 'la vérification suit la sauvegarde');
    assert.strictEqual(r.verification.ok, true, JSON.stringify(r.verification.problemes));
    assert.strictEqual(r.verification.comptes, 1);
    assert.ok(r.verification.lignes >= 6);
    assert.deepStrictEqual(await compter(), avant, 'le ROLLBACK ne laisse rien, compte temporaire compris');
    const [l] = B.listerSauvegardes();
    assert.strictEqual(l.verification.ok, true);
    assert.ok(fs.existsSync(path.join(B.BACKUP_DIR, 'verifications.json')));
    // Un instantané « avant … » n'est pas vérifié : un geste l'attend.
    const a = await B.runBackup({ etiquette: 'essai' });
    assert.strictEqual(a.verification, undefined);
});

test('un fichier qui ne se restaure pas entièrement est signalé, et les administrateurs prévenus', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const B = backupAvec({ BACKUP_DIR: dossier(neuf()) });
    await B.runBackup();
    const [b] = B.listerSauvegardes();
    const chemin = path.join(B.BACKUP_DIR, b.file);
    const data = JSON.parse(fs.readFileSync(chemin, 'utf8'));
    // Une ligne que la base refuse (identifiant trop long) et un compte que l'export n'a pas pu lire.
    data.accounts[0].tables.favorites.push({ manga_id: 'x'.repeat(400), source: 'mangadex', title: 'Trop long' });
    data.accounts.push({ user: { id: 99, username: 'Absente' }, error: 'export impossible' });
    fs.writeFileSync(chemin, JSON.stringify(data));
    const avant = await compter();
    const r = await B.verifierEtNoter(b.file);
    assert.strictEqual(r.ok, false);
    const ecart = r.problemes.find((p) => p.ecarts);
    assert.deepStrictEqual(ecart.ecarts.map((e) => [e.table, e.attendu - e.relu]), [['favorites', 1]]);
    assert.ok(r.problemes.some((p) => p.compte === 'Absente' && /absent/.test(p.erreur)));
    const apres = await compter();
    assert.strictEqual(apres.notifications, avant.notifications + 1, 'une notification pour l’administratrice');
    assert.deepStrictEqual({ ...apres, notifications: 0 }, { ...avant, notifications: 0 });
    assert.strictEqual(B.listerSauvegardes().find((x) => x.file === b.file).verification.ok, false);
    await pool.query("DELETE FROM notifications WHERE type = 'sauvegarde'");
});

test('un fichier chiffré sans sa phrase ne se relit pas : c’est un échec, pas un succès silencieux', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const d = dossier(neuf());
    const B = backupAvec({ BACKUP_DIR: d, BACKUP_PASSPHRASE: 'phrase-de-la-veille-' + n });
    const r = await B.runBackup();
    assert.strictEqual(r.verification.ok, true, 'avec sa phrase, il se relit');
    const nom = path.basename(r.file);
    const B2 = backupAvec({ BACKUP_DIR: d });   // la phrase a été perdue
    const v = await B2.verifierEtNoter(nom);
    assert.strictEqual(v.ok, false);
    assert.match(v.problemes[0].erreur, /relecture impossible/);
    await pool.query("DELETE FROM notifications WHERE type = 'sauvegarde'");
});
