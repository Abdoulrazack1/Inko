// SUI-06 : la file d'envoi vers les services de suivi, sur une base jetable
// `inko_test_envois`. Les services sont simulés.
process.env.DB_NAME = 'inko_test_envois';
process.env.NODE_ENV = 'test';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-envois-'));
process.env.INKO_REGLAGES_DIR = dossier;

let pool, S, C, E, disponible = false, uid;
// Un Bangumi simulé : ce qu'il sait de chaque fiche, et ce qu'on lui a écrit.
let distant, ecrits, reponse;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        const admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_envois');
        await admin.query('CREATE DATABASE inko_test_envois CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_envois');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        await admin.end();
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        S = require('../lib/suivi');
        C = require('../lib/suivi/commun');
        E = require('../lib/suivi/envois');
        E._rythme.pause = 0;
        const [r] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Lectrice', 'l@exemple.test', 'x')");
        uid = r.insertId;
        C.requete.http = async () => ({ status: 200, data: { username: 'lina', nickname: 'Lina' } });
        await S.connecter(uid, 'bangumi', { jeton: 'j' });
        await pool.query("INSERT INTO favorites (user_id, manga_id, source, title, status) VALUES (?, 'a', 'mangadex', 'Série A', 'reading'), (?, 'b', 'mangadex', 'Série B', 'completed')", [uid, uid]);
        await S.lier(uid, 'bangumi', 'a', 'mangadex', '1', 'A');
        await S.lier(uid, 'bangumi', 'b', 'mangadex', '2', 'B');
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.log('  (MySQL injoignable — tests de la file d’envoi sautés :', e.code || e.message, ')');
    }
});

after(async () => {
    delete (C || {}).requete?.http;
    fs.rmSync(dossier, { recursive: true, force: true });
    if (!pool) return;
    await pool.query('DROP DATABASE IF EXISTS inko_test_envois').catch(() => {});
    await pool.end().catch(() => {});
});

beforeEach(async () => {
    if (!disponible) return;
    distant = {}; ecrits = []; reponse = null;
    E._enPause.clear();
    await pool.query('DELETE FROM suivi_envois');
    await pool.query('DELETE FROM read_chapters');
    await pool.query("UPDATE suivi_comptes SET etat = 'ok', auto = 1");
    C.requete.http = async (o) => {
        if (reponse) return reponse;
        const id = /collections\/(\d+)/.exec(o.url)?.[1];
        if (o.method === 'GET') return distant[id] ? { status: 200, data: distant[id] } : { status: 404, data: {} };
        ecrits.push([id, o.data]);
        distant[id] = { ...distant[id], ...o.data };
        return { status: 200, data: {} };
    };
});

const lireChapitres = (manga, ...n) => pool.query('INSERT IGNORE INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES ?', [n.map((x) => [uid, manga, `${manga}-${x}`, x])]);
const toutDu = () => pool.query('UPDATE suivi_envois SET prochain = CURRENT_TIMESTAMP');
const sauter = (t) => { if (!disponible) t.skip('MySQL injoignable'); return !disponible; };

test('ce qui part, et ce qui ne recule jamais', () => {
    const f = require('../lib/suivi/envois').aEnvoyer;
    const inko = { statut: 'reading', chapitre: 12, note: 8 };
    // Lire : le chapitre, et « à lire » devient « en cours ».
    assert.deepEqual(f(inko, { statut: 'reading', chapitre: 9 }, ['chapitre']), { chapitre: 12 });
    assert.deepEqual(f(inko, { statut: 'planned', chapitre: 0 }, ['chapitre']), { chapitre: 12, statut: 'reading' });
    assert.deepEqual(f(inko, null, ['chapitre']), { chapitre: 12, statut: 'reading' });
    // Plus avancé là-bas, ou terminé : rien ne bouge.
    assert.deepEqual(f(inko, { statut: 'completed', chapitre: 40 }, ['chapitre']), {});
    assert.deepEqual(f(inko, { statut: 'completed', chapitre: 5 }, ['chapitre']), { chapitre: 12 });
    // Un statut posé dans Inko, lui, est envoyé tel quel.
    assert.deepEqual(f(inko, { statut: 'completed', chapitre: 40 }, ['statut']), { statut: 'reading' });
    assert.deepEqual(f(inko, { statut: 'reading', chapitre: 12, note: 8 }, ['statut', 'chapitre', 'note']), {});
    assert.deepEqual(f({ statut: null, chapitre: null, note: null }, { statut: 'reading' }, ['statut', 'chapitre', 'note']), {}, 'ce qu’Inko ignore n’efface rien');
    // « Tout envoyer » dit : les valeurs d'Inko, même en arrière.
    assert.deepEqual(f(inko, { statut: 'completed', chapitre: 40, note: 5 }, ['statut', 'chapitre', 'note'], true), { chapitre: 12, note: 8, statut: 'reading' });
});

test('dix chapitres lus de suite font un seul envoi, avec le dernier', async (t) => {
    if (sauter(t)) return;
    distant[1] = { type: 1, ep_status: 0 };
    for (let n = 1; n <= 10; n++) { await lireChapitres('a', n); await E.signaler(uid, 'a', 'chapitre'); }
    await E.signaler(uid, 'a', 'statut');
    assert.equal((await E.lister(uid)).length, 1);
    await toutDu();
    assert.equal((await E.tourner()).fait, 1);
    assert.deepEqual(ecrits, [['1', { type: 3 }], ['1', { ep_status: 10 }]]);   // Bangumi prend la collection, puis le chapitre
    const [l] = await E.lister(uid);
    assert.deepEqual([l.etat, l.titre, l.envoye], ['fait', 'Série A', { chapitre: 10, statut: 'reading' }]);
    // Le suivant repart de zéro : le statut n'est pas redemandé.
    await lireChapitres('a', 11);
    await E.signaler(uid, 'a', 'chapitre');
    const [[{ champs }]] = await pool.query('SELECT champs FROM suivi_envois');
    assert.equal(String(champs), 'chapitre');
});

