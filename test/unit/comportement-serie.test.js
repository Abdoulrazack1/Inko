// TST-01 — la fiche d'une série, cliquée pour de vrai (voir helpers/page.js).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../helpers/page');

const SESSION = { token: 't', user: { id: 1, username: 'lectrice' } };
const TITRE = "L'Île & les <Géants>";
const chapitres = (n) => Array.from({ length: n }, (_, i) => ({ id: `c${n - i}`, chapter: n - i, title: '', lang: 'fr', date: '2026-01-01' }));
const favori = { mangaId: 'm1', title: TITRE, source: 'mangadex', status: 'reading' };

async function ouvrir(t, { n = 3, sup = {}, requete = '?id=m1&source=mangadex' } = {}) {
    const p = await ouvrirPage('serie.html', {
        requete, local: { mh_session: SESSION, mh_source: 'mangadex' },
        routes: {
            'GET /health': { ok: true }, 'GET /auth/me': { user: SESSION.user }, 'GET /me/favorites': [], 'GET /me/progress': {}, 'GET /me/read-chapters': {}, 'GET /me/settings': {}, 'GET /me/bookmarks': [],
            'GET /sources': [{ id: 'mangadex', name: 'MangaDex' }],
            'GET /sources/mangadex/mangas/m1': { id: 'm1', title: TITRE, description: '', genres: [], authors: [], status: 'ongoing', cover: '' },
            'GET /sources/mangadex/mangas/m1/chapters*': { results: chapitres(n), total: n },
            ...sup,
        },
    });
    t.after(p.fermer);
    p.envois = (m, debut) => p.appels.filter((a) => a.methode === m && a.chemin.startsWith(debut));
    return p;
}
const chapitresLus = (p) => p.texte('.sidebar-progress');

test('un titre à ponctuation s’affiche tel quel, et n’injecte rien', async (t) => {
    const p = await ouvrir(t);
    await p.attendre(() => p.$('#btnFavorite'), 'la fiche');
    assert.ok(p.texte('#serieHero').includes(TITRE), p.texte('#serieHero').slice(0, 120));
    assert.equal(p.w.document.querySelector('géants'), null);
});

test('suivre une série : elle part au serveur avec son titre, et le bouton change', async (t) => {
    const p = await ouvrir(t, { sup: { 'POST /me/favorites': { ok: true }, 'PUT /me/library/m1': { ok: true } } });
    (await p.attendre(() => p.$('#btnFavorite'), 'le bouton')).click();
    await p.attendre(() => p.envois('PUT', '/me/library/m1').length && !/Ajouter à ma/.test(p.texte('#btnFavorite')), 'le bouton mis à jour');
    const [ajout] = p.envois('POST', '/me/favorites');
    assert.equal(ajout.corps.mangaId, 'm1');
    assert.equal(ajout.corps.title, TITRE);
    assert.equal(p.envois('PUT', '/me/library/m1')[0].corps.status, 'reading');
});

test('serveur en erreur : la série n’est pas annoncée comme suivie, on peut réessayer', async (t) => {
    const p = await ouvrir(t, { sup: { 'POST /me/favorites': { statut: 500, corps: { error: 'panne' } } } });
    const b = await p.attendre(() => p.$('#btnFavorite'), 'le bouton');
    b.click();
    await p.attendre(() => p.envois('POST', '/me/favorites').length && !p.$('#btnFavorite').disabled, 'le bouton rendu');
    assert.match(p.texte('#btnFavorite'), /Ajouter à ma/);
});

test('réseau coupé : le geste est gardé pour plus tard', async (t) => {
    const p = await ouvrir(t, { sup: { 'POST /me/favorites': () => { throw new TypeError('Failed to fetch'); } } });
    (await p.attendre(() => p.$('#btnFavorite'), 'le bouton')).click();
    await p.attendre(() => !/Ajouter à ma/.test(p.texte('#btnFavorite')), 'la série suivie à l’écran');
    const file = JSON.parse(p.w.localStorage.getItem('inko_offline_queue_v1') || '[]');
    assert.ok(file.some((e) => e.method === 'POST' && e.path === '/me/favorites' && e.body.mangaId === 'm1'), JSON.stringify(file));
});

test('retirer : la question cite le titre sans le déformer, puis le retrait part', async (t) => {
    const p = await ouvrir(t, { sup: { 'GET /me/favorites': [favori], 'DELETE /me/favorites/m1': { ok: true } } });
    (await p.attendre(() => p.$('#btnUnfav'), 'le bouton Retirer')).click();
    await p.attendre(() => p.$('.mh-modal'), 'la confirmation');
    assert.ok(p.texte('.mh-modal-msg').includes(`« ${TITRE} »`), p.texte('.mh-modal-msg'));
    p.$('.mh-modal [data-act="ok"]').click();
    await p.attendre(() => /Ajouter à ma/.test(p.texte('#btnFavorite')), 'le bouton Ajouter de retour');
    assert.equal(p.envois('DELETE', '/me/favorites/m1').length, 1);
});

