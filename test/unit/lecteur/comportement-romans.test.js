// TST-01 — le lecteur de romans, ouvert pour de vrai : texte, reprise,
// position enregistrée, chapitre lu, lecture privée, pannes.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../../helpers/page');

const SESSION = { token: 't', user: { id: 1, username: 'lectrice' } };
const CHAPITRES = [3, 2, 1].map((n) => ({ id: `c${n}`, chapter: n, title: `Chapitre ${n}` }));

async function ouvrir(t, { sup = {}, requete = '?manga=r1&chapter=c2&source=novelfull', local = {} } = {}) {
    const p = await ouvrirPage('lecture.html', {
        requete, local: { mh_session: SESSION, mh_source: 'novelfull', ...local },
        routes: {
            'GET /health': { ok: true }, 'GET /auth/me': { user: SESSION.user }, 'GET /me/progress': {}, 'GET /me/settings': {}, 'GET /me/favorites': [],
            'GET /sources': [{ id: 'novelfull', name: 'NovelFull', type: 'novel' }],
            'GET /sources/novelfull/mangas/r1': { id: 'r1', title: 'La Tour' },
            'GET /sources/novelfull/mangas/r1/chapters*': { results: CHAPITRES },
            'GET /sources/novelfull/chapters/c2/text': { title: 'Chapitre 2', content: 'Premier paragraphe.\n\n<img src=x onerror="window.PIRATE=1"> Second.' },
            'PUT /me/progress/r1': { ok: true }, 'POST /me/read-chapters': { ok: true },
            ...sup,
        },
    });
    t.after(p.fermer);
    // jsdom ne met rien en page : on lui donne un texte haut de 5000 px.
    let y = 0;
    const racine = p.w.document.documentElement;
    Object.defineProperty(racine, 'scrollHeight', { configurable: true, get: () => 5000 });
    Object.defineProperty(p.w.document.body, 'scrollHeight', { configurable: true, get: () => 5000 });
    Object.defineProperty(racine, 'clientHeight', { configurable: true, get: () => 1000 });
    p.w.innerHeight = 1000;
    for (const n of ['scrollY', 'pageYOffset']) Object.defineProperty(p.w, n, { configurable: true, get: () => y });
    Object.defineProperty(racine, 'scrollTop', { configurable: true, get: () => y, set: (v) => { y = v; } });
    p.defiler = (px) => { y = px; p.w.dispatchEvent(new p.w.Event('scroll')); };
    p.envois = (m, chemin) => p.appels.filter((a) => a.methode === m && a.chemin.startsWith(chemin));
    return p;
}
const texteCharge = (p) => p.attendre(() => /Premier paragraphe/.test(p.texte('#novelContent')), 'le texte');

test('le texte s’affiche, et ce que la source y glisse ne s’exécute pas', async (t) => {
    const p = await ouvrir(t);
    await texteCharge(p);
    assert.match(p.texte('#novelContent'), /Second/);
    assert.equal(p.$('#novelContent [onerror]'), null);
    assert.equal(p.w.PIRATE, undefined);
});

test('les chapitres voisins sont dans l’ordre de lecture', async (t) => {
    const p = await ouvrir(t);
    await texteCharge(p);
    assert.equal(p.$('#chapSelect').value, 'c2');
    assert.equal(p.$('#btnPrevChap').disabled, false);
    assert.equal(p.$('#btnNextChap').disabled, false);
});

test('défiler enregistre la position, une fois le geste posé', async (t) => {
    const p = await ouvrir(t);
    await texteCharge(p);
    for (const y of [500, 1200, 2000]) p.defiler(y);
    await p.attendre(() => p.envois('PUT', '/me/progress/r1').length, 'la position envoyée');
    const envois = p.envois('PUT', '/me/progress/r1');
    assert.equal(envois.length, 1, 'trois mouvements, un seul envoi');
    assert.equal(envois[0].corps.chapterId, 'c2');
    assert.equal(envois[0].corps.source, 'novelfull');
    assert.ok(Math.abs(envois[0].corps.page - 50) <= 1, `position ${envois[0].corps.page}`);
    assert.ok(!Number.isNaN(Date.parse(envois[0].corps.clientAt)), 'l’heure de lecture accompagne la position');
    assert.equal(p.envois('POST', '/me/read-chapters').length, 0, 'à mi-chemin, le chapitre n’est pas lu');
});

test('arrivé au bout, le chapitre est marqué lu une seule fois', async (t) => {
    const p = await ouvrir(t);
    await texteCharge(p);
    p.defiler(3950); p.defiler(3990); p.defiler(4000);
    await p.attendre(() => p.envois('POST', '/me/read-chapters').length, 'le chapitre marqué lu');
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(p.envois('POST', '/me/read-chapters').length, 1);
});

test('chapitre vide : on le dit, on ne laisse pas un titre suivi de rien', async (t) => {
    const p = await ouvrir(t, { sup: { 'GET /sources/novelfull/chapters/c2/text': { title: 'Chapitre 2', content: '  ' } } });
    await p.attendre(() => /Ce chapitre est vide/.test(p.texte('#novelContent')), 'l’explication');
});

test('réseau coupé : une explication, « Réessayer », aucun code technique', async (t) => {
    const p = await ouvrir(t, { sup: { 'GET /sources/novelfull/chapters/c2/text': () => { throw new TypeError('Failed to fetch'); } } });
    await p.attendre(() => /Réessayer/.test(p.texte('#novelContent')), 'le bouton Réessayer');
    assert.doesNotMatch(p.texte('#novelContent'), /Failed to fetch|undefined/);
});

test('lien incomplet : une sortie est proposée', async (t) => {
    const p = await ouvrir(t, { requete: '?manga=r1' });
    await p.attendre(() => /Lien invalide/.test(p.texte('#novelContent')), 'l’explication');
    assert.ok(p.$('#novelContent a[href="accueil.html"]'));
});

test('lecture privée : ni position, ni chapitre lu ne partent au serveur', async (t) => {
    const p = await ouvrir(t);
    await texteCharge(p);
    p.w.sessionStorage.setItem('inko_incognito', '1');
    p.defiler(2000); p.defiler(4000);
    await new Promise((r) => setTimeout(r, 900));
    assert.equal(p.envois('PUT', '/me/progress').length + p.envois('POST', '/me/read-chapters').length, 0);
});
