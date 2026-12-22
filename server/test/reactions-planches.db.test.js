// ============================================================
// SOC-07 : réagir à une planche, éprouvé en HTTP sur une base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_reactions';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-reactions-'));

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
        await admin.query('DROP DATABASE IF EXISTS inko_test_reactions');
        await admin.query('CREATE DATABASE inko_test_reactions CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_reactions');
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_reactions'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};

const Q = '/me/reactions?manga=m1&source=mangadex&chapitre=c1';
const reagir = (j, page, reaction, extra = {}) => app('PUT', '/me/reactions', j, { mangaId: 'm1', source: 'mangadex', chapitre: 'c1', numero: 1, page, reaction, ...extra });

test('rien ne se voit avant d’avoir lu : ni les planches d’après, ni l’avis sur le chapitre', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    for (const [p, r] of [[2, 'rire'], [9, 'larmes'], [0, 'feu']]) assert.strictEqual((await reagir(B, p, r)).statut, 200);
    await reagir(C, 2, 'rire');
    assert.deepStrictEqual((await app('GET', Q, A)).json, { foyer: true, visibles: true, miennes: {}, autres: [] });
    assert.deepStrictEqual((await app('GET', Q + '&page=5', A)).json.autres, [{ page: 2, reaction: 'rire', membres: ['Voisine', 'Cadette'] }]);
    // La progression enregistrée compte aussi, sans que le lecteur la redise.
    await pool.query("INSERT INTO progress (user_id, manga_id, chapter_id, page) VALUES (?, 'm1', 'c1', 9)", [idA]);
    assert.deepStrictEqual((await app('GET', Q, A)).json.autres.map((x) => x.page), [2, 9]);
    // Chapitre lu : tout, avis sur le chapitre compris.
    await pool.query("INSERT INTO read_chapters (user_id, manga_id, chapter_id) VALUES (?, 'm1', 'c1')", [idA]);
    assert.deepStrictEqual((await app('GET', Q, A)).json.autres.map((x) => [x.page, x.reaction]), [[0, 'feu'], [2, 'rire'], [9, 'larmes']]);
    assert.deepStrictEqual((await app('GET', Q + '&fin=1', C)).json.miennes, { 2: 'rire' });
});

test('une seule réaction par planche : elle se change et se retire', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await reagir(A, 3, 'rire');
    await reagir(A, 3, 'frisson');
    assert.deepStrictEqual((await app('GET', Q, A)).json.miennes, { 3: 'frisson' });
    await reagir(A, 3, undefined);
    assert.deepStrictEqual((await app('GET', Q, A)).json.miennes, {});
    // Le même chapitre chez une autre source est un autre chapitre : ses planches ne sont pas les mêmes.
    assert.deepStrictEqual((await app('GET', Q.replace('mangadex', 'ailleurs'), A)).json.autres, []);
});

test('refusé : réaction inconnue, page impossible, chapitre absent, visiteur', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await reagir(A, 3, 'autre')).statut, 400);
    assert.strictEqual((await reagir(A, -1, 'rire')).statut, 400);
    assert.strictEqual((await reagir(A, 3, 'rire', { chapitre: undefined })).statut, 400);
    assert.strictEqual((await app('GET', '/me/reactions?manga=m1', A)).statut, 400);
    assert.strictEqual((await app('GET', Q)).statut, 401);
    assert.strictEqual((await reagir(null, 3, 'rire')).statut, 401);
});

test('le partage du foyer décide : dire non, c’est ne rien montrer et ne rien voir', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const regler = (id, data) => pool.query('INSERT INTO user_settings (user_id, data) VALUES (?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)', [id, JSON.stringify(data)]);
    await regler(idB, { activite_foyer: 'non' });
    assert.deepStrictEqual((await app('GET', Q, A)).json.autres, [{ page: 2, reaction: 'rire', membres: ['Cadette'] }]);
    const vueB = (await app('GET', Q + '&fin=1', B)).json;
    assert.deepStrictEqual([vueB.visibles, vueB.autres, Object.keys(vueB.miennes).length], [false, [], 3]);
    // Une série rangée dans une catégorie cachée ne se montre pas.
    await regler(idC, { libCatMasquees: ['Privé'] });
    await pool.query("INSERT INTO favorites (user_id, manga_id, source, title, category) VALUES (?, 'm1', 'mangadex', 'T', 'Privé')", [idC]);
    assert.deepStrictEqual((await app('GET', Q, A)).json.autres, []);
    await regler(idB, {}); await regler(idC, {});
    // Un compte sous contrôle parental ne voit que les siennes.
    await pool.query('INSERT INTO controle_parental (user_id, code_hash) VALUES (?, ?)', [idC, 'x']);
    const vueC = (await app('GET', Q + '&fin=1', C)).json;
    assert.deepStrictEqual([vueC.visibles, vueC.autres, vueC.miennes], [true, [], { 2: 'rire' }]);
    // Seul sur le hub : personne à qui le dire.
    await pool.query('UPDATE users SET banned = 1 WHERE id <> ?', [idA]);
    assert.strictEqual((await app('GET', Q, A)).json.foyer, false);
    await pool.query('UPDATE users SET banned = 0');
});

test('effacer sa trace de lecture efface aussi ses réactions, pas celles des autres', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const reste = async (id) => (await pool.query('SELECT COUNT(*) AS n FROM reactions_planches WHERE user_id = ?', [id]))[0][0].n;
    await reagir(B, 1, 'rire', { chapitre: 'c2' });
    assert.strictEqual((await app('DELETE', '/me/history/m1?chapterId=c2', B)).statut, 200);
    assert.strictEqual(await reste(idB), 3);
    assert.strictEqual((await app('POST', '/me/clear-history', B, { days: 1 })).statut, 200);
    assert.strictEqual(await reste(idB), 0);
    await reagir(B, 1, 'rire');
    assert.strictEqual((await app('POST', '/me/clear-history', B, {})).statut, 200);
    assert.deepStrictEqual([await reste(idB), await reste(idC)], [0, 1]);
});
