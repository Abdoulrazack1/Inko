// TST-02 : l'administration (admin.controller.js, 12 % de couverture) porte
// les droits les plus sensibles de l'instance. Exercée ici en HTTP, par la
// vraie table de routes, sur une base jetable. Obligatoire en CI.
'use strict';
process.env.DB_NAME = 'inko_test_admin';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, admin, serveur, BASE, disponible = false;
let A, B, idA, idB;   // A : premier compte, donc administrateur (OPS-09) ; B : membre

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_admin');
        await admin.query('CREATE DATABASE inko_test_admin CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_admin');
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
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_admin'); await admin.end(); } } catch (e) { /* rien */ }
});

async function api(methode, chemin, j, corps) {
    const r = await fetch(BASE + chemin, {
        method: methode,
        headers: { 'Content-Type': 'application/json', ...(j ? { Authorization: 'Bearer ' + j } : {}) },
        body: corps !== undefined && methode !== 'GET' ? JSON.stringify(corps) : undefined,
    });
    let json = null;
    try { json = await r.json(); } catch (e) { /* vide */ }
    return { statut: r.status, json };
}
const mdp = () => 'Phrase-' + require('crypto').randomBytes(12).toString('hex');

test('le premier compte devient administrateur, le suivant non', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const a = await api('POST', '/auth/register', null, { username: 'Admin', email: 'admin@exemple.test', password: mdp() });
    const b = await api('POST', '/auth/register', null, { username: 'Membre', email: 'membre@exemple.test', password: mdp() });
    A = a.json.token; B = b.json.token; idA = a.json.user.id; idB = b.json.user.id;
    assert.strictEqual(a.json.user.role, 'admin');
    assert.strictEqual(b.json.user.role, 'user');
});

test('sans compte : 401 ; membre : 403, sur chaque route d’administration', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const routes = [['GET', '/admin/stats'], ['GET', '/admin/users'], ['PUT', `/admin/users/${idA}/role`], ['PUT', `/admin/users/${idA}/ban`],
        ['GET', '/admin/reports'], ['POST', '/admin/reports/1/resolve']];
    for (const [m, r] of routes) {
        assert.strictEqual((await api(m, r, null, {})).statut, 401, `${m} ${r} sans compte`);
        assert.strictEqual((await api(m, r, B, { role: 'admin', banned: true })).statut, 403, `${m} ${r} par un membre`);
    }
    const [[b]] = await pool.query('SELECT role, banned FROM users WHERE id = ?', [idB]);
    assert.deepStrictEqual([b.role, b.banned], ['user', 0], 'le membre ne s’est rien accordé');
});

test('lister et chercher les comptes', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const tous = await api('GET', '/admin/users', A);
    assert.strictEqual(tous.json.length, 2);
    const r = await api('GET', '/admin/users?q=membre', A);
    assert.deepStrictEqual(r.json.map(u => u.username), ['Membre']);
    assert.ok(!('password_hash' in r.json[0]), 'jamais le hachage du mot de passe');
});

test('rôle : refus du rôle inconnu, de se rétrograder soi-même, du compte inexistant', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await api('PUT', `/admin/users/${idB}/role`, A, { role: 'roi' })).statut, 400);
    assert.strictEqual((await api('PUT', `/admin/users/${idA}/role`, A, { role: 'user' })).statut, 400);
    assert.strictEqual((await api('PUT', '/admin/users/999999/role', A, { role: 'admin' })).statut, 404);
});

test('promouvoir puis rétrograder agit TOUT DE SUITE, sans attendre l’expiration du jeton', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await api('PUT', `/admin/users/${idB}/role`, A, { role: 'admin' })).statut, 200);
    assert.strictEqual((await api('GET', '/admin/stats', B)).statut, 200, 'promu : accès immédiat');
    assert.strictEqual((await api('PUT', `/admin/users/${idB}/role`, A, { role: 'user' })).statut, 200);
    assert.strictEqual((await api('GET', '/admin/stats', B)).statut, 403, 'rétrogradé : accès retiré avec le même jeton');
});

test('bannir coupe l’accès tout de suite ; débannir le rend ; ni soi-même ni l’inexistant', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await api('PUT', `/admin/users/${idA}/ban`, A, { banned: true })).statut, 400);
    assert.strictEqual((await api('PUT', '/admin/users/999999/ban', A, { banned: true })).statut, 404,
        'un compte inexistant ne doit pas répondre « réussi »');
    assert.strictEqual((await api('PUT', `/admin/users/${idB}/ban`, A, { banned: true })).statut, 200);
    const coupe = await api('GET', '/me/favorites', B);
    assert.strictEqual(coupe.statut, 403);
    assert.strictEqual(coupe.json.code, 'BANNED');
    assert.strictEqual((await api('PUT', `/admin/users/${idB}/ban`, A, { banned: false })).statut, 200);
    assert.strictEqual((await api('GET', '/me/favorites', B)).statut, 200);
});

test('modération : un signalement ignoré, un autre qui supprime le commentaire', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const c1 = await api('POST', '/comments/oeuvre-x', B, { text: 'Premier commentaire.' });
    const c2 = await api('POST', '/comments/oeuvre-x', B, { text: 'Second commentaire.' });
    assert.strictEqual(c1.statut, 200, JSON.stringify(c1.json));
    assert.strictEqual((await api('POST', `/comments/${c1.json.id}/report`, A, { reason: 'hors sujet' })).statut, 200);
    assert.strictEqual((await api('POST', `/comments/${c2.json.id}/report`, A, { reason: 'insulte' })).statut, 200);

    const ouverts = (await api('GET', '/admin/reports', A)).json;
    assert.strictEqual(ouverts.length, 2);
    const r1 = ouverts.find(r => r.commentId === c1.json.id), r2 = ouverts.find(r => r.commentId === c2.json.id);
    assert.strictEqual(r1.author, 'Membre');
    assert.strictEqual(r1.reporter, 'Admin');

    assert.deepStrictEqual((await api('POST', `/admin/reports/${r1.id}/resolve`, A, { action: 'dismiss' })).json, { ok: true, status: 'dismissed' });
    assert.deepStrictEqual((await api('POST', `/admin/reports/${r2.id}/resolve`, A, { action: 'delete' })).json, { ok: true, deleted: true });
    const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM comments WHERE id IN (?, ?)', [c1.json.id, c2.json.id]);
    assert.strictEqual(n.n, 1, 'seul le commentaire supprimé a disparu');
    assert.strictEqual((await api('GET', '/admin/reports', A)).json.length, 0, 'plus rien d’ouvert');
    assert.strictEqual((await api('GET', '/admin/reports?status=dismissed', A)).json.length, 1);
    assert.strictEqual((await api('POST', '/admin/reports/999999/resolve', A, { action: 'dismiss' })).statut, 404);
});

test('les chiffres de l’instance', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await api('GET', '/admin/stats', A);
    assert.strictEqual(r.statut, 200);
    assert.strictEqual(r.json.totals.users, 2);
    assert.strictEqual(r.json.totals.open_reports, 0);
    assert.ok(r.json.signups.every(s => /^\d{4}-\d{2}-\d{2}$/.test(s.day) && s.n > 0));
});