test('une série non associée, ou un compte réglé sur « à la main », n’entre pas dans la file', async (t) => {
    if (sauter(t)) return;
    await E.signaler(uid, 'inconnue', 'chapitre');
    await E.regler(uid, 'bangumi', false);
    await E.signaler(uid, 'a', 'chapitre');
    assert.deepEqual(await E.lister(uid), []);
    assert.equal((await S.services(uid)).find((s) => s.id === 'bangumi').compte.auto, false);
});

test('le service tombe : on réessaie de plus en plus tard, puis on le montre, et on rejoue', async (t) => {
    if (sauter(t)) return;
    await lireChapitres('a', 3);
    await E.signaler(uid, 'a', 'chapitre');
    reponse = { status: 503, data: {} };
    const attentes = [];
    for (let i = 0; i < 8; i++) {
        await toutDu();
        await E.tourner();
        const [l] = await E.lister(uid);
        attentes.push(l.etat === 'attente' ? l.dans : l.etat);
    }
    assert.ok(attentes[0] <= 60 && attentes[0] > 50, String(attentes));
    assert.ok(attentes[3] > 7000, String(attentes));
    assert.equal(attentes[7], 'echec');
    const [rate] = await E.lister(uid);
    assert.match(rate.erreur, /Bangumi ne répond pas/);
    assert.equal((await S.services(uid)).find((s) => s.id === 'bangumi').echecs, 1);
    reponse = null;
    assert.equal(await E.rejouer(uid, { service: 'bangumi' }), 1);
    assert.equal((await E.tourner()).fait, 1);
    assert.equal(distant[1].ep_status, 3);
});

test('le service limite les requêtes : toute sa file attend le temps demandé', async (t) => {
    if (sauter(t)) return;
    await lireChapitres('a', 1); await lireChapitres('b', 1);
    await E.signaler(uid, 'a', 'chapitre'); await E.signaler(uid, 'b', 'chapitre');
    await toutDu();
    reponse = { status: 429, headers: { 'retry-after': '120' }, data: {} };
    assert.deepEqual(await E.tourner(), { fait: 0, panne: 0, echec: 0, pause: 1, compte: 0 }, 'la deuxième série n’est pas tentée');
    reponse = null;
    await toutDu();
    assert.equal((await E.tourner()).fait, 0, 'deux minutes ne sont pas passées');
    E._enPause.clear();
    assert.equal((await E.tourner()).fait, 2);
    assert.equal(C.delaiDemande({ 'retry-after': '5' }), 30);
    assert.equal(C.delaiDemande({}), 60);
    assert.equal(C.delaiDemande({ 'retry-after': '999999' }), 3600);
});

test('la connexion expire : la file attend, et repart quand le compte est reconnecté', async (t) => {
    if (sauter(t)) return;
    await lireChapitres('a', 1); await lireChapitres('b', 1);
    await E.signaler(uid, 'a', 'chapitre'); await E.signaler(uid, 'b', 'chapitre');
    await toutDu();
    reponse = { status: 401, data: {} };
    const r = await E.tourner();
    assert.deepEqual([r.compte, r.echec], [1, 0]);
    assert.deepEqual((await E.lister(uid)).map((l) => l.etat), ['attente', 'attente']);
    reponse = null;
    assert.equal((await E.tourner()).fait, 0, 'rien ne part sans compte');
    await pool.query("UPDATE suivi_comptes SET etat = 'ok'");
    await toutDu();
    assert.equal((await E.tourner()).fait, 2);
});

test('un chapitre lu PENDANT l’envoi n’est pas perdu', async (t) => {
    if (sauter(t)) return;
    await lireChapitres('a', 1);
    await E.signaler(uid, 'a', 'chapitre');
    await toutDu();
    const http = C.requete.http;
    let fois = 0;
    C.requete.http = async (o) => {
        if (o.method !== 'GET' && !fois++) { await lireChapitres('a', 2); await E.signaler(uid, 'a', 'chapitre'); }
        return http(o);
    };
    await E.tourner();
    assert.equal((await E.lister(uid))[0].etat, 'attente');
    await toutDu();
    await E.tourner();
    assert.equal(distant[1].ep_status, 2);
    assert.equal((await E.lister(uid))[0].etat, 'fait');
});

test('changer de fiche ou déconnecter vide ce qui attendait ; personne ne touche la file d’un autre', async (t) => {
    if (sauter(t)) return;
    await E.signaler(uid, 'a', 'statut');
    await E.signaler(uid, 'b', 'statut');
    const [l] = await E.lister(uid);
    assert.equal(await E.retirer(uid + 1, l.id), 0);
    assert.equal(await E.rejouer(uid + 1, { id: l.id }), 0);
    assert.deepEqual(await E.lister(uid + 1), []);
    await S.lier(uid, 'bangumi', 'a', 'mangadex', '1', 'A');
    assert.equal((await E.lister(uid)).length, 2, 'la même fiche ne change rien');
    await S.lier(uid, 'bangumi', 'a', 'mangadex', '9', 'Autre');
    assert.deepEqual((await E.lister(uid)).map((x) => x.mangaId), ['b']);
    await S.lier(uid, 'bangumi', 'a', 'mangadex', '1', 'A');
    assert.equal(await E.envoyer(uid, 'bangumi', [{ mangaId: 'a', source: 'mangadex' }, { mangaId: 'inconnue' }]), 1);
    await S.deconnecter(uid, 'bangumi');
    assert.deepEqual(await E.lister(uid), []);
});
