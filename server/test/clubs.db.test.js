// ============================================================
// SOC-09 : un club de lecture, éprouvé en HTTP sur une base jetable.
// A l'organise, B y entre, C refuse, D n'y est pas.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_clubs';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-clubs-'));

const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false, A, B, C, D, idA, idB, idC, idD;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_clubs');
        await admin.query('CREATE DATABASE inko_test_clubs CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_clubs');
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
        const c = await inscrire('Cadet'); C = c.token; idC = c.user.id;
        const d = await inscrire('Passant'); D = d.token; idD = d.user.id;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

// Vingt écritures par minute et par adresse : trois comptes sur la même machine les épuisent.
beforeEach(() => { if (disponible) require('../middleware/security').writeLimiter.resetKey('127.0.0.1'); });

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_clubs'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const api = async (jeton, methode, chemin, corps) => {
    const r = await fetch(BASE + chemin, { method: methode, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: corps && JSON.stringify(corps) });
    return { statut: r.status, corps: await r.json().catch(() => null) };
};
const lire = (jeton, chapitre, mangaId = 'berserk') => api(jeton, 'POST', '/me/read-chapters', { mangaId, chapterId: `${mangaId}-${chapitre}`, chapter: chapitre });
const notifs = async (qui, type) => (await pool.query('SELECT title, body, link, group_count FROM notifications WHERE user_id = ? AND type = ? ORDER BY id', [qui, type]))[0];
const attendre = async (condition) => { for (let i = 0; i < 40; i++) { const r = await condition(); if (r) return r; await new Promise((ok) => setTimeout(ok, 50)); } return null; };
const ETAPES = [{ nom: 'Le guerrier noir', du: 1, au: 3, pour: '2026-12-31' }, { du: 4, au: 6, pour: '2027-01-07' }];
const place = (club, nom) => club.membres.find((m) => m.nom === nom)?.chapitre;
let club;

test('créer : les étapes sont vérifiées, les invités prévenus', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const corps = { mangaId: 'berserk', source: 'mangadex', titre: 'Berserk', etapes: ETAPES, membres: [idB, idC] };
    for (const [etapes, phrase] of [[[], 'au moins une'], [[{ du: 3, au: 1 }], 'dans l’ordre'], [[{ du: 1, au: 3 }, { du: 3, au: 6 }], 'chevaucher'], [[{ du: 1, au: 3, pour: '2026-02-31' }], 'illisible']]) {
        const r = await api(A, 'POST', '/me/clubs', { ...corps, etapes });
        assert.equal(r.statut, 400);
        assert.match(r.corps.error, new RegExp(phrase));
    }
    assert.equal((await api(A, 'POST', '/me/clubs', { ...corps, membres: [99999] })).statut, 404);
    assert.deepEqual((await api(A, 'GET', '/me/clubs')).corps.clubs, [], 'un refus ne laisse rien');
    const r = await api(A, 'POST', '/me/clubs', corps);
    assert.equal(r.statut, 201);
    club = r.corps.club.id;
    assert.equal(r.corps.club.role, 'organise');
    assert.deepEqual(r.corps.club.etapes.map((e) => [e.nom, e.du, e.au, e.pour]), [['Le guerrier noir', 1, 3, '2026-12-31'], [null, 4, 6, '2027-01-07']]);
    const [n] = await notifs(idB, 'club_invitation');
    assert.equal(n.title, 'Lectrice t’invite à lire « Berserk » à plusieurs');
    assert.equal(n.link, `/clubs.html?id=${club}`);
    assert.equal((await api(B, 'GET', '/me/foyer/activite')).corps.clubs, 1, 'l’accueil sait qu’il y a quelque chose');
    assert.equal((await api(D, 'GET', '/me/foyer/activite')).corps.clubs, 0);
});

test('un invité voit qui lit, pas où ils en sont ; un inconnu ne voit rien', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await lire(A, 1);
    await lire(A, 2);
    const vu = (await api(B, 'GET', `/me/clubs/${club}`)).corps.club;
    assert.equal(vu.role, 'invite');
    assert.deepEqual(vu.membres.map((m) => [m.nom, m.chapitre]), [['Lectrice', null], ['Voisine', null], ['Cadet', null]]);
    assert.equal((await api(B, 'GET', `/me/clubs/${club}/etapes/3/messages`)).statut, 404);
    for (const [methode, chemin, corps] of [['GET', ''], ['PUT', '', { nom: 'x' }], ['DELETE', ''], ['POST', '/reponse', { accepte: true }], ['PUT', '/position', { chapitre: 3 }], ['DELETE', '/membres/moi'],
        ['GET', '/etapes/3/messages'], ['POST', '/etapes/3/messages', { texte: 'x' }], ['DELETE', '/messages/1']]) {
        assert.equal((await api(D, methode, `/me/clubs/${club}${chemin}`, corps)).statut, 404, `${methode} ${chemin}`);
    }
});

test('accepter montre où en est chacun ; refuser efface l’invitation', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.equal((await api(B, 'POST', `/me/clubs/${club}/reponse`, { accepte: true })).corps.club.role, 'membre');
    assert.deepEqual((await api(C, 'POST', `/me/clubs/${club}/reponse`, { accepte: false })).corps, { club: null });
    assert.equal((await api(C, 'GET', `/me/clubs/${club}`)).statut, 404);
    // B lit la même série ailleurs : le titre de sa bibliothèque fait le lien.
    await api(B, 'POST', '/me/favorites', { mangaId: 'autre-berserk', source: 'comick', title: 'Berserk' });
    await lire(B, 4, 'autre-berserk');
    const vu = (await api(A, 'GET', `/me/clubs/${club}`)).corps.club;
    assert.deepEqual([place(vu, 'Lectrice'), place(vu, 'Voisine')], [2, 4]);
    assert.equal(vu.membres.length, 2);
});

