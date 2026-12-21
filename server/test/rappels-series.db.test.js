// ============================================================
// BIB-21 : rappels par série, éprouvés en HTTP sur une base jetable, puis
// le passage qui les envoie. Chaque compte ne touche que ses favoris.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_rappels';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-rappels-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_rappels');
        await admin.query('CREATE DATABASE inko_test_rappels CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_rappels');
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_rappels'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};


test('poser, lire et retirer un rappel ; refusé hors bibliothèque ou mal formé', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await app('POST', '/me/favorites', A, { mangaId: 'rp1', title: 'Série un', source: 'mangadex' });
    await app('POST', '/me/favorites', A, { mangaId: 'rp2', title: 'Série deux', source: 'mangadex' });

    const r1 = await app('PUT', '/me/favorites/rp1/rappel', A, { jours: 14 });
    assert.strictEqual(r1.statut, 200);
    const dans = Date.parse(r1.json.rappel.le) - Date.now();
    assert.ok(dans > 13.9 * 86400000 && dans <= 14 * 86400000 + 5000);
    assert.strictEqual((await app('PUT', '/me/favorites/rp2/rappel', A, { chapitres: 10 })).statut, 200);

    const favs = (await app('GET', '/me/favorites', A)).json;
    const de = (id) => favs.find((f) => f.mangaId === id).rappel;
    assert.ok(de('rp1').le && de('rp1').chapitres === null);
    assert.deepStrictEqual(de('rp2'), { le: null, chapitres: 10 });

    // Ni les deux, ni aucun ; pas hors bornes ; pas chez un autre compte.
    assert.strictEqual((await app('PUT', '/me/favorites/rp1/rappel', A, {})).statut, 400);
    assert.strictEqual((await app('PUT', '/me/favorites/rp1/rappel', A, { jours: 3, chapitres: 5 })).statut, 400);
    assert.strictEqual((await app('PUT', '/me/favorites/rp1/rappel', A, { jours: 0 })).statut, 400);
    assert.strictEqual((await app('PUT', '/me/favorites/rp1/rappel', A, { chapitres: 501 })).statut, 400);
    assert.strictEqual((await app('PUT', '/me/favorites/rp1/rappel', B, { jours: 7 })).statut, 404);

    assert.strictEqual((await app('DELETE', '/me/favorites/rp1/rappel', A)).statut, 200);
    assert.strictEqual((await app('GET', '/me/favorites', A)).json.find((f) => f.mangaId === 'rp1').rappel, null);
});

test('le passage envoie les rappels échus à leur propriétaire et les efface', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await app('POST', '/me/favorites', B, { mangaId: 'rp3', title: 'Série de B', source: 'mangadex' });
    await app('PUT', '/me/favorites/rp3/rappel', B, { jours: 7 });
    await app('PUT', '/me/favorites/rp1/rappel', A, { jours: 30 });
    // rp2 attend 10 chapitres : 12 sont là. rp3 est échu (date passée à la main).
    await pool.query("UPDATE favorites SET unread_count = 12 WHERE user_id = ? AND manga_id = 'rp2'", [idA]);
    await pool.query("UPDATE favorites SET rappel_le = NOW() - INTERVAL 1 HOUR WHERE user_id = ? AND manga_id = 'rp3'", [idB]);
    const r = await require('../lib/rappels-series').passer({ pool });
    assert.deepStrictEqual(r, { envoyes: 2 });
    const notifs = async (j) => ((await app('GET', '/me/notifications', j)).json.items || (await app('GET', '/me/notifications', j)).json || [])
        .filter((n) => n.type === 'rappel_serie').map((n) => n.title);
    assert.deepStrictEqual(await notifs(A), ['Reprends « Série deux »']);
    assert.deepStrictEqual(await notifs(B), ['Reprends « Série de B »']);
    const favsA = (await app('GET', '/me/favorites', A)).json;
    assert.strictEqual(favsA.find((f) => f.mangaId === 'rp2').rappel, null);
    assert.ok(favsA.find((f) => f.mangaId === 'rp1').rappel.le, 'le rappel à 30 jours attend encore');
    // Un second passage n'envoie rien de plus.
    assert.deepStrictEqual(await require('../lib/rappels-series').passer({ pool }), { envoyes: 0 });
});
