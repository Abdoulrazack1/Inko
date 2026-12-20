// ============================================================
// MAJ-06 : flux RSS et agenda ICS à jeton, éprouvés en HTTP sur une base
// jetable — comme un lecteur de flux et un agenda les verraient.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_flux';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-flux-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_flux');
        await admin.query('CREATE DATABASE inko_test_flux CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_flux');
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_flux'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(m === 'POST' ? { 'Content-Type': 'application/json' } : {}) }, body: m === 'POST' ? '{}' : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json, r };
};
const chemin = (url) => new URL(url).pathname.replace(/^\/api/, '');

test('créer, lire, remplacer et couper les adresses', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.deepStrictEqual((await app('GET', '/me/flux', A)).json, { actif: false, creeLe: null, utiliseLe: null });

    // Des données : une nouveauté pour A, une pour B (qui ne doit pas fuiter), une série hebdomadaire.
    await pool.query("INSERT INTO notifications (user_id, type, title, body, link) VALUES (?, 'chapter', 'Série A — Ch. 12', 'Nouveau', 'chapitre.html?manga=a&chapter=12'), (?, 'chapter', 'Secret de B', '', ''), (?, 'reply', 'Réponse', '', '')", [idA, idB, idA]);
    await pool.query("INSERT INTO favorites (user_id, manga_id, source, title, latest_at, rythme, rythme_jours) VALUES (?, 'hebdo-1', 'mangadex', 'Hebdo', DATE_SUB(NOW(), INTERVAL 2 DAY), 'hebdo', 7)", [idA]);

    const c = await app('POST', '/me/flux', A);
    assert.strictEqual(c.statut, 201);
    assert.match(c.json.rss, /\/api\/flux\/inkf_[\w-]+\/nouveautes\.rss$/);
    assert.match(c.json.ics, /\/api\/flux\/inkf_[\w-]+\/sorties\.ics$/);

    const flux = await app('GET', chemin(c.json.rss));
    assert.strictEqual(flux.statut, 200);
    assert.match(flux.r.headers.get('content-type'), /application\/rss\+xml/);
    const texte = await flux.r.text();
    assert.match(texte, /Série A — Ch\. 12/);
    assert.doesNotMatch(texte, /Secret de B|Réponse/);

    const agenda = await app('GET', chemin(c.json.ics));
    assert.strictEqual(agenda.statut, 200);
    assert.match(agenda.r.headers.get('content-type'), /text\/calendar/);
    const cal = await agenda.r.text();
    assert.match(cal, /SUMMARY:Hebdo : sortie probable/);

    // La date de lecture s'écrit sans faire attendre le lecteur de flux
    // (requête non attendue) : on la relit jusqu'à ce qu'elle arrive.
    let e;
    for (let i = 0; i < 20; i++) {
        e = await app('GET', '/me/flux', A);
        if (e.json.utiliseLe) break;
        await new Promise((ok) => setTimeout(ok, 50));
    }
    assert.strictEqual(e.json.actif, true);
    assert.ok(e.json.utiliseLe, 'la lecture est notée');

    // Nouvelles adresses : les anciennes répondent 404.
    const c2 = await app('POST', '/me/flux', A);
    assert.strictEqual((await app('GET', chemin(c.json.rss))).statut, 404);
    assert.strictEqual((await app('GET', chemin(c2.json.rss))).statut, 200);

    // Couper : plus rien.
    assert.strictEqual((await app('DELETE', '/me/flux', A)).statut, 200);
    assert.strictEqual((await app('GET', chemin(c2.json.ics))).statut, 404);
    assert.strictEqual((await app('GET', '/flux/pas-un-jeton/nouveautes.rss')).statut, 404);
    assert.strictEqual((await app('GET', '/me/flux')).statut, 401);
});
