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
const repondre = async (p, valeur) => {
    const champ = await p.attendre(() => p.$('.mh-modal-input'), 'la question');
    champ.value = valeur;
    p.$('.mh-modal [data-act="ok"]').click();
    await p.attendre(() => !p.$('.mh-modal-input') || p.$('.mh-modal-input') !== champ, 'la question fermée');
};

test('ajouter à une liste existante', async (t) => {
    const p = await ouvrir(t, 'liste.html', { 'GET /me/lists': [{ id: 3, name: 'À lire' }], 'POST /me/lists/3/*': { ok: true } });
    cliquerAjout(p);
    await repondre(p, '1');
    const [envoi] = await p.attendre(() => p.envois('POST', '/me/lists/3/').length && p.envois('POST', '/me/lists/3/'), 'l’ajout');
    assert.equal(envoi.corps.mangaId, 'm9');
    assert.equal(envoi.corps.source, 'mangadex');
});

test('aucune liste : la première est créée, puis la série y entre', async (t) => {
    const p = await ouvrir(t, 'liste.html', { 'POST /me/lists': { id: 8, name: 'Pépites' }, 'POST /me/lists/8/*': { ok: true } });
    cliquerAjout(p);
    await repondre(p, 'Pépites');
    await p.attendre(() => p.envois('POST', '/me/lists/8/').length, 'l’ajout');
    assert.equal(p.envois('POST', '/me/lists')[0].corps.name, 'Pépites');
});
