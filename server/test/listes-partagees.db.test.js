// ============================================================
// SOC-05 : une liste à plusieurs mains, éprouvée en HTTP sur une base jetable.
// A possède la liste, B y écrit, C la lit, D n'y est pas.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_listes_partagees';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-listes-partagees-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false, A, B, C, D, idA, idB, idC;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_listes_partagees');
        await admin.query('CREATE DATABASE inko_test_listes_partagees CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_listes_partagees');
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
        D = (await inscrire('Passant')).token;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_listes_partagees'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const api = async (jeton, methode, chemin, corps) => {
    const r = await fetch(BASE + chemin, { method: methode, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: corps && JSON.stringify(corps) });
    return { statut: r.status, corps: await r.json().catch(() => null) };
};
const listeDe = async (jeton, id) => (await api(jeton, 'GET', '/me/lists')).corps.find((l) => l.id === id);
const notifs = async (qui) => (await pool.query("SELECT type, title, body, link, group_count FROM notifications WHERE user_id = ? AND type LIKE 'liste%' ORDER BY id", [qui]))[0];
const serie = (n) => ({ mangaId: 'sp-' + n, source: 'mangadex', title: 'Série ' + n });
let liste;

test('inviter : chacun a son rôle, et les nouveaux sont prévenus une fois', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    liste = (await api(A, 'POST', '/me/lists', { name: 'À deux' })).corps.id;
    await api(A, 'POST', `/me/lists/${liste}/items`, serie(1));
    assert.equal(await listeDe(B, liste), undefined, 'pas invitée : elle n’en sait rien');
    const r = await api(A, 'PUT', `/me/lists/${liste}/membres`, { membres: [{ id: idB, ecrire: true }, { id: idC, ecrire: false }] });
    assert.equal(r.statut, 200);
    assert.deepEqual(r.corps.membres, [{ id: idC, nom: 'Cadet', ecrire: false }, { id: idB, nom: 'Voisine', ecrire: true }]);

    const chezA = await listeDe(A, liste), chezB = await listeDe(B, liste), chezC = await listeDe(C, liste);
    assert.deepEqual([chezA.role, chezB.role, chezC.role], ['proprietaire', 'ecrire', 'lire']);
    assert.deepEqual(chezB.proprietaire, { id: idA, nom: 'Lectrice' });
    assert.deepEqual(chezC.items.map((i) => i.title), ['Série 1']);
    assert.equal(await listeDe(D, liste), undefined);

    // Changer un droit ne prévient pas à nouveau.
    await api(A, 'PUT', `/me/lists/${liste}/membres`, { membres: [{ id: idB, ecrire: true }, { id: idC, ecrire: false }] });
    const n = await notifs(idB);
    assert.equal(n.length, 1);
    assert.deepEqual([n[0].title, n[0].body, n[0].link], ['Lectrice partage la liste « À deux » avec toi', 'Tu peux y ajouter des séries.', `/collection-detail.html?id=${liste}`]);
    assert.equal((await notifs(idC))[0].body, 'Tu peux la lire.');
});

test('écrire : ajouter, ranger, retirer ; et rien de plus', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.equal((await api(B, 'POST', `/me/lists/${liste}/items`, serie(2))).statut, 200);
    assert.equal((await api(B, 'POST', `/me/lists/${liste}/items`, serie(3))).statut, 200);
    assert.equal((await api(B, 'PUT', `/me/lists/${liste}/order`, { mangaIds: ['sp-3', 'sp-1', 'sp-2'] })).statut, 200);
    const l = await listeDe(A, liste);
    assert.deepEqual(l.items.map((i) => [i.title, i.par]), [['Série 3', 'Voisine'], ['Série 1', 'Lectrice'], ['Série 2', 'Voisine']]);
    assert.equal((await api(B, 'DELETE', `/me/lists/${liste}/items/sp-1`)).statut, 200);
    assert.deepEqual((await listeDe(A, liste)).mangaIds, ['sp-3', 'sp-2']);

    // Deux ajouts de suite : une seule notification, qui dit qu'il y en a d'autres.
    const n = (await notifs(idA)).filter((x) => x.type === 'liste_ajout');
    assert.equal(n.length, 1);
    assert.equal(n[0].group_count, 2);
    assert.equal(n[0].body, 'Voisine a ajouté « Série 3 » et d’autres séries.');
    assert.equal((await notifs(idB)).filter((x) => x.type === 'liste_ajout').length, 0, 'pas celle qui ajoute');

    // Le nom, la visibilité, les invités et la suppression restent à l'autrice.
    assert.equal((await api(B, 'PUT', `/me/lists/${liste}`, { name: 'Volée', isPublic: true })).statut, 403);
    assert.equal((await api(B, 'PUT', `/me/lists/${liste}/membres`, { membres: [] })).statut, 403);
    assert.equal((await api(B, 'DELETE', `/me/lists/${liste}`)).statut, 403);
    const apres = await listeDe(A, liste);
    assert.deepEqual([apres.name, apres.isPublic, apres.membres.length], ['À deux', false, 2]);
});

