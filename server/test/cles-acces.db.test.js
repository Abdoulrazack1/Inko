// ============================================================
// CPT-13 : clés d'accès, éprouvées en HTTP sur une base jetable. L'appareil est
// simulé : une vraie paire de clés, et ce qu'un navigateur fait signer.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_cles';
process.env.NODE_ENV = 'test';
process.env.AUTH_RATE_MAX = '200';   // beaucoup de refus voulus d’affilée
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-cles-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false, A, B, idA, idB, mdpA;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_cles');
        await admin.query('CREATE DATABASE inko_test_cles CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_cles');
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
        mdpA = mdp();
        const a = await (await fetch(BASE + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Lectrice', email: 'lectrice@exemple.test', password: mdpA }) })).json();
        A = a.token; idA = a.user.id;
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
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_cles'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const crypto = require('crypto');
const ORIGINE = 'https://inko.maison.exemple', HOTE = 'inko.maison.exemple';
const b64 = (b) => Buffer.from(b).toString('base64url');
const sha = (b) => crypto.createHash('sha256').update(b).digest();
const appel = async (methode, chemin, corps, jeton, entetes = {}) => {
    const r = await fetch(BASE + chemin, { method: methode, headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}), ...entetes }, body: corps === undefined ? undefined : JSON.stringify(corps) });
    return { statut: r.status, corps: await r.json().catch(() => null) };
};

/** Un appareil : sa paire de clés, son compteur, et ce qu'il signe. */
function appareil({ hote = HOTE, origine = ORIGINE, algo = 'ec' } = {}) {
    const { publicKey, privateKey } = algo === 'ec' ? crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }) : crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const id = crypto.randomBytes(32);
    let compteur = 0;
    const client = (type, challenge, o = {}) => b64(JSON.stringify({ type, challenge, origin: o.origine || origine, crossOrigin: !!o.crossOrigin }));
    const auth = (drapeaux, o = {}) => {
        const n = Buffer.alloc(4); n.writeUInt32BE(o.compteur ?? ++compteur);
        return Buffer.concat([sha(Buffer.from(o.hote || hote)), Buffer.from([drapeaux]), n]);
    };
    return {
        id: b64(id),
        creer(challenge, o = {}) {
            const longueur = Buffer.alloc(2); longueur.writeUInt16BE(id.length);
            const a = Buffer.concat([auth(o.drapeaux ?? 0x45, o), Buffer.from('bada5566a7aa401fbd9645619a55120d', 'hex'), longueur, id, Buffer.from([0xa0])]);
            return { id: b64(id), clientDataJSON: client('webauthn.create', challenge, o), authenticatorData: b64(a), clePublique: b64(publicKey.export({ type: 'spki', format: 'der' })), algorithme: algo === 'ec' ? -7 : -257, transports: ['internal'] };
        },
        entrer(challenge, o = {}) {
            const c = client(o.type || 'webauthn.get', challenge, o), a = auth(o.drapeaux ?? 0x05, o);
            return { id: b64(id), clientDataJSON: c, authenticatorData: b64(a), signature: b64(crypto.sign('sha256', Buffer.concat([a, sha(Buffer.from(c, 'base64url'))]), o.cle || privateKey)), ...(o.userHandle ? { userHandle: o.userHandle } : {}) };
        },
    };
}
const defi = async (jeton) => (await appel('POST', jeton ? '/me/cles-acces/options' : '/auth/cle-acces/options', {}, jeton)).corps.challenge;
const P = appareil();

