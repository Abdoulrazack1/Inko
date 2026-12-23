// TST-02 — le contrat de CHAQUE route annoncée dans openapi.json, sans en
// citer une seule : une route ajoutée demain est couverte sans rien écrire.
//   a) sans jeton, une route protégée répond 401 ou 403 ;
//   b) avec un jeton et un corps vide, jamais 500 ;
//   c) avec des corps et des identifiants absurdes, jamais 500.
// Un 500 veut dire « une saisie a fait planter le serveur ». Tirage à graine
// fixe : un échec se rejoue à l'identique.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
// Rien ne sort du dossier du test : ni secret, ni sauvegarde, ni catalogue.
const DOSSIER = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-contrat-'));
const sous = (n) => path.join(DOSSIER, n);
Object.assign(process.env, {
    DB_NAME: 'inko_test_contrat', NODE_ENV: 'test', APPDATA: DOSSIER, BACKUP_DIR: sous('backups'), BACKUP_COPIE_DIR: '',
    LIST_CACHE_DIR: sous('listes'), INKO_UPLOADS_DIR: sous('uploads'), INKO_LOG_DIR: sous('logs'), INKO_CATALOGUES_DIR: sous('catalogues'),
    JWT_SECRET: process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex'),
});
delete process.env.APP_VERSION;

const { test, before, after } = require('node:test');
const assert = require('node:assert');

// Le réseau est coupé : une source doit échouer proprement, pas répondre.
const local = (h) => /^(localhost|127\.0\.0\.1|\[?::1\]?)$/.test(String(h || 'localhost').split(':')[0]) || /::1/.test(String(h));
const refus = () => Object.assign(new Error('réseau coupé pendant ce test'), { code: 'ENETUNREACH' });
for (const m of [require('http'), require('https')]) {
    const vrai = m.request;
    m.request = function (a, b, c) {
        const o = typeof a === 'string' ? new URL(a) : a;
        if (local(o.hostname || o.host)) return vrai.call(m, a, b, c);
        const r = new (require('events'))();
        Object.assign(r, { write() {}, end() { setImmediate(() => r.emit('error', refus())); return r; }, destroy() { return r; }, abort() {}, setTimeout() { return r; }, setHeader() {}, flushHeaders() {}, setNoDelay() {}, setSocketKeepAlive() {} });
        return r;
    };
    m.get = (...x) => { const r = m.request(...x); r.end(); return r; };
}
const vraiFetch = global.fetch;
global.fetch = (u, o) => (local(new URL(typeof u === 'string' ? u : u.url || u).hostname) ? vraiFetch(u, o) : Promise.reject(refus()));

// Routes qui agissent hors de la base : jamais appelées avec un jeton.
const HORS = new Map([
    ['POST /app/update', 'télécharge et lance un installeur'],
    ['POST /app/avant-fermeture', 'prépare l’arrêt du serveur'],
    ['POST /extensions/update', 'réécrit les extensions du dépôt'],
    ['POST /extensions/{id}/uninstall', 'efface une extension du dépôt'],
    ['POST /extensions/{id}/reinstall', 'réécrit une extension du dépôt'],
    ['PUT /auth/google-config', 'écrit server/config'],
    ['PUT /anilist/config', 'écrit server/config'],
    ['GET /me/events', 'flux ouvert en continu'],
    ['GET /me/remote/stream', 'flux ouvert en continu'],
    ['POST /auth/logout', 'détruit le jeton du test'],
    ['DELETE /auth/sessions/others', 'détruit le jeton du test'],
]);

const SPEC = require('../openapi.json');
const ROUTES = Object.entries(SPEC.paths).flatMap(([p, v]) => Object.entries(v).map(([m, o]) => ({ nom: `${m.toUpperCase()} ${p}`, m: m.toUpperCase(), p, protegee: !['optionnelle', undefined, 'aucune'].includes(o['x-auth']) })));