test('lire : voir et copier, jamais modifier ; sans invitation, 404', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    for (const [jeton, statut] of [[C, 403], [D, 404]]) {
        assert.equal((await api(jeton, 'POST', `/me/lists/${liste}/items`, serie(9))).statut, statut);
        assert.equal((await api(jeton, 'PUT', `/me/lists/${liste}/order`, { mangaIds: ['sp-2', 'sp-3'] })).statut, statut);
        assert.equal((await api(jeton, 'DELETE', `/me/lists/${liste}/items/sp-2`)).statut, statut);
        assert.equal((await api(jeton, 'PUT', `/me/lists/${liste}/membres`, { membres: [] })).statut, statut);
    }
    assert.equal((await api(D, 'DELETE', `/me/lists/${liste}`)).statut, 200, 'comme avant : rien n’est touché');
    assert.deepEqual((await listeDe(A, liste)).mangaIds, ['sp-3', 'sp-2']);
    const copie = await api(C, 'POST', '/me/lists/copier', { depuis: [liste], name: 'Ma version' });
    assert.equal(copie.corps.count, 2);
    assert.equal((await listeDe(C, copie.corps.id)).role, 'proprietaire');
    assert.equal((await api(D, 'POST', '/me/lists/copier', { depuis: [liste], name: 'Non' })).statut, 404);
});

test('une liste intelligente partagée se lit : les critères restent chez leur autrice', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await api(A, 'POST', '/me/favorites', { mangaId: 'int-1', source: 'mangadex', title: 'Suivie par A' });
    const id = (await api(A, 'POST', '/me/lists', { name: 'Toute seule', rules: { source: 'mangadex' } })).corps.id;
    await api(A, 'PUT', `/me/lists/${id}/membres`, { membres: [{ id: idB, ecrire: true }] });
    const l = await listeDe(B, id);
    assert.deepEqual([l.role, l.smart, l.rules, l.items.map((i) => i.title)], ['lire', true, null, ['Suivie par A']]);
    assert.equal((await api(B, 'POST', `/me/lists/${id}/items`, serie(5))).statut, 403);
});

test('invitations refusées : soi-même, un inconnu, une saisie abîmée', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const inviter = async (membres) => (await api(A, 'PUT', `/me/lists/${liste}/membres`, { membres })).statut;
    assert.equal(await inviter([{ id: idA, ecrire: true }]), 400);
    assert.equal(await inviter([{ id: 999999 }]), 404);
    assert.equal(await inviter([{ id: '1 OR 1=1' }]), 400);
    assert.equal(await inviter('tous'), 400);
    await pool.query('UPDATE users SET banned = 1 WHERE id = ?', [idC]);
    assert.equal(await inviter([{ id: idC }]), 404, 'un compte banni ne s’invite pas');
    await pool.query('UPDATE users SET banned = 0 WHERE id = ?', [idC]);
    assert.equal((await listeDe(A, liste)).membres.length, 2, 'rien n’a changé');
});

test('quitter, être retiré ; l’export ne dit pas qui a ajouté quoi', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.equal((await api(C, 'DELETE', `/me/lists/${liste}/membres/moi`)).statut, 200);
    assert.equal(await listeDe(C, liste), undefined);
    assert.equal((await api(C, 'DELETE', `/me/lists/${liste}/membres/moi`)).statut, 404);

    const { exporter, importer } = require('../lib/compte-donnees');
    const photo = await exporter(idA);
    assert.ok(photo.tables.list_items.length && !('ajoute_par' in photo.tables.list_items[0]));
    assert.equal(photo.tables.liste_membres, undefined);
    // Une vieille photographie abîmée ou retouchée n'attribue rien à un autre compte.
    photo.tables.list_items.forEach((i) => { i.ajoute_par = idB; });
    photo.tables.lists.forEach((l) => { l.name = 'Rendue : ' + l.name; });
    await importer(idA, photo);
    const [[rendue]] = await pool.query("SELECT COUNT(*) AS n, COUNT(i.ajoute_par) AS nommes FROM list_items i JOIN lists l ON l.id = i.list_id WHERE l.name = 'Rendue : À deux'");
    assert.deepEqual([Number(rendue.n), Number(rendue.nommes)], [2, 0]);

    assert.equal((await api(A, 'PUT', `/me/lists/${liste}/membres`, { membres: [] })).statut, 200);
    assert.equal(await listeDe(B, liste), undefined);
    // Supprimer le compte de B laisse ses ajouts, sans nom.
    await pool.query('DELETE FROM users WHERE id = ?', [idB]);
    assert.deepEqual((await listeDe(A, liste)).mangaIds, ['sp-3', 'sp-2']);
});

test('liste intelligente « En cours » : une série suivie d’un cœur compte dès qu’elle est commencée', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await pool.query("INSERT INTO favorites (user_id, manga_id, title, status) VALUES (?, 'coeur-lu', 'Lue', NULL), (?, 'coeur', 'Pas lue', NULL), (?, 'finie', 'Finie', 'completed')", [idC, idC, idC]);
    await pool.query("INSERT INTO progress (user_id, manga_id, chapter_id) VALUES (?, 'coeur-lu', 'c1'), (?, 'finie', 'c9')", [idC, idC]);
    const ids = async (status) => (await api(C, 'POST', '/me/lists/apercu', { rules: { status: [status] } })).corps.items.map((x) => x.id);
    assert.deepEqual(await ids('reading'), ['coeur-lu']);
    assert.deepEqual(await ids('completed'), ['finie']);
});
