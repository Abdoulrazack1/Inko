// ============================================================
// INT-02 : la synchronisation KOReader (protocole kosync), éprouvée en HTTP
// sur une base jetable — comme KOReader la verrait.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_koreader';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-koreader-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false, A, B, idA;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_koreader');
        await admin.query('CREATE DATABASE inko_test_koreader CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_koreader');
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
        const a = await inscrire('Liseur'); A = a.token; idA = a.user.id;
        B = (await inscrire('Voisine')).token;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_koreader'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const ZIP = (n) => Buffer.concat([Buffer.from([0x50, 0x4B, 0x03, 0x04]), Buffer.alloc(n, 7)]);
// Une vraie petite image PNG (1×1) pour la vignette
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, {
        method: m,
        headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) },
        body: corps ? JSON.stringify(corps) : undefined,
    });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json, r };
};
const crypto = require('crypto');
const md5 = (v) => crypto.createHash('md5').update(v).digest('hex');
// KOReader : en-têtes x-auth-user / x-auth-key (MD5 du mot de passe), JSON.
async function ko(m, chemin, nom, cle, corps) {
    const r = await fetch(BASE + '/koreader' + chemin, {
        method: m,
        headers: { Accept: 'application/vnd.koreader.v1+json', ...(nom ? { 'x-auth-user': nom, 'x-auth-key': cle } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) },
        body: corps ? JSON.stringify(corps) : undefined,
    });
    let json = null; try { json = await r.json(); } catch (e) { /* vide */ }
    return { statut: r.status, json };
}
async function importer(j, nom, octets, champs = {}) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(champs)) fd.append(k, v);
    fd.append('file', new Blob([octets]), nom);
    const r = await fetch(BASE + '/library/import/local', { method: 'POST', headers: { Authorization: 'Bearer ' + j }, body: fd });
    return r.json();
}


const { md5Partiel } = require('../lib/koreader');
let cle, livre, doc;

test('connexion : le jeton des liseuses en MD5, jamais une inscription depuis la liseuse', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const jeton = (await app('POST', '/me/opds', A, {})).json.jeton;
    cle = md5(jeton);
    assert.strictEqual((await app('GET', '/me/opds', A)).json.koreader, true);
    assert.strictEqual((await ko('GET', '/healthcheck')).statut, 200);
    assert.deepStrictEqual((await ko('GET', '/users/auth', 'Liseur', cle)).json, { authorized: 'OK' });
    assert.strictEqual((await ko('GET', '/users/auth', 'liseur@exemple.test', cle)).statut, 200, 'l’e-mail vaut le nom');
    assert.strictEqual((await ko('GET', '/users/auth', 'Voisine', cle)).statut, 401, 'le jeton va avec SON compte');
    assert.strictEqual((await ko('GET', '/users/auth', 'Liseur', md5('autre'))).statut, 401);
    assert.strictEqual((await ko('GET', '/users/auth', 'Liseur', jeton)).statut, 401, 'le jeton en clair n’est pas la clé');
    const c = await ko('POST', '/users/create', null, null, { username: 'Liseur', password: cle });
    assert.strictEqual(c.statut, 403);
    assert.match(c.json.message, /Liseuses/);
});

test('une position envoyée par KOReader se relit, et le lecteur d’Inko la reçoit convertie', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    livre = (await importer(A, 'a.cbz', ZIP(300000), { title: 'Tome 2' })).id;
    const { cheminLocal } = require('../controllers/local.controller');
    doc = md5Partiel((await cheminLocal(idA, livre)).abs);
    const p = await ko('PUT', '/syncs/progress', 'Liseur', cle, { document: doc, progress: '12', percentage: 0.4, device: 'Kobo', device_id: 'K1' });
    assert.strictEqual(p.statut, 200);
    assert.strictEqual(p.json.document, doc);
    assert.ok(Number.isInteger(p.json.timestamp));
    const g = (await ko('GET', '/syncs/progress/' + doc, 'Liseur', cle)).json;
    assert.deepStrictEqual([g.progress, g.percentage, g.device, g.device_id], ['12', 0.4, 'Kobo', 'K1']);
    const r = (await app('GET', `/library/local/${livre}/koreader`, A)).json;
    assert.deepStrictEqual([r.position.mode, r.position.page, r.appareil], ['page', 11, 'Kobo']);
    assert.strictEqual((await app('GET', `/library/local/${livre}/koreader`, B)).statut, 404, 'jamais le fichier d’un autre');
});

test('une lecture plus récente dans Inko l’emporte ; un livre inconnu rend {}', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const futur = Date.now() + 60000;
    await app('PUT', '/me/settings', A, { localReaderProgress: { [livre]: { mode: 'page', page: 29, total: 60, at: futur } } });
    const g = (await ko('GET', '/syncs/progress/' + doc, 'Liseur', cle)).json;
    assert.deepStrictEqual([g.progress, g.percentage, g.device], ['30', 0.5, 'Inko']);
    assert.strictEqual(g.timestamp, Math.floor(futur / 1000));
    assert.deepStrictEqual((await ko('GET', '/syncs/progress/' + md5('inconnu'), 'Liseur', cle)).json, {});
    assert.strictEqual((await ko('GET', '/syncs/progress/pas-une-empreinte', 'Liseur', cle)).statut, 400);
    // Méthode « nom de fichier » : le nom donné par le téléchargement OPDS.
    const n = (await ko('GET', '/syncs/progress/' + md5('Tome 2.cbz'), 'Liseur', cle)).json;
    assert.strictEqual(n.progress, '30');
});

test('fermer l’accès des liseuses coupe aussi la synchronisation', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await app('DELETE', '/me/opds', A);
    assert.strictEqual((await ko('GET', '/syncs/progress/' + doc, 'Liseur', cle)).statut, 401);
});
