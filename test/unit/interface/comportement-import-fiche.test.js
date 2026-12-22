// FMT-05 — la fiche d'un fichier importé : pré-remplie, corrigée, enregistrée.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../../helpers/page');

const ITEM = { id: 7, title: 'Berserk T. 3', type: 'cbz', size: 2048, cover: null, createdAt: '2026-12-01T10:00:00Z',
    meta: { serie: 'Berserk', tome: '3', auteurs: ['Kentaro Miura'], genres: ['Fantasy'], langue: 'fr' } };

async function ouvrir(t, routes = {}) {
    const p = await ouvrirPage('import.html', {
        local: { mh_session: { user: { id: 1, username: 'Lina' } } },
        routes: {
            'GET /health': { ok: true }, 'POST /auth/local': { statut: 403 }, 'GET /auth/me': { user: { id: 1, username: 'Lina' } },
            'GET /library/local': { items: [ITEM], quota: { utilise: 2048, total: 1e9, maxFichier: 3e8 } }, ...routes,
        },
    });
    t.after(p.fermer);
    await p.attendre(() => p.$('[data-plus="7"]'), 'la liste', 10000);
    return p;
}
/** « ⋯ », puis « Fiche ». */
async function ouvrirFiche(p) {
    p.$('[data-plus="7"]').click();
    (await p.attendre(() => [...p.w.document.querySelectorAll('[role="menuitem"]')].find((b) => /Fiche/.test(b.textContent)), 'le menu')).click();
    return p.attendre(() => p.$('.im-fiche'));
}

test('la liste montre auteurs et genres, et la fiche reprend ce que le fichier déclarait', async (t) => {
    const p = await ouvrir(t);
    assert.match(p.$('.im-infos').textContent, /Kentaro Miura · Fantasy/);
    const form = await ouvrirFiche(p);
    assert.equal(form.querySelector('[name="title"]').value, 'Berserk T. 3');
    assert.equal(form.querySelector('[name="serie"]').value, 'Berserk');
    assert.equal(form.querySelector('[name="auteurs"]').value, 'Kentaro Miura');
    assert.equal(p.w.document.activeElement, form.querySelector('[name="title"]'));
});

test('enregistrer envoie la fiche corrigée, en gardant ce qu’elle ne montre pas', async (t) => {
    const p = await ouvrir(t, { 'PUT /library/local/7': { ...ITEM, title: 'Berserk, tome 3' } });
    const form = await ouvrirFiche(p);
    form.querySelector('[name="title"]').value = 'Berserk, tome 3';
    form.querySelector('[name="genres"]').value = 'Fantasy, Seinen ,';
    form.querySelector('[name="notes"]').value = 'À relire avant le tome 4.';
    form.dispatchEvent(new p.w.Event('submit', { cancelable: true }));
    const appel = await p.attendre(() => p.appels.find((a) => a.methode === 'PUT'));
    assert.equal(appel.chemin, '/library/local/7');
    const corps = JSON.parse(JSON.stringify(appel.corps));
    assert.equal(corps.title, 'Berserk, tome 3');
    assert.deepEqual(corps.meta.genres, ['Fantasy', 'Seinen']);
    assert.equal(corps.meta.notes, 'À relire avant le tome 4.');
    assert.equal(corps.meta.langue, 'fr');
    assert.equal('cover' in corps, false, 'couverture inchangée : pas renvoyée');
});

test('un titre vide est refusé sur place, sans appel ; une erreur du hub s’affiche en clair', async (t) => {
    const p = await ouvrir(t, { 'PUT /library/local/7': { statut: 400, corps: { error: 'Cette image ne peut pas servir de couverture (format ou taille).' } } });
    const form = await ouvrirFiche(p);
    const erreur = form.querySelector('.im-fiche-erreur');
    form.querySelector('[name="title"]').value = '  ';
    form.dispatchEvent(new p.w.Event('submit', { cancelable: true }));
    assert.equal(erreur.hidden, false);
    assert.equal(p.appels.filter((a) => a.methode === 'PUT').length, 0);
    form.querySelector('[name="title"]').value = 'Berserk';
    form.dispatchEvent(new p.w.Event('submit', { cancelable: true }));
    await p.attendre(() => /couverture/.test(erreur.textContent));
    assert.equal(erreur.hidden, false);
});
