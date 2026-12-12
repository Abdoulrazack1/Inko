// UPD-07 : le scan des nouveaux chapitres s'arrête sur demande, et examine
// d'abord les séries en cours. Base jetable ; obligatoire en CI.
'use strict';
process.env.DB_NAME = 'inko_test_scan';
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, admin, U, loader, vrai, disponible = false, uid;
const vus = [];
let ralentir = 0;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_scan');
        await admin.query('CREATE DATABASE inko_test_scan CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_scan');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        loader = require('../extensions/loader');
        vrai = loader.get;
        loader.get = (id) => (id === 'faussescan' ? {
            id: 'faussescan', name: 'Fausse',
            async getChapters(mangaId) {
                vus.push(mangaId);
                if (ralentir) await new Promise(r => setTimeout(r, ralentir));
                return { results: [{ id: mangaId + '-c1', chapter: 1, title: 'Un' }] };
            },
        } : vrai(id));
        U = require('../lib/updates');
        const [r] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Scan', 'scan@exemple.test', 'x')");
        uid = r.insertId;
        const lignes = [];
        for (let i = 0; i < 12; i++) lignes.push([uid, 's' + i, 'faussescan', 'Série ' + i, i % 3 === 0 ? 'reading' : 'planned']);
        await pool.query('INSERT INTO favorites (user_id, manga_id, source, title, status) VALUES ?', [lignes]);
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    if (loader && vrai) loader.get = vrai;
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_scan'); await admin.end(); } } catch (e) { /* rien */ }
});

test('les séries en cours sont examinées d\'abord', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    vus.length = 0;
    await U.scanUserUpdates(uid, { scope: 'all', force: true });
    const enCours = ['s0', 's3', 's6', 's9'];
    // 4 en parallèle par source : le premier lot pris est celui des séries en cours
    assert.deepStrictEqual(vus.slice(0, 4).sort(), enCours.sort(), vus.join(','));
});

test('« Arrêter » laisse les séries pas encore commencées, sans ouvrir le délai de 15 min', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    vus.length = 0;
    ralentir = 150;
    // Un second compte, aux séries jamais vues : rien en cache.
    const [r2] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Scan2', 'scan2@exemple.test', 'x')");
    const uid2 = r2.insertId;
    const lignes = [];
    for (let i = 0; i < 12; i++) lignes.push([uid2, 'b' + i, 'faussescan', 'Autre ' + i, 'reading']);
    await pool.query('INSERT INTO favorites (user_id, manga_id, source, title, status) VALUES ?', [lignes]);
    const debut = U.lancerScan(uid2, { scope: 'all', force: true });
    assert.strictEqual(debut.etat, 'en_cours');
    await new Promise(r => setTimeout(r, 60));
    const arret = U.annulerScan(uid2);
    assert.strictEqual(arret.annule, true);
    let job;
    for (let i = 0; i < 50; i++) { job = U.etatScan(uid2); if (job.etat === 'fini') break; await new Promise(r => setTimeout(r, 100)); }
    ralentir = 0;
    assert.strictEqual(job.etat, 'fini');
    assert.ok(job.annulees > 0, 'des séries ont été laissées');
    assert.ok(vus.length < 12, `seulement ${vus.length} séries examinées`);
    assert.strictEqual(U.fullScanCooldown(uid2), 0, 'un scan arrêté n’ouvre pas le délai de 15 min');
});

test('arrêter sans scan en cours ne fait rien', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = U.annulerScan(999999);
    assert.deepStrictEqual(r, { etat: 'aucun' });
});

test('les trois formes de liste du contrat sont lues (ARC-05)', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const chap = [{ id: 'c7', chapter: 7, title: null }];
    const avant = loader.get;
    const [r] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Formes', 'formes@exemple.test', 'x')");
    try {
        for (const [nom, forme] of Object.entries({ results: { results: chap }, chapters: { chapters: chap }, tableau: chap })) {
            loader.get = () => ({ id: 'forme-' + nom, name: nom, async getChapters() { return forme; } });
            await pool.query('INSERT INTO favorites (user_id, manga_id, source, title, status) VALUES (?, ?, ?, ?, ?)', [r.insertId, 'f-' + nom, 'forme-' + nom, nom, 'reading']);
            const { updates } = await U.scanUserUpdates(r.insertId, { mangaId: 'f-' + nom, force: true });
            assert.strictEqual(updates[0]?.latest?.chapter, 7, `forme « ${nom} » : ses chapitres ne sont pas vus`);
        }
    } finally { loader.get = avant; }
});
