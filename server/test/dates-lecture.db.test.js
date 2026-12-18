// ============================================================
// FIC-14 : début, fin et relectures d'une série, éprouvés en HTTP sur une
// base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_dates_lecture';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-dates-lecture-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_dates_lecture');
        await admin.query('CREATE DATABASE inko_test_dates_lecture CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_dates_lecture');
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_dates_lecture'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};

test('dates : vides au départ, avec ce que la lecture propose', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query("INSERT INTO read_chapters (user_id, manga_id, chapter_id, read_at) VALUES (?, 'd1', 'd1-c1', '2026-03-02 12:00:00'), (?, 'd1', 'd1-c2', '2026-03-05 12:00:00')", [idA, idA]);
    await pool.query("INSERT INTO favorites (user_id, manga_id, title, source, status, status_updated_at) VALUES (?, 'd1', 'Série', 'mangadex', 'completed', '2026-04-10 12:00:00')", [idA]);
    const r = await app('GET', '/me/dates-lecture/d1', A);
    assert.strictEqual(r.statut, 200);
    assert.deepStrictEqual(r.json, { debut: null, fin: null, relectures: 0, suggestion: { debut: '2026-03-02', fin: '2026-04-10' } });
    const autre = await app('GET', '/me/dates-lecture/d1', B);
    assert.deepStrictEqual(autre.json.suggestion, { debut: null, fin: null });
});

test('dates : enregistrées, relues, propres à chaque compte, effacées', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const ok = await app('PUT', '/me/dates-lecture/d1', A, { debut: '2026-03-01', fin: '2026-04-12', relectures: 2 });
    assert.strictEqual(ok.statut, 200);
    const r = await app('GET', '/me/dates-lecture/d1', A);
    assert.deepStrictEqual([r.json.debut, r.json.fin, r.json.relectures], ['2026-03-01', '2026-04-12', 2]);
    assert.strictEqual((await app('GET', '/me/dates-lecture/d1', B)).json.debut, null);
    // Seulement le début : la fin repart à vide.
    await app('PUT', '/me/dates-lecture/d1', A, { debut: '2026-03-01' });
    assert.deepStrictEqual((await app('GET', '/me/dates-lecture/d1', A)).json.fin, null);
    // Tout vide : la ligne disparaît.
    await app('PUT', '/me/dates-lecture/d1', A, { debut: null, fin: null, relectures: 0 });
    const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM dates_lecture WHERE user_id = ?', [idA]);
    assert.strictEqual(n.n, 0);
    await app('PUT', '/me/dates-lecture/d1', A, { relectures: 1 });
    assert.strictEqual((await app('DELETE', '/me/dates-lecture/d1', A)).statut, 200);
    assert.strictEqual((await app('GET', '/me/dates-lecture/d1', A)).json.relectures, 0);
});

test('dates : refuse ce qui ne tient pas', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const refus = async (corps) => (await app('PUT', '/me/dates-lecture/d1', A, corps)).statut;
    assert.strictEqual(await refus({ debut: '2026-02-30' }), 400);
    assert.strictEqual(await refus({ debut: 'hier' }), 400);
    assert.strictEqual(await refus({ debut: '2026-05-01', fin: '2026-04-01' }), 400);
    assert.strictEqual(await refus({ fin: '2999-01-01' }), 400);
    assert.strictEqual(await refus({ relectures: 1000 }), 400);
    assert.strictEqual(await refus({ relectures: -1 }), 400);
    assert.strictEqual((await app('GET', '/me/dates-lecture/d1')).statut, 401);
});

test('dates : suivent le compte dans l’export', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await app('PUT', '/me/dates-lecture/d1', A, { debut: '2026-03-01', relectures: 3 });
    const e = await app('GET', '/me/export', A);
    const lignes = (e.json.tables || e.json.donnees?.tables || {}).dates_lecture || [];
    assert.strictEqual(lignes.length, 1);
    assert.strictEqual(lignes[0].relectures, 3);
});
