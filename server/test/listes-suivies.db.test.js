// ============================================================
// PAGE-18 : suivre ou signaler une liste publique, éprouvé en HTTP sur une
// base jetable. A est le premier compte, donc administrateur.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_listes_suivies';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-listes-suivies-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_listes_suivies');
        await admin.query('CREATE DATABASE inko_test_listes_suivies CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_listes_suivies');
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_listes_suivies'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};


let listeB, priveeB, listeA;

test('suivre : une liste publique d’un autre, pas la sienne, pas une privée', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    // Un compte neuf a un profil privé : ses listes ne s'ouvrent à personne.
    for (const j of [A, B]) await app('PUT', '/me/settings', j, { privacy: { privateProfile: false } });
    listeB = (await app('POST', '/me/lists', B, { name: 'Pépites de B', isPublic: true })).json.id;
    priveeB = (await app('POST', '/me/lists', B, { name: 'Secrète', isPublic: false })).json.id;
    listeA = (await app('POST', '/me/lists', A, { name: 'Liste de A', isPublic: true })).json.id;
    assert.ok(listeB && priveeB && listeA);

    let r = await app('GET', '/lists/' + listeB, A);
    assert.deepStrictEqual([r.json.abonnes, r.json.suivie, r.json.aMoi], [0, false, false]);
    assert.strictEqual((await app('GET', '/lists/' + listeB)).json.suivie, null);   // sans session : rien de personnel

    assert.strictEqual((await app('PUT', '/me/listes-suivies/' + listeB, A)).json.suivie, true);
    assert.strictEqual((await app('PUT', '/me/listes-suivies/' + listeB, A)).statut, 200);   // deux fois : sans doublon
    r = await app('GET', '/lists/' + listeB, A);
    assert.deepStrictEqual([r.json.abonnes, r.json.suivie], [1, true]);
    assert.strictEqual((await app('GET', '/lists/' + listeA, A)).json.aMoi, true);

    assert.strictEqual((await app('PUT', '/me/listes-suivies/' + priveeB, A)).statut, 404);
    assert.strictEqual((await app('PUT', '/me/listes-suivies/' + listeA, A)).statut, 400);
    assert.strictEqual((await app('PUT', '/me/listes-suivies/999999', A)).statut, 404);
    assert.strictEqual((await app('PUT', '/me/listes-suivies/' + listeB)).statut, 401);

    const s = await app('GET', '/me/listes-suivies', A);
    assert.deepStrictEqual(s.json.map((l) => [l.id, l.name, l.owner, l.items]), [[listeB, 'Pépites de B', 'Voisine', 0]]);
    assert.deepStrictEqual((await app('GET', '/me/listes-suivies', B)).json, []);
});

test('suivre : une liste qui redevient privée disparaît, puis revient ; profil privé pareil', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await app('PUT', '/me/lists/' + listeB, B, { isPublic: false });
    assert.deepStrictEqual((await app('GET', '/me/listes-suivies', A)).json, []);
    await app('PUT', '/me/lists/' + listeB, B, { isPublic: true });
    assert.strictEqual((await app('GET', '/me/listes-suivies', A)).json.length, 1);
    await app('PUT', '/me/settings', B, { privacy: { privateProfile: true } });
    assert.deepStrictEqual((await app('GET', '/me/listes-suivies', A)).json, []);
    assert.strictEqual((await app('POST', `/lists/${listeB}/signaler`, A, {})).statut, 404);
    await app('PUT', '/me/settings', B, { privacy: { privateProfile: false } });
    assert.strictEqual((await app('GET', '/me/listes-suivies', A)).json.length, 1);
});

test('signaler : une fois par personne, visible des administrateurs, « Rendre privée » la retire', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await app('POST', `/lists/${listeA}/signaler`, A, { raison: 'test' })).statut, 400);
    assert.strictEqual((await app('POST', `/lists/${listeB}/signaler`, A, { raison: 'Spam' })).statut, 201);
    assert.strictEqual((await app('POST', `/lists/${listeB}/signaler`, A, { raison: 'Encore' })).json.deja, true);
    assert.strictEqual((await app('POST', `/lists/${listeA}/signaler`, B, {})).statut, 201);
    assert.strictEqual((await app('GET', '/admin/reports', B)).statut, 403);

    const file = (await app('GET', '/admin/reports', A)).json;
    const surB = file.find((r) => r.listId === listeB);
    assert.deepStrictEqual([surB.listName, surB.listPublic, surB.author, surB.reporter, surB.reason, surB.reportCount], ['Pépites de B', true, 'Voisine', 'Lectrice', 'Spam', 1]);
    const surA = file.find((r) => r.listId === listeA);

    const r = await app('POST', `/admin/reports/${surB.id}/resolve`, A, { action: 'delete' });
    assert.deepStrictEqual(r.json, { ok: true, status: 'resolved', privee: true });
    assert.strictEqual((await app('GET', '/lists/' + listeB)).statut, 404);
    const aB = (await app('GET', '/me/lists', B)).json.find((l) => l.id === listeB);   // toujours à son auteur
    assert.strictEqual(aB.isPublic, false);
    assert.deepStrictEqual((await app('GET', '/me/listes-suivies', A)).json, []);

    assert.strictEqual((await app('POST', `/admin/reports/${surA.id}/resolve`, A, { action: 'dismiss' })).json.status, 'dismissed');
    assert.strictEqual((await app('GET', '/lists/' + listeA)).statut, 200);
    assert.deepStrictEqual((await app('GET', '/admin/reports', A)).json.filter((x) => x.listId), []);
});

test('suivre : la liste supprimée emporte le suivi ; l’export n’en garde rien', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await app('PUT', '/me/lists/' + listeB, B, { isPublic: true });
    await app('PUT', '/me/listes-suivies/' + listeB, A);
    const exp = await app('GET', '/me/export', A);
    assert.ok(!('listes_suivies' in (exp.json.tables || exp.json)));
    await app('DELETE', '/me/lists/' + listeB, B);
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM listes_suivies WHERE list_id = ?', [listeB]);
    assert.strictEqual(n, 0);
    assert.strictEqual((await app('DELETE', '/me/listes-suivies/' + listeB, A)).json.suivie, false);
});
