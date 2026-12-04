// COV-03 : la passe de fond répare d'elle-même les couvertures absentes ou
// mortes, sans attendre qu'une carte échoue à l'écran. Base jetable,
// obligatoire en CI ; aucune requête réseau (sources et AniList simulées).
'use strict';
process.env.DB_NAME = 'inko_test_couvfond';
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, admin, R, disponible = false, uid;
const BONNE = 'https://images.exemple/bonne.jpg';
const MORTE = 'https://images.exemple/morte.jpg';
const NEUVE = (id) => `https://images.exemple/neuve-${id}.jpg`;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_couvfond');
        await admin.query('CREATE DATABASE inko_test_couvfond CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_couvfond');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        R = require('../lib/reparation-couvertures');
        const [u] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Couv', 'couv@exemple.test', 'x')");
        uid = u.insertId;
        await pool.query(`INSERT INTO favorites (user_id, manga_id, source, title, cover) VALUES
            (?, 'vide', 'fausse', 'Sans couverture', NULL),
            (?, 'blanche', 'fausse', 'Adresse vide', ''),
            (?, 'morte', 'fausse', 'Adresse morte', ?),
            (?, 'saine', 'fausse', 'Adresse saine', ?),
            (?, 'perdue', 'muette', 'Introuvable', NULL)`,
        [uid, uid, uid, MORTE, uid, BONNE, uid]);
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_couvfond'); await admin.end(); } } catch (e) { /* rien */ }
});

const demandees = [];
const deps = (extra = {}) => ({
    source: (id) => (id === 'fausse' ? { async getManga(mid) { demandees.push(mid); return { cover: NEUVE(mid) }; } } : null),
    verifierImage: async (u) => u !== MORTE,
    aniList: async () => [],
    liens: async () => null,
    mortes: [MORTE],
    ...extra,
});

test('absentes et mortes connues sont réparées et enregistrées ; la saine n’est pas touchée', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    R._oublier();
    const r = await R.passeDeFond(pool, deps());
    assert.deepStrictEqual(r, { examinees: 4, reparees: 3, introuvables: 1 });
    assert.ok(!demandees.includes('saine'), 'une couverture qui n’est ni absente ni morte n’est pas examinée');
    const [lignes] = await pool.query('SELECT manga_id, cover FROM favorites WHERE user_id = ? ORDER BY manga_id', [uid]);
    const par = Object.fromEntries(lignes.map(l => [l.manga_id, l.cover]));
    assert.strictEqual(par.vide, NEUVE('vide'));
    assert.strictEqual(par.blanche, NEUVE('blanche'));
    assert.strictEqual(par.morte, NEUVE('morte'));
    assert.strictEqual(par.saine, BONNE);
    assert.strictEqual(par.perdue, null);
    const etat = R.dernierePasse();
    assert.strictEqual(etat.reparees, 3);
    assert.ok(etat.le, 'la page Système affiche l’heure de la dernière passe');
});

test('une œuvre introuvable n’est pas redemandée à la passe suivante', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await R.passeDeFond(pool, deps({ mortes: [] }));
    assert.deepStrictEqual(r, { examinees: 0, reparees: 0, introuvables: 0 });
});

test('la passe est bornée', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const lignes = [];
    for (let i = 0; i < 8; i++) lignes.push([uid, 'lot' + i, 'fausse', 'Lot ' + i, null]);
    await pool.query('INSERT INTO favorites (user_id, manga_id, source, title, cover) VALUES ?', [lignes]);
    const r = await R.passeDeFond(pool, deps({ mortes: [] }), { max: 5 });
    assert.strictEqual(r.examinees, 5);
    const [[n]] = await pool.query("SELECT COUNT(*) AS n FROM favorites WHERE user_id = ? AND manga_id LIKE 'lot%' AND cover IS NULL", [uid]);
    assert.strictEqual(n.n, 3, 'le reste attend la passe suivante');
});

test('deux passes ne se chevauchent pas', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    let lacher;
    const lente = deps({ mortes: [], verifierImage: () => new Promise(r => { lacher = () => r(true); }) });
    const premiere = R.passeDeFond(pool, lente, { max: 1 });
    assert.strictEqual(await R.passeDeFond(pool, deps({ mortes: [] })), null);
    for (let i = 0; i < 50 && !lacher; i++) await new Promise(r => setTimeout(r, 20));
    lacher();
    await premiere;
});

test('en test, la passe planifiée ne part jamais sur le réseau', async () => {
    assert.strictEqual(await R.lancerPasse(), null);
});
