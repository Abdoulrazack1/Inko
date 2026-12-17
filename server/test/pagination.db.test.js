// ING-07 : favoris, progression, chapitres lus et journal se lisent par tranches,
// sur une base jetable `inko_test_pagination`. Sans `limit` ni `offset`, la
// forme d'avant ne change pas.
'use strict';
process.env.DB_NAME = 'inko_test_pagination';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, admin, serveur, BASE, disponible = false;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_pagination');
        await admin.query('CREATE DATABASE inko_test_pagination CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_pagination');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();

        const express = require('express');
        const app = express();
        app.use(express.json({ limit: '2mb' }));
        // Pas de cookie-parser : le test s'authentifie par jeton Bearer seulement.
        app.use('/api', require('../routes'));
        const { notFound, errorHandler } = require('../middleware/errorHandler');
        app.use('/api', notFound);
        app.use(errorHandler);
        await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
        BASE = `http://127.0.0.1:${serveur.address().port}/api`;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_pagination'); await admin.end(); } } catch (e) { /* rien */ }
});

async function api(methode, chemin, { jeton, corps } = {}) {
    const r = await fetch(BASE + chemin, {
        method: methode,
        headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}) },
        body: corps ? JSON.stringify(corps) : undefined,
    });
    let json = null;
    try { json = await r.json(); } catch (e) { /* corps vide */ }
    return { statut: r.status, json };
}

const COMPTE = { username: 'Pages', email: 'pages@exemple.test', password: 'Phrase-' + require('crypto').randomBytes(12).toString('hex') };
let jeton, uid;

test('préparer : un compte avec 7 séries, 7 positions, 12 chapitres lus, des événements', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const ins = await api('POST', '/auth/register', { corps: COMPTE });
    assert.strictEqual(ins.statut, 200, JSON.stringify(ins.json));
    jeton = ins.json.token;
    uid = (await api('GET', '/auth/me', { jeton })).json.user.id;
    for (let i = 1; i <= 7; i++) {
        await pool.query('INSERT INTO favorites (user_id, manga_id, source, title, added_at) VALUES (?, ?, ?, ?, ?)', [uid, 'm' + i, 'mangadex', 'Série ' + i, new Date(Date.UTC(2026, 0, i))]);
        await pool.query('INSERT INTO progress (user_id, manga_id, chapter_id, chapter_number, page, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [uid, 'm' + i, 'c' + i, i, 1, new Date(Date.UTC(2026, 1, i))]);
    }
    for (let i = 1; i <= 12; i++) {
        await pool.query('INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number, read_at) VALUES (?, ?, ?, ?, ?)', [uid, i <= 8 ? 'm1' : 'm2', 'r' + i, i, new Date(Date.UTC(2026, 2, i))]);
        await pool.query('INSERT INTO events (user_id, type, manga_id, created_at) VALUES (?, ?, ?, ?)', [uid, 'favorite', 'm1', new Date(Date.UTC(2026, 3, i))]);
    }
});

test('sans pagination demandée : les formes d’avant (tableau, objets par série)', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.ok(Array.isArray((await api('GET', '/me/favorites', { jeton })).json));
    const prog = (await api('GET', '/me/progress', { jeton })).json;
    assert.strictEqual(Object.keys(prog).length, 7);
    assert.strictEqual((await api('GET', '/me/read-chapters', { jeton })).json.m1.length, 8);
    const ev = (await api('GET', '/me/events?limit=5', { jeton })).json;
    assert.ok(Array.isArray(ev));
    assert.strictEqual(ev.length, 5);
});

test('favoris et progression : tranches successives, sans trou ni doublon, total exact', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    for (const [chemin, cle] of [['/me/favorites', 'mangaId'], ['/me/progress', 'mangaId']]) {
        const vus = [];
        for (let offset = 0; offset < 7; offset += 3) {
            const r = (await api('GET', `${chemin}?limit=3&offset=${offset}`, { jeton })).json;
            assert.strictEqual(r.total, 7, chemin);
            assert.strictEqual(r.limit, 3);
            assert.strictEqual(r.offset, offset);
            vus.push(...r.items.map((x) => x[cle]));
        }
        assert.deepStrictEqual(vus, ['m7', 'm6', 'm5', 'm4', 'm3', 'm2', 'm1'], chemin);
    }
});

test('chapitres lus : par tranche, et pour une seule série', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = (await api('GET', '/me/read-chapters?limit=5', { jeton })).json;
    assert.strictEqual(r.total, 12);
    assert.deepStrictEqual(r.items.map((x) => x.chapterId), ['r12', 'r11', 'r10', 'r9', 'r8']);
    const s = (await api('GET', '/me/read-chapters?limit=50&mangaId=m2', { jeton })).json;
    assert.strictEqual(s.total, 4);
    assert.ok(s.items.every((x) => x.mangaId === 'm2'));
});

test('journal : `offset` donne une tranche avec son total ; des bornes absurdes sont ramenées', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = (await api('GET', '/me/events?limit=5&offset=10', { jeton })).json;
    assert.strictEqual(r.total, 12);
    assert.strictEqual(r.items.length, 2);
    const fou = (await api('GET', '/me/favorites?limit=99999&offset=-4', { jeton })).json;
    assert.deepStrictEqual([fou.limit, fou.offset, fou.items.length], [500, 0, 7]);
});
