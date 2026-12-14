// PAGE-06, PAGE-08, PAGE-10 — les pages, cliquées pour de vrai.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../../helpers/page');

const SESSION = { token: 't', user: { id: 1, username: 'lectrice' } };
async function ouvrir(t, page, routes, requete) {
    const p = await ouvrirPage(page, { requete, local: { mh_session: SESSION, mh_source: 'mangadex' }, routes: {
        'GET /health': { ok: true }, 'GET /auth/me': { user: SESSION.user }, 'GET /me/settings': {}, 'GET /me/favorites': [], 'GET /me/bookmarks': [],
        'GET /sources': [{ id: 'mangadex', name: 'MangaDex' }], 'GET /me/notifications/prefs': {}, ...routes,
    } });
    t.after(p.fermer);
    p.tous = (s) => [...p.w.document.querySelectorAll(s)];
    p.saisir = (el, v) => { el.value = v; el.dispatchEvent(new p.w.Event('input', { bubbles: true })); el.dispatchEvent(new p.w.Event('change', { bubbles: true })); };
    p.envoi = (m, c) => p.appels.find((a) => a.methode === m && a.chemin.startsWith(c));
    return p;
}
const liste = (id, name, titres, createdAt) => ({ id, name, description: '', isPublic: false, createdAt, items: titres.map((x) => ({ id: x, title: x })) });
const LISTES = [liste(1, 'Été', ['Berserk'], '2026-03-01'), liste(2, 'Automne <b>', ['Vagabond', 'Slam Dunk'], '2026-01-01')];

test('chercher et trier ses listes, accents compris', async (t) => {
    const p = await ouvrir(t, 'collections.html', { 'GET /me/lists': LISTES });
    const noms = () => p.tous('.list-card-title').map((x) => x.textContent);
    await p.attendre(() => noms().length === 2, 'les deux listes');
    assert.deepEqual(noms(), ['Été', 'Automne <b>']);
    p.saisir(p.$('#listsTri'), 'taille');
    assert.deepEqual(noms(), ['Automne <b>', 'Été']);
    p.saisir(p.$('#listsRecherche'), 'ete');
    assert.deepEqual(noms(), ['Été']);
    p.saisir(p.$('#listsRecherche'), 'slam');
    assert.deepEqual(noms(), ['Automne <b>'], 'un titre contenu suffit');
    p.saisir(p.$('#listsRecherche'), 'zzz');
    assert.match(p.texte('#listsGrid'), /Aucune liste ne correspond/);
});

test('fusionner deux listes ; dupliquer', async (t) => {
    const p = await ouvrir(t, 'collections.html', { 'GET /me/lists': LISTES, 'POST /me/lists/copier': { id: 3, count: 3 } });
    (await p.attendre(() => !p.$('#listsOutils').hidden && p.$('#btnFusionner'), 'le bouton')).click();
    const coches = p.tous('.mh-modal input[type=checkbox]'), ok = p.$('.mh-modal [type=submit]');
    coches[0].click();
    assert.equal(ok.disabled, true, 'une seule liste ne se fusionne pas');
    coches[1].click();
    assert.equal(p.$('#fusionNom').value, 'Été + Automne <b>');
    ok.click();
    await p.attendre(() => p.envoi('POST', '/me/lists/copier') && !p.$('.mh-modal'), 'la fusion');
    assert.deepEqual(p.envoi('POST', '/me/lists/copier').corps, { depuis: [1, 2], name: 'Été + Automne <b>' });
    const q = await ouvrir(t, 'collections.html', { 'GET /me/lists': LISTES, 'POST /me/lists/copier': { id: 3 } });
    (await q.attendre(() => q.$('[data-copie="1"]'), 'dupliquer')).click();
    await q.attendre(() => q.envoi('POST', '/me/lists/copier'), 'la copie');
    assert.deepEqual(q.envoi('POST', '/me/lists/copier').corps, { depuis: [1], name: 'Été (copie)' });
});

const notif = (id, manga, titre, read) => ({ id, type: 'new_chapter', title: 'Nouveau chapitre', body: `${titre} · Chap. 4`, link: `/chapitre.html?manga=${manga}&chapter=c`, read, at: '2026-12-01' });
test('notifications : une seule série à la fois, et effacer les lues après confirmation', async (t) => {
    const p = await ouvrir(t, 'notifications.html', {
        'GET /me/notifications*': { items: [notif(1, 'a', 'Berserk', true), notif(2, 'b', 'Vagabond', false)], total: 2, unread: 1 },
        'DELETE /me/notifications*': { ok: true, count: 1 },
    });
    await p.attendre(() => p.tous('#ntList [data-nid]').length === 2, 'les notifications');
    assert.deepEqual([...p.$('#ntSerie').options].map((o) => o.textContent), ['Toutes les séries', 'Berserk', 'Vagabond']);
    p.saisir(p.$('#ntSerie'), 'b');
    assert.equal(p.tous('#ntList [data-nid]').length, 1);
    assert.equal(p.$('#ntSerie').value, 'b', 'le choix reste affiché');
    p.$('#ntEffacer').click();
    (await p.attendre(() => p.$('.mh-modal [data-act="ok"]'), 'la confirmation')).click();
    await p.attendre(() => p.envoi('DELETE', '/me/notifications'), 'l’effacement');
    assert.match(p.envoi('DELETE', '/me/notifications').chemin, /portee=lues/);
});
