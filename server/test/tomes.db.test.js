// test/tomes.db.test.js — la collection papier (BIB-17)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_tomes';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-tomes-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_tomes');
        await admin.query('CREATE DATABASE inko_test_tomes CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_tomes');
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_tomes'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};

const T1 = { source: 'mangadex', title: 'Berserk', cover: 'https://exemple.test/b.jpg' };

test('ISBN : 10 ou 13 chiffres, tirets admis, clé vérifiée', () => {
    const { _isbn13: isbn } = require('../controllers/compte/tomes');
    assert.strictEqual(isbn('978-2-7234-8852-5'), '9782723488525');
    assert.strictEqual(isbn('2723488527'), '9782723488525');
    assert.strictEqual(isbn('080442957X'), '9780804429573');
    for (const faux of ['9782723488526', '3760000000000', 'abc', '', null]) assert.strictEqual(isbn(faux), null, String(faux));
});

test('poser des tomes, compléter un seul champ, en retirer', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    let r = await app('PUT', '/me/tomes/m1', A, { ...T1, total: 5, poser: [{ numero: 1 }, { numero: 2, prix: 6.95, isbn: '978-2-7234-8852-5' }, { numero: 4 }] });
    assert.strictEqual(r.statut, 200, JSON.stringify(r.json));
    assert.deepStrictEqual(r.json.tomes.map((x) => x.numero), [1, 2, 4]);
    r = await app('PUT', '/me/tomes/m1', A, { poser: [{ numero: 2, preteA: ' Léa ', preteLe: '2026-12-01' }], oter: [4] });
    assert.deepStrictEqual(r.json.tomes[1], { numero: 2, prix: 6.95, preteA: 'Léa', preteLe: '2026-12-01', isbn: '9782723488525', acheteLe: null });
    assert.strictEqual(r.json.total, 5, 'le total reste quand on ne l’envoie pas');
    r = await app('PUT', '/me/tomes/m1', A, { poser: [{ numero: 2, preteA: null }] });
    assert.strictEqual(r.json.tomes[1].preteLe, null, 'rendu : la date du prêt part avec');
    const tout = await app('GET', '/me/tomes', A);
    assert.deepStrictEqual(tout.json.map((s) => [s.mangaId, s.title, s.total, s.tomes.length]), [['m1', 'Berserk', 5, 2]]);
    assert.deepStrictEqual((await app('GET', '/me/tomes', B)).json, [], 'chacun sa collection');
    assert.deepStrictEqual((await app('GET', '/me/tomes/m1', B)).json.tomes, []);
});

test('une saisie fausse ne range rien', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    for (const poser of [[{ numero: 1000 }], [{ numero: 1.5 }], [{ numero: 1, prix: -2 }], [{ numero: 1, isbn: '9782723488526' }], [{ numero: 1, preteLe: '2026-02-31' }], [{}]]) {
        assert.strictEqual((await app('PUT', '/me/tomes/m9', A, { poser })).statut, 400, JSON.stringify(poser));
    }
    assert.strictEqual((await app('GET', '/me/tomes', A)).json.length, 1);
    assert.strictEqual((await app('GET', '/me/tomes')).statut, 401);
});

test('le dernier tome retiré, la série quitte la collection', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await app('PUT', '/me/tomes/m2', A, { ...T1, title: 'Autre', poser: [{ numero: 1 }] });
    const r = await app('PUT', '/me/tomes/m2', A, { oter: [1] });
    assert.deepStrictEqual(r.json.tomes, []);
    assert.deepStrictEqual((await app('GET', '/me/tomes', A)).json.map((s) => s.mangaId), ['m1']);
});

test('changer de source emporte les tomes et les dates ; annuler les ramène', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const M = require('../lib/migration-sources');
    await pool.query("INSERT INTO favorites (user_id, manga_id, title, source) VALUES (?, 'm1', 'Berserk', 'mangadex')", [idA]);
    await app('PUT', '/me/dates-lecture/m1', A, { debut: '2026-03-01' });
    const etat = async (id) => { const s = (await app('GET', '/me/tomes/' + id, A)).json; return [s.source, s.tomes.map((x) => x.numero), (await app('GET', '/me/dates-lecture/' + id, A)).json.debut]; };
    const m = await M.migrer(idA, { source: 'mangadex', mangaId: 'm1' }, { source: 'autre', mangaId: 'n1', titre: 'Berserk' }, ['favori'], []);
    assert.deepStrictEqual(await etat('n1'), ['autre', [1, 2], '2026-03-01']);
    assert.deepStrictEqual(await etat('m1'), [null, [], null]);
    await app('PUT', '/me/tomes/n1', A, { poser: [{ numero: 3 }] });
    await M.annuler(idA, m.id);
    assert.deepStrictEqual(await etat('m1'), ['mangadex', [1, 2, 3], '2026-03-01'], 'un tome acheté depuis reste');
    assert.deepStrictEqual(await etat('n1'), [null, [], null]);
});
