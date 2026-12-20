// ============================================================
// CPT-14 : photo de profil importée, éprouvée en HTTP sur une base jetable :
// envoi, lecture par les autres selon la confidentialité, retrait.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_photo_profil';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-photo-profil-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_photo_profil');
        await admin.query('CREATE DATABASE inko_test_photo_profil CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_photo_profil');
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
        const a = await inscrire('Lectrice'); A = a.token; idA = a.user.id;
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_photo_profil'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};


const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const brut = async (chemin, j) => fetch(BASE + chemin, { headers: j ? { Authorization: 'Bearer ' + j } : {} });

test('envoyer, voir partout, cacher si le profil est privé, retirer', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await app('PUT', '/me/photo', A, { image: 'data:image/png;base64,' + PNG });
    assert.strictEqual(r.statut, 200);
    const chemin = r.json.user.photo;
    assert.match(chemin, new RegExp(`^/users/${idA}/photo\\?v=[0-9a-f]{12}$`));
    assert.strictEqual((await app('GET', '/auth/me', A)).json.user.photo, chemin);

    // Profil privé (réglage d'un compte neuf) : seul le propriétaire la voit.
    const moi = await brut(chemin, A);
    assert.strictEqual(moi.status, 200);
    assert.strictEqual(moi.headers.get('content-type'), 'image/png');
    assert.match(moi.headers.get('cache-control'), /private/);
    assert.deepStrictEqual(Buffer.from(await moi.arrayBuffer()), Buffer.from(PNG, 'base64'));
    assert.strictEqual((await brut(chemin, B)).status, 404);
    assert.strictEqual((await brut(chemin)).status, 404);
    assert.strictEqual((await app('GET', '/users/profile/Lectrice', B)).json.photo, null);

    // Profil public : tout le monde, en cache long.
    await app('PUT', '/me/settings', A, { privacy: { privateProfile: false } });
    const autre = await brut(chemin);
    assert.strictEqual(autre.status, 200);
    assert.match(autre.headers.get('cache-control'), /immutable/);
    assert.strictEqual((await app('GET', '/users/profile/Lectrice', B)).json.photo, chemin);

    // Refusés : du texte déguisé, un SVG, un champ manquant.
    assert.strictEqual((await app('PUT', '/me/photo', A, { image: 'data:image/png;base64,' + Buffer.from('<html>').toString('base64') })).statut, 400);
    assert.strictEqual((await app('PUT', '/me/photo', A, { image: 'data:image/svg+xml;base64,PHN2Zz4=' })).statut, 400);
    assert.strictEqual((await app('PUT', '/me/photo', A, {})).statut, 400);
    assert.strictEqual((await brut('/users/abc/photo')).status, 404);
    assert.strictEqual((await brut(`/users/${idB}/photo`)).status, 404);

    const d = await app('DELETE', '/me/photo', A);
    assert.strictEqual(d.statut, 200);
    assert.strictEqual(d.json.user.photo, null);
    assert.strictEqual((await brut(chemin)).status, 404);
    assert.strictEqual((await app('GET', '/auth/me', A)).json.user.photo, null);
});
