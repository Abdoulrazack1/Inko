// ============================================================
// CPT-12 : double authentification (TOTP) et codes de secours, éprouvés en HTTP
// sur une base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_2fa';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-2fa-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false, A, B, idA, idB, mdpA;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_2fa');
        await admin.query('CREATE DATABASE inko_test_2fa CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_2fa');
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
        mdpA = mdp();
        const a = await (await fetch(BASE + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Lectrice', email: 'lectrice@exemple.test', password: mdpA }) })).json();
        A = a.token; idA = a.user.id;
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_2fa'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};

const T = require('../lib/totp');
const connexion = (corps) => app('POST', '/auth/login', null, { email: 'lectrice@exemple.test', password: mdpA, ...corps });

test('activer : QR, premier code, dix codes de secours ; le secret est chiffré en base', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.deepStrictEqual((await app('GET', '/me/2fa', A)).json, { actif: false, codesRestants: 0 });
    const p = await app('POST', '/me/2fa/preparer', A, {});
    assert.strictEqual(p.statut, 200);
    assert.match(p.json.secret, /^[A-Z2-7]{32}$/);
    assert.match(p.json.uri, /^otpauth:\/\/totp\/Inko:Lectrice\?secret=[A-Z2-7]{32}&issuer=Inko/);
    const [[u]] = await pool.query('SELECT totp_secret, totp_actif FROM users WHERE id = ?', [idA]);
    assert.ok(u.totp_secret.startsWith('enc:v1:'), 'jamais en clair');
    assert.strictEqual(u.totp_actif, 0, 'pas actif avant le premier code');
    // Tant que ce n'est pas actif, le mot de passe suffit.
    assert.strictEqual((await connexion({})).statut, 200);

    assert.strictEqual((await app('POST', '/me/2fa/activer', A, { code: '000000' })).json.code, 'TOTP_INVALIDE');
    const premier = T.code(p.json.secret);
    const r = await app('POST', '/me/2fa/activer', A, { code: premier });
    assert.strictEqual(r.statut, 200);
    assert.strictEqual(r.json.codes.length, 10);
    assert.match(r.json.codes[0], /^[a-z2-9]{5}-[a-z2-9]{5}$/);
    const [[v]] = await pool.query('SELECT totp_secours FROM users WHERE id = ?', [idA]);
    assert.ok(!v.totp_secours.includes(r.json.codes[0].replace('-', '')), 'seulement des empreintes');
    global.__secret = p.json.secret; global.__codes = r.json.codes; global.__premier = premier;
});

test('se connecter demande le code ; un code ne sert qu’une fois ; un code de secours non plus', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const secret = global.__secret, codes = global.__codes;
    const sans = await connexion({});
    assert.deepStrictEqual([sans.statut, sans.json.code, sans.json.token], [401, 'TOTP_REQUIS', undefined]);
    // Le code de l'activation est déjà consommé : rejoué, il est refusé.
    assert.strictEqual((await connexion({ code: global.__premier })).json.code, 'TOTP_INVALIDE');
    // Le pas suivant (horloge du téléphone en avance de 30 s) passe, une fois.
    const suivant = T.codePas(secret, T.pasDe() + 1);   // toujours après le pas de l'activation
    const ok = await connexion({ code: suivant });
    assert.strictEqual(ok.statut, 200);
    assert.ok(ok.json.token);
    assert.strictEqual((await connexion({ code: suivant })).statut, 401);
    // Un code de secours, tapé avec des espaces et en majuscules, une fois.
    assert.strictEqual((await connexion({ code: ' ' + codes[0].toUpperCase().replace('-', ' ') })).statut, 200);
    assert.strictEqual((await connexion({ code: codes[0] })).statut, 401);
    assert.deepStrictEqual((await app('GET', '/me/2fa', A)).json, { actif: true, codesRestants: 9 });
    // Les échecs sont notés dans le journal de connexion du compte.
    const [[j]] = await pool.query("SELECT COUNT(*) AS n FROM connexions_journal WHERE user_id = ? AND methode = 'code-2fa' AND reussie = 0", [idA]);
    assert.ok(Number(j.n) >= 3);
});

test('refaire les codes et désactiver demandent un code ; l’administrateur peut rouvrir la porte', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const codes = global.__codes;
    assert.strictEqual((await app('POST', '/me/2fa/secours', A, { code: '123456' })).statut, 400);
    const n = await app('POST', '/me/2fa/secours', A, { code: codes[1] });
    assert.strictEqual(n.json.codes.length, 10);
    assert.strictEqual((await connexion({ code: codes[2] })).statut, 401, 'les anciens codes ne marchent plus');
    assert.strictEqual((await app('POST', '/me/2fa/desactiver', A, { code: n.json.codes[0] })).statut, 200);
    assert.deepStrictEqual((await app('GET', '/me/2fa', A)).json, { actif: false, codesRestants: 0 });
    assert.strictEqual((await connexion({})).statut, 200);

    // Réactivée, puis retirée par l'administrateur (téléphone et codes perdus).
    const p = await app('POST', '/me/2fa/preparer', A, {});
    await app('POST', '/me/2fa/activer', A, { code: T.code(p.json.secret) });
    assert.strictEqual((await app('DELETE', `/admin/users/${idA}/2fa`, B)).statut, 403, 'pas n’importe qui');
    await pool.query("UPDATE users SET role = 'admin' WHERE id = ?", [idB]);
    assert.strictEqual((await app('DELETE', `/admin/users/${idA}/2fa`, B)).statut, 200);
    assert.strictEqual((await connexion({})).statut, 200);
    delete global.__secret; delete global.__codes; delete global.__premier;
});
