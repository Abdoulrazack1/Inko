// DEC-09 — rayons de l'accueil composés à partir de la bibliothèque.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'accueil-blocs.js'), 'utf8');
const window = { Storage: { getPref: () => null } };
vm.runInNewContext(SRC, { window, document: { getElementById: () => null, addEventListener() {}, querySelectorAll: () => [], dispatchEvent() {} }, CustomEvent: function () {}, Intl });
const { valider, contenuRayon, titreRayon } = window.MHAccueilBlocs;
const BASE = ['homeContinue', 'shelfNew', 'shelfFile', 'shelfParcours', 'shelfClubs', 'shelfFoyer', 'shelfDecouvrir'];   // SOC-06 : « Dans le foyer », DEC-13 : parcours, SOC-09 : clubs

test('les rayons composés entrent dans l’ordre, les invalides sont écartés', () => {
    const e = valider({
        ordre: ['rayon-a1', 'shelfNew'], caches: ['rayon-b2', 'inconnu'],
        rayons: [
            { id: 'rayon-a1', type: 'categorie', valeur: ' Action ' },
            { id: 'rayon-b2', type: 'retard' },
            { id: 'rayon-a1', type: 'statut', valeur: 'reading' },     // doublon d'identifiant
            { id: 'rayon-c3', type: 'statut', valeur: 'nimporte' },    // statut inconnu
            { id: 'rayon-d4', type: 'categorie', valeur: '' },         // catégorie vide
            { id: '<x>', type: 'retard' },                             // identifiant refusé
        ],
    });
    assert.deepStrictEqual([...e.rayons].map(r => r.id), ['rayon-a1', 'rayon-b2']);
    assert.strictEqual(e.rayons[0].valeur, 'Action');
    assert.deepStrictEqual([...e.ordre], ['rayon-a1', 'shelfNew', 'shelfFile', 'shelfParcours', 'shelfClubs', 'shelfFoyer', 'shelfDecouvrir', 'homeContinue', 'rayon-b2']);
    assert.deepStrictEqual([...e.caches], ['rayon-b2']);
    // Un bloc d'une mise à jour prend sa place parmi ceux qu'on a déjà rangés, pas la dernière.
    assert.deepStrictEqual([...valider({ ordre: ['shelfDecouvrir', 'homeContinue', 'shelfNew', 'shelfFile', 'shelfParcours', 'shelfFoyer'] }).ordre],
        ['shelfDecouvrir', 'homeContinue', 'shelfNew', 'shelfFile', 'shelfParcours', 'shelfClubs', 'shelfFoyer']);
    // Sans rien : les blocs de base.
    assert.deepStrictEqual([...valider(null).ordre], BASE);
    assert.strictEqual(valider({ rayons: Array.from({ length: 12 }, (_, i) => ({ id: 'rayon-' + i, type: 'retard' })) }).rayons.length, 8);
});

test('le contenu de chaque sorte de rayon', () => {
    const J = 86400000, M = Date.parse('2026-12-20T00:00:00Z');
    const favs = [
        { mangaId: 'a', category: 'Action', status: 'reading', unreadCount: 3, etiquettes: ['prêté'] },
        { mangaId: 'b', category: 'Action', status: 'paused', unreadCount: 12 },
        { mangaId: 'c', status: 'completed', unreadCount: 5 },
        { mangaId: 'd', status: 'reading', unreadCount: 0 },
        { mangaId: 'e', category: 'Action', archivedAt: '2026-01-01', unreadCount: 99 },
    ];
    const ids = (l) => [...l].map(f => f.mangaId).join(',');
    assert.strictEqual(ids(contenuRayon(favs, { type: 'categorie', valeur: 'Action' })), 'a,b');
    assert.strictEqual(ids(contenuRayon(favs, { type: 'etiquette', valeur: 'prêté' })), 'a');
    assert.strictEqual(ids(contenuRayon(favs, { type: 'statut', valeur: 'reading' })), 'a,d');
    assert.strictEqual(ids(contenuRayon(favs, { type: 'retard' })), 'b,c,a');
    const progres = { a: { updatedAt: new Date(M - 2 * J).toISOString() }, b: { updatedAt: new Date(M - 60 * J).toISOString() } };
    // « Laissées de côté » : b (60 jours), pas a (2 jours), pas c (terminée), pas d (rien à lire).
    assert.strictEqual(ids(contenuRayon(favs, { type: 'cote' }, progres, M)), 'b');
});

test('les titres des rayons', () => {
    assert.strictEqual(titreRayon({ type: 'statut', valeur: 'paused' }), 'En pause');
    assert.strictEqual(titreRayon({ type: 'etiquette', valeur: 'prêté' }), '#prêté');
    assert.strictEqual(titreRayon({ type: 'categorie', valeur: 'Action' }), 'Action');
    assert.strictEqual(titreRayon({ type: 'cote' }), 'Laissées de côté');
});
