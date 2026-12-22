// SUI-04 / SUI-05 — associer en lot et voir les écarts avec un service.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../../helpers/page');

const SERVICES = [{ id: 'kitsu', nom: 'Kitsu', connexion: 'motdepasse', capacites: ['statut', 'chapitre', 'note'], pret: true, compte: { nom: 'L', etat: 'ok' } }];
const FAVS = [
    { mangaId: 'op', source: 'mangadex', title: 'One Piece', status: 'reading' },
    { mangaId: 'bk', source: 'mangadex', title: 'Berserk', status: 'reading' },
    { mangaId: 'nr', source: 'mangadex', title: 'Naruto', status: 'completed' },
];
const ECARTS = {
    champs: ['statut', 'chapitre', 'note'], identiques: 0, nonAssociees: 2,
    lignes: [{ mangaId: 'nr', source: 'mangadex', titre: 'Naruto', distantId: '3', distantTitre: 'Naruto', absent: false,
        champs: ['statut', 'note'], inko: { statut: 'completed', chapitre: 700, note: null }, service: { statut: 'reading', chapitre: 700, note: 9 } }],
};

async function ouvrir(t, { requete = '', routes = {} } = {}) {
    const p = await ouvrirPage('suivi.html', {
        requete,
        local: { mh_session: { user: { id: 1, username: 'Lina' } } },
        routes: {
            'GET /health': { ok: true }, 'POST /auth/local': { statut: 403 }, 'GET /auth/me': { user: { id: 1, username: 'Lina' } },
            'GET /me/suivi': { services: SERVICES }, 'GET /me/favorites': FAVS,
            'GET /me/suivi/liens': { liens: [{ service: 'kitsu', manga_id: 'nr', source: 'mangadex', distant_id: '3' }] },
            'GET /me/suivi/kitsu/ecarts': ECARTS, ...routes,
        },
    });
    t.after(p.fermer);
    p.w.MH.confirm = async () => true;
    return p;
}

test('écarts : ce qui diffère s’affiche, et « Reprendre dans Inko » pose le statut et la note', async (t) => {
    const p = await ouvrir(t, { routes: { 'PUT /me/library/nr': { ok: true }, 'PUT /ratings/nr': { ok: true } } });
    await p.attendre(() => p.$('#svEcartsListe .sv-ligne'), 'les écarts');
    assert.match(p.$('#svEcartsResume').textContent, /1 série diffère de Kitsu\. 2 pas encore associées\./);
    assert.match(p.$('.sv-detail').textContent, /Statut : Terminé · Note : —/);
    assert.match(p.$('.sv-detail').textContent, /Statut : En cours · Note : 9 \/ 10/);
    [...p.$('.sv-ligne').querySelectorAll('button')].find((b) => b.textContent === 'Reprendre dans Inko').click();
    await p.attendre(() => !p.$('#svEcartsListe .sv-ligne'), 'la ligne résolue');
    assert.deepEqual(p.appels.find((a) => a.chemin === '/me/library/nr').corps.status, 'reading');
    assert.deepEqual(p.appels.find((a) => a.chemin === '/ratings/nr').corps, { rating: 9 });
});

test('écarts : envoyer vers le service ne fait partir que les valeurs connues d’Inko', async (t) => {
    let envoye = null;
    const p = await ouvrir(t, { routes: { 'PUT /me/suivi/kitsu/entree/3': (c) => { envoye = c; return { entree: {} }; } } });
    await p.attendre(() => p.$('#svEcartsListe .sv-ligne'), 'les écarts');
    [...p.$('.sv-ligne').querySelectorAll('button')].find((b) => b.textContent === 'Envoyer vers Kitsu').click();
    await p.attendre(() => envoye, 'l’envoi');
    assert.deepEqual(envoye.entree, { statut: 'completed' }, 'la note absente d’Inko n’efface pas celle du service');
});

test('à associer : les propositions sûres sont cochées, les autres attendent ; associer en lot', async (t) => {
    let lot = null;
    const p = await ouvrir(t, {
        requete: '#associer',
        routes: {
            'POST /me/suivi/kitsu/proposer': (c) => ({ propositions: c.series.map((s) => (s.mangaId === 'op'
                ? { ...s, candidat: { id: '1', titre: 'One Piece' }, confiance: 1, sur: 'liste' }
                : { ...s, candidat: { id: '9', titre: 'Berserk of Gluttony' }, confiance: 0.55, sur: 'recherche' })) }),
            'POST /me/suivi/kitsu/liens': (c) => { lot = c; return { associees: c.liens.length }; },
        },
    });
    await p.attendre(() => !p.$('#svAssocier').hidden && /2 séries/.test(p.$('#svAssocierResume').textContent), 'le résumé');
    assert.equal(p.$('#svNbAssocier').textContent, '(2)');
    p.$('#svProposer').click();
    await p.attendre(() => p.w.document.querySelectorAll('.sv-proposition').length === 2, 'les propositions');
    const cases = [...p.w.document.querySelectorAll('.sv-proposition input')].map((c) => c.checked);
    assert.deepEqual(cases, [true, false]);
    assert.equal(p.$('#svValider').textContent, 'Associer la sélection (1)');
    p.$('#svValider').click();
    await p.attendre(() => lot, 'l’association');
    assert.deepEqual(lot.liens, [{ mangaId: 'op', source: 'mangadex', distantId: '1', distantTitre: 'One Piece' }]);
});

test('aucun service connecté : la page mène aux paramètres', async (t) => {
    const p = await ouvrir(t, { routes: { 'GET /me/suivi': { services: [] } } });
    await p.attendre(() => !p.$('#svAucun').hidden, 'le message');
    assert.equal(p.$('#svContenu').hidden, true);
    assert.equal(p.$('#svAucun a').getAttribute('href'), 'parametres.html#cardComptes');
});
