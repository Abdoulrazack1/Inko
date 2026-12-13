// MAJ-02 et MAJ-03 : heures calmes, résumé quotidien, séries groupées.
// Base MySQL jetable `inko_test_horaires`.
'use strict';
process.env.DB_NAME = 'inko_test_horaires';
process.env.NODE_ENV = 'test';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const H = require('../lib/notif-horaires');

let pool, N, C, uid, disponible = false;
const PARIS = 'Europe/Paris';

before(async () => {
    try {
        const admin = await require('mysql2/promise').createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_horaires; CREATE DATABASE inko_test_horaires CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_horaires');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        await admin.end();
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        N = require('../lib/notify'); C = require('../controllers/notif.controller');
        uid = (await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('nuit', 'nuit@exemple.test', 'x')"))[0].insertId;
        disponible = true;
    } catch (e) { if (process.env.REQUIRE_DB_TESTS === '1') throw e; }
});
after(async () => {
    if (!pool) return;
    try { await pool.query('DROP DATABASE IF EXISTS inko_test_horaires'); } catch (e) { /* déjà fermée */ }
    await pool.end().catch(() => {});
});
const appeler = (fn, req) => new Promise((ok, ko) => {
    const res = { statut: 200, status(s) { this.statut = s; return this; }, json(corps) { ok({ statut: this.statut, corps }); } };
    Promise.resolve(fn({ user: { id: uid }, query: {}, params: {}, body: {}, ...req }, res, ko)).catch(ko);
});

test('heures calmes : dans le fuseau du compte, été comme hiver', () => {
    const r = { notif_calme: '22-7', notif_fuseau: PARIS };
    assert.equal(H.arrivee(r, new Date('2026-12-13T12:00:00Z')), null, '13 h à Paris');
    assert.equal(H.arrivee(r, new Date('2026-12-13T22:30:00Z')).toISOString(), '2026-12-14T06:00:00.000Z', 'hiver : 7 h = 6 h UTC');
    assert.equal(H.arrivee(r, new Date('2026-07-13T22:30:00Z')).toISOString(), '2026-07-14T05:00:00.000Z', 'été : 7 h = 5 h UTC');
    assert.equal(H.arrivee({ notif_calme: '8-8' }, new Date()), null, 'une plage vide ne bloque rien');
});

test('résumé : seulement les nouveaux chapitres, et une réponse arrive tout de suite', () => {
    const r = { notif_resume: 19, notif_fuseau: PARIS }, midi = new Date('2026-12-13T11:00:00Z');
    assert.equal(H.arrivee(r, midi, { groupable: true }).toISOString(), '2026-12-13T18:00:00.000Z');
    assert.equal(H.arrivee(r, midi), null);
    assert.equal(H.arrivee({ notif_fuseau: PARIS }, midi, { groupable: true, groupee: true }).toISOString(), '2026-12-13T18:00:00.000Z', 'série groupée : 19 h d’office');
    assert.equal(H.arrivee(r, new Date('2026-12-13T18:10:00Z'), { groupable: true }), null, 'pendant l’heure du résumé, plus rien à attendre');
});

test('les réglages se valident, et un champ absent ne change pas', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    for (const body of [{}, { calme: '25-3' }, { resume: 24 }, { resume: 'x' }, { everyHours: 5 }]) assert.equal((await appeler(C.setPrefs, { body })).statut, 400, JSON.stringify(body));
    assert.equal((await appeler(C.setPrefs, { body: { calme: '22-7', fuseau: PARIS } })).statut, 200);
    assert.equal((await appeler(C.setPrefs, { body: { everyHours: 12 } })).statut, 200);
    const { corps } = await appeler(C.getPrefs, {});
    assert.deepStrictEqual([corps.everyHours, corps.calme, corps.resume], [12, '22-7', null]);
});

test('une notification différée n’est nulle part, puis arrive avec les autres en UNE annonce', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    // Calme tout autour de maintenant, quelle que soit l'heure du test.
    const h = H.heureLocale(new Date(), PARIS);
    await pool.query('UPDATE users SET notif_calme = ?, notif_resume = NULL WHERE id = ?', [`${h}-${(h + 3) % 24}`, uid]);
    const annonces = [], envoyer = async (u, p) => { annonces.push(p); };
    // Une annonce d'avant, pas encore lue, sur la même série.
    await pool.query("INSERT INTO notifications (user_id, type, title, body, group_key) VALUES (?, 'new_chapter', 'Nouveau chapitre', 'A · Chap. 1', 'A')", [uid]);
    const [[ancienne]] = await pool.query('SELECT MAX(id) AS id FROM notifications');
    await N.createNotification(uid, { type: 'new_chapter', title: 'Nouveau chapitre', body: 'A · Chap. 2', groupKey: 'A' });
    await N.createNotification(uid, { type: 'new_chapter', title: '2 nouveaux chapitres', body: 'A · 2 chapitres', groupKey: 'A' });
    await N.createNotification(uid, { type: 'reply', title: 'Réponse', body: 'bonjour' });

    let liste = (await appeler(C.list, {})).corps;
    assert.deepStrictEqual([liste.total, liste.unread, liste.items[0].body], [1, 1, 'A · Chap. 1'], 'la cloche ne montre que l’ancienne');
    assert.equal(await H.livrer(new Date(), envoyer), 0);
    assert.equal(await H.livrer(new Date(Date.now() + 4 * 3600000), envoyer), 2);
    assert.equal(await H.livrer(new Date(Date.now() + 4 * 3600000), envoyer), 0, 'jamais deux fois');

    liste = (await appeler(C.list, {})).corps;
    assert.deepStrictEqual(liste.items.map((n) => n.body).sort(), ['A · 2 chapitres', 'bonjour'], 'l’ancienne annonce de A est remplacée');
    assert.ok(liste.items.every((n) => n.id > ancienne.id), 'les appareils les voient comme neuves');
    assert.equal(annonces.length, 1);
    assert.equal(annonces[0].title, '2 nouveautés');
});

test('priorité d’une série : immédiate, groupée, en sourdine', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    await pool.query("INSERT INTO favorites (user_id, manga_id, source) VALUES (?, 's1', 'mangadex')", [uid]);
    const lire = async () => (await pool.query("SELECT notify FROM favorites WHERE user_id = ? AND manga_id = 's1'", [uid]))[0][0].notify;
    for (const [v, attendu] of [['groupee', 2], [false, 0], [true, 1]]) {
        await appeler(C.setWatch, { params: { mangaId: 's1' }, body: { notify: v } });
        assert.equal(await lire(), attendu);
    }
    await appeler(C.setWatch, { params: { mangaId: 's1' }, body: { notify: 'groupee' } });
    assert.equal((await appeler(C.getPrefs, {})).corps.watched, 1, 'une série groupée reste surveillée, et compte pour une');
});
