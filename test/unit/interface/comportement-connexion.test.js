// TST-01 — se connecter, s'inscrire, retrouver son mot de passe. Aucun test
// n'exécutait cet écran ; c'est la seule porte d'entrée d'un hub partagé.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../../helpers/page');

const PHRASE = 'x'.repeat(12);   // valeur factice : le serveur est simulé

async function ouvrir(t, routes = {}, requete = '', local = {}) {
    const p = await ouvrirPage('connexion.html', { requete, local, routes: { 'GET /health': { ok: true }, 'POST /auth/local': { statut: 403 }, 'GET /auth/me': { statut: 401 }, ...routes } });
    t.after(p.fermer);
    p.remplir = (form, valeurs) => {
        for (const [k, v] of Object.entries(valeurs)) p.$(`#${form} input[name=${k}]`).value = v;
        p.$(`#${form}`).dispatchEvent(new p.w.Event('submit', { cancelable: true, bubbles: true }));
    };
    p.envois = (chemin) => p.appels.filter((a) => a.methode === 'POST' && a.chemin === chemin);
    p.erreur = (form) => { const e = p.$(`#${form} .cx-erreur`); return e.hidden ? '' : e.textContent; };
    return p;
}

test('une adresse mal écrite est refusée avant tout envoi', async (t) => {
    const p = await ouvrir(t);
    p.remplir('cxConnexion', { email: 'pas-une-adresse', password: 'x' });
    await p.attendre(() => p.erreur('cxConnexion'), 'un message');
    assert.match(p.erreur('cxConnexion'), /invalide/);
    assert.equal(p.envois('/auth/login').length, 0);
});

test('mauvais mot de passe : le motif du serveur s’affiche, le bouton revient', async (t) => {
    const p = await ouvrir(t, { 'POST /auth/login': { statut: 401, corps: { error: 'Identifiants incorrects' } } });
    p.remplir('cxConnexion', { email: ' a@exemple.test ', password: 'faux' });
    await p.attendre(() => p.erreur('cxConnexion'), 'un message');
    assert.equal(p.erreur('cxConnexion'), 'Identifiants incorrects');
    assert.equal(p.envois('/auth/login')[0].corps.email, 'a@exemple.test');
    assert.equal(p.$('#cxConnexion button[type=submit]').disabled, false);
});

test('serveur éteint : on le dit, sans code technique', async (t) => {
    const p = await ouvrir(t, { 'POST /auth/login': () => { throw new TypeError('Failed to fetch'); } });
    p.remplir('cxConnexion', { email: 'a@exemple.test', password: 'x' });
    await p.attendre(() => p.erreur('cxConnexion'), 'un message');
    assert.match(p.erreur('cxConnexion'), /serveur ne répond pas/);
});

test('deux envois rapprochés ne créent pas deux comptes', async (t) => {
    let lacher; const attente = new Promise((r) => { lacher = r; });
    const p = await ouvrir(t, { 'POST /auth/register': async () => { await attente; return { user: { id: 1, username: 'Nina' }, token: 't' }; } });
    p.$('#cxOngletInscription').click();
    p.remplir('cxInscription', { username: 'Nina', email: 'n@exemple.test', password: PHRASE });
    const b = p.$('#cxInscription button[type=submit]');
    await p.attendre(() => b.disabled, 'le bouton bloqué');
    b.click();
    lacher();
    await p.attendre(() => !b.disabled, 'la fin de l’envoi');
    assert.equal(p.envois('/auth/register').length, 1);
});

test('mot de passe oublié : la réponse ne dit pas si le compte existe', async (t) => {
    const p = await ouvrir(t, { 'POST /auth/forgot': { ok: true } });
    p.$('#cxVersOubli').click();
    p.remplir('cxOubli', { email: 'inconnu@exemple.test' });
    const ok = await p.attendre(() => { const e = p.$('#cxOubli .cx-ok'); return !e.hidden && e; }, 'la confirmation');
    assert.match(ok.textContent, /^Si un compte existe/);
});

test('lien reçu par e-mail : nouveau mot de passe, puis retour à la connexion', async (t) => {
    const p = await ouvrir(t, { 'POST /auth/reset': { ok: true } }, '?reset=CODE42&email=a%40exemple.test');
    await p.attendre(() => !p.$('#cxReinit').hidden, 'le formulaire');
    assert.equal(p.$('#cxJetonLigne').hidden, true, 'le code déjà connu n’est pas redemandé');
    p.remplir('cxReinit', { newPassword: PHRASE });
    await p.attendre(() => !p.$('#cxConnexion').hidden, 'la connexion');
    assert.deepEqual(p.envois('/auth/reset')[0].corps, { email: 'a@exemple.test', token: 'CODE42', newPassword: PHRASE });
    assert.equal(p.$('#cxConnexion input[name=email]').value, 'a@exemple.test');
    assert.match(p.texte('#cxConnexion .cx-ok'), /Mot de passe changé/);
});

for (const [retour, attendu] of [
    ['serie.html?id=1', './serie.html?id=1'], ['https://pirate.example/x.html', './accueil.html'], ['//pirate.example/x.html', './accueil.html'],
    ['javascript:alert(1)', './accueil.html'], ['connexion.html', './accueil.html'], ['', './accueil.html'],
]) {
    test(`après connexion, « ${retour || 'rien'} » mène à ${attendu}`, async (t) => {
        const user = { id: 1, username: 'Nina' };
        const p = await ouvrir(t, { 'GET /auth/me': { user } }, '?retour=' + encodeURIComponent(retour), { mh_session: { user } });
        await p.attendre(() => !p.$('#cxConnecte').hidden, 'le panneau « connecté »');
        assert.equal(p.$('#cxContinuer').getAttribute('href'), attendu);
    });
}
