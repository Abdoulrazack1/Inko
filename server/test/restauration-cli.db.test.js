// TST-02 : scripts/restore-backup.js est l'outil de SECOURS — et aucun test ne
// le lançait. Ici, de bout en bout, comme on s'en servirait : une sauvegarde
// faite par lib/backup.js, un compte qui perd ses favoris, la simulation qui
// n'écrit rien, puis la restauration. Base jetable, obligatoire en CI.
//
// Le script charge server/.env, qui désigne la VRAIE base : dotenv ne remplace
// pas une variable déjà posée, donc DB_NAME est passée explicitement au
// processus, et le test vérifie qu'elle l'a bien été.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_restaure';
process.env.NODE_ENV = 'test';
process.env.BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-restaure-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { execFile } = require('child_process');

let pool, admin, uid, fichier, disponible = false;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_restaure');
        await admin.query('CREATE DATABASE inko_test_restaure CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_restaure');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const [u] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Secours', 'secours@exemple.test', 'x')");
        uid = u.insertId;
        await pool.query("INSERT INTO favorites (user_id, manga_id, source, title) VALUES (?, 'r-1', 'mangadex', 'Un'), (?, 'r-2', 'mangadex', 'Deux')", [uid, uid]);
        await pool.query("INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES (?, 'r-1', 'c1', 1), (?, 'r-1', 'c2', 2)", [uid, uid]);
        fichier = (await require('../lib/backup').runBackup()).file;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_restaure'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.BACKUP_DIR, { recursive: true, force: true });
});

function lancer(...args) {
    return new Promise((ok) => {
        execFile(process.execPath, [path.join(__dirname, '..', 'scripts', 'restore-backup.js'), ...args], {
            cwd: path.join(__dirname, '..'),
            env: { ...process.env, DB_NAME: 'inko_test_restaure', BACKUP_DIR: process.env.BACKUP_DIR },
            timeout: 60000, windowsHide: true,
        }, (err, stdout, stderr) => ok({ code: err ? (err.code ?? 1) : 0, sortie: String(stdout) + String(stderr) }));
    });
}
const favoris = async () => (await pool.query('SELECT manga_id FROM favorites WHERE user_id = ? ORDER BY manga_id', [uid]))[0].map(r => r.manga_id);

test('--list montre la sauvegarde et le nombre de comptes', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await lancer('--list');
    assert.strictEqual(r.code, 0, r.sortie);
    assert.ok(r.sortie.includes(path.basename(fichier)), r.sortie);
    assert.match(r.sortie, /1 compte\(s\)/);
});

test('sans --user ni --all : il liste les comptes et n’écrit rien', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await lancer(fichier);
    assert.strictEqual(r.code, 0, r.sortie);
    assert.match(r.sortie, new RegExp(`id=${uid}\\s+Secours`));
});

test('la simulation n’écrit rien, la restauration rend les favoris perdus', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query('DELETE FROM favorites WHERE user_id = ?', [uid]);
    await pool.query('DELETE FROM read_chapters WHERE user_id = ?', [uid]);

    const simu = await lancer(fichier, '--user', String(uid), '--dry-run');
    assert.strictEqual(simu.code, 0, simu.sortie);
    assert.match(simu.sortie, /simulation : 2 favoris/);
    assert.match(simu.sortie, /rien n'a été écrit/);
    assert.deepStrictEqual(await favoris(), [], 'la simulation n’a rien écrit');

    const r = await lancer(fichier, '--user', String(uid));
    assert.strictEqual(r.code, 0, r.sortie);
    assert.match(r.sortie, /Restauration terminée/);
    assert.deepStrictEqual(await favoris(), ['r-1', 'r-2']);
    const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM read_chapters WHERE user_id = ?', [uid]);
    assert.strictEqual(n.n, 2, 'les chapitres lus reviennent aussi');
});

test('un fichier introuvable échoue avec un message, sans rien toucher', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await lancer(path.join(process.env.BACKUP_DIR, 'nexiste-pas.json'), '--all');
    assert.notStrictEqual(r.code, 0);
    assert.match(r.sortie, /Fichier introuvable/);
});