test('créer une clé : elle prend le nom du gestionnaire qui la garde, et la cloche prévient', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.equal((await appel('GET', '/auth/providers')).corps.clesAcces, false);
    const o = (await appel('POST', '/me/cles-acces/options', {}, A)).corps;
    assert.equal(o.user.name, 'Lectrice');
    assert.deepEqual([...o.algorithmes].sort(), [-257, -7]);
    const r = await appel('POST', '/me/cles-acces', P.creer(o.challenge), A, { Origin: ORIGINE });
    assert.equal(r.statut, 201);
    assert.equal(r.corps.nom, '1Password');
    assert.equal(r.corps.domaine, HOTE);
    const l = (await appel('GET', '/me/cles-acces', undefined, A)).corps.cles;
    assert.equal(l.length, 1);
    assert.deepEqual(Object.keys(l[0]).sort(), ['ajouteeLe', 'domaine', 'id', 'nom', 'synchronisee', 'utiliseeLe']);
    assert.deepEqual((await appel('GET', '/me/cles-acces', undefined, B)).corps.cles, [], 'chacun ne voit que les siennes');
    assert.equal((await appel('GET', '/auth/providers')).corps.clesAcces, true);
    const [[n]] = await pool.query("SELECT title, body FROM notifications WHERE user_id = ? AND type = 'cle_acces'", [idA]);
    assert.match(n.body, /1Password · inko\.maison\.exemple/);
    // La même clé ne s'enregistre pas deux fois, et l'appareil est prévenu.
    const o2 = (await appel('POST', '/me/cles-acces/options', {}, A)).corps;
    assert.deepEqual(o2.exclure, [{ id: P.id, transports: ['internal'] }]);
    assert.equal((await appel('POST', '/me/cles-acces', P.creer(o2.challenge), A)).statut, 409);
});

test('ce qui est refusé à la création', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const X = appareil();
    const refuse = async (corps, quoi, entetes) => assert.equal((await appel('POST', '/me/cles-acces', corps, A, entetes)).statut, 400, quoi);
    await refuse(X.creer('defi-invente'), 'défi inconnu');
    await refuse(X.creer(await defi(B)), 'défi donné à un autre compte');
    await refuse(X.creer(await defi()), 'défi donné pour se connecter');
    await refuse(X.creer(await defi(A), { drapeaux: 0x41 }), 'personne non reconnue par l’appareil');
    await refuse(X.creer(await defi(A), { hote: 'ailleurs.exemple' }), 'clé d’un autre domaine');
    await refuse(X.creer(await defi(A), { origine: 'http://' + HOTE }), 'page en http');
    await refuse(X.creer(await defi(A), { origine: 'https://192.168.1.10' }), 'adresse IP');
    await refuse(X.creer(await defi(A), { crossOrigin: true }), 'page intégrée dans un autre site');
    await refuse(X.creer(await defi(A)), 'autre page que celle qui parle', { Origin: 'https://ailleurs.exemple' });
    await refuse({ ...X.creer(await defi(A)), id: appareil().id }, 'identifiant qui n’est pas celui de la clé');
    await refuse({ ...X.creer(await defi(A)), algorithme: -257 }, 'algorithme qui n’est pas celui de la clé');
    await refuse({ ...X.creer(await defi(A)), clePublique: 'AAAA' }, 'clé publique illisible');
    assert.equal((await appel('GET', '/me/cles-acces', undefined, A)).corps.cles.length, 1);
});

test('sans connexion récente, il faut le mot de passe', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    process.env.LOCAL_MODE = '0';   // sinon, être sur la machine du hub suffit
    await pool.query('UPDATE sessions SET created_at = NOW() - INTERVAL 1 DAY WHERE user_id = ?', [idA]);
    try {
        const r = await appel('POST', '/me/cles-acces/options', {}, A);
        assert.equal(r.statut, 403); assert.equal(r.corps.code, 'MOT_DE_PASSE_REQUIS');
        assert.equal((await appel('POST', '/me/cles-acces/options', { motDePasse: 'autre chose' }, A)).corps.code, 'MOT_DE_PASSE_FAUX');
        assert.ok((await appel('POST', '/me/cles-acces/options', { motDePasse: mdpA }, A)).corps.challenge);
        assert.ok((await appel('POST', '/me/cles-acces/options', {}, B)).corps.challenge, 'B vient de se connecter');
    } finally { delete process.env.LOCAL_MODE; }
});

