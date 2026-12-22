// DEP-03 : lib/push.js (Web Push, VAPID) n'avait aucun test, ce qui rendait
// risquée la montée de web-push en version majeure. Ce test vérifie le cœur
// de la bibliothèque — un jeton VAPID que le service de notification peut
// vérifier, un contenu que le navigateur abonné sait déchiffrer — et la
// logique d'envoi de push.js (chaque abonnement, purge des morts). Aucun
// réseau ; clés fournies par l'environnement, jamais celles de la machine.
'use strict';
const crypto = require('crypto');
process.env.DB_NAME = 'inko_test_webpush';
process.env.NODE_ENV = 'test';
const webpush = require('web-push');
const CLES = webpush.generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = CLES.publicKey;
process.env.VAPID_PRIVATE_KEY = CLES.privateKey;
process.env.VAPID_SUBJECT = 'mailto:test@exemple.test';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, admin, disponible = false, uid;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_webpush');
        await admin.query('CREATE DATABASE inko_test_webpush CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_webpush');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const [u] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Push', 'push@exemple.test', 'x')");
        uid = u.insertId;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_webpush'); await admin.end(); } } catch (e) { /* rien */ }
});

/** Un abonné tel qu'un navigateur le crée : une paire ECDH P-256 et un secret. */
function abonne(endpoint) {
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.generateKeys();
    const auth = crypto.randomBytes(16);
    return { ecdh, auth, sub: { endpoint, keys: { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') } } };
}
const b64u = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

test('VAPID : le jeton est signé par la clé de l’instance, pour l’origine du service', () => {
    require('../lib/push').loadKeys();
    const { sub } = abonne('https://fcm.googleapis.com/fcm/send/abc');
    const d = webpush.generateRequestDetails(sub, '{}');
    const m = /^vapid t=([^,]+), k=(.+)$/.exec(d.headers.Authorization);
    assert.ok(m, d.headers.Authorization);
    assert.strictEqual(m[2], CLES.publicKey, 'la clé publique annoncée est celle de l’instance');
    const [tete, corps, signature] = m[1].split('.');
    const charge = JSON.parse(b64u(corps).toString());
    assert.strictEqual(charge.aud, 'https://fcm.googleapis.com');
    assert.strictEqual(charge.sub, 'mailto:test@exemple.test');
    assert.ok(charge.exp > Date.now() / 1000);
    // Vérification ES256 avec la clé publique (format brut P-256 non compressé)
    const brut = b64u(CLES.publicKey);
    const cle = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: brut.subarray(1, 33).toString('base64url'), y: brut.subarray(33).toString('base64url') }, format: 'jwk' });
    const ok = crypto.verify('sha256', Buffer.from(tete + '.' + corps), { key: cle, dsaEncoding: 'ieee-p1363' }, b64u(signature));
    assert.ok(ok, 'la signature VAPID se vérifie');
});

test('le contenu chiffré se déchiffre côté abonné (aes128gcm)', () => {
    require('../lib/push').loadKeys();
    const { sub, ecdh, auth } = abonne('https://updates.push.services.mozilla.com/wpush/v2/x');
    const message = JSON.stringify({ title: 'Nouveau chapitre', body: 'Berserk · Chap. 375' });
    const d = webpush.generateRequestDetails(sub, message);
    assert.strictEqual(d.headers['Content-Encoding'], 'aes128gcm');
    const ece = require('http_ece');
    const clair = ece.decrypt(d.body, { version: 'aes128gcm', privateKey: ecdh, authSecret: auth.toString('base64url') });
    assert.strictEqual(clair.toString(), message);
});

test('push.js envoie à chaque abonnement et purge ceux que le service a oubliés', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const vivant = abonne('https://fcm.googleapis.com/fcm/send/vivant').sub;
    const mort = abonne('https://fcm.googleapis.com/fcm/send/mort').sub;
    for (const s of [vivant, mort]) {
        await pool.query('INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)', [uid, s.endpoint, s.keys.p256dh, s.keys.auth]);
    }
    const transport = require('../lib/push')._transport;
    const vrai = transport.envoyer;
    const envois = [];
    transport.envoyer = async (s, corps) => {
        envois.push([s.endpoint, corps]);
        if (s.endpoint.endsWith('/mort')) throw Object.assign(new Error('Gone'), { statusCode: 410 });
        return { statusCode: 201 };
    };
    try { await require('../lib/push').sendPush(uid, { title: 'T', body: 'B' }); }
    finally { transport.envoyer = vrai; }
    assert.strictEqual(envois.length, 2);
    assert.deepStrictEqual(JSON.parse(envois[0][1]), { title: 'T', body: 'B' });
    // La purge ne bloque pas l'envoi : on l'attend, sans parier sur sa durée.
    let restants = [];
    for (let i = 0; i < 100; i++) {
        [restants] = await pool.query('SELECT endpoint FROM push_subscriptions WHERE user_id = ?', [uid]);
        if (restants.length < 2) break;
        await new Promise(r => setTimeout(r, 50));
    }
    assert.deepStrictEqual(restants.map(r => r.endpoint), [vivant.endpoint]);
});

test('les clés de la machine ne sont jamais touchées par ce test', () => {
    // loadKeys lit l'environnement en priorité : rien n'est écrit dans config/.
    const k = require('../lib/push').loadKeys();
    assert.strictEqual(k.publicKey, CLES.publicKey);
});

test('sur un Node qui ne charge pas web-push, le Web Push se tait sans faire tomber le serveur', async () => {
    const Module = require('module');
    const vraiRequire = Module.prototype.require;
    const chemin = require.resolve('../lib/push');
    const sauve = require.cache[chemin];
    delete require.cache[chemin];
    Module.prototype.require = function (id) {
        if (id === 'web-push') throw Object.assign(new Error('require() of ES Module'), { code: 'ERR_REQUIRE_ESM' });
        return vraiRequire.apply(this, arguments);
    };
    const avant = console.warn; let avertis = 0; console.warn = () => { avertis++; };
    try {
        const P = require('../lib/push');
        assert.strictEqual(P.publicKey(), null);
        await P.sendPush(1, { title: 'T' });   // ne lève pas
        await P.sendPush(1, { title: 'T' });
        assert.strictEqual(avertis, 1, 'dit une seule fois');
    } finally {
        Module.prototype.require = vraiRequire;
        console.warn = avant;
        require.cache[chemin] = sauve;
    }
});
