// SUI-02 : le registre des services de suivi, sur une base jetable
// `inko_test_suivi`. Les services eux-mêmes sont simulés.
process.env.DB_NAME = 'inko_test_suivi';
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-suivi-'));
process.env.INKO_REGLAGES_DIR = dossier;

let pool, S, C, disponible = false, uid;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        const admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_suivi');
        await admin.query('CREATE DATABASE inko_test_suivi CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_suivi');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        await admin.end();
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        S = require('../lib/suivi');
        C = require('../lib/suivi/commun');
        const [r] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Lectrice', 'l@exemple.test', 'x')");
        uid = r.insertId;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.log('  (MySQL injoignable — tests de suivi sautés :', e.code || e.message, ')');
    }
});

after(async () => {
    delete (C || {}).requete?.http;
    fs.rmSync(dossier, { recursive: true, force: true });
    if (!pool) return;
    await pool.query('DROP DATABASE IF EXISTS inko_test_suivi').catch(() => {});
    await pool.end().catch(() => {});
});

test('connecter Bangumi : le jeton est chiffré en base, et le compte apparaît', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    C.requete.http = async (o) => (o.url.endsWith('/v0/me') ? { status: 200, data: { username: 'lina', nickname: 'Lina' } } : { status: 404, data: {} });
    assert.deepEqual(await S.connecter(uid, 'bangumi', { jeton: 'secret-bgm' }), { nom: 'Lina' });
    const [[l]] = await pool.query('SELECT jetons FROM suivi_comptes WHERE user_id = ?', [uid]);
    assert.ok(!l.jetons.includes('secret-bgm'), 'le jeton n’est pas en clair');
    const b = (await S.services(uid)).find((s) => s.id === 'bangumi');
    assert.deepEqual(b.compte, { nom: 'Lina', etat: 'ok' });
    const mal = (await S.services(uid)).find((s) => s.id === 'myanimelist');
    assert.equal(mal.pret, false, 'sans application du hub, MyAnimeList attend l’administrateur');
});

test('lier une série puis écrire : seuls les champs que le service garde partent', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    const envoye = [];
    C.requete.http = async (o) => {
        if (o.method === 'PATCH' || o.method === 'POST') { envoye.push(o.data); return { status: 200, data: {} }; }
        if (o.url.includes('/collections/12')) return { status: 200, data: { type: 3, ep_status: 9 } };
        return { status: 404, data: {} };
    };
    await S.lier(uid, 'bangumi', 'serie-1', 'mangadex', '12', 'Titre');
    assert.deepEqual((await S.liens(uid, 'serie-1', 'mangadex')).map((l) => [l.service, l.distant_id]), [['bangumi', '12']]);
    const e = await S.ecrire(uid, 'bangumi', '12', { chapitre: 9, debut: '2026-01-01' });
    assert.deepEqual(envoye, [{ ep_status: 9 }], 'Bangumi ne garde pas de date : elle n’est pas envoyée');
    assert.equal(e.chapitre, 9);
    await assert.rejects(S.lier(uid, 'bangumi', 'serie-1', 'mangadex', '../x'), /invalide/);
});

test('un jeton refusé marque le compte « à reconnecter »', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    C.requete.http = async () => ({ status: 401, data: {} });
    await assert.rejects(S.lire(uid, 'bangumi', '12'), (e) => e.code === 'RECONNECTER');
    assert.equal((await S.services(uid)).find((s) => s.id === 'bangumi').compte.etat, 'reconnecter');
});

test('Kitsu : un jeton qui expire est rafraîchi avant l’appel', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    let jetonVu = null;
    C.requete.http = async (o) => {
        if (o.url.endsWith('/oauth/token')) {
            return { status: 200, data: o.data.grant_type === 'password' ? { access_token: 'vieux', refresh_token: 'r1', expires_in: 60 } : { access_token: 'neuf', refresh_token: 'r2', expires_in: 3600 * 24 } };
        }
        if (o.url.endsWith('/users')) return { status: 200, data: { data: [{ id: '9', attributes: { name: 'Lina' } }] } };
        if (o.url.endsWith('/library-entries')) { jetonVu = o.headers.Authorization; return { status: 200, data: { data: [] } }; }
        return { status: 404, data: {} };
    };
    await S.connecter(uid, 'kitsu', { identifiant: 'l@x.test', motDePasse: 'x' });
    assert.equal(await S.lire(uid, 'kitsu', '5'), null);
    assert.equal(jetonVu, 'Bearer neuf');
});

test('OAuth : l’état est à usage unique et lié à la personne ; l’adresse de retour est contrôlée', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    await assert.rejects(async () => S.autoriser(uid, 'myanimelist', 'http://hub.local/suivi-retour.html'), (e) => e.code === 'CONFIG');
    S.poserClient('myanimelist', { clientId: 'client-mal-123' });
    assert.ok(!fs.readFileSync(path.join(dossier, 'suivi.json'), 'utf8').includes('"secret": "'), 'aucun secret écrit');
    await assert.rejects(async () => S.autoriser(uid, 'myanimelist', 'https://ailleurs.example/vol'), /retour invalide/);
    const { url, etat } = S.autoriser(uid, 'myanimelist', 'http://hub.local/suivi-retour.html');
    assert.match(url, /client_id=client-mal-123/);
    await assert.rejects(S.retour(uid + 1, etat, 'code'), /expiré/);
    await assert.rejects(S.retour(uid, etat, 'code'), /expiré/, 'un état ne sert qu’une fois');
    assert.throws(() => S.poserClient('shikimori', { clientId: 'client-shiki' }), /secret/);
});

test('l’export du compte emporte les liens, jamais les jetons', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    const photo = await require('../lib/compte-donnees').exporter(uid);
    assert.ok(photo.tables.suivi_liens && photo.tables.suivi_liens.length === 1);
    assert.equal(photo.tables.suivi_comptes, undefined);
    await S.deconnecter(uid, 'bangumi');
    assert.equal((await S.services(uid)).find((s) => s.id === 'bangumi').compte, null);
});
