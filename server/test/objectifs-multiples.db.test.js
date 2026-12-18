// ============================================================
// STA-09 : /me/stats/periode compte par source et les séries terminées,
// éprouvé en HTTP sur une base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_objectifs';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-objectifs-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_objectifs');
        await admin.query('CREATE DATABASE inko_test_objectifs CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_objectifs');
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_objectifs'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};

test('période : chapitres et séries terminées, par source, rien des autres comptes', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    // Un jour de marge de chaque côté : le serveur découpe à l'heure du lecteur.
    const jour = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
    await pool.query("INSERT INTO favorites (user_id, manga_id, title, source, status, status_updated_at) VALUES (?, 'r1', 'Roman', 'roman-src', 'completed', NOW()), (?, 'm1', 'Manga', 'mangadex', 'reading', NOW()), (?, 'v1', 'Voisine', 'mangadex', 'completed', NOW())", [idA, idA, idB]);
    await pool.query("INSERT INTO favorites (user_id, manga_id, title, source, status, status_updated_at) VALUES (?, 'vieux', 'Ancien', 'mangadex', 'completed', NOW() - INTERVAL 400 DAY)", [idA]);
    await pool.query("INSERT INTO read_chapters (user_id, manga_id, chapter_id, read_at) VALUES (?, 'r1', 'c1', NOW()), (?, 'r1', 'c2', NOW()), (?, 'm1', 'c3', NOW()), (?, 'hors', 'c4', NOW()), (?, 'v1', 'c1', NOW())", [idA, idA, idA, idA, idB]);
    const r = await app('GET', `/me/stats/periode?du=${jour(-1)}&au=${jour(1)}`, A);
    assert.strictEqual(r.statut, 200);
    assert.strictEqual(r.json.chapitres, 4);
    assert.strictEqual(r.json.terminees, 1);
    assert.deepStrictEqual(r.json.parSource, {
        'roman-src': { chapitres: 2, terminees: 1 }, mangadex: { chapitres: 1, terminees: 0 }, inconnue: { chapitres: 1, terminees: 0 },
    });
    const vide = await app('GET', '/me/stats/periode?du=2000-01-01&au=2000-01-31', A);
    assert.deepStrictEqual([vide.json.chapitres, vide.json.terminees, vide.json.parSource], [0, 0, {}]);
});
