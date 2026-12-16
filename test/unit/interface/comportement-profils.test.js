// CPT-08 — « Qui lit ? » : choisir son profil sur un appareil partagé.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../../helpers/page');

const MAMAN = { id: 1, username: 'Maman', avatar: 'M', actuel: true };
const LINA = { id: 2, username: 'Lina', avatar: '🐱', actuel: false };

async function ouvrir(t, { profils = [MAMAN, LINA], localMode = false, routes = {}, local = {} } = {}) {
    const p = await ouvrirPage('profils.html', {
        requete: '?retour=bibliotheque.html',
        local: { mh_session: { user: { id: 1, username: 'Maman' } }, ...local },
        routes: {
            'GET /health': { ok: true }, 'POST /auth/local': { statut: 403 }, 'GET /auth/me': { user: { id: 1, username: 'Maman' } },
            'POST /auth/profils': { localMode, profils }, ...routes,
        },
    });
    t.after(p.fermer);
    p.envois = (chemin) => p.appels.filter((a) => a.methode === 'POST' && a.chemin === chemin);
    await p.attendre(() => p.$('#pfListe li') || !p.$('#pfLocal').hidden, 'la liste des profils');
    return p;
}

test('les profils ouverts s’affichent, celui en cours est marqué', async (t) => {
    const p = await ouvrir(t);
    const boutons = [...p.w.document.querySelectorAll('.pf-profil')];
    assert.deepEqual(boutons.map((b) => b.querySelector('.pf-nom').textContent), ['Maman', 'Lina']);
    assert.equal(boutons[0].getAttribute('aria-current'), 'true');
    assert.equal(boutons[1].querySelector('.pf-avatar').textContent, '🐱');
    assert.equal(p.$('#pfDemanderLigne').hidden, false, 'deux profils : on peut choisir de ne plus demander');
});

test('choisir un autre profil : le serveur bascule, les données de l’ancien quittent l’appareil, le verrou reste', async (t) => {
    const p = await ouvrir(t, {
        routes: { 'POST /auth/profils/choisir': { user: { id: 2, username: 'Lina' }, token: 't2' } },
        local: { mh_prefs: { readingLang: 'fr' }, inko_verrou: { hash: 'x' }, inko_profils: { n: 2 } },
    });
    p.$('.pf-profil[data-id="2"]').click();
    await p.attendre(() => p.w.sessionStorage.getItem('inko_profil_ok'), 'le profil retenu pour la session');
    assert.deepEqual(p.envois('/auth/profils/choisir')[0].corps, { id: 2 });
    assert.equal(JSON.parse(p.w.localStorage.getItem('mh_session')).user.username, 'Lina');
    assert.equal(p.w.localStorage.getItem('mh_prefs'), null, 'les réglages de Maman ne restent pas');
    assert.ok(p.w.localStorage.getItem('inko_verrou'), 'le verrou est celui de l’appareil');
    assert.ok(p.w.localStorage.getItem('inko_profils'));
});

test('un profil fermé entre-temps : on le dit, et la liste se recharge', async (t) => {
    const p = await ouvrir(t, { routes: { 'POST /auth/profils/choisir': { statut: 404, corps: { error: 'Ce profil n’est plus ouvert sur cet appareil : reconnecte-toi.', code: 'PROFIL_ABSENT' } } } });
    p.$('.pf-profil[data-id="2"]').click();
    await p.attendre(() => !p.$('#pfErreur').hidden, 'le message');
    assert.match(p.$('#pfErreur').textContent, /n’est plus ouvert/);
    await p.attendre(() => p.envois('/auth/profils').length >= 2, 'le rechargement');
});

test('« Gérer » propose de retirer un profil, et de se déconnecter du sien', async (t) => {
    const p = await ouvrir(t);
    p.$('#pfGerer').click();
    const actions = [...p.w.document.querySelectorAll('[data-oublier]')].map((b) => b.textContent);
    assert.deepEqual(actions, ['Se déconnecter', 'Retirer de cet appareil']);
    assert.equal(p.$('.pf-profil').disabled, true, 'en gestion, toucher un profil ne l’ouvre pas');
    assert.equal(p.$('#pfGerer').getAttribute('aria-pressed'), 'true');
});

test('« Ajouter un profil » met le compte en cours de côté avant la connexion', async (t) => {
    const p = await ouvrir(t, { routes: { 'POST /auth/profils/garder': { ok: true } } });
    p.$('#pfAjouter').click();
    await p.attendre(() => p.envois('/auth/profils/garder').length, 'la mise de côté');
    await p.attendre(() => !p.w.localStorage.getItem('mh_session'), 'la session locale effacée');
});

test('en mode local (l’ordinateur qui héberge), pas de profils à ajouter', async (t) => {
    const p = await ouvrir(t, { profils: [MAMAN], localMode: true });
    assert.equal(p.$('#pfLocal').hidden, false);
    assert.equal(p.$('#pfAjouter').hidden, true);
    assert.equal(p.$('#pfGerer').hidden, true);
});
