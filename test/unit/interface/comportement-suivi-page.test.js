// SUI-04 à SUI-06 — associer en lot, voir les écarts, et la file d'envoi.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../../helpers/page');

const SERVICES = [{ id: 'kitsu', nom: 'Kitsu', connexion: 'motdepasse', capacites: ['statut', 'chapitre', 'note'], pret: true, echecs: 0, compte: { nom: 'L', etat: 'ok', auto: true } }];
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
            'GET /me/suivi/kitsu/ecarts': ECARTS, 'GET /me/suivi/envois': { envois: [] }, ...routes,
        },
    });
    t.after(p.fermer);
    p.w.MH.confirm = async () => true;
    return p;
}

test('écarts : ce qui diffère s’affiche, et « Garder Kitsu » pose le statut et la note', async (t) => {
    const p = await ouvrir(t, { routes: { 'PUT /me/library/nr': { ok: true }, 'PUT /ratings/nr': { ok: true } } });
    await p.attendre(() => p.$('#svEcartsListe .sv-ligne'), 'les écarts');
    assert.match(p.$('#svEcartsResume').textContent, /1 série diffère de Kitsu\. 2 pas encore associées\./);
    const [inko, kitsu] = [...p.$('.sv-ligne').querySelectorAll('.sv-version')];
    assert.match(inko.textContent, /Statut Terminé.*Note —.*Garder Inko/);
    assert.match(kitsu.textContent, /Statut En cours.*Note 9 \/ 10.*Garder Kitsu/);
    kitsu.click();
    await p.attendre(() => !p.$('#svEcartsListe .sv-ligne'), 'la ligne résolue');
    assert.deepEqual(p.appels.find((a) => a.chemin === '/me/library/nr').corps.status, 'reading');
    assert.deepEqual(p.appels.find((a) => a.chemin === '/ratings/nr').corps, { rating: 9 });
});

test('écarts : envoyer vers le service ne fait partir que les valeurs connues d’Inko', async (t) => {
    let envoye = null;
    const p = await ouvrir(t, { routes: { 'PUT /me/suivi/kitsu/entree/3': (c) => { envoye = c; return { entree: {} }; } } });
    await p.attendre(() => p.$('#svEcartsListe .sv-ligne'), 'les écarts');
    p.$('.sv-version[data-garder="inko"]').click();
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
    assert.equal(p.$('#svNbAssocier').textContent, '2');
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

const ENVOI = (id, etat, p = {}) => ({ id, service: 'kitsu', mangaId: 'nr', source: 'mangadex', titre: 'Naruto', cover: null, etat, essais: 0, erreur: null, dans: 0, envoye: null, le: '2026-12-01T10:00:00Z', ...p });

test('« Tout envoyer » passe par la file du hub, et montre la file', async (t) => {
    let demande = null;
    const deux = { ...ECARTS, lignes: [ECARTS.lignes[0], { ...ECARTS.lignes[0], mangaId: 'op', titre: 'One Piece' }] };
    const p = await ouvrir(t, { routes: {
        'GET /me/suivi/kitsu/ecarts': deux, 'POST /me/suivi/kitsu/envoyer': (c) => { demande = c; return { ajoutees: 2 }; },
        'GET /me/suivi/envois': () => ({ envois: demande ? [ENVOI(1, 'attente')] : [] }),
    } });
    await p.attendre(() => !p.$('#svEcartsTout').hidden, 'le bouton');
    p.$('#svToutEnvoyer').click();
    await p.attendre(() => p.$('#svFile .sv-envoi'), 'la file');
    assert.deepEqual(demande.series, [{ mangaId: 'nr', source: 'mangadex' }, { mangaId: 'op', source: 'mangadex' }]);
    assert.equal(p.$('#svEnvois').hidden, false);
    assert.match(p.$('.sv-envoi').textContent, /Prêt à partir.*dans un instant/s);
});

test('la file : ce qui a échoué dit pourquoi, se rejoue et se retire ; le réglage se coupe', async (t) => {
    let file = [ENVOI(1, 'echec', { erreur: 'Kitsu ne répond pas.' }), ENVOI(2, 'echec', { erreur: 'Kitsu a refusé.' }), ENVOI(3, 'fait', { envoye: { chapitre: 700 } }), ENVOI(4, 'fait', { envoye: {} }), { ...ENVOI(5, 'echec'), service: 'autre' }];
    const recus = [];
    const p = await ouvrir(t, { requete: '#envois', routes: {
        'GET /me/suivi/envois': () => ({ envois: file }),
        'POST /me/suivi/envois/rejouer': (c) => { recus.push(c); file = file.filter((x) => x.id !== c.id); return { relances: 1 }; },
        'DELETE /me/suivi/envois/2': () => { file = file.filter((x) => x.id !== 2); return { ok: true }; },
        'PUT /me/suivi/kitsu/auto': (c) => { recus.push(c); return { ok: true }; },
    } });
    await p.attendre(() => p.$('#svFile .rate'), 'la file');
    assert.equal(p.$('#svNbEnvois').textContent, '2', 'ceux de l’autre service ne comptent pas ici');
    const texte = p.$('#svFile').textContent;
    assert.match(texte, /À revoir 2.*Kitsu ne répond pas\..*Envoyés 2.*Chapitre 700.*Déjà à jour là-bas/s);
    p.$('[data-id="1"] [data-rejouer]').click();
    await p.attendre(() => !p.$('[data-id="1"]'), 'la ligne rejouée');
    p.$('[data-id="2"] [data-retirer]').click();
    await p.attendre(() => !p.$('[data-id="2"]'), 'la ligne retirée');
    p.$('#svAuto').click();
    await p.attendre(() => recus.length === 2, 'le réglage');
    assert.deepEqual(recus, [{ id: 1 }, { auto: false }]);
});

test('connexion expirée : on le dit, et la file reste visible', async (t) => {
    const p = await ouvrir(t, { routes: { 'GET /me/suivi': { services: [{ ...SERVICES[0], compte: { nom: 'L', etat: 'reconnecter', auto: true } }] }, 'GET /me/suivi/envois': { envois: [ENVOI(1, 'attente')] } } });
    await p.attendre(() => p.$('#svFile .sv-envoi'), 'la file');
    assert.match(p.$('#svExpireTexte').textContent, /La connexion à Kitsu a expiré/);
    assert.equal(p.$('#svOngletEcarts').hidden, true);
    assert.match(p.$('.sv-quand').textContent, /à la reconnexion/);
    assert.equal(p.appels.some((a) => /ecarts/.test(a.chemin)), false, 'rien n’est demandé au service');
});
