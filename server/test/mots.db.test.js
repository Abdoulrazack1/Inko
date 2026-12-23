// ============================================================
// STA-10 : garder un mot et le revoir, éprouvé en HTTP sur une base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_mots';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-mots-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { apres, plusTard, jourDe, PALIERS } = require('../lib/mots');

let pool, admin, serveur, BASE, disponible = false, A, B;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_mots');
        await admin.query('CREATE DATABASE inko_test_mots CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_mots');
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
        const inscrire = async (u) => (await (await fetch(BASE + '/auth/register', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: u, email: u.toLowerCase() + '@exemple.test', password: 'Phrase-' + require('crypto').randomBytes(12).toString('hex') }),
        })).json()).token;
        A = await inscrire('Lectrice');
        B = await inscrire('Voisine');
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS) throw e;
        console.log('MySQL indisponible, tests ignorés :', e.message);
    }
});
after(async () => {
    if (serveur) await new Promise((ok) => serveur.close(ok));
    if (pool) await pool.end();
    if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_mots'); await admin.end(); }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

async function api(jeton, methode, chemin, corps) {
    const r = await fetch(BASE + chemin, {
        method: methode, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton },
        body: corps ? JSON.stringify(corps) : undefined,
    });
    return { statut: r.status, json: await r.json() };
}
const adresse = (langue, mot) => `/me/mots/${langue}/${encodeURIComponent(mot)}`;
const AUJOURDHUI = jourDe();

test('l’attente s’allonge à chaque bonne réponse et s’arrête au dernier palier', () => {
    let etape = 0;
    const vues = PALIERS.map(() => { const r = apres(etape, 'su'); etape = r.etape; return r.jours; });
    assert.deepStrictEqual(vues, PALIERS);
    assert.deepStrictEqual(apres(PALIERS.length, 'su'), { etape: PALIERS.length, jours: 180 });
    assert.deepStrictEqual(apres(0, 'facile'), { etape: 2, jours: 3 });
    assert.deepStrictEqual(apres(5, 'encore'), { etape: 0, jours: 0 });
});

test('le jour d’une réponse donnée hors ligne fait foi, jamais un jour à venir', () => {
    assert.strictEqual(jourDe('2026-02-03'), '2026-02-03');
    assert.strictEqual(jourDe('2999-01-01'), AUJOURDHUI);
    assert.strictEqual(jourDe('n’importe quoi'), AUJOURDHUI);
    assert.strictEqual(jourDe('2026-13-45'), AUJOURDHUI);
    assert.strictEqual(plusTard('2026-12-31', 1), '2027-01-01');
});

test('garder un mot : il revient le lendemain, une seule fois par langue', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await api(A, 'POST', '/me/mots', { mot: '  chafouin ', langue: 'fr-FR', phrase: 'Un sourire\n chafouin.', titre: 'Un', source: 'gutenberg', mangaId: '12', chapterId: 'c1', chapitre: 3 });
    assert.strictEqual(r.statut, 200);
    assert.strictEqual(r.json.deja, false);
    assert.strictEqual(r.json.mot.mot, 'chafouin');
    assert.strictEqual(r.json.mot.langue, 'fr');
    assert.strictEqual(r.json.mot.phrase, 'Un sourire chafouin.');
    assert.strictEqual(r.json.mot.du, plusTard(AUJOURDHUI, 1));
    assert.deepStrictEqual(r.json.mot.attente, { su: 1, facile: 3 });
    // Une seconde fois : la phrase d'origine reste, le sens qui manquait arrive.
    const bis = await api(A, 'POST', '/me/mots', { mot: 'chafouin', langue: 'fr', phrase: 'Autre phrase.', definition: 'Rusé et sournois.' });
    assert.strictEqual(bis.json.deja, true);
    assert.strictEqual(bis.json.mot.phrase, 'Un sourire chafouin.');
    assert.strictEqual(bis.json.mot.definition, 'Rusé et sournois.');
    // Les accents et la langue distinguent deux mots.
    for (const [mot, langue] of [['pêche', 'fr'], ['péché', 'fr'], ['chafouin', 'en']]) await api(A, 'POST', '/me/mots', { mot, langue });
    assert.strictEqual((await api(A, 'GET', '/me/mots')).json.mots.length, 4);
    assert.strictEqual((await api(B, 'GET', '/me/mots')).json.mots.length, 0);
    assert.strictEqual((await api(A, 'POST', '/me/mots', { mot: ' … ' })).statut, 400);
    assert.strictEqual((await api(A, 'POST', '/me/mots', {})).statut, 400);
});

