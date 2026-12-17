// ============================================================
// BIB-20 : archiver une série au lieu de la retirer, éprouvé en HTTP sur une
// base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_archives';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-archives-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false, A, B, idA, idB;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_archives');
        await admin.query('CREATE DATABASE inko_test_archives CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_archives');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const express = require('express');
        const app = express();
        app.use(express.json({ limit: '2mb' }));
        app.use('/api', require('../routes'));
        const { notFound, errorHandler } = require('../middleware/errorHandler');
        app.use('/api', notFound);
        app.use(errorHandler);
        await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
        BASE = `http://127.0.0.1:${serveur.address().port}/api`;
        const mdp = () => 'Phrase-' + require('crypto').randomBytes(12).toString('hex');
        const inscrire = async (u) => (await (await fetch(BASE + '/auth/register', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: u, email: u.toLowerCase() + '@exemple.test', password: mdp() }),
        })).json());
        const a = await inscrire('Abonnee'); A = a.token; idA = a.user.id;
        const b = await inscrire('Voisine'); B = b.token; idB = b.user.id;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_archives'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};

test('archiver puis rendre une série, sans rien perdre', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await app('POST', '/me/favorites', A, { mangaId: 'arc-1', source: 'mangadex', title: 'Série' });
    await app('PUT', '/me/library/arc-1', A, { status: 'reading' });
    const a = await app('PUT', '/me/favorites/arc-1/archive', A, { archive: true });
    assert.strictEqual(a.statut, 200);
    assert.ok(a.json.archivedAt);
    const f = (await app('GET', '/me/favorites', A)).json.find(x => x.mangaId === 'arc-1');
    assert.ok(f.archivedAt, 'archivée');
    assert.strictEqual(f.title, 'Série');
    // Archiver de nouveau garde la date d'origine.
    const a2 = await app('PUT', '/me/favorites/arc-1/archive', A, { archive: true });
    assert.strictEqual(new Date(a2.json.archivedAt).getTime(), new Date(a.json.archivedAt).getTime());

    const r = await app('PUT', '/me/favorites/arc-1/archive', A, { archive: false });
    assert.strictEqual(r.json.archivedAt, null);
    assert.strictEqual((await app('GET', '/me/favorites', A)).json.find(x => x.mangaId === 'arc-1').archivedAt, null);

    // Ni la série d'un autre, ni une demande mal formée.
    assert.strictEqual((await app('PUT', '/me/favorites/arc-1/archive', B, { archive: true })).statut, 404);
    assert.strictEqual((await app('PUT', '/me/favorites/arc-1/archive', A, { archive: 'oui' })).statut, 400);
    assert.strictEqual((await app('PUT', '/me/favorites/arc-1/archive', null, { archive: true })).statut, 401);
});

test('une série archivée sort de la vérification de la bibliothèque', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query("UPDATE favorites SET archived_at = NOW(), status = 'reading' WHERE user_id = ? AND manga_id = 'arc-1'", [idA]);
    const { scanUserUpdates } = require('../lib/updates');
    const r = await scanUserUpdates(idA, { scope: 'all', force: true });
    assert.strictEqual(r.scanned, 0, 'rien à vérifier');
});
