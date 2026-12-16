// SUI-03 — la fenêtre de suivi d'une série : associer, lire, reprendre d'Inko, enregistrer.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ouvrirPage } = require('../../helpers/page');

const SERVICES = [
    { id: 'kitsu', nom: 'Kitsu', connexion: 'motdepasse', capacites: ['statut', 'chapitre', 'volume', 'note', 'debut', 'fin', 'relectures'], pret: true, compte: { nom: 'L', etat: 'ok' } },
    { id: 'bangumi', nom: 'Bangumi', connexion: 'jeton', capacites: ['statut', 'chapitre', 'volume', 'note'], pret: true, compte: { nom: 'L', etat: 'ok' } },
    { id: 'mangaupdates', nom: 'MangaUpdates', connexion: 'motdepasse', capacites: ['statut'], pret: true, compte: null },
];
const MANGA = { id: 'm1', title: 'Valise' };

async function ouvrir(t, routes = {}) {
    const p = await ouvrirPage('parametres.html', {
        local: { mh_session: { user: { id: 1, username: 'Lina' } } },
        routes: {
            'GET /health': { ok: true }, 'POST /auth/local': { statut: 403 }, 'GET /auth/me': { user: { id: 1, username: 'Lina' } },
            'GET /me/suivi': { services: SERVICES }, '*': {}, ...routes,
        },
    });
    t.after(p.fermer);
    p.w.eval(fs.readFileSync(path.join(__dirname, '../../../web/assets/js/suivi-fiche.js'), 'utf8'));
    p.w.MH.suiviFiche.ouvrir({ manga: MANGA, source: 'mangadex', inko: { statut: 'completed', chapitre: 42, note: 8 } });
    p.f = () => p.$('.mh-feuille .sf');
    return p;
}

test('un onglet par service connecté ; sans fiche associée, la recherche part du titre', async (t) => {
    const p = await ouvrir(t, {
        'GET /me/suivi/liens?mangaId=m1&source=mangadex': { liens: [] },
        'GET /me/suivi/kitsu/chercher?titre=Valise': { resultats: [{ id: '55', titre: 'Valise', annee: 2020 }] },
        'PUT /me/suivi/kitsu/lien': {},
        'GET /me/suivi/kitsu/entree/55': { entree: null },
    });
    await p.attendre(() => p.f() && p.f().querySelector('.sf-resultat'), 'les résultats');
    assert.deepEqual([...p.f().querySelectorAll('.sf-onglet')].map((b) => b.textContent), ['Kitsu', 'Bangumi'], 'MangaUpdates n’est pas connecté');
    assert.equal(p.f().querySelector('.sf-resultat-titre').textContent, 'Valise (2020)');
    p.f().querySelector('.sf-resultat button').click();
    await p.attendre(() => p.f().querySelector('.sf-form'), 'le formulaire');
    const lien = p.appels.find((a) => a.chemin === '/me/suivi/kitsu/lien');
    assert.deepEqual(lien.corps, { mangaId: 'm1', source: 'mangadex', distantId: '55', distantTitre: 'Valise' });
    assert.match(p.f().querySelector('.sf-message').textContent, /Pas encore dans ta liste Kitsu/);
});

test('associée : l’entrée du service s’affiche, « Reprendre d’Inko » puis enregistrer l’envoie', async (t) => {
    let envoye = null;
    const p = await ouvrir(t, {
        'GET /me/suivi/liens?mangaId=m1&source=mangadex': { liens: [{ service: 'bangumi', distant_id: '12', distant_titre: 'バリス' }] },
        'GET /me/suivi/kitsu/chercher?titre=Valise': { resultats: [] },
        'GET /me/suivi/bangumi/entree/12': { entree: { statut: 'reading', chapitre: 10, volume: 1, note: null } },
        'PUT /me/suivi/bangumi/entree/12': (c) => { envoye = c; return { entree: { ...c.entree } }; },
    });
    await p.attendre(() => p.f() && p.f().querySelector('.sf-onglet'), 'les onglets');
    p.f().querySelector('.sf-onglet[data-service="bangumi"]').click();
    await p.attendre(() => p.f().querySelector('.sf-form'), 'le formulaire');
    assert.match(p.f().querySelector('.sf-fiche').textContent, /バリス/);
    const champ = (n) => p.f().querySelector(`[name="${n}"]`);
    assert.equal(champ('chapitre').value, '10');
    assert.equal(champ('debut'), null, 'Bangumi ne garde pas de date : pas de champ');
    [...p.f().querySelectorAll('.sf-pied button')].find((b) => b.textContent === 'Reprendre d’Inko').click();
    assert.equal(champ('statut').value, 'completed');
    assert.equal(champ('chapitre').value, '42');
    p.f().querySelector('.sf-form').dispatchEvent(new p.w.Event('submit', { cancelable: true }));
    await p.attendre(() => envoye, 'l’envoi');
    assert.deepEqual(envoye.entree, { statut: 'completed', chapitre: 42, volume: 1, note: 8 });
    await p.attendre(() => /Enregistré sur Bangumi/.test(p.f().querySelector('.sf-message').textContent), 'la confirmation');
});

test('aucun service connecté : la fenêtre mène aux paramètres', async (t) => {
    const p = await ouvrir(t, { 'GET /me/suivi': { services: [SERVICES[2]] }, 'GET /me/suivi/liens?mangaId=m1&source=mangadex': { liens: [] } });
    await p.attendre(() => p.f() && p.f().querySelector('.sf-vide'), 'le message');
    assert.equal(p.f().querySelector('.sf-vide a').getAttribute('href'), 'parametres.html#cardComptes');
});
