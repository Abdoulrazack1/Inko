// SUI-01 / SUI-02 — retour d'autorisation d'un service de suivi.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../../helpers/page');

const base = { 'GET /health': { ok: true }, 'POST /auth/local': { statut: 403 }, 'GET /auth/me': { user: { id: 1, username: 'Lina' } } };

test('le code part au hub et disparaît de l’adresse', async (t) => {
    let corps = null;
    const p = await ouvrirPage('suivi-retour.html', {
        requete: '?code=abc&state=e1',
        local: { mh_session: { user: { id: 1, username: 'Lina' } } },
        routes: { ...base, 'POST /me/suivi/retour': (c) => { corps = c; return { service: 'myanimelist', nom: 'lina' }; } },
    });
    t.after(p.fermer);
    await p.attendre(() => p.$('#srTitre').textContent === 'Compte connecté', 'la confirmation');
    assert.deepEqual(corps, { etat: 'e1', code: 'abc' });
    assert.equal(p.w.location.search, '');
    assert.match(p.$('#srMessage').textContent, /lina/);
});

test('un refus sur la page du service est dit simplement', async (t) => {
    const p = await ouvrirPage('suivi-retour.html', {
        requete: '?error=access_denied&state=e1',
        local: { mh_session: { user: { id: 1, username: 'Lina' } } },
        routes: base,
    });
    t.after(p.fermer);
    await p.attendre(() => p.$('#srTitre').textContent === 'Connexion annulée', 'le message');
    assert.ok(!p.appels.some((a) => a.chemin === '/me/suivi/retour'));
});

test('ouverte sans réponse d’un service, elle n’appelle rien et n’annonce pas d’échec', async (t) => {
    const p = await ouvrirPage('suivi-retour.html', { local: { mh_session: { user: { id: 1, username: 'Lina' } } }, routes: base });
    t.after(p.fermer);
    await p.attendre(() => p.$('#srTitre').textContent === 'Relier un compte', 'le message');
    assert.ok(!p.appels.some((a) => a.chemin === '/me/suivi/retour'));
    assert.equal(p.$('#srRetour').getAttribute('href'), 'parametres.html#cardComptes');
});
