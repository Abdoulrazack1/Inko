// MAJ-05 : recevoir ses notifications par courriel, Discord, Telegram, ntfy,
// Gotify ou un webhook. De faux services HTTP reçoivent les messages ; base jetable.
'use strict';
process.env.DB_NAME = 'inko_test_canaux';
process.env.NODE_ENV = 'test';
{ const k = require('web-push').generateVAPIDKeys(); process.env.VAPID_PUBLIC_KEY = k.publicKey; process.env.VAPID_PRIVATE_KEY = k.privateKey; }
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const axios = require('axios');

let pool, admin, disponible = false, idAdmin, idMembre, recepteur, LOCAL, statut = 200;
const recues = [];
/** Ce que Discord et Telegram répondraient : leurs adresses sont fixes, on les détourne vers le récepteur. */
let telegram = { ok: true, result: [] };
const adaptateur = axios.defaults.adapter;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({ host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10), user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500 });
        await admin.query('DROP DATABASE IF EXISTS inko_test_canaux; CREATE DATABASE inko_test_canaux CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_canaux');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const [a] = await pool.query("INSERT INTO users (username, email, password_hash, role) VALUES ('Proprio', 'proprio@exemple.test', 'x', 'admin')");
        const [m] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Invite', 'invite@exemple.test', 'x')");
        idAdmin = a.insertId; idMembre = m.insertId;
        recepteur = http.createServer((req, res) => {
            let corps = '';
            req.on('data', (d) => { corps += d; });
            req.on('end', () => { recues.push({ url: req.url, methode: req.method, entetes: req.headers, corps }); res.writeHead(statut, { 'content-type': 'application/json' }); res.end(/getUpdates/.test(req.url) ? JSON.stringify(telegram) : '{"ok":true}'); });
        });
        await new Promise((ok) => recepteur.listen(0, '127.0.0.1', ok));
        LOCAL = `http://127.0.0.1:${recepteur.address().port}`;
        axios.defaults.adapter = (config) => axios.getAdapter('http')({ ...config, url: config.url.replace(/^https:\/\/(?:discord\.com|api\.telegram\.org)/, LOCAL) });
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});
after(async () => {
    axios.defaults.adapter = adaptateur;
    try { if (recepteur) await new Promise((ok) => recepteur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_canaux'); await admin.end(); } } catch (e) { /* rien */ }
});

const C = require('../lib/canaux-notif');
const { LECTURES, composer, requete, cible, sortie } = C._internes;
const JETON = '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const DISCORD = 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz-0123';
/** Appelle une route comme Express : { statut, corps }. */
async function route(f, { user, params = {}, body = {} }) {
    const r = { statut: 200, corps: null };
    const res = { status(s) { r.statut = s; return res; }, json(c) { r.corps = c; return res; } };
    await f({ user: { id: user }, params, body }, res, (e) => { throw e; });
    return r;
}

test('ce qui est saisi est vérifié, et les fautes disent quoi corriger', () => {
    assert.equal(LECTURES.discord({ adresse: 'https://ptb.discord.com/api/v10/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz' }).adresse, 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz');
    for (const adresse of ['https://discord.com.pirate.fr/api/webhooks/123456/abcdefghijklmnopqrstuvwx', 'https://exemple.fr/x', 'rien']) assert.throws(() => LECTURES.discord({ adresse }), /Discord|invalide/);
    assert.throws(() => LECTURES.telegram({ jeton: 'abc' }), /BotFather/);
    assert.equal(LECTURES.ntfy({ adresse: 'https://ntfy.sh/mon-sujet/' }).adresse, 'https://ntfy.sh/mon-sujet');
    assert.throws(() => LECTURES.ntfy({ adresse: 'https://ntfy.sh/' }), /sujet/);
    for (const a of ['https://g.fr/gotify', 'https://g.fr/gotify/', 'https://g.fr/gotify/message']) assert.equal(LECTURES.gotify({ adresse: a, jeton: 'k' }).adresse, 'https://g.fr/gotify/message');
    assert.throws(() => LECTURES.gotify({ adresse: 'https://g.fr' }), /clé/);
    assert.throws(() => LECTURES.webhook({ adresse: 'ftp://x.fr' }), /invalide/);
    assert.throws(() => LECTURES.webhook({ adresse: 'https://x.fr', jeton: 'a\r\nX: 1' }), /inattendu/);
    assert.throws(() => LECTURES.email({ adresse: 'autre@exemple.test' }, { email: 'moi@exemple.test', admin: false }), /ton compte/);
    assert.equal(LECTURES.email({}, { email: 'moi@exemple.test', admin: false }).adresse, 'moi@exemple.test');
});

test('la cible affichée ne livre ni clé ni sujet', () => {
    assert.equal(cible('ntfy', { adresse: 'https://ntfy.sh/mon-sujet-secret' }), 'ntfy.sh/mon…');
    assert.equal(cible('discord', { adresse: DISCORD }), 'discord.com');
    assert.equal(cible('webhook', { adresse: 'https://exemple.fr/hook/secret?k=1' }), 'exemple.fr');
});

test('un message par service, plusieurs nouveautés en un seul', () => {
    const un = composer([{ title: 'Nouveau chapitre', body: 'Berserk · Chap. 375', link: '/serie.html?id=b' }]);
    assert.equal(un.lien, null, 'sans adresse publique, pas de lien qui ne s’ouvrirait nulle part');
    process.env.APP_URL = 'https://inko.exemple.fr/';
    const lot = composer(Array.from({ length: 20 }, (_, i) => ({ title: 'Nouveau chapitre', body: `Série ${i}` })));
    assert.equal(lot.titre, '20 nouveautés sur Inko');
    assert.equal(lot.corps.split('\n').length, 16);
    assert.equal(lot.lien, 'https://inko.exemple.fr/notifications.html');
    delete process.env.APP_URL;
    assert.deepEqual(requete('discord', { adresse: DISCORD }, un).data.allowed_mentions, { parse: [] });
    assert.equal(requete('telegram', { jeton: JETON, conversation: '42' }, un).data.text, 'Nouveau chapitre\nBerserk · Chap. 375');
    assert.match(requete('ntfy', { adresse: 'https://ntfy.sh/s', jeton: '' }, { ...un, titre: 'Épisode' }).headers.Title, /^=\?UTF-8\?B\?[\w+/=]+\?=$/);
});

test('un compte ordinaire ne peut pas viser le réseau du hub', async () => {
    for (const url of ['http://127.0.0.1/x', 'http://192.168.1.1/x', 'http://[::1]/x', 'http://localhost/x', 'http://169.254.169.254/x']) assert.throws(() => sortie('webhook', url, false), /réseau du hub/, url);
    assert.throws(() => sortie('webhook', 'http://169.254.169.254/x', true), /réseau du hub/);
    assert.doesNotThrow(() => sortie('webhook', 'http://192.168.1.1/x', true));
    // Un nom public qui mène à une adresse interne est refusé au moment de se connecter.
    const dns = require('dns'), vrai = dns.lookup;
    dns.lookup = (nom, o, rappel) => rappel(null, [{ address: '10.0.0.5', family: 4 }]);
    try {
        const { lookup } = sortie('webhook', 'http://hook.exemple.fr/x', false);
        await assert.rejects(new Promise((ok, non) => lookup('hook.exemple.fr', {}, (e, a) => (e ? non(e) : ok(a)))), /réseau du hub/);
    } finally { dns.lookup = vrai; }
});

test('ajouter envoie un essai ; rien n’est gardé s’il n’arrive pas', { skip: false }, async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    recues.length = 0;
    let r = await route(C.ajouter, { user: idAdmin, body: { type: 'webhook', adresse: LOCAL + '/ici', jeton: 'clef' } });
    assert.equal(r.statut, 200, JSON.stringify(r.corps));
    assert.equal(recues[0].entetes.authorization, 'Bearer clef');
    assert.match(recues[0].corps, /Inko est relié/);
    const [[l]] = await pool.query('SELECT reglage FROM notif_canaux WHERE user_id = ?', [idAdmin]);
    assert.ok(l.reglage.startsWith('enc:v1:') && !l.reglage.includes('clef'));

    statut = 404;
    r = await route(C.ajouter, { user: idAdmin, body: { type: 'discord', adresse: DISCORD } });
    assert.equal(r.statut, 502);
    assert.match(r.corps.error, /webhook a été supprimé/);
    statut = 200;
    r = await route(C.ajouter, { user: idMembre, body: { type: 'webhook', adresse: LOCAL + '/ici' } });
    assert.equal(r.statut, 403);
    r = await route(C.ajouter, { user: idAdmin, body: { type: '__proto__' } });
    assert.equal(r.statut, 400);
    r = await route(C.lister, { user: idAdmin });
    assert.equal(r.corps.canaux.length, 1);
    assert.ok(!JSON.stringify(r.corps).includes('clef'));
    assert.deepEqual((await route(C.lister, { user: idMembre })).corps.canaux, []);
    return undefined;
});

test('Telegram : la conversation se trouve seule, après un message au robot', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    recues.length = 0;
    let r = await route(C.ajouter, { user: idMembre, body: { type: 'telegram', jeton: JETON } });
    assert.equal(r.statut, 409);
    assert.match(r.corps.error, /envoie-lui un message/);
    telegram = { ok: true, result: [{ message: { chat: { id: 77 } } }, { message: { chat: { id: 99 } } }] };
    r = await route(C.ajouter, { user: idMembre, body: { type: 'telegram', jeton: JETON } });
    assert.equal(r.statut, 200, JSON.stringify(r.corps));
    assert.equal(JSON.parse(recues.at(-1).corps).chat_id, '99');
    assert.equal(r.corps.canal.cible, 'conversation 99');
    return undefined;
});

test('ce qui arrive dans la cloche part par les canaux actifs, en un seul message', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    recues.length = 0;
    const { createNotification } = require('../lib/notify');
    for (const n of [1, 2, 3]) await createNotification(idAdmin, { type: 'new_chapter', title: 'Nouveau chapitre', body: `Série ${n} · Chap. 1`, link: '/serie.html?id=' + n });
    for (let i = 0; i < 40 && !(C._internes.files.size && [...C._internes.files.values()][0].lot.length === 3); i++) await new Promise((ok) => setTimeout(ok, 25));
    await C.viderTout();
    assert.equal(recues.length, 1);
    const m = JSON.parse(recues[0].corps);
    assert.equal(m.title, '3 nouveautés sur Inko');
    assert.match(m.body, /Série 1 · Chap. 1\n• Série 2/);

    // La base répond dans le désordre : le message garde l'ordre d'arrivée.
    recues.length = 0;
    const requete = pool.query, retards = [60, 5, 30];
    pool.query = async (...a) => { if (/FROM notif_canaux/.test(String(a[0]))) await new Promise((ok) => setTimeout(ok, retards.shift() || 0)); return requete.apply(pool, a); };
    try { await Promise.all([1, 2, 3].map((n) => C.relayer(idAdmin, { title: 'Nouveau chapitre', body: `Tome ${n}` }))); } finally { pool.query = requete; }
    await C.viderTout();
    assert.equal(JSON.parse(recues[0].corps).body, '• Tome 1\n• Tome 2\n• Tome 3');

    // Un échec se lit dans la liste, un canal en pause se tait, un autre compte n'y touche pas.
    const [c] = (await route(C.lister, { user: idAdmin })).corps.canaux;
    assert.equal((await route(C.retirer, { user: idMembre, params: { id: c.id } })).statut, 404);
    statut = 500;
    assert.equal((await route(C.essayer, { user: idAdmin, params: { id: c.id } })).statut, 502);
    statut = 200;
    assert.match((await route(C.lister, { user: idAdmin })).corps.canaux[0].erreur, /erreur \(500\)/);
    assert.equal((await route(C.essayer, { user: idAdmin, params: { id: c.id } })).corps.canal.erreur, null);
    await route(C.regler, { user: idAdmin, params: { id: c.id }, body: { actif: false } });
    recues.length = 0;
    await C.relayer(idAdmin, { title: 'x' });
    await C.viderTout();
    assert.equal(recues.length, 0);
    assert.equal((await route(C.retirer, { user: idAdmin, params: { id: c.id } })).statut, 200);
    assert.deepEqual((await route(C.lister, { user: idAdmin })).corps.canaux, []);
    return undefined;
});
