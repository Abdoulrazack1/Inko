// ============================================================
// INT-09 : les compteurs de Home Assistant, éprouvés en HTTP
// sur une base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_domotique';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-domotique-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_domotique');
        await admin.query('CREATE DATABASE inko_test_domotique CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_domotique');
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
        const b = await inscrire('Voisine'); B = b.token;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_domotique'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};

const VIDE = { nonLus: 0, seriesAvecNonLus: 0, minutesAujourdhui: 0, chapitresAujourdhui: 0, joursDAffilee: 0, enLecture: false };

test('des compteurs, sans aucun titre, et « en lecture » dès la première tranche', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query(
        `INSERT INTO favorites (user_id, manga_id, source, title, unread_count, status) VALUES
         (?, 'd1', 'mangadex', 'Titre secret', 7, NULL), (?, 'd2', 'mangadex', 'Autre', 5, 'reading'),
         (?, 'd3', 'mangadex', 'Finie', 9, 'completed'), (?, 'd4', 'mangadex', 'À jour', 0, 'reading')`, [idA, idA, idA, idA]);
    await pool.query(
        `INSERT INTO read_chapters (user_id, manga_id, chapter_id, read_at) VALUES
         (?, 'd1', 'c1', NOW()), (?, 'd1', 'c2', NOW()), (?, 'd1', 'c3', NOW() - INTERVAL 1 DAY), (?, 'd1', 'c4', NOW() - INTERVAL 5 DAY)`, [idA, idA, idA, idA]);
    const avant = await app('GET', '/me/domotique', A);
    assert.strictEqual(avant.statut, 200);
    assert.deepStrictEqual(avant.json, { nonLus: 12, seriesAvecNonLus: 2, minutesAujourdhui: 0, chapitresAujourdhui: 2, joursDAffilee: 2, enLecture: false });

    assert.strictEqual((await app('POST', '/me/temps-lecture', A, { secondes: 180, mangaId: 'd1', source: 'mangadex' })).statut, 204);
    const pendant = (await app('GET', '/me/domotique', A)).json;
    assert.strictEqual(pendant.enLecture, true);
    assert.strictEqual(pendant.minutesAujourdhui, 3);
    assert.doesNotMatch(JSON.stringify(pendant), /secret|mangadex|d1/);

    // Chacun ses compteurs ; sans session, rien.
    assert.deepStrictEqual((await app('GET', '/me/domotique', B)).json, VIDE);
    assert.strictEqual((await app('GET', '/me/domotique')).statut, 401);
});

test('un jeton en lecture suffit, et la lampe s’éteint après deux tranches manquées', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const { json } = await app('POST', '/me/api-tokens', A, { nom: 'Home Assistant', portee: 'lecture', jours: null });
    assert.strictEqual((await app('GET', '/me/domotique', json.jeton)).statut, 200);
    const { enLecture, EN_LECTURE } = require('../controllers/compte/domotique');
    assert.strictEqual(enLecture(idA), true);
    assert.strictEqual(enLecture(idA, Date.now() + EN_LECTURE + 1000), false);
    assert.strictEqual(enLecture(-1), false);
});
