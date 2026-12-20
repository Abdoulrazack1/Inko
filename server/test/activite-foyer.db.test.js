// ============================================================
// SOC-06 : l'activité du foyer, éprouvée en HTTP
// sur une base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_foyer';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-foyer-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false, A, B, C, idA, idB, idC;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_foyer');
        await admin.query('CREATE DATABASE inko_test_foyer CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_foyer');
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
        const c = await inscrire('Cadette'); C = c.token; idC = c.user.id;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_foyer'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};

const fav = (uid, id, statut, extra = {}) => pool.query(
    `INSERT INTO favorites (user_id, manga_id, source, title, status, status_updated_at, category, archived_at)
     VALUES (?, ?, 'mangadex', ?, ?, NOW() - INTERVAL ? DAY, ?, ?)`,
    [uid, id, 'Titre ' + id, statut, extra.jours || 0, extra.categorie || null, extra.archive ? new Date() : null]);

test('ce que les autres ont commencé ou terminé, sans ce qui doit rester privé', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await fav(idB, 'fin', 'completed', { jours: 1 });
    await fav(idB, 'debut', 'reading', { jours: 0 });
    await fav(idB, 'ancien', 'completed', { jours: 30 });
    await fav(idB, 'prevu', 'planned');
    await fav(idB, 'range', 'completed', { archive: true });
    await fav(idB, 'secret', 'completed', { categorie: 'Jardin secret' });
    await fav(idA, 'moi', 'completed');
    assert.strictEqual((await app('PUT', '/me/settings', B, { libCatMasquees: ['Jardin secret'] })).statut, 200);

    const r = await app('GET', '/me/foyer/activite', A);
    assert.strictEqual(r.statut, 200);
    assert.strictEqual(r.json.actif, true);
    assert.deepStrictEqual(r.json.lignes.map((l) => [l.membre, l.action, l.mangaId]),
        [['Voisine', 'commence', 'debut'], ['Voisine', 'termine', 'fin']]);
    assert.deepStrictEqual(Object.keys(r.json.lignes[0]).sort(), ['action', 'cover', 'le', 'mangaId', 'membre', 'source', 'titre']);
    assert.strictEqual((await app('GET', '/me/foyer/activite')).statut, 401);
});

test('désactivable par chacun, et réciproque ; profil privé et contrôle parental respectés', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    // Voisine dit non : elle disparaît de l'accueil de Lectrice, et ne voit plus rien.
    await app('PUT', '/me/settings', B, { activite_foyer: 'non' });
    assert.deepStrictEqual((await app('GET', '/me/foyer/activite', A)).json.lignes, []);
    const b = (await app('GET', '/me/foyer/activite', B)).json;
    assert.deepStrictEqual([b.actif, b.raison, b.lignes.length], [false, 'refus', 0]);
    // Elle revient sur sa décision (réglage remis à zéro : null retire la clé).
    await app('PUT', '/me/settings', B, { activite_foyer: null });
    assert.strictEqual((await app('GET', '/me/foyer/activite', A)).json.lignes.length, 2);
    // Profil privé : même effet qu'un non.
    await app('PUT', '/me/settings', B, { privacy: { privateProfile: true } });
    assert.deepStrictEqual((await app('GET', '/me/foyer/activite', A)).json.lignes, []);
    await app('PUT', '/me/settings', B, { privacy: { privateProfile: false } });
    // Un compte sous contrôle parental ne voit rien : le hub ne sait pas trier.
    await pool.query("INSERT INTO controle_parental (user_id, classification, code_hash) VALUES (?, 'enfant', 'x')", [idC]);
    const c = (await app('GET', '/me/foyer/activite', C)).json;
    assert.deepStrictEqual([c.actif, c.raison], [false, 'controle']);
    // Banni : il sort du foyer.
    await pool.query('UPDATE users SET banned = 1 WHERE id = ?', [idB]);
    assert.deepStrictEqual((await app('GET', '/me/foyer/activite', A)).json.lignes, []);
});