// Générateur à graine (mulberry32).
let g = +process.env.GRAINE || 20261212;
const alea = () => { g = (g + 0x6D2B79F5) | 0; let t = Math.imul(g ^ (g >>> 15), 1 | g); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const parmi = (l) => l[Math.floor(alea() * l.length)];
const VALEURS = [null, true, false, 0, -1, 1.5, 1e308, '', ' ', 'x', 'a'.repeat(5000), '😀\u0000', "'; DROP TABLE users; --", '<img src=x onerror=alert(1)>', '../../etc/passwd',
    'javascript:alert(1)', '2026-13-45T99:99:99Z', [], [null], [[]], [{}], {}, { a: { b: [] } }, { length: -1 }];
const CLES = [...new Set(fs.readdirSync(path.join(__dirname, '..', 'controllers'), { recursive: true }).filter((f) => f.endsWith('.js')).flatMap((f) => [...fs.readFileSync(path.join(__dirname, '..', 'controllers', f), 'utf8')
    .matchAll(/req\.(?:body|query)\??\.(\w+)|(?:const|let) \{([^}]*)\} = req\.(?:body|query)/g)].flatMap((m) => (m[1] ? [m[1]] : m[2].split(',').map((x) => x.split(/[:=]/)[0].trim())))))].filter((x) => /^\w+$/.test(x));
const IDS = ['x', '0', '-1', '99999999999999999999', '%00', "a'b", '%F0%9F%98%80', '..%2F..%2Fpackage.json', 'a'.repeat(300)];

let pool, admin, serveur, BASE, jeton, disponible = false;

