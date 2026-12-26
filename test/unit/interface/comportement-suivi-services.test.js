// SUI-02 — Paramètres › Comptes liés : les services de suivi, une même ligne pour tous.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../../helpers/page');

const SERVICES = [
    { id: 'myanimelist', nom: 'MyAnimeList', connexion: 'oauth', capacites: ['statut'], pret: false, compte: null, liens: 0 },
    { id: 'mangaupdates', nom: 'MangaUpdates', connexion: 'motdepasse', capacites: ['statut'], pret: true, compte: { nom: 'lina', etat: 'ok' }, liens: 3 },
    { id: 'bangumi', nom: 'Bangumi', connexion: 'jeton', aideJeton: 'https://next.bgm.tv/demo/access-token', capacites: ['statut'], pret: true, compte: null, liens: 0 },
    { id: 'kitsu', nom: 'Kitsu', connexion: 'motdepasse', capacites: ['statut'], pret: true, compte: { nom: 'L', etat: 'reconnecter' }, liens: 0 },
];

async function ouvrir(t, { role = 'user', routes = {} } = {}) {
    const p = await ouvrirPage('parametres.html', {
        local: { mh_session: { user: { id: 1, username: 'Lina', role } } },
        routes: {
            'GET /health': { ok: true }, 'POST /auth/local': { statut: 403 }, 'GET /auth/me': { user: { id: 1, username: 'Lina', role } },
            'GET /me/suivi': { services: SERVICES }, '*': {}, ...routes,
        },
    });
    t.after(p.fermer);
    await p.attendre(() => p.w.document.querySelectorAll('.suivi-ligne').length === 4, 'les services');
    p.ligne = (id) => p.$(`.suivi-ligne[data-service="${id}"]`);
    p.boutons = (id) => [...p.ligne(id).querySelectorAll('button')].map((b) => b.textContent);
    return p;
}

test('chaque service dit où il en est, avec le bon bouton', async (t) => {
    const p = await ouvrir(t);
    assert.equal(p.$('#suiviServicesBloc').hidden, false);
    assert.match(p.ligne('mangaupdates').textContent, /Connecté\s: lina · 3 séries associées/);
    assert.deepEqual(p.boutons('mangaupdates'), ['Déconnecter']);
    assert.deepEqual(p.boutons('bangumi'), ['Connecter']);
    assert.match(p.ligne('kitsu').textContent, /expiré/);
    assert.deepEqual(p.boutons('kitsu'), ['Reconnecter']);
    assert.match(p.ligne('myanimelist').textContent, /L’administrateur du hub doit d’abord le configurer/);
    assert.deepEqual(p.boutons('myanimelist'), [], 'rien à faire tant que le hub n’a pas d’application');
});

test('l’administrateur configure l’application d’un service OAuth depuis la même ligne', async (t) => {
    const p = await ouvrir(t, { role: 'admin', routes: { 'GET /suivi/config': { clients: [{ id: 'myanimelist', clientId: '', secret: false, secretFacultatif: true }] } } });
    assert.deepEqual(p.boutons('myanimelist'), ['Configurer']);
    p.ligne('myanimelist').querySelector('button').click();
    await p.attendre(() => p.$('.mh-feuille .suivi-form'), 'la feuille');
    assert.match(p.$('.mh-feuille').textContent, /\/suivi-retour\.html/);
    assert.match(p.$('.mh-feuille').textContent, /Secret \(facultatif\)/);
});

test('connecter Bangumi : le jeton part au hub, la ligne se met à jour', async (t) => {
    let corps = null;
    const p = await ouvrir(t, { routes: { 'POST /me/suivi/bangumi/connecter': (c) => { corps = c; return { nom: 'Lina' }; } } });
    p.ligne('bangumi').querySelector('button').click();
    await p.attendre(() => p.$('.mh-feuille input[name="jeton"]'), 'la feuille');
    assert.equal(p.$('.mh-feuille a').getAttribute('href'), 'https://next.bgm.tv/demo/access-token');
    p.$('.mh-feuille input[name="jeton"]').value = 'abc';
    p.$('.mh-feuille [data-f="1"]').click();
    await p.attendre(() => corps, 'l’envoi');
    assert.deepEqual(corps, { jeton: 'abc' });
    await p.attendre(() => p.appels.filter((a) => a.chemin === '/me/suivi').length >= 2, 'la liste relue');
});

test('un refus du service s’affiche dans la feuille, sans la fermer', async (t) => {
    const p = await ouvrir(t, { routes: { 'POST /me/suivi/bangumi/connecter': { statut: 422, corps: { error: 'Bangumi n’a pas reconnu ce jeton.' } } } });
    p.ligne('bangumi').querySelector('button').click();
    await p.attendre(() => p.$('.mh-feuille input[name="jeton"]'), 'la feuille');
    p.$('.mh-feuille input[name="jeton"]').value = 'faux';
    p.$('.mh-feuille [data-f="1"]').click();
    await p.attendre(() => !p.$('.mh-feuille .suivi-erreur').hidden, 'le message');
    assert.match(p.$('.mh-feuille .suivi-erreur').textContent, /pas reconnu/);
});
