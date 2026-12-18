// ============================================================
// MAJ-07 : reporter et archiver une notification, éprouvé en HTTP sur une
// base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_notif_reporter';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-notif-reporter-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_notif_reporter');
        await admin.query('CREATE DATABASE inko_test_notif_reporter CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_notif_reporter');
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_notif_reporter'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};
const notifier = async (uid, titre) => {
    const [r] = await pool.query("INSERT INTO notifications (user_id, type, title, body, link) VALUES (?, 'new_chapter', ?, 'Série · Chap. 2', '/serie.html?id=x')", [uid, titre]);
    return r.insertId;
};

test('reporter : la notification sort de la cloche et revient non lue à l’heure dite', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const id = await notifier(idA, 'À reporter');
    await app('POST', `/me/notifications/${id}/read`, A);
    const r = await app('POST', `/me/notifications/${id}/reporter`, A, { heures: 3 });
    assert.strictEqual(r.statut, 200);
    const dans = new Date(r.json.jusqua).getTime() - Date.now();
    assert.ok(dans > 2.9 * 3600e3 && dans <= 3 * 3600e3, 'dans trois heures');
    const l = (await app('GET', '/me/notifications', A)).json;
    assert.ok(!l.items.some(n => n.id === id), 'hors de la liste');
    // Une durée hors de la liste, la notification d'un autre, déjà reportée.
    assert.strictEqual((await app('POST', `/me/notifications/${id}/reporter`, A, { heures: 5 })).statut, 400);
    const autre = await notifier(idA, 'Autre');
    assert.strictEqual((await app('POST', `/me/notifications/${autre}/reporter`, B, { heures: 1 })).statut, 404);
    assert.strictEqual((await app('POST', `/me/notifications/${id}/reporter`, A, { heures: 1 })).statut, 404);

    // L'heure venue, la livraison des heures calmes la rend à la cloche, non lue.
    const envois = [];
    const { livrer } = require('../lib/notif-horaires');
    await livrer(new Date(Date.now() + 4 * 3600e3), async (uid, p) => { envois.push([uid, p.title]); });
    const apres = (await app('GET', '/me/notifications', A)).json;
    const revenue = apres.items.find(n => n.title === 'À reporter');
    assert.ok(revenue, 'revenue');
    assert.strictEqual(revenue.read, false);
    assert.deepStrictEqual(envois, [[idA, 'À reporter']]);
});

test('archiver : hors de la cloche, à l’abri de l’effacement et de la purge', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const id = await notifier(idA, 'À garder');
    const a = await app('PUT', `/me/notifications/${id}/archive`, A, { archive: true });
    assert.strictEqual(a.statut, 200);
    const l = (await app('GET', '/me/notifications', A)).json;
    assert.ok(!l.items.some(n => n.id === id));
    const arch = (await app('GET', '/me/notifications?archives=1', A)).json;
    assert.deepStrictEqual(arch.items.map(n => n.id), [id]);
    assert.strictEqual(arch.items[0].read, true, 'archivée vaut lue');
    assert.ok(arch.items[0].archivedAt);
    assert.strictEqual(arch.total, 1);

    // « Effacer les lues » et la purge des 30 jours la laissent.
    await app('DELETE', '/me/notifications?portee=toutes', A);
    await pool.query('UPDATE notifications SET created_at = NOW() - INTERVAL 90 DAY WHERE id = ?', [id]);
    await require('../lib/notify').purgerNotificationsLues(30);
    assert.strictEqual((await app('GET', '/me/notifications?archives=1', A)).json.total, 1);

    // Remise dans la liste ; ni pour un autre, ni mal formée.
    assert.strictEqual((await app('PUT', `/me/notifications/${id}/archive`, B, { archive: true })).statut, 404);
    assert.strictEqual((await app('PUT', `/me/notifications/${id}/archive`, A, { archive: 'oui' })).statut, 400);
    await app('PUT', `/me/notifications/${id}/archive`, A, { archive: false });
    assert.ok((await app('GET', '/me/notifications', A)).json.items.some(n => n.id === id));
    assert.strictEqual((await app('GET', '/me/notifications?archives=1', A)).json.total, 0);
});
