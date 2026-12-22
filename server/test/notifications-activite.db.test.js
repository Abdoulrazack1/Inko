// TST-02 : notifications (notif.controller, 45 %) et activité (compte/activite,
// 41 %), en HTTP par la vraie table de routes, sur une base jetable.
'use strict';
process.env.DB_NAME = 'inko_test_notifs';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, admin, serveur, BASE, disponible = false, A, B, idA, idB;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_notifs');
        await admin.query('CREATE DATABASE inko_test_notifs CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_notifs');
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
        const a = await inscrire('Alice'); A = a.token; idA = a.user.id;
        const b = await inscrire('Basile'); B = b.token; idB = b.user.id;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_notifs'); await admin.end(); } } catch (e) { /* rien */ }
});

async function api(methode, chemin, j, corps) {
    const r = await fetch(BASE + chemin, {
        method: methode,
        headers: { 'Content-Type': 'application/json', ...(j ? { Authorization: 'Bearer ' + j } : {}) },
        body: corps !== undefined && methode !== 'GET' ? JSON.stringify(corps) : undefined,
    });
    let json = null; try { json = await r.json(); } catch (e) { /* vide */ }
    return { statut: r.status, json };
}

// ── Notifications ──
test('notifications : liste paginée, non-lues, lecture à l’unité et en bloc, chacun les siennes', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const { createNotification } = require('../lib/notify');
    for (let i = 1; i <= 3; i++) await createNotification(idA, { type: 'chapter', title: 'Nouveau chapitre ' + i, link: 'serie.html?id=x' + i });
    await createNotification(idB, { type: 'chapter', title: 'Pour Basile' });

    const l = await api('GET', '/me/notifications?limit=2', A);
    assert.strictEqual(l.json.total, 3);
    assert.strictEqual(l.json.unread, 3);
    assert.strictEqual(l.json.items.length, 2, 'la limite est respectée');
    const suite = await api('GET', '/me/notifications?limit=2&offset=2', A);
    assert.strictEqual(suite.json.items.length, 1, 'et la suite reste accessible');

    const id = l.json.items[0].id;
    // Basile ne peut pas marquer comme lue une notification d'Alice.
    await api('POST', `/me/notifications/${id}/read`, B);
    assert.strictEqual((await api('GET', '/me/notifications/unread', A)).json.unread, 3);
    await api('POST', `/me/notifications/${id}/read`, A);
    assert.strictEqual((await api('GET', '/me/notifications/unread', A)).json.unread, 2);
    await api('POST', '/me/notifications/read-all', A);
    assert.strictEqual((await api('GET', '/me/notifications/unread', A)).json.unread, 0);
    assert.strictEqual((await api('GET', '/me/notifications/unread', B)).json.unread, 1, 'Basile n’a pas été touché');
});

test('des parutions de la même série se regroupent sous une seule ligne', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const { createNotification } = require('../lib/notify');
    for (let i = 0; i < 3; i++) await createNotification(idB, { type: 'chapter', title: 'Berserk', groupKey: 'serie:berserk' });
    const l = await api('GET', '/me/notifications', B);
    const groupe = l.json.items.filter(x => x.title === 'Berserk');
    assert.strictEqual(groupe.length, 1);
    assert.strictEqual(groupe[0].count, 3);
});

test('abonnement Web Push : seuls les services de notification des navigateurs', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await api('POST', '/me/push/subscribe', A, {})).statut, 400);
    const interne = await api('POST', '/me/push/subscribe', A, { endpoint: 'http://127.0.0.1:8088/api/x' });
    assert.strictEqual(interne.json.code, 'PUSH_REFUSE', 'une adresse interne serait une porte vers le réseau local (SEC-34)');
    const ok = await api('POST', '/me/push/subscribe', A, { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'k', auth: 'a' } });
    assert.strictEqual(ok.statut, 200);
});

test('fréquence des alertes et surveillance d’une série', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await api('PUT', '/me/notif-prefs', A, { everyHours: 5 })).statut, 400);
    assert.strictEqual((await api('PUT', '/me/notif-prefs', A, { everyHours: 24 })).json.everyHours, 24);
    await pool.query("INSERT INTO favorites (user_id, manga_id, source, title) VALUES (?, 's-1', 'mangadex', 'Suivie')", [idA]);
    assert.strictEqual((await api('PUT', '/me/notif-watch/s-1', A, { notify: false })).json.notify, false);
    const p = (await api('GET', '/me/notif-prefs', A)).json;
    assert.deepStrictEqual([p.everyHours, p.followed, p.watched], [24, 1, 0]);
    assert.strictEqual((await api('PUT', '/me/notif-watch/absente', A, { notify: true })).statut, 404);
});

