// DAT-11 : les migrations sont rangées dans l'ordre, les non réversibles sont
// marquées, et une sauvegarde est faite avant de les appliquer à une base qui
// a des comptes. Base jetable, obligatoire en CI.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_migrordre';
process.env.NODE_ENV = 'test';
process.env.BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-sauv-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, migrate, disponible = false;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_migrordre');
        await admin.query('CREATE DATABASE inko_test_migrordre CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_migrordre');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        migrate = require('../db/migrate');
        await migrate.ensureSchema();
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_migrordre'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.BACKUP_DIR, { recursive: true, force: true });
});

const sauvegardes = () => fs.readdirSync(process.env.BACKUP_DIR).filter(f => /^inko-avant-migration-/.test(f));

test('le fichier range les migrations dans l’ordre de leur numéro', () => {
    const { MIGRATIONS } = require('../db/migrate');
    const versions = MIGRATIONS.map(m => m.version);
    assert.deepStrictEqual(versions, [...versions].sort((a, b) => a - b), versions.join(' '));
    assert.strictEqual(new Set(versions).size, versions.length, 'aucun numéro en double');
});

test('toute migration qui supprime une colonne ou une table est marquée non réversible', () => {
    const { MIGRATIONS } = require('../db/migrate');
    // 29 supprime spotify_accounts SEULEMENT si elle est vide : rien à perdre.
    const conditionnelles = new Set([29]);
    for (const m of MIGRATIONS) {
        const corps = m.apply.toString();
        if (/DROP (COLUMN|TABLE)/.test(corps) && !conditionnelles.has(m.version)) {
            assert.ok(m.destructive, `la migration ${m.version} supprime des données sans être marquée destructive`);
        }
    }
});

test('base sans compte : pas de sauvegarde, rien à perdre', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await migrate._sauvegarderAvantDestruction([{ version: 99, destructive: 'essai' }]);
    assert.strictEqual(r, null);
    assert.strictEqual(sauvegardes().length, 0);
});

test('une migration non réversible en attente est précédée d’une sauvegarde', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Sauv', 'sauv@exemple.test', 'x')");
    // La 5 « redevient » en attente : elle est rejouable, et marquée destructive.
    await pool.query('DELETE FROM schema_migrations WHERE version = 5');
    await migrate.ensureSchema();
    const f = sauvegardes();
    assert.strictEqual(f.length, 1, 'une sauvegarde « avant-migration » est écrite');
    const contenu = JSON.parse(fs.readFileSync(path.join(process.env.BACKUP_DIR, f[0]), 'utf8'));
    assert.strictEqual(contenu.inkoBackup, 1);
    assert.ok(contenu.accounts.some(a => a.user && a.user.username === 'Sauv'), 'le compte est dans la sauvegarde');
    const [[v]] = await pool.query('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 5');
    assert.strictEqual(v.n, 1, 'puis la migration est appliquée');
});

test('rien en attente : pas de sauvegarde à chaque démarrage', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const avant = sauvegardes().length;
    await migrate.ensureSchema();
    assert.strictEqual(sauvegardes().length, avant);
});

test('sauvegarde impossible : la migration non réversible n’est pas appliquée', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const backup = require('../lib/backup');
    const vrai = backup.runBackup;
    backup.runBackup = async () => { throw new Error('disque plein'); };
    try {
        await assert.rejects(migrate._sauvegarderAvantDestruction([{ version: 99, destructive: 'essai' }]),
            /disque plein[\s\S]*Rien n’a été appliqué[\s\S]*MIGRATE_SANS_SAUVEGARDE=1/);
        process.env.MIGRATE_SANS_SAUVEGARDE = '1';
        assert.strictEqual(await migrate._sauvegarderAvantDestruction([{ version: 99, destructive: 'essai' }]), null,
            'passer outre reste possible, explicitement');
    } finally { backup.runBackup = vrai; delete process.env.MIGRATE_SANS_SAUVEGARDE; }
});
