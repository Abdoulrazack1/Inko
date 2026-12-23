// ============================================================
// FEA-28 : le catalogue OPDS des fichiers importés, éprouvé en HTTP sur une
// base jetable — comme une liseuse le verrait (HTTP Basic + jeton dédié).
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_opds';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-opds-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_opds');
        await admin.query('CREATE DATABASE inko_test_opds CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_opds');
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_opds'); await admin.end(); } } catch (e) { /* rien */ }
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
const liseuse = (chemin, nom, jeton) => fetch(BASE + chemin, {
    headers: nom === null ? {} : { Authorization: 'Basic ' + Buffer.from(`${nom}:${jeton}`).toString('base64') },
});
async function importer(j, nom, octets, champs = {}) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(champs)) fd.append(k, v);
    fd.append('file', new Blob([octets]), nom);
    const r = await fetch(BASE + '/library/import/local', { method: 'POST', headers: { Authorization: 'Bearer ' + j }, body: fd });
    return r.json();
}

let jeton, livre, octetsLivre;

test('fermé par défaut ; ouvrir l’accès rend le jeton une seule fois, la base n’en garde que l’empreinte', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await app('GET', '/me/opds', A)).json.actif, false);
    const r = await app('POST', '/me/opds', A, {});
    assert.strictEqual(r.statut, 201);
    jeton = r.json.jeton;
    assert.match(jeton, /^[A-Za-z0-9_-]{32}$/, '192 bits en base64url');
    assert.strictEqual(r.json.utilisateur, 'Liseur');
    assert.ok(Array.isArray(r.json.liens));
    const [[ligne]] = await pool.query('SELECT token_hash FROM opds_access WHERE user_id = ?', [idA]);
    assert.notStrictEqual(ligne.token_hash, jeton);
    assert.strictEqual(ligne.token_hash, require('crypto').createHash('sha256').update(jeton).digest('hex'));
    const e = (await app('GET', '/me/opds', A)).json;
    assert.deepStrictEqual([e.actif, e.utiliseLe, 'jeton' in e], [true, null, false], 'l’état ne redonne jamais le jeton');
});

test('le flux liste les fichiers du compte, au format OPDS, avec titres échappés', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    octetsLivre = ZIP(2048);
    livre = (await importer(A, 'a.cbz', octetsLivre, { title: 'Tome 1 <Édition> & bonus', cover: PNG })).id;
    await importer(B, 'b.cbz', ZIP(64), { title: 'Le livre de la voisine' });
    const r = await liseuse('/opds/rayon/fichiers', 'Liseur', jeton);
    assert.strictEqual(r.status, 200);
    assert.match(r.headers.get('content-type'), /^application\/atom\+xml; ?profile=opds-catalog; ?kind=acquisition/);
    const x = await r.text();
    assert.match(x, /<title>Tome 1 &lt;Édition&gt; &amp; bonus<\/title>/);
    assert.match(x, /<link rel="self" href="\/api\/opds\/rayon\/fichiers"/, 'liens sous le point de montage, pas à côté');
    assert.match(x, new RegExp(`rel="http://opds-spec.org/acquisition" href="/api/opds/fichier/${livre}" type="application/vnd.comicbook\\+zip" length="${octetsLivre.length}"`));
    assert.match(x, new RegExp(`rel="http://opds-spec.org/image/thumbnail" href="/api/opds/vignette/${livre}"`));
    assert.ok(!x.includes('voisine'), 'jamais les fichiers d’un autre compte');
    // Notée SANS faire attendre la liseuse : elle peut l'être juste après la réponse.
    let e;
    for (let i = 0; i < 40 && !e?.utiliseLe; i++) { if (i) await new Promise(r => setTimeout(r, 50)); e = (await app('GET', '/me/opds', A)).json; }
    assert.ok(e.utiliseLe, 'la dernière visite est notée');
});

test('le fichier et sa vignette se téléchargent, sous un nom lisible', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const f = await liseuse(`/opds/fichier/${livre}`, 'liseur@exemple.test', jeton);   // l'e-mail vaut le nom
    assert.strictEqual(f.status, 200);
    assert.strictEqual(f.headers.get('content-type'), 'application/vnd.comicbook+zip');
    assert.match(f.headers.get('content-disposition'), /attachment; filename=.*Tome 1 .*\.cbz/);
    assert.ok(Buffer.from(await f.arrayBuffer()).equals(octetsLivre));
    const v = await liseuse(`/opds/vignette/${livre}`, 'Liseur', jeton);
    assert.strictEqual(v.status, 200);
    assert.strictEqual(v.headers.get('content-type'), 'image/png');
    assert.strictEqual(Buffer.from(await v.arrayBuffer()).subarray(1, 4).toString(), 'PNG');
});

test('refus : sans identifiants, mauvais jeton, mauvais nom, fichier d’un autre, jeton utilisé comme session', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const sans = await liseuse('/opds', null);
    assert.strictEqual(sans.status, 401);
    assert.match(sans.headers.get('www-authenticate'), /^Basic realm="Inko OPDS"/, 'la liseuse sait qu’il faut demander');
    assert.strictEqual((await liseuse('/opds', 'Liseur', jeton + 'x')).status, 401);
    assert.strictEqual((await liseuse('/opds', 'Voisine', jeton)).status, 401, 'le jeton seul ne suffit pas');
    const [[autre]] = await pool.query('SELECT id FROM local_imports WHERE title = ?', ['Le livre de la voisine']);
    assert.strictEqual((await liseuse(`/opds/fichier/${autre.id}`, 'Liseur', jeton)).status, 404);
    assert.strictEqual((await liseuse('/opds/fichier/1%20OR%201', 'Liseur', jeton)).status, 404);
    // Le jeton OPDS n'ouvre RIEN d'autre que le flux.
    assert.strictEqual((await app('GET', '/me/settings', jeton)).statut, 401);
    assert.strictEqual((await liseuse('/me/settings', 'Liseur', jeton)).status, 401);
});

test('un nouveau jeton remplace l’ancien ; fermer l’accès coupe la liseuse aussitôt', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const nouveau = (await app('POST', '/me/opds', A, {})).json.jeton;
    assert.notStrictEqual(nouveau, jeton);
    assert.strictEqual((await liseuse('/opds', 'Liseur', jeton)).status, 401, 'l’ancien ne marche plus');
    assert.strictEqual((await liseuse('/opds', 'Liseur', nouveau)).status, 200);
    assert.strictEqual((await app('DELETE', '/me/opds', A)).statut, 200);
    assert.strictEqual((await liseuse('/opds', 'Liseur', nouveau)).status, 401);
    assert.strictEqual((await app('GET', '/me/opds', A)).json.actif, false);
});

test('le jeton ne voyage jamais dans un export ni une sauvegarde', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await app('POST', '/me/opds', A, {});
    const C = require('../lib/compte-donnees');
    const { tables } = await C.exporter(idA);
    assert.ok('favorites' in tables, 'l’export lit bien les tables du compte');
    assert.ok(!('opds_access' in tables), 'secret de cette installation : exclu');
    assert.ok(C.EXCLUES.has('opds_access'));
});
