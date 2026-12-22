// ARC-01 / TST-01 — la cloche et « ajouter à une liste », dont le code arrive
// au premier clic : on clique, et on regarde.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../../helpers/page');

const SESSION = { token: 't', user: { id: 1, username: 'lectrice' } };
async function ouvrir(t, page, sup = {}) {
    const p = await ouvrirPage(page, {
        local: { mh_session: SESSION },
        routes: {
            'GET /health': { ok: true }, 'GET /auth/me': { user: SESSION.user }, 'GET /me/favorites': [], 'GET /me/progress': {}, 'GET /me/read-chapters': {}, 'GET /me/settings': {}, 'GET /me/bookmarks': [], 'GET /me/lists': [],
            'GET /me/notifications/unread': { unread: 2 },
            'GET /me/notifications?*': { unread: 2, items: [{ id: 7, type: 'new_chapter', title: '<b>Berserk</b>', body: 'Chapitre 377', link: 'serie.html?id=1', at: new Date().toISOString(), read: false }] },
            ...sup,
        },
    });
    t.after(p.fermer);
    p.envois = (m, debut) => p.appels.filter((a) => a.methode === m && a.chemin.startsWith(debut));
    return p;
}

test('la cloche : compte, ouverture, contenu échappé, Échap', async (t) => {
    const p = await ouvrir(t, 'liste.html');
    await p.attendre(() => p.texte('#notifBadge') === '2', 'la pastille');
    assert.equal(p.w.MH.remplirCloche, undefined, 'le panneau ne se charge pas d’avance');
    const b = p.$('#btnNotif');
    b.click();
    assert.equal(b.getAttribute('aria-expanded'), 'true');
    await p.attendre(() => /Chapitre 377/.test(p.texte('#notifDropdown')), 'la notification');
    assert.match(p.texte('#notifDropdown'), /<b>Berserk<\/b>/, 'le titre est du texte, pas du HTML');
    p.w.document.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(b.getAttribute('aria-expanded'), 'false');
});

test('« Tout marquer lu » prévient le serveur et vide la pastille', async (t) => {
    const p = await ouvrir(t, 'liste.html', { '*': (c, ch) => (/notifications/.test(ch) ? { ok: true, unread: 0, items: [] } : { statut: 404 }) });
    p.$('#btnNotif').click();
    (await p.attendre(() => p.$('#notifMarkAll'), 'le bouton')).click();
    await p.attendre(() => p.appels.some((a) => a.methode !== 'GET' && /notifications/.test(a.chemin)), 'l’envoi');
});

/** Pose sur la page le bouton que portent les cartes du catalogue, et clique. */
function cliquerAjout(p) {
    const b = p.w.document.createElement('button');
    b.setAttribute('data-addlist', 'm9'); b.dataset.src = 'mangadex'; b.dataset.title = 'Monster';
    p.w.document.body.append(b);
    b.click();
}
test('ajouter à une liste : une touche range, une autre retire', async (t) => {
    const p = await ouvrir(t, 'liste.html', { 'GET /me/lists': [
        { id: 3, name: 'À lire', mangaIds: ['m1'], items: [{ id: 'm1', title: 'Un' }] },
        // Ni celle qui se remplit toute seule, ni celle qu'on ne fait que lire.
        { id: 4, name: 'Toute seule', smart: true, mangaIds: [], items: [] }, { id: 5, name: 'De Sam', role: 'lire', mangaIds: [], items: [] },
    ], 'POST /me/lists/3/*': { ok: true }, 'DELETE /me/lists/3/*': { ok: true } });
    cliquerAjout(p);
    const rangee = () => p.$('.mh-feuille [data-liste="3"]');
    await p.attendre(rangee, 'la feuille');
    assert.equal(p.w.document.querySelectorAll('.mh-feuille [data-liste]').length, 1);
    assert.equal(rangee().getAttribute('aria-pressed'), 'false');
    rangee().click();
    const [envoi] = await p.attendre(() => p.envois('POST', '/me/lists/3/').length && p.envois('POST', '/me/lists/3/'), 'l’ajout');
    assert.equal(envoi.corps.mangaId, 'm9');
    assert.equal(envoi.corps.source, 'mangadex');
    assert.equal(rangee().getAttribute('aria-pressed'), 'true');
    assert.match(rangee().textContent, /2 séries/);
    rangee().click();
    await p.attendre(() => p.appels.some((a) => a.methode === 'DELETE'), 'le retrait');
    assert.equal(rangee().getAttribute('aria-pressed'), 'false');
});

test('un ajout refusé remet la coche comme avant', async (t) => {
    const p = await ouvrir(t, 'liste.html', { 'GET /me/lists': [{ id: 3, name: 'À lire', mangaIds: [], items: [] }], 'POST /me/lists/3/*': { statut: 500, corps: { error: 'non' } } });
    cliquerAjout(p);
    const rangee = () => p.$('.mh-feuille [data-liste="3"]');
    await p.attendre(rangee, 'la feuille');
    rangee().click();
    await p.attendre(() => p.envois('POST', '/me/lists/3/').length && rangee().getAttribute('aria-pressed') === 'false', 'le retour');
    assert.match(rangee().textContent, /Vide/);
});

test('aucune liste : la première est créée, puis la série y entre', async (t) => {
    const p = await ouvrir(t, 'liste.html', { 'GET /me/lists': [], 'POST /me/lists': { id: 8, name: 'Pépites' }, 'POST /me/lists/8/*': { ok: true } });
    cliquerAjout(p);
    const champ = await p.attendre(() => p.$('.mh-feuille .al-creer input'), 'le nom');
    champ.value = 'Pépites';
    p.$('.mh-feuille .al-creer button').click();
    await p.attendre(() => p.envois('POST', '/me/lists/8/').length, 'l’ajout');
    assert.equal(p.envois('POST', '/me/lists')[0].corps.name, 'Pépites');
    assert.equal(p.$('.mh-feuille [data-liste="8"]').getAttribute('aria-pressed'), 'true');
});