test('progression : lus, restants et temps sont justes', async (t) => {
    const p = await ouvrir(t, { n: 5, sup: { 'GET /me/read-chapters': { m1: [{ chapterId: 'c1', chapter: 1 }, { chapterId: 'c2', chapter: 2 }] } } });
    await p.attendre(() => /2 \/ 5/.test(chapitresLus(p)), 'deux lus sur cinq');
    assert.match(chapitresLus(p), /Restant à lire 3 /);
    assert.match(chapitresLus(p), /≈ 12 min/);
});

test('aucun chapitre connu : on n’invente pas un chapitre restant', async (t) => {
    const p = await ouvrir(t, { n: 0 });
    await p.attendre(() => p.envois('GET', '/sources/mangadex/mangas/m1/chapters').length && p.$('.sidebar-progress'), 'la colonne de côté');
    assert.doesNotMatch(chapitresLus(p), /Restant|\/ 1|min/);
});

test('série introuvable : une explication et une sortie, pas de code technique', async (t) => {
    const p = await ouvrir(t, { sup: { 'GET /sources/mangadex/mangas/m1': () => { throw new TypeError('Failed to fetch'); } } });
    await p.attendre(() => /Réessayer/.test(p.texte('#serieHero')), 'le bouton Réessayer');
    assert.doesNotMatch(p.texte('#serieHero'), /Failed to fetch|undefined|null/);
});

/** Un serveur qui retient la note, pour suivre un aller-retour complet. */
function serveurDeNotes(mine) {
    const etat = { mine };
    return { etat, routes: {
        'GET /ratings/m1': () => ({ average: etat.mine ? etat.mine.rating : null, count: etat.mine ? 1 : 0, mine: etat.mine }),
        'PUT /ratings/m1': (c) => { etat.mine = { ...c }; return { ok: true }; },
        'DELETE /ratings/m1': () => { etat.mine = null; return { ok: true }; },
    } };
}

test('retirer sa note : elle part avec l’avis, et « Annuler » rend les deux', async (t) => {
    const s = serveurDeNotes({ rating: 7, review: 'Très <bien>' });
    const p = await ouvrir(t, { sup: s.routes });
    const b = await p.attendre(() => p.$('#btnRetirerNote'), 'le bouton');
    assert.equal(b.hidden, false);
    b.click();
    await p.attendre(() => p.$('.undo-bar'), 'la barre d’annulation');
    assert.equal(s.etat.mine, null);
    assert.match(p.texte('#rateHint'), /Clique une étoile/);
    assert.equal(p.$('#reviewText').value, '');
    assert.equal(p.$('#btnRetirerNote').hidden, true, 'plus rien à retirer');
    p.$('.undo-bar button').click();
    await p.attendre(() => /3,5\/5/.test(p.texte('#rateHint')), 'la note revenue');
    assert.deepEqual({ ...s.etat.mine }, { rating: 7, review: 'Très <bien>' });
    assert.equal(p.$('#reviewText').value, 'Très <bien>');
});

test('noter puis retirer aussitôt : le bouton apparaît avec la note', async (t) => {
    const s = serveurDeNotes(null);
    const p = await ouvrir(t, { sup: s.routes });
    const b = await p.attendre(() => p.$('#btnRetirerNote'), 'le panneau');
    assert.equal(b.hidden, true);
    p.$('.rate-hit[data-v="8"]').click();
    await p.attendre(() => !p.$('#btnRetirerNote').hidden, 'le bouton');
    p.$('#btnRetirerNote').click();
    await p.attendre(() => s.etat.mine === null && p.$('.undo-bar'), 'le retrait');
});

test('retrait refusé par le serveur : la note reste affichée', async (t) => {
    const s = serveurDeNotes({ rating: 6, review: null });
    const p = await ouvrir(t, { sup: { ...s.routes, 'DELETE /ratings/m1': { statut: 500, corps: { error: 'panne' } } } });
    (await p.attendre(() => p.$('#btnRetirerNote'), 'le bouton')).click();
    await p.attendre(() => p.envois('DELETE', '/ratings/m1').length && !p.$('#btnRetirerNote').disabled, 'le bouton rendu');
    assert.match(p.texte('#rateHint'), /3,0\/5/);
    assert.equal(p.$('.undo-bar'), null);
});
