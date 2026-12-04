// OPS-03 / SEC-08 : une copie de chaque sauvegarde hors de la machine,
// toujours chiffrée. Base jetable ; dossiers temporaires. Obligatoire en CI.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_copie';
process.env.NODE_ENV = 'test';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-copie-'));
process.env.APPDATA = TMP;   // jamais le vrai profil (clés locales)
delete process.env.APP_VERSION;

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, disponible = false;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_copie');
        await admin.query('CREATE DATABASE inko_test_copie CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_copie');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Copie', 'copie@exemple.test', 'x')");
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_copie'); await admin.end(); } } catch (e) { /* rien */ }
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

test('sans BACKUP_COPIE_DIR : rien ne change', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const B = backupAvec({ BACKUP_DIR: dossier(neuf()) });
    const r = await B.runBackup();
    assert.strictEqual(r.copie, undefined);
    assert.strictEqual(B.derniereCopie(), null);
});

test('avec la phrase : la copie est chiffrée, relisible, et identique à l’original', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const local = dossier(neuf()), copie = dossier(neuf());
    const phrase = 'une-phrase-de-test-assez-longue';
    const B = backupAvec({ BACKUP_DIR: local, BACKUP_COPIE_DIR: copie, BACKUP_PASSPHRASE: phrase });
    const r = await B.runBackup();
    assert.strictEqual(r.copie.ok, true, JSON.stringify(r.copie));
    const fichiers = fs.readdirSync(copie);
    assert.deepStrictEqual(fichiers, [r.copie.fichier]);
    assert.match(fichiers[0], /^inko-backup-\d{4}-\d{2}-\d{2}\.json\.enc$/);
    const octets = fs.readFileSync(path.join(copie, fichiers[0]));
    assert.ok(B.isEncrypted(octets), 'jamais en clair hors de la machine');
    assert.ok(!octets.includes(Buffer.from('copie@exemple.test')), 'aucune adresse lisible dans la copie');
    const relu = JSON.parse(B.decrypt(octets, phrase));
    assert.strictEqual(relu.accounts[0].user.email, 'copie@exemple.test');
    assert.ok(octets.equals(fs.readFileSync(r.file)), 'l’original déjà chiffré est copié tel quel');
});

test('sur un serveur sans phrase : la copie est refusée, en le disant, et rien n’est écrit', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const copie = dossier(neuf());
    const B = backupAvec({ BACKUP_DIR: dossier(neuf()), BACKUP_COPIE_DIR: copie });
    const avant = console.error; console.error = () => {};
    let r;
    try { r = await B.runBackup(); } finally { console.error = avant; }
    assert.strictEqual(r.copie.ok, false);
    assert.match(r.copie.erreur, /BACKUP_PASSPHRASE requise/);
    assert.deepStrictEqual(fs.readdirSync(copie), []);
    assert.ok(fs.existsSync(r.file), 'la sauvegarde locale, elle, est faite');
});

test('un dossier de copie inutilisable ne fait pas échouer la sauvegarde locale', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const bloque = path.join(TMP, 'pas-un-dossier');
    fs.writeFileSync(bloque, 'fichier à la place du dossier');
    const B = backupAvec({ BACKUP_DIR: dossier(neuf()), BACKUP_COPIE_DIR: bloque, BACKUP_PASSPHRASE: 'une-phrase-de-test-assez-longue' });
    const avant = console.error; console.error = () => {};
    let r;
    try { r = await B.runBackup(); } finally { console.error = avant; }
    assert.ok(fs.existsSync(r.file));
    assert.strictEqual(r.copie.ok, false);
    assert.ok(r.copie.erreur, 'la raison est retenue pour la page d’état');
});

test('la copie suit la même rotation que le dossier local', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const copie = dossier(neuf());
    for (const j of ['2026-01-01', '2026-01-02', '2026-01-03']) fs.writeFileSync(path.join(copie, `inko-backup-${j}.json.enc`), 'ancien');
    const B = backupAvec({ BACKUP_DIR: dossier(neuf()), BACKUP_COPIE_DIR: copie, BACKUP_PASSPHRASE: 'une-phrase-de-test-assez-longue', BACKUP_KEEP: '2' });
    const r = await B.runBackup();
    assert.deepStrictEqual(fs.readdirSync(copie).sort(), ['inko-backup-2026-01-03.json.enc', r.copie.fichier].sort());
    assert.ok(!fs.readdirSync(copie).some(f => f.endsWith('.part')), 'aucun fichier partiel laissé');
});
