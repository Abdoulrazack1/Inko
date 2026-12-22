// FEA-30 : les notifications relayées vers ntfy, Gotify ou un webhook, pour
// les administrateurs seulement. Un vrai serveur HTTP local reçoit les
// requêtes ; base jetable.
'use strict';
process.env.DB_NAME = 'inko_test_sortantes';
process.env.NODE_ENV = 'test';
// Clés VAPID de test : sendPush ne doit ni lire ni écrire celles de la machine.
{ const k = require('web-push').generateVAPIDKeys(); process.env.VAPID_PUBLIC_KEY = k.publicKey; process.env.VAPID_PRIVATE_KEY = k.privateKey; }

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

let pool, admin, disponible = false, idAdmin, idMembre, recepteur, URL_RECEPTEUR;
const recues = [];

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_sortantes');
        await admin.query('CREATE DATABASE inko_test_sortantes CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_sortantes');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const [a] = await pool.query("INSERT INTO users (username, email, password_hash, role) VALUES ('Proprio', 'proprio@exemple.test', 'x', 'admin')");
        const [m] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Invite', 'invite@exemple.test', 'x')");
        idAdmin = a.insertId; idMembre = m.insertId;
        recepteur = http.createServer((req, res) => {
            let corps = '';
            req.on('data', d => { corps += d; });
            req.on('end', () => { recues.push({ url: req.url, headers: req.headers, corps }); res.writeHead(200); res.end('{}'); });
        });
        await new Promise(ok => recepteur.listen(0, '127.0.0.1', ok));
        URL_RECEPTEUR = `http://127.0.0.1:${recepteur.address().port}`;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (recepteur) await new Promise(ok => recepteur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_sortantes'); await admin.end(); } } catch (e) { /* rien */ }
});

const S = require('../lib/notif-sortantes');
const NOTIF = { title: 'Nouveau chapitre', body: 'Berserk · Chap. 375', link: '/serie.html?id=b', type: 'chapter' };
function regler(format, jeton) {
    process.env.NOTIF_SORTANTE_URL = URL_RECEPTEUR + '/canal';
    process.env.NOTIF_SORTANTE_FORMAT = format;
    if (jeton) process.env.NOTIF_SORTANTE_JETON = jeton; else delete process.env.NOTIF_SORTANTE_JETON;
}

test('sans réglage : rien ne part', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    delete process.env.NOTIF_SORTANTE_URL;
    recues.length = 0;
    assert.deepStrictEqual(await S.relayer(pool, idAdmin, NOTIF), { envoye: false, raison: 'non configuré' });
    assert.strictEqual(recues.length, 0);
});

test('webhook JSON, pour l’administrateur', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    regler('json', 'secret-webhook');
    recues.length = 0;
    const r = await S.relayer(pool, idAdmin, NOTIF);
    assert.strictEqual(r.envoye, true);
    assert.strictEqual(recues[0].headers.authorization, 'Bearer secret-webhook');
    assert.deepStrictEqual(JSON.parse(recues[0].corps), { title: 'Nouveau chapitre', body: 'Berserk · Chap. 375', link: '/serie.html?id=b', type: 'chapter', source: 'inko' });
});

test('les lectures d’un membre ne partent jamais dans le canal de l’instance', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    regler('json');
    recues.length = 0;
    assert.deepStrictEqual(await S.relayer(pool, idMembre, NOTIF), { envoye: false, raison: 'compte non administrateur' });
    assert.strictEqual(recues.length, 0);
});

test('ntfy : texte, titre en en-tête, pas de lien relatif', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    regler('ntfy', 'tk_ntfy');
    recues.length = 0;
    await S.relayer(pool, idAdmin, NOTIF);
    const r = recues[0];
    assert.strictEqual(r.corps, 'Berserk · Chap. 375');
    // ntfy lit un titre encodé selon la RFC 2047 ; en %20, il s'affichait tel quel.
    assert.strictEqual(r.headers.title, `=?UTF-8?B?${Buffer.from('Nouveau chapitre').toString('base64')}?=`);
    assert.strictEqual(r.headers.authorization, 'Bearer tk_ntfy');
    assert.strictEqual(r.headers.click, undefined, 'un chemin du hub ne s’ouvrirait nulle part');
});

test('Gotify : message JSON et clé d’application', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    regler('gotify', 'cle-gotify');
    recues.length = 0;
    await S.relayer(pool, idAdmin, NOTIF);
    assert.strictEqual(recues[0].headers['x-gotify-key'], 'cle-gotify');
    assert.deepStrictEqual(JSON.parse(recues[0].corps), { title: 'Nouveau chapitre', message: 'Berserk · Chap. 375', priority: 5 });
});

test('un canal injoignable n’est qu’un avertissement', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    process.env.NOTIF_SORTANTE_URL = 'http://127.0.0.1:1/nulle-part';
    process.env.NOTIF_SORTANTE_FORMAT = 'json';
    const avant = console.warn; console.warn = () => {};
    try { assert.deepStrictEqual(await S.relayer(pool, idAdmin, NOTIF), { envoye: false, raison: 'injoignable' }); }
    finally { console.warn = avant; }
});

test('une notification créée passe par le canal, sans le Web Push', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    regler('json');
    recues.length = 0;
    await require('../lib/notify').createNotification(idAdmin, { type: 'chapter', title: 'Via notify', body: 'B' });
    for (let i = 0; i < 40 && !recues.length; i++) await new Promise(r => setTimeout(r, 25));
    assert.strictEqual(JSON.parse(recues[0].corps).title, 'Via notify');
});