// ── Notes ──
test('notes sur 10 : une ancienne note sur 5 est convertie, la moyenne est publique, la mienne privée', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await api('PUT', '/ratings/oeuvre-n', A, { rating: 11 })).statut, 400);
    assert.strictEqual((await api('PUT', '/ratings/oeuvre-n', A, { rating: 4, scale: 5 })).statut, 200);
    assert.strictEqual((await api('PUT', '/ratings/oeuvre-n', B, { rating: 7, review: 'Bien.' })).statut, 200);
    const anonyme = (await api('GET', '/ratings/oeuvre-n')).json;
    assert.deepStrictEqual(anonyme, { average: 7.5, count: 2, mine: null });
    assert.deepStrictEqual((await api('GET', '/ratings/oeuvre-n', A)).json.mine, { rating: 8, review: null });
    assert.deepStrictEqual((await api('GET', '/me/ratings', B)).json.map(r => [r.mangaId, r.rating, r.review]), [['oeuvre-n', 7, 'Bien.']]);
    // Changer la note seule garde l'avis ; l'envoyer vide l'efface.
    await api('PUT', '/ratings/oeuvre-n', B, { rating: 9 });
    assert.deepStrictEqual((await api('GET', '/ratings/oeuvre-n', B)).json.mine, { rating: 9, review: 'Bien.' });
    await api('PUT', '/ratings/oeuvre-n', B, { rating: 9, review: null });
    assert.deepStrictEqual((await api('GET', '/ratings/oeuvre-n', B)).json.mine, { rating: 9, review: null });
    const avisTropLong = await api('PUT', '/ratings/oeuvre-n', A, { rating: 8, review: 'x'.repeat(70000) });
    assert.strictEqual(avisTropLong.statut, 400, 'un avis démesuré est une saisie refusée, pas une panne');
    await api('DELETE', '/ratings/oeuvre-n', A);
    assert.strictEqual((await api('GET', '/ratings/oeuvre-n')).json.count, 1);
});

// ── Activité ──
test('journal d’activité et statistiques suivent ce qui est fait', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await api('POST', '/me/favorites', B, { mangaId: 'act-1', source: 'mangadex', title: 'Activité' });
    await api('POST', '/me/read-chapters/bulk', B, { mangaId: 'act-1', chapters: [{ chapterId: 'c1', chapter: 1 }, { chapterId: 'c2', chapter: 2 }] });
    const ev = (await api('GET', '/me/events', B)).json;
    assert.ok(ev.some(e => e.type === 'favorite'), JSON.stringify(ev).slice(0, 300));
    assert.ok(ev.some(e => e.type === 'rating'), 'la note de Basile est au journal');
    // SUI-07 : un livre repris d'une autre liste garde le jour où il a été lu.
    assert.strictEqual((await api('POST', '/me/read-chapters/bulk', B, { mangaId: 'act-1', chapters: [{ chapterId: 'c0', chapter: 0 }], le: '2026-02-31' })).statut, 400);
    assert.strictEqual((await api('POST', '/me/read-chapters/bulk', B, { mangaId: 'act-2', chapters: [{ chapterId: 'x1', chapter: 1 }], le: '2020-05-04' })).statut, 200);
    const [[lu]] = await pool.query("SELECT DATE_FORMAT(read_at, '%Y-%m-%d') AS j FROM read_chapters WHERE chapter_id = 'x1'");
    assert.strictEqual(lu.j, '2020-05-04');
    await api('POST', '/me/read-chapters/unmark-bulk', B, { mangaId: 'act-2', chapterIds: ['x1'] });
    const s = (await api('GET', '/me/stats', B)).json;
    assert.strictEqual(Number(s.totals.favorites), 1);
    assert.strictEqual(Number(s.totals.chapters_read), 2);
    assert.strictEqual(Number(s.totals.ratings), 1);
    assert.ok(s.streak && s.streak.current >= 1, 'lu aujourd’hui : la série de jours commence');
    const d = await api('GET', '/me/stats/distribution', B);
    assert.strictEqual(d.statut, 200);
});

test('FEA-04 : le journal dit depuis quel client, et le titre de la série', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await fetch(BASE + '/me/favorites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + B, 'X-Inko-Client': 'android' },
        body: JSON.stringify({ mangaId: 'journal-1', source: 'mangadex', title: 'Journal titré' }),
    });
    assert.ok(r.status < 300, 'ajout accepté : ' + r.status);
    const ev = (await api('GET', '/me/events', B)).json;
    const e = ev.find(x => x.type === 'favorite' && x.mangaId === 'journal-1') || ev.find(x => x.type === 'favorite' && x.title === 'Journal titré');
    assert.ok(e, JSON.stringify(ev).slice(0, 400));
    assert.match(e.origine, /^android · /);
    assert.strictEqual(e.title, 'Journal titré');
});

test('temps de lecture : borné, additionné, et dit s’il a été mesuré', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await api('GET', '/me/temps-lecture', A)).json.mesure, false);
    assert.strictEqual((await api('POST', '/me/temps-lecture', A, { secondes: 'abc' })).statut, 400);
    await api('POST', '/me/temps-lecture', A, { secondes: 30 });
    await api('POST', '/me/temps-lecture', A, { secondes: 10_000_000 });
    const r = (await api('GET', '/me/temps-lecture', A)).json;
    assert.strictEqual(r.mesure, true);
    assert.strictEqual(r.totalSecondes, 30 + 3600, 'une valeur aberrante est plafonnée à une heure');
});
