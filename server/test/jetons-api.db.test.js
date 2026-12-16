// ============================================================
// INT-03 : jetons d'API personnels, éprouvés en HTTP sur une base jetable —
// portée, échéance, révocation, et ce qu'un jeton ne peut jamais faire.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_jetons';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-jetons-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_jetons');
        await admin.query('CREATE DATABASE inko_test_jetons CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_jetons');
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
        const a = await inscrire('Scripteur'); A = a.token; idA = a.user.id;
        B = (await inscrire('Voisine')).token;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_jetons'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const appel = (jeton, chemin, opts = {}) => fetch(BASE + chemin, {
    ...opts,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton, ...(opts.headers || {}) },
});
const creer = async (session, corps) => appel(session, '/me/api-tokens', { method: 'POST', body: JSON.stringify(corps) });

test('la demande se valide : nom, portée, durée', () => {
    const { lireDemande } = require('../controllers/compte/jetons-api');
    assert.deepStrictEqual(lireDemande({ nom: '  Raccourci  iPhone ', portee: 'lecture', jours: 30 }), { nom: 'Raccourci iPhone', portee: 'lecture', jours: 30 });
    assert.strictEqual(lireDemande({ nom: 'x', portee: 'lecture' }).jours, null);
    assert.ok(lireDemande({ nom: '', portee: 'lecture' }).erreur);
    assert.ok(lireDemande({ nom: 'x', portee: 'admin' }).erreur);
    assert.ok(lireDemande({ nom: 'x', portee: 'ecriture', jours: 12 }).erreur);
});

test('un jeton en lecture lit, n’écrit pas, et ne gère pas le compte', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await creer(A, { nom: 'Domotique', portee: 'lecture', jours: 30 });
    assert.strictEqual(r.status, 201);
    const j = await r.json();
    assert.match(j.jeton, /^inko_pat_[A-Za-z0-9_-]{32}$/);
    assert.strictEqual(j.portee, 'lecture');
    assert.ok(new Date(j.expireLe) > new Date(Date.now() + 29 * 86400000));

    assert.strictEqual((await appel(j.jeton, '/me/favorites')).status, 200);
    const ecrit = await appel(j.jeton, '/me/settings', { method: 'PUT', body: JSON.stringify({ x: 1 }) });
    assert.strictEqual(ecrit.status, 403);
    assert.strictEqual((await ecrit.json()).code, 'PORTEE_LECTURE');
    for (const [m, c] of [['GET', '/me/api-tokens'], ['GET', '/me/opds'], ['GET', '/auth/sessions']]) {
        const x = await appel(j.jeton, c, { method: m });
        assert.strictEqual(x.status, 403, c);
        assert.strictEqual((await x.json()).code, 'JETON_API_INTERDIT', c);
    }
    // Le jeton n'apparaît nulle part en clair : seule son empreinte est gardée.
    const [[ligne]] = await pool.query('SELECT token_hash FROM api_tokens WHERE id = ?', [j.id]);
    assert.notStrictEqual(ligne.token_hash, j.jeton);
    assert.strictEqual(ligne.token_hash.length, 64);
});

test('un jeton en écriture écrit ; révoqué ou expiré, il ne passe plus', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const j = await (await creer(A, { nom: 'Script', portee: 'ecriture' })).json();
    assert.strictEqual(j.expireLe, null);
    const ecrit = await appel(j.jeton, '/me/settings', { method: 'PUT', body: JSON.stringify({ jetonTest: 1 }) });
    assert.strictEqual(ecrit.status, 200);

    const liste = await (await appel(A, '/me/api-tokens')).json();
    assert.ok(liste.some((x) => x.id === j.id && x.nom === 'Script' && !('jeton' in x)));
    // L'autre compte ne voit ni ne révoque les jetons de celui-ci.
    assert.strictEqual((await (await appel(B, '/me/api-tokens')).json()).length, 0);
    assert.strictEqual((await appel(B, '/me/api-tokens/' + j.id, { method: 'DELETE' })).status, 404);

    assert.strictEqual((await appel(A, '/me/api-tokens/' + j.id, { method: 'DELETE' })).status, 200);
    const apres = await appel(j.jeton, '/me/favorites');
    assert.strictEqual(apres.status, 401);
    assert.strictEqual((await apres.json()).code, 'JETON_API_INVALIDE');

    const v = await (await creer(A, { nom: 'Vieux', portee: 'lecture', jours: 7 })).json();
    await pool.query('UPDATE api_tokens SET expires_at = NOW() - INTERVAL 1 MINUTE WHERE id = ?', [v.id]);
    assert.strictEqual((await appel(v.jeton, '/me/favorites')).status, 401);
    assert.ok((await (await appel(A, '/me/api-tokens')).json()).find((x) => x.id === v.id).expire);
});

test('un jeton n’est jamais administrateur', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query("UPDATE users SET role = 'admin' WHERE id = ?", [idA]);
    const j = await (await creer(A, { nom: 'Admin ?', portee: 'ecriture' })).json();
    const r = await appel(j.jeton, '/admin/users');
    assert.ok([403, 404].includes(r.status), String(r.status));
    await pool.query("UPDATE users SET role = 'user' WHERE id = ?", [idA]);
});
