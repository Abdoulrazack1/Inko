// ============================================================
// STA-03 : le temps de lecture par série, éprouvé en HTTP
// sur une base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_temps';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-temps-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false, A, B, C, idA, idB, idC;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_temps');
        await admin.query('CREATE DATABASE inko_test_temps CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_temps');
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_temps'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};

test('chaque tranche s’ajoute au jour ET à la série ; sans série, au jour seulement', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query(
        `INSERT INTO favorites (user_id, manga_id, source, title, perso) VALUES (?, 'ts1', 'mangadex', 'Titre source', ?)`,
        [idA, JSON.stringify({ title: 'Mon titre', author: 'Autrice' })]);
    for (const corps of [
        { secondes: 30, mangaId: 'ts1', source: 'mangadex' },
        { secondes: 45, mangaId: 'ts1', source: 'mangadex' },
        { secondes: 20, mangaId: 'ts2', source: 'weebcentral' },
        { secondes: 50 },                                     // ancien client : pas de série
        { secondes: 10, mangaId: '   ' },                     // série vide : ignorée
    ]) assert.strictEqual((await app('POST', '/me/temps-lecture', A, corps)).statut, 204);
    const [[jour]] = await pool.query('SELECT SUM(seconds) AS s FROM reading_time WHERE user_id = ?', [idA]);
    assert.strictEqual(Number(jour.s), 155);

    const r = await app('GET', '/me/stats/temps-series', A);
    assert.strictEqual(r.statut, 200);
    assert.strictEqual(r.json.total, 95);
    assert.deepStrictEqual(r.json.series.map((s) => [s.mangaId, s.source, s.titre, s.auteur, s.secondes]),
        [['ts1', 'mangadex', 'Mon titre', 'Autrice', 75], ['ts2', 'weebcentral', null, null, 20]]);
    assert.match(r.json.series[0].dernier, /^\d{4}-\d{2}-\d{2}$/);
    // Chacun ses chiffres ; sans session, rien.
    assert.deepStrictEqual((await app('GET', '/me/stats/temps-series', B)).json, { series: [], total: 0 });
    assert.strictEqual((await app('GET', '/me/stats/temps-series')).statut, 401);
});

test('en lecture privée, ni le temps ni la série ne sont gardés (AMEL-107)', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const total = async () => Number((await pool.query('SELECT COALESCE(SUM(seconds), 0) AS s FROM reading_time WHERE user_id = ?', [idB]))[0][0].s);
    const r = await fetch(BASE + '/me/temps-lecture', {
        method: 'POST', headers: { Authorization: 'Bearer ' + B, 'Content-Type': 'application/json', 'X-Inko-Private': '1' },
        body: JSON.stringify({ secondes: 30, mangaId: 'secret', source: 'mangadex' }),
    });
    assert.strictEqual(r.status, 204);
    assert.strictEqual(await total(), 0);
    assert.deepStrictEqual((await app('GET', '/me/stats/temps-series', B)).json, { series: [], total: 0 });
    // Le même envoi sans l'en-tête compte bien.
    await app('POST', '/me/temps-lecture', B, { secondes: 30, mangaId: 'visible', source: 'mangadex' });
    assert.strictEqual(await total(), 30);
});