test('la discussion d’une étape ne s’ouvre qu’à qui l’a finie', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const chemin = `/me/clubs/${club}/etapes/3/messages`;
    const ecrit = await api(B, 'POST', chemin, { texte: 'La fin de l’arc, quand il tombe…' });
    assert.equal(ecrit.statut, 201);
    assert.deepEqual(ecrit.corps.messages.map((m) => [m.auteur, m.moi, m.texte]), [['Voisine', true, 'La fin de l’arc, quand il tombe…']]);
    const [n] = await notifs(idA, 'club_message');
    assert.ok(!/tombe/.test(n.title + n.body), 'la notification ne raconte rien');
    assert.match(n.body, /quand tu auras fini/);
    assert.deepEqual((await api(A, 'GET', chemin)).corps, { ouverte: false, total: 1, messages: [] });
    assert.equal((await api(A, 'GET', chemin + '?quandMeme=1')).corps.messages.length, 1, 'sauf à le demander');
    assert.equal((await notifs(idA, 'club_etape')).length, 0);
    await lire(A, 3);
    assert.equal((await api(A, 'GET', chemin)).corps.messages.length, 1);
    const [fin] = await attendre(async () => { const l = await notifs(idA, 'club_etape'); return l.length && l; }) || [];
    assert.match(fin?.body || '', /Vous avez tous fini « Le guerrier noir »/);
    assert.equal((await attendre(async () => { const l = await notifs(idB, 'club_etape'); return l.length && l; }) || []).length, 1);
    assert.equal((await api(A, 'POST', chemin, { texte: '   ' })).statut, 400);
});

test('dire où l’on en est sur papier, et l’annonce ne part qu’une fois', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query("UPDATE notifications SET is_read = 1 WHERE type = 'club_etape'");
    assert.equal(place((await api(A, 'PUT', `/me/clubs/${club}/position`, { chapitre: 6 })).corps.club, 'Lectrice'), 6);
    assert.equal((await notifs(idB, 'club_etape')).length, 1, 'B n’a pas fini la deuxième');
    await api(B, 'PUT', `/me/clubs/${club}/position`, { chapitre: 6 });
    await api(B, 'PUT', `/me/clubs/${club}/position`, { chapitre: 7 });
    assert.equal((await notifs(idB, 'club_etape')).length, 2);
});

test('redécouper : à qui organise, sans perdre un message ni réannoncer', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.equal((await api(B, 'PUT', `/me/clubs/${club}`, { nom: 'À moi' })).statut, 403);
    const r = await api(A, 'PUT', `/me/clubs/${club}`, { nom: 'Les épées', etapes: [{ du: 1, au: 2 }, { du: 4, au: 5 }, { du: 6, au: 9 }] });
    assert.equal(r.corps.club.nom, 'Les épées');
    assert.deepEqual(r.corps.club.etapes.map((e) => e.messages), [0, 1, 0], 'le message du chapitre 3 suit la première étape qui le contient');
    await lire(A, 5);
    await new Promise((ok) => setTimeout(ok, 150));
    assert.equal((await notifs(idB, 'club_etape')).length, 2, 'rien de neuf à annoncer');
    assert.equal(r.corps.club.membres.length, 2, 'les invités ne bougent pas quand on n’en parle pas');
});

test('effacer : les siens, ou tous quand on organise', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const chemin = `/me/clubs/${club}/etapes/5/messages`;
    const deA = (await api(A, 'POST', chemin, { texte: 'Bien vu' })).corps.id;
    assert.equal((await api(B, 'DELETE', `/me/clubs/${club}/messages/${deA}`)).statut, 404);
    const deB = (await api(B, 'GET', chemin)).corps.messages[0];
    assert.equal(deB.moi, true);
    assert.equal((await api(A, 'DELETE', `/me/clubs/${club}/messages/${deB.id}`)).statut, 200);
    assert.deepEqual((await api(B, 'GET', chemin)).corps.messages.map((m) => m.texte), ['Bien vu']);
});

test('la sauvegarde d’un compte ne contient ni club ni discussion', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const { tables } = await require('../lib/compte-donnees').exporter(idA);
    assert.deepEqual(Object.keys(tables).filter((x) => x.startsWith('club')), []);
});

test('qui organise s’en va : la suivante prend la suite ; la dernière partie ferme', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.equal((await api(B, 'DELETE', `/me/clubs/${club}`)).statut, 403);
    await api(A, 'PUT', `/me/clubs/${club}`, { membres: [idB, idD] });
    await api(A, 'DELETE', `/me/clubs/${club}/membres/moi`);
    const vu = (await api(B, 'GET', `/me/clubs/${club}`)).corps.club;
    assert.equal(vu.role, 'organise');
    assert.equal(vu.etapes[1].messages, 1, 'la discussion reste');
    await api(B, 'DELETE', `/me/clubs/${club}/membres/moi`);
    assert.deepEqual((await api(D, 'GET', '/me/clubs')).corps.clubs, [], 'une invitation seule ne tient pas un club');
    const [[reste]] = await pool.query('SELECT (SELECT COUNT(*) FROM clubs) + (SELECT COUNT(*) FROM club_etapes) + (SELECT COUNT(*) FROM club_messages) AS n');
    assert.equal(Number(reste.n), 0);
});