test('revoir : su recule la date, encore la ramène, en avance rien ne bouge', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await api(A, 'POST', '/me/mots', { mot: 'vélin', langue: 'fr', du: '2026-01-10' });
    const u = adresse('fr', 'vélin');
    let m = (await api(A, 'POST', u + '/revoir', { reponse: 'su' })).json.mot;
    assert.deepStrictEqual([m.etape, m.du, m.vus], [1, plusTard(AUJOURDHUI, 1), 1]);
    m = (await api(A, 'POST', u + '/revoir', { reponse: 'facile' })).json.mot;
    assert.deepStrictEqual([m.etape, m.du, m.vus], [1, plusTard(AUJOURDHUI, 1), 2], 'revu avant son jour');
    m = (await api(A, 'POST', u + '/revoir', { reponse: 'encore' })).json.mot;
    assert.deepStrictEqual([m.etape, m.du], [0, AUJOURDHUI]);
    // Une réponse donnée il y a trois jours, reçue seulement maintenant.
    await api(A, 'POST', '/me/mots', { mot: 'serein', langue: 'fr', du: '2026-01-10' });
    m = (await api(A, 'POST', adresse('fr', 'serein') + '/revoir', { reponse: 'su', jour: plusTard(AUJOURDHUI, -3) })).json.mot;
    assert.strictEqual(m.du, plusTard(AUJOURDHUI, -2));
    assert.strictEqual((await api(A, 'POST', u + '/revoir', { reponse: 'peut-être' })).statut, 400);
    assert.strictEqual((await api(B, 'POST', u + '/revoir', { reponse: 'su' })).statut, 404, 'le mot d’un autre');
});

test('écrire le sens, supprimer, puis revenir là où l’on en était', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const u = adresse('fr', 'aujourd’hui / demain');
    await api(A, 'POST', '/me/mots', { mot: 'aujourd’hui / demain', langue: 'fr' });
    assert.strictEqual((await api(A, 'PUT', u, { definition: 'Un jour ou l’autre.' })).json.mot.definition, 'Un jour ou l’autre.');
    assert.strictEqual((await api(B, 'PUT', u, { definition: 'Non.' })).statut, 404);
    assert.strictEqual((await api(B, 'DELETE', u)).json.ok, false);
    assert.strictEqual((await api(A, 'DELETE', u)).json.ok, true);
    const m = (await api(A, 'POST', '/me/mots', { mot: 'aujourd’hui / demain', langue: 'fr', etape: 4, du: '2027-03-01' })).json.mot;
    assert.deepStrictEqual([m.etape, m.du], [4, '2027-03-01']);
});

test('les mots voyagent avec l’export du compte', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const photo = await api(A, 'GET', '/me/export');
    const mots = photo.json.tables.mots_rencontres;
    assert.ok(mots.some((m) => m.mot === 'chafouin' && m.definition === 'Rusé et sournois.'));
    const r = await api(B, 'POST', '/me/import', photo.json);
    assert.strictEqual(r.statut, 200, JSON.stringify(r.json));
    const de = async (j) => (await api(j, 'GET', '/me/mots')).json.mots.map((m) => [m.langue, m.mot, m.etape, m.du]);
    assert.deepStrictEqual(await de(B), await de(A));
});
