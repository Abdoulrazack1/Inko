// ============================================================
// STA-06 : vitesse de lecture et temps pour rattraper, éprouvés en HTTP sur
// une base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_vitesse';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-vitesse-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_vitesse');
        await admin.query('CREATE DATABASE inko_test_vitesse CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_vitesse');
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_vitesse'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};


test('vitesse : rien à dire sans mesure, mais les séries en retard sont comptées', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query(`INSERT INTO favorites (user_id, manga_id, title, source, status, unread_count) VALUES
        (?, 'v1', 'Longue', 'mangadex', 'reading', 40), (?, 'v2', 'Courte', 'mangadex', 'planned', 5),
        (?, 'v3', 'Finie', 'mangadex', 'completed', 9), (?, 'v4', 'À jour', 'mangadex', 'reading', 0)`, [idA, idA, idA, idA]);
    const r = await app('GET', '/me/stats/vitesse', A);
    assert.strictEqual(r.statut, 200);
    assert.strictEqual(r.json.secondesParChapitre, null);
    assert.deepStrictEqual(r.json.rattrapage.series.map((s) => [s.mangaId, s.nonLus, s.secondes]), [['v1', 40, null], ['v2', 5, null]]);
    assert.strictEqual(r.json.rattrapage.chapitres, 45);
    assert.strictEqual(r.json.rattrapage.secondes, null);
});

test('vitesse : temps moyen par chapitre, sans les marquages en lot, et temps pour rattraper', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    // Quatre jours : 4 chapitres lus un par un, 1 200 s de lecture chacun.
    for (let j = 1; j <= 4; j++) {
        await pool.query('INSERT INTO reading_time (user_id, day, seconds) VALUES (?, DATE_SUB(CURDATE(), INTERVAL ? DAY), 1200)', [idA, j]);
        for (let c = 0; c < 4; c++) {
            await pool.query(`INSERT INTO read_chapters (user_id, manga_id, chapter_id, read_at)
                VALUES (?, 'v9', ?, DATE_ADD(DATE_SUB(CURDATE(), INTERVAL ? DAY), INTERVAL ? MINUTE))`, [idA, `v9-${j}-${c}`, j, 60 + c * 10]);
        }
    }
    // Un « marquer lu » de 30 chapitres à la même seconde, un jour mesuré : ignoré.
    const lot = Array.from({ length: 30 }, (_, i) => [idA, 'v8', 'v8-' + i]);
    await pool.query("INSERT INTO read_chapters (user_id, manga_id, chapter_id, read_at) SELECT x.u, x.m, x.c, DATE_ADD(DATE_SUB(CURDATE(), INTERVAL 1 DAY), INTERVAL 5 HOUR) FROM JSON_TABLE(?, '$[*]' COLUMNS (u INT PATH '$[0]', m VARCHAR(20) PATH '$[1]', c VARCHAR(20) PATH '$[2]')) x", [JSON.stringify(lot)]);
    const r = await app('GET', '/me/stats/vitesse', A);
    assert.strictEqual(r.json.jours, 4);
    assert.strictEqual(r.json.chapitres, 16);
    assert.strictEqual(r.json.secondesParChapitre, 300);
    assert.deepStrictEqual(r.json.rattrapage.series.map((s) => [s.mangaId, s.secondes]), [['v1', 12000], ['v2', 1500]]);
    assert.strictEqual(r.json.rattrapage.secondes, 13500);
    // Le voisin ne voit rien de tout ça.
    const b = await app('GET', '/me/stats/vitesse', B);
    assert.deepStrictEqual([b.json.jours, b.json.secondesParChapitre, b.json.rattrapage.nombre], [0, null, 0]);
});

test('vitesse : il faut être connecté', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await app('GET', '/me/stats/vitesse')).statut, 401);
});
