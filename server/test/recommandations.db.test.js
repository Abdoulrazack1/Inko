// ============================================================
// SOC-04 : recommander une série à un membre du foyer, éprouvé en HTTP
// sur une base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_reco';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-reco-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_reco');
        await admin.query('CREATE DATABASE inko_test_reco CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_reco');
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_reco'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};

test('la liste du foyer, puis une recommandation qui arrive chez la destinataire', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const f = await app('GET', '/me/foyer', A);
    assert.strictEqual(f.statut, 200);
    assert.deepStrictEqual(f.json.membres, [{ id: idB, nom: 'Voisine' }]);
    assert.strictEqual((await app('GET', '/me/foyer')).statut, 401);

    const r = await app('POST', '/me/recommandations', A, { destinataire: idB, mangaId: 'rc1', source: 'mangadex', titre: 'Série conseillée', mot: 'Le tome 3 <b>surtout</b>' });
    assert.strictEqual(r.statut, 201);
    const n = (await app('GET', '/me/notifications', B)).json;
    const liste = Array.isArray(n) ? n : (n.notifications || n.items || []);
    const reco = liste.find((x) => x.type === 'recommandation');
    assert.ok(reco, 'la notification est arrivée');
    assert.strictEqual(reco.title, 'Lectrice te recommande « Série conseillée »');
    assert.strictEqual(reco.body, 'Le tome 3 <b>surtout</b>');
    assert.match(reco.link, /serie\.html\?id=rc1&source=mangadex/);
    // Rien chez l'expéditrice.
    const nA = (await app('GET', '/me/notifications', A)).json;
    assert.ok(!(Array.isArray(nA) ? nA : (nA.notifications || nA.items || [])).some((x) => x.type === 'recommandation'));
});

test('refusée à soi-même, à un compte inconnu ou banni, et mal formée', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await app('POST', '/me/recommandations', A, { destinataire: idA, mangaId: 'rc1' })).statut, 400);
    assert.strictEqual((await app('POST', '/me/recommandations', A, { destinataire: 999999, mangaId: 'rc1' })).statut, 404);
    assert.strictEqual((await app('POST', '/me/recommandations', A, { destinataire: idB })).statut, 400);
    assert.strictEqual((await app('POST', '/me/recommandations', A, { destinataire: idB, mangaId: 'rc1', mot: 'x'.repeat(281) })).statut, 400);
    await pool.query('UPDATE users SET banned = 1 WHERE id = ?', [idB]);
    try {
        assert.strictEqual((await app('POST', '/me/recommandations', A, { destinataire: idB, mangaId: 'rc1' })).statut, 404);
        assert.deepStrictEqual((await app('GET', '/me/foyer', A)).json.membres, []);
    } finally { await pool.query('UPDATE users SET banned = 0 WHERE id = ?', [idB]); }
});

test('DEC-08 : une alerte de recherche devient une notification pour soi', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const corps = { nom: 'Seinen terminés', nombre: 2, lien: '/recherche.html?q=berserk&st=completed', exemples: ['A', 'B'] };
    assert.strictEqual((await app('POST', '/me/recherches/alerte', A, corps)).statut, 201);
    const n = (await app('GET', '/me/notifications', A)).json;
    const a = (Array.isArray(n) ? n : (n.notifications || n.items || [])).find((x) => x.type === 'recherche_alerte');
    assert.ok(a);
    assert.strictEqual(a.title, '« Seinen terminés » : 2 nouveautés');
    assert.strictEqual(a.link, corps.lien);
    assert.strictEqual((await app('POST', '/me/recherches/alerte', A, { ...corps, lien: 'https://x.test/' })).statut, 400);
    assert.strictEqual((await app('POST', '/me/recherches/alerte', A, { ...corps, nombre: 0 })).statut, 400);
    assert.strictEqual((await app('POST', '/me/recherches/alerte', null, corps)).statut, 401);
});