test('se connecter : la clé ouvre le bon compte, sans mot de passe ni code', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query('UPDATE users SET totp_actif = 1 WHERE id = ?', [idA]);
    const poignee = b64('inko:' + idA);
    const r = await appel('POST', '/auth/cle-acces', P.entrer(await defi(), { userHandle: poignee }));
    await pool.query('UPDATE users SET totp_actif = 0 WHERE id = ?', [idA]);
    assert.equal(r.statut, 200);
    assert.equal(r.corps.user.id, idA);
    assert.equal((await appel('GET', '/auth/me', undefined, r.corps.token)).corps.user.username, 'Lectrice');
    assert.ok((await appel('GET', '/me/cles-acces', undefined, A)).corps.cles[0].utiliseeLe);
    const j = (await appel('GET', '/auth/connexions', undefined, A)).corps;
    assert.equal(j[0].methode, 'cle-acces'); assert.ok(j[0].reussie);
});

test('ce qui est refusé à la connexion', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const refuse = async (corps, quoi) => { const r = await appel('POST', '/auth/cle-acces', corps); assert.equal(r.statut, 401, quoi); assert.equal(r.corps.token, undefined); };
    const d = await defi(), bonne = P.entrer(d);
    assert.equal((await appel('POST', '/auth/cle-acces', bonne)).statut, 200);
    await refuse(bonne, 'réponse rejouée');
    await refuse(P.entrer(await defi(A)), 'défi donné pour créer une clé');
    await refuse(P.entrer(await defi(), { cle: crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey }), 'signature d’une autre clé');
    await refuse(P.entrer(await defi(), { origine: 'https://inko.maison.exemple.pirate.test' }), 'page qui imite le hub');
    await refuse(P.entrer(await defi(), { hote: 'pirate.test' }), 'empreinte d’un autre domaine');
    await refuse(P.entrer(await defi(), { drapeaux: 0x01 }), 'personne non reconnue par l’appareil');
    await refuse(P.entrer(await defi(), { type: 'webauthn.create' }), 'autre type de réponse');
    await refuse(P.entrer(await defi(), { compteur: 1 }), 'compteur en arrière');
    await refuse(P.entrer(await defi(), { userHandle: b64('inko:' + idB) }), 'autre compte');
    await refuse(appareil().entrer(await defi()), 'clé inconnue');
    const j = (await appel('GET', '/auth/connexions', undefined, A)).corps;
    assert.ok(j.some((l) => l.methode === 'cle-acces' && !l.reussie), 'l’échec se voit dans le journal');
    await pool.query('UPDATE users SET banned = 1 WHERE id = ?', [idA]);
    assert.equal((await appel('POST', '/auth/cle-acces', P.entrer(await defi()))).statut, 403, 'compte suspendu');
    await pool.query('UPDATE users SET banned = 0 WHERE id = ?', [idA]);
});

test('une clé RSA (Windows Hello) marche aussi ; renommer et retirer', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const R = appareil({ algo: 'rsa' });
    const c = await appel('POST', '/me/cles-acces', { ...R.creer(await defi(B)), nom: 'Le PC du salon' }, B);
    assert.equal(c.corps.nom, 'Le PC du salon');
    assert.equal((await appel('POST', '/auth/cle-acces', R.entrer(await defi()))).corps.user.id, idB);
    assert.equal((await appel('PUT', '/me/cles-acces/' + R.id, { nom: 'Volée' }, A)).statut, 404, 'pas la clé d’un autre');
    assert.equal((await appel('DELETE', '/me/cles-acces/' + R.id, undefined, A)).statut, 404);
    assert.equal((await appel('PUT', '/me/cles-acces/' + R.id, { nom: '  ' }, B)).statut, 400);
    assert.equal((await appel('PUT', '/me/cles-acces/' + R.id, { nom: 'Bureau' }, B)).statut, 200);
    assert.equal((await appel('GET', '/me/cles-acces', undefined, B)).corps.cles[0].nom, 'Bureau');
    assert.equal((await appel('DELETE', '/me/cles-acces/' + R.id, undefined, B)).statut, 200);
    assert.equal((await appel('POST', '/auth/cle-acces', R.entrer(await defi()))).statut, 401, 'retirée, elle n’ouvre plus rien');
});

test('les clés ne sortent pas du hub avec l’export du compte', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const x = await require('../lib/compte-donnees').exporter(idA);
    assert.equal(x.tables.cles_acces, undefined);
});