async function creerCompte() {
    const r = await api('POST', '/auth/register', { corps: { username: 'C' + crypto.randomBytes(4).toString('hex'), email: crypto.randomBytes(6).toString('hex') + '@exemple.test', password: 'Phrase-' + crypto.randomBytes(12).toString('hex') } });
    assert.ok(r.json && r.json.token, 'compte de test : ' + r.statut);
    // Administrateur : sinon 22 routes répondraient 403 sans être éprouvées.
    await admin.query("UPDATE users SET role = 'admin'");
    return r.json.token;
}
let n = 0;
async function api(methode, chemin, { corps, auth } = {}) {
    const c = new AbortController();
    const garde = setTimeout(() => c.abort(), 20000);
    try {
        const r = await vraiFetch(BASE + chemin, {
            method: methode, redirect: 'manual', signal: c.signal,
            // Une adresse par requête : on éprouve les routes, pas le limiteur.
            headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.${(++n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`, ...(auth ? { Authorization: 'Bearer ' + auth } : {}) },
            body: methode === 'GET' || corps === undefined ? undefined : JSON.stringify(corps),
        });
        const t = await r.text();
        let json = null; try { json = JSON.parse(t); } catch (e) { /* pas du JSON */ }
        return { statut: r.status, json, t };
    } finally { clearTimeout(garde); }
}

const rejets = [];
process.on('unhandledRejection', (e) => rejets.push(e));

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_contrat; CREATE DATABASE inko_test_contrat CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_contrat');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
        return;
    }
    ({ pool } = require('../config/db'));
    await require('../db/migrate').ensureSchema();
    const express = require('express');
    const app = express();
    app.set('trust proxy', 1);
    app.use(express.json({ limit: '2mb' }));
    app.use('/api', require('../routes'));
    const { notFound, errorHandler } = require('../middleware/errorHandler');
    app.use('/api', notFound);
    app.use(errorHandler);
    await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
    // Une route lente laisse les autres connexions au repos plus de cinq secondes :
    // le serveur les fermait au moment où l'essai suivant les reprenait (ECONNRESET).
    serveur.keepAliveTimeout = 60000;
    BASE = `http://127.0.0.1:${serveur.address().port}/api`;
    jeton = await creerCompte();
    disponible = true;
});
after(async () => {
    if (serveur) { serveur.closeAllConnections?.(); await new Promise((ok) => serveur.close(ok)); }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_contrat'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(DOSSIER, { recursive: true, force: true });
});

const remplir = (p, id) => p.replace(/\{\w+\}/g, () => (id === undefined ? 'x' : id));
const plante = (r) => r.statut === 500;

test('les routes exclues existent toujours', () => {
    assert.deepStrictEqual([...HORS.keys()].filter((k) => !ROUTES.some((r) => r.nom === k)), []);
});

test('sans jeton, toute route protégée refuse', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const ouvertes = [];
    assert.ok(ROUTES.filter((x) => x.protegee).length > 120, 'le champ x-auth est bien lu');
    for (const r of ROUTES.filter((x) => x.protegee)) {
        const { statut } = await api(r.m, remplir(r.p, '1'), { corps: {} });
        if (statut !== 401 && statut !== 403) ouvertes.push(`${r.nom} → ${statut}`);
    }
    assert.deepStrictEqual(ouvertes, []);
});

test('avec un jeton et un corps vide, jamais 500', { timeout: 180000 }, async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const pannes = [];
    for (const r of ROUTES.filter((x) => !HORS.has(x.nom))) {
        for (const corps of r.m === 'GET' ? [undefined] : [undefined, {}, []]) {
            const x = await api(r.m, remplir(r.p), { corps, auth: jeton });
            if (plante(x)) pannes.push(`${r.nom} ${JSON.stringify(corps)} → ${x.t.slice(0, 120)}`);
        }
    }
    assert.deepStrictEqual(pannes, []);
});

test('avec des corps et des identifiants absurdes, jamais 500', { timeout: 900000 }, async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const pannes = new Map();
    let limites = 0, total = 0;
    for (const r of ROUTES.filter((x) => !HORS.has(x.nom))) {
        for (let i = 0; i < (+process.env.TIRAGES || 12); i++) {
            const corps = Object.fromEntries(Array.from({ length: 45 }, () => [parmi(CLES), parmi(VALEURS)]));
            const id = parmi(IDS);
            const q = r.m === 'GET' ? '?' + Array.from({ length: 4 }, () => { const v = parmi(VALEURS); return encodeURIComponent(parmi(CLES)) + '=' + encodeURIComponent((typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 200)); }).join('&') : '';
            let x = await api(r.m, remplir(r.p, id) + q, { corps, auth: jeton });
            total++;
            if (x.statut === 429) limites++;
            if (x.statut === 401 && r.protegee) { jeton = await creerCompte(); x = await api(r.m, remplir(r.p, id) + q, { corps, auth: jeton }); }
            if (plante(x) && !pannes.has(r.nom)) pannes.set(r.nom, `${r.nom} id=${id.slice(0, 30)} ${(q || JSON.stringify(corps)).slice(0, 400)} → ${x.t.slice(0, 160)}`);
        }
    }
    assert.deepStrictEqual([...pannes.values()], []);
    assert.ok(limites < total / 20, `le limiteur a masqué ${limites} réponses sur ${total}`);
    assert.deepStrictEqual(rejets.map((e) => String((e && e.stack) || e).slice(0, 300)), [], 'aucune promesse abandonnée');
});

test('un objet qui redéfinit toString ou le prototype est refusé, où qu’il soit', async (t) => {
    const { piege } = require('../middleware/saisie');
    assert.equal(piege(JSON.parse('{"a":[{"__proto__":{"admin":true}}]}')), true);
    assert.equal(piege({ a: { b: 'toString' }, liste: [1, null, 'x'] }), false);
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await api('POST', '/me/categories/rename', { corps: { from: { toString: 1 }, to: 'x' }, auth: jeton });
    assert.deepStrictEqual([r.statut, r.json.code], [400, 'SAISIE_INVALIDE']);
    const m = await api('POST', '/auth/login', { corps: { email: 'a@exemple.test', password: { a: 1 } } });
    assert.equal(m.statut, 400);
});
