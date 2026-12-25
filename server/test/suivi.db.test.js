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
    assert.deepEqual(b.compte, { nom: 'Lina', etat: 'ok', auto: true });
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
    assert.match(S.autoriser(uid, 'myanimelist', 'http://hub.local/suivi-retour.html', true).etat, /^app\./, 'demandé depuis le téléphone : la page de retour y ramène');
    await assert.rejects(S.retour(uid + 1, etat, 'code'), /expiré/);
    await assert.rejects(S.retour(uid, etat, 'code'), /expiré/, 'un état ne sert qu’une fois');
    assert.throws(() => S.poserClient('shikimori', { clientId: 'client-shiki' }), /secret/);
});

test('SUI-04 : proposer — la liste du service d’abord, la recherche ensuite ; associer en lot', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    const cherches = [];
    C.requete.http = async (o) => {
        if (o.url.endsWith('/v0/me')) return { status: 200, data: { username: 'lina', nickname: 'Lina' } };
        if (o.url.endsWith('/v0/users/lina/collections')) return { status: 200, data: { data: [{ subject_id: 1, type: 3, subject: { name: 'One Piece' } }] } };
        if (o.url.endsWith('/v0/search/subjects')) { cherches.push(o.data.keyword); return { status: 200, data: { data: [{ id: 2, name: 'Berserk', date: '1990-01-01' }] } }; }
        return { status: 404, data: {} };
    };
    await S.connecter(uid, 'bangumi', { jeton: 'j' });
    const p = await S.proposer(uid, 'bangumi', [
        { mangaId: 'op', source: 'mangadex', titre: 'ONE PIECE' },
        { mangaId: 'bk', source: 'mangadex', titre: 'Berserk' },
        { mangaId: 'zz', source: 'mangadex', titre: 'Rien à voir du tout' },
    ]);
    assert.deepEqual(p.map((x) => [x.mangaId, x.candidat && x.candidat.id, x.sur, x.confiance]),
        [['op', '1', 'liste', 1], ['bk', '2', 'recherche', 1], ['zz', null, null, 0]]);
    assert.deepEqual(cherches, ['Berserk', 'Rien à voir du tout'], 'One Piece trouvé dans la liste : pas de recherche');
    assert.equal(await S.lierEnLot(uid, 'bangumi', [{ mangaId: 'op', source: 'mangadex', distantId: '1', distantTitre: 'One Piece' }]), 1);
});

test('SUI-05 : les écarts ne montrent que ce qui diffère, champ par champ', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    await pool.query("INSERT INTO favorites (user_id, manga_id, source, title, status) VALUES (?, 'op', 'mangadex', 'One Piece', 'reading'), (?, 'nr', 'mangadex', 'Naruto', 'completed'), (?, 'na', 'mangadex', 'Sans lien', 'reading')", [uid, uid, uid]);
    await pool.query("INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES (?, 'op', 'c1', 1), (?, 'op', 'c5', 5)", [uid, uid]);
    await pool.query("INSERT INTO ratings (user_id, manga_id, rating) VALUES (?, 'nr', 8)", [uid]);
    await S.lier(uid, 'bangumi', 'nr', 'mangadex', '3', 'Naruto');
    C.requete.http = async (o) => {
        if (o.url.endsWith('/v0/users/lina/collections')) return { status: 200, data: { data: [
            { subject_id: 1, type: 3, ep_status: 9, subject: { name: 'One Piece' } },
            { subject_id: 3, type: 2, ep_status: 0, rate: 8, subject: { name: 'Naruto' } },
        ] } };
        return { status: 404, data: {} };
    };
    const r = await S.ecarts(uid, 'bangumi');
    assert.deepEqual(r.champs, ['statut', 'chapitre', 'note']);
    assert.deepEqual(r.lignes.map((l) => [l.mangaId, l.champs]), [['op', ['chapitre']]], 'Naruto est identique (chapitre 0 = aucun)');
    assert.equal(r.lignes[0].inko.chapitre, 5);
    assert.equal(r.lignes[0].service.chapitre, 9);
    assert.equal(r.identiques, 1);
    assert.equal(r.nonAssociees, 1, '« Sans lien » reste à associer');
});

test('l’export du compte emporte les liens, jamais les jetons', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    const photo = await require('../lib/compte-donnees').exporter(uid);
    assert.equal(photo.tables.suivi_liens.length, 3);
    assert.equal(photo.tables.suivi_comptes, undefined);
    await S.deconnecter(uid, 'bangumi');
    assert.equal((await S.services(uid)).find((s) => s.id === 'bangumi').compte, null);
});
