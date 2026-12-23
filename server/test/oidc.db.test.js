// ============================================================
// CPT-17 : se connecter avec un fournisseur d'identité, éprouvé en HTTP sur une
// base jetable, contre un petit fournisseur qui applique la norme.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
process.env.DB_NAME = 'inko_test_oidc';
process.env.NODE_ENV = 'test';
process.env.AUTH_RATE_MAX = '300';
process.env.LOCAL_MODE = '0';   // un hub partagé : personne n’est « devant la machine »
process.env.JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-oidc-'));
process.env.INKO_REGLAGES_DIR = path.join(process.env.INKO_UPLOADS_DIR, 'reglages');
for (const k of ['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'OIDC_NAME', 'OIDC_CREATE']) delete process.env[k];

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const { fauxFournisseur } = require('../../test/helpers/faux-fournisseur');

let pool, admin, serveur, ORIGINE, F, disponible = false, chef, mdp, O;
const appel = async (methode, chemin, corps, { jeton, cookie, origine = ORIGINE } = {}) => {
    const r = await fetch(ORIGINE + '/api' + chemin, { method: methode, redirect: 'manual',
        headers: { 'Content-Type': 'application/json', Origin: origine, ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}), ...(cookie ? { Cookie: cookie } : {}) },
        body: corps === undefined ? undefined : JSON.stringify(corps) });
    return { statut: r.status, lieu: r.headers.get('location'), cookies: r.headers.getSetCookie(), corps: await r.json().catch(() => null) };
};
const cookieDe = (r) => r.cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith('inko_oidc='));

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({ host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10), user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500 });
        await admin.query('DROP DATABASE IF EXISTS inko_test_oidc');
        await admin.query('CREATE DATABASE inko_test_oidc CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_oidc');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const express = require('express'), app = express();
        app.use(express.json());
        app.use(require('cookie-parser')());
        app.use('/api', require('../routes'));
        app.use(require('../middleware/errorHandler').errorHandler);
        await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
        ORIGINE = `http://127.0.0.1:${serveur.address().port}`;
        F = await fauxFournisseur();
        O = require('../lib/oidc');
        mdp = 'Phrase-' + crypto.randomBytes(12).toString('hex');
        const a = (await appel('POST', '/auth/register', { username: 'Cheffe', email: 'cheffe@exemple.test', password: mdp })).corps;
        chef = { jeton: a.token, id: a.user.id };
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});
after(async () => {
    try { if (F) await F.fermer(); } catch (e) { /* déjà fermé */ }
    try { if (serveur) { serveur.closeAllConnections(); await new Promise((ok) => serveur.close(ok)); } } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_oidc'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});
beforeEach(() => { if (F) { F.triche = {}; F.refuse = false; F.profil = { sub: 'u-1', email: 'ines@exemple.test', email_verified: true, preferred_username: 'Inès' }; } });

const essai = (nom, f) => test(nom, async (t) => { if (!disponible) return t.skip('MySQL indisponible'); await f(t); });
const regler = (plus = {}) => appel('PUT', '/app/oidc', { emetteur: F.emetteur, client: 'inko', secret: F.secret, nom: 'Maison', ...plus }, { jeton: chef.jeton });

/** Du bouton jusqu'au retour : ce que ferait le navigateur. */
async function parcours(o = {}) {
    const d = await appel('POST', o.jeton ? '/me/oidc/lier' : '/auth/oidc/depart', o.jeton ? { motDePasse: o.motDePasse } : { retour: 'bibliotheque.html' }, { jeton: o.jeton });
    if (d.statut !== 200) return d;
    const cookie = cookieDe(d);
    const chez = await fetch(d.corps.url, { redirect: 'manual' });
    let lieu = new URL(chez.headers.get('location'));
    assert.strictEqual(lieu.origin + lieu.pathname, ORIGINE + '/api/auth/oidc/retour');
    if (o.changer) lieu = o.changer(lieu);
    const r = await appel('GET', lieu.pathname.slice(4) + lieu.search, undefined, { cookie: o.sansCookie ? undefined : cookie });
    const fin = await appel('POST', '/auth/oidc/terminer', o.code ? { code: o.code } : {}, { cookie });
    return { ...fin, vers: r.lieu, cookie, lieu };
}

essai('rien de réglé : rien n’est proposé', async () => {
    assert.strictEqual((await appel('GET', '/auth/providers')).corps.oidc, null);
    assert.strictEqual((await appel('POST', '/auth/oidc/depart', {})).statut, 404);
    assert.deepStrictEqual((await appel('GET', '/me/oidc', undefined, { jeton: chef.jeton })).corps, { actif: false });
});

essai('le réglage interroge le fournisseur, et ne rend jamais le secret', async () => {
    assert.strictEqual((await regler({ emetteur: 'http://auth.exemple.fr' })).statut, 400);
    F.triche.emetteur = 'https://autre.exemple';
    assert.match((await regler()).corps.error, /se nomme autrement : https:\/\/autre\.exemple/);
    F.triche = {};
    assert.match((await regler({ emetteur: F.emetteur + '/rien' })).corps.error, /a répondu 404/);
    const r = await regler({ emetteur: F.emetteur + '/.well-known/openid-configuration' });
    assert.deepStrictEqual(r.corps, { actif: true, emetteur: F.emetteur, client: 'inko', nom: 'Maison', creer: true, secret: true, parEnv: false });
    const f = fs.readFileSync(path.join(process.env.INKO_REGLAGES_DIR, 'oidc.json'), 'utf8');
    assert.ok(!f.includes(F.secret), 'chiffré sur le disque');
    assert.deepStrictEqual((await appel('GET', '/auth/providers')).corps.oidc, { nom: 'Maison' });
    assert.strictEqual((await regler({ secret: '' })).corps.secret, true, 'vide : inchangé');
    assert.strictEqual((await regler({ secret: '', client: 'autre' })).corps.secret, false, 'jamais confié à un autre client');
    await regler();
});

essai('première connexion : un compte naît, privé ; la suivante ouvre le même', async () => {
    const r = await parcours();
    assert.strictEqual(r.statut, 200, JSON.stringify(r.corps));
    assert.strictEqual(r.vers, '/connexion.html?oidc=fini&retour=bibliotheque.html');
    assert.deepStrictEqual([r.corps.user.username, r.corps.user.email, r.corps.user.role], ['Inès', 'ines@exemple.test', 'user']);
    assert.strictEqual((await appel('GET', '/auth/me', undefined, { jeton: r.corps.token })).corps.user.id, r.corps.user.id);
    const [[s]] = await pool.query('SELECT data FROM user_settings WHERE user_id = ?', [r.corps.user.id]);
    assert.match(typeof s.data === 'string' ? s.data : JSON.stringify(s.data), /privateProfile/);
    F.profil = { sub: 'u-1', email: 'nouvelle@exemple.test', email_verified: true, preferred_username: 'Autre' };   // l'adresse a changé, pas la personne
    assert.strictEqual((await parcours()).corps.user.id, r.corps.user.id);
    const j = (await appel('GET', '/auth/connexions', undefined, { jeton: r.corps.token })).corps;
    assert.match(JSON.stringify(j), /"oidc"/);
});

essai('le nom suit les règles d’Inko et ne prend pas celui d’un autre', async () => {
    F.profil = { sub: 'u-2', email: 'deux@exemple.test', email_verified: true, preferred_username: 'Inès<script>' };
    assert.strictEqual((await parcours()).corps.user.username, 'Inès script');
    F.profil = { sub: 'u-3', email: 'trois@exemple.test', email_verified: false, preferred_username: 'inès' };
    assert.strictEqual((await parcours()).corps.user.username, 'inès 2');
});

essai('une adresse déjà connue : reliée si elle est vérifiée, refusée sinon', async () => {
    F.profil = { sub: 'u-9', email: 'cheffe@exemple.test', email_verified: false, preferred_username: 'X' };
    const non = await parcours();
    assert.strictEqual(non.statut, 409);
    assert.match(non.corps.error, /ne dit pas l’avoir vérifiée/);
    F.profil.email_verified = true;
    assert.strictEqual((await parcours()).corps.user.id, chef.id);
    const [[n]] = await pool.query("SELECT title FROM notifications WHERE user_id = ? AND type = 'cle_acces'", [chef.id]);
    assert.match(n.title, /relié à Maison/);
});

essai('la double authentification reste demandée', async () => {
    const T = require('../lib/totp'), secret = T.secretNeuf();
    await pool.query('UPDATE users SET totp_secret = ?, totp_actif = 1, totp_pas = NULL WHERE id = ?', [require('../lib/crypto').encrypt(secret), chef.id]);
    F.profil = { sub: 'u-9', email: 'cheffe@exemple.test', email_verified: true };
    const r = await parcours();
    assert.deepStrictEqual([r.statut, r.corps.code], [401, 'TOTP_REQUIS']);
    assert.strictEqual((await appel('POST', '/auth/oidc/terminer', { code: '000000' }, { cookie: r.cookie })).corps.code, 'TOTP_INVALIDE');
    const bon = await appel('POST', '/auth/oidc/terminer', { code: T.code(secret) }, { cookie: r.cookie });
    assert.strictEqual(bon.corps.user && bon.corps.user.id, chef.id, JSON.stringify(bon.corps));
    assert.strictEqual((await appel('POST', '/auth/oidc/terminer', {}, { cookie: r.cookie })).statut, 400, 'un départ ne sert qu’une fois');
    await pool.query('UPDATE users SET totp_actif = 0 WHERE id = ?', [chef.id]);
});

essai('ce qui n’est pas parti d’ici n’entre pas', async () => {
    const refuse = async (o, attendu = /pas partie d’ici|expiré/) => { const r = await parcours(o); assert.ok(r.statut >= 400, JSON.stringify(r.corps)); assert.match(r.corps.error, attendu); };
    await refuse({ changer: (u) => { u.searchParams.set('state', 'autre'); return u; } });
    await refuse({ sansCookie: true });
    await refuse({ changer: (u) => { u.searchParams.set('code', 'inventé'); return u; } }, /Connexion refusée/);
    F.refuse = true;
    await refuse({}, /a refusé l’accès/);
});

essai('un jeton mal signé, d’ailleurs, périmé ou rejoué est refusé', async () => {
    const mauvais = { 'autre clé': { cle: F.autreCle() }, 'autre émetteur': { jeton: { iss: 'https://ailleurs.exemple' } }, 'autre application': { jeton: { aud: 'jellyfin' } },
        'pour plusieurs, sans dire laquelle': { jeton: { aud: ['inko', 'jellyfin'] } }, 'demandé par une autre': { jeton: { azp: 'jellyfin' } },
        périmé: { jeton: { exp: 1000 } }, 'autre départ': { jeton: { nonce: 'x' } }, 'sans nom': { jeton: { sub: '' } },
        'sans signature': { entete: { alg: 'none' }, signer: () => '' },
        'signé avec le secret': { entete: { alg: 'HS256' }, signer: (a) => crypto.createHmac('sha256', F.secret).update(a).digest('base64url') } };
    for (const [nom, triche] of Object.entries(mauvais)) {
        F.triche = triche;
        const r = await parcours();
        assert.deepStrictEqual([r.statut, r.corps.token], [502, undefined], nom);
        assert.match(r.corps.error, /n’a pas pu être vérifiée/, nom);
    }
    // Un profil qui parle de quelqu'un d'autre ne prête pas son adresse.
    F.triche = { profil: { sub: 'u-9', email: 'cheffe@exemple.test' } };
    F.profil = { sub: 'u-40' };
    assert.match((await parcours()).corps.error, /pas donné d’adresse/);
});

essai('le fournisseur change de clés : la connexion suit', async () => {
    O._internes.reprise = 0;
    F.nouvelleCle();
    assert.strictEqual((await parcours()).statut, 200);
    O._internes.reprise = 60e3;
});

essai('relier puis délier son compte, avec son mot de passe', async () => {
    const r = await appel('POST', '/auth/login', { email: 'cheffe@exemple.test', password: mdp });
    await pool.query('DELETE FROM identites_oidc WHERE user_id = ?', [chef.id]);
    await pool.query('UPDATE sessions SET created_at = NOW() - INTERVAL 1 DAY');
    F.profil = { sub: 'u-77', email: 'ailleurs@exemple.test', email_verified: false };
    const jeton = r.corps.token;
    assert.strictEqual((await parcours({ jeton })).corps.code, 'MOT_DE_PASSE_REQUIS');
    assert.strictEqual((await parcours({ jeton, motDePasse: 'faux' })).corps.code, 'MOT_DE_PASSE_FAUX');
    const ok = await parcours({ jeton, motDePasse: mdp });
    assert.deepStrictEqual([ok.corps, ok.vers], [{ relie: true }, '/parametres.html?oidc=fini#cardOidc']);
    assert.strictEqual((await appel('GET', '/me/oidc', undefined, { jeton })).corps.lien.email, 'ailleurs@exemple.test');
    assert.strictEqual((await parcours()).corps.user.id, chef.id);
    F.profil = { sub: 'u-1' };
    assert.match((await parcours({ jeton, motDePasse: mdp })).corps.error, /ouvre déjà un autre compte/);
    assert.strictEqual((await appel('DELETE', '/me/oidc', undefined, { jeton })).statut, 200);
    assert.strictEqual((await appel('GET', '/me/oidc', undefined, { jeton })).corps.lien, null);
});

essai('sans création de comptes, seuls les comptes connus entrent ; un compte suspendu non plus', async () => {
    await regler({ creer: false });
    F.profil = { sub: 'u-500', email: 'inconnu@exemple.test', email_verified: true };
    assert.match((await parcours()).corps.error, /pas encore de compte/);
    F.profil = { sub: 'u-1' };
    assert.strictEqual((await parcours()).statut, 200);
    await pool.query("UPDATE users SET banned = 1 WHERE email = 'ines@exemple.test'");
    assert.strictEqual((await parcours()).corps.code, 'BANNED');
});

essai('régler est réservé à l’administrateur, et les variables du serveur passent devant', async () => {
    const autre = (await appel('POST', '/auth/register', { username: 'Voisin', email: 'voisin@exemple.test', password: mdp })).corps.token;
    assert.strictEqual((await appel('GET', '/app/oidc', undefined, { jeton: autre })).statut, 403);
    Object.assign(process.env, { OIDC_ISSUER: F.emetteur + '/', OIDC_CLIENT_ID: 'inko', OIDC_CLIENT_SECRET: F.secret, OIDC_NAME: 'Par variable' });
    assert.strictEqual((await appel('GET', '/auth/providers')).corps.oidc.nom, 'Par variable');
    assert.strictEqual((await regler()).statut, 409);
    delete process.env.OIDC_ISSUER;
    assert.deepStrictEqual((await appel('DELETE', '/app/oidc', undefined, { jeton: chef.jeton })).corps, { actif: false, creer: true });
});
