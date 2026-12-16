// DEC-05 : « Pas intéressé » et genres masqués.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

const ids = (l) => JSON.parse(JSON.stringify(l.map((m) => m.id)));

test('une œuvre écartée disparaît de sa source, pas d’une autre', () => {
    const w = loadScripts(['masquage.js']);
    const M = w.MH.masquage;
    M.masquerOeuvre({ source: 'mangadex', id: 'a', titre: 'Alpha' });
    assert.ok(M.oeuvreMasquee('mangadex', 'a'));
    assert.ok(!M.oeuvreMasquee('weebcentral', 'a'));
    const l = [{ id: 'a', _source: 'mangadex' }, { id: 'a', _source: 'weebcentral' }, { id: 'b', _source: 'mangadex' }];
    assert.strictEqual(M.filtrer(l).length, 2);
    M.retablirOeuvre('mangadex', 'a');
    assert.strictEqual(M.filtrer(l).length, 3);
});

test('un genre masqué se compare sans casse ni accents, sous toutes ses formes', () => {
    const w = loadScripts(['masquage.js']);
    const M = w.MH.masquage;
    M.masquerGenre('Comédie');
    M.masquerGenre('comedie');   // déjà là : pas de doublon
    assert.strictEqual(M.lire().genres.length, 1);
    const l = [
        { id: 1, tags: ['Action', 'COMEDIE'] },
        { id: 2, genres: [{ name: 'Comédie' }] },
        { id: 3, tags: ['Drame'] },
    ];
    assert.deepStrictEqual(ids(M.filtrer(l, 'x')), [3]);
    // Le genre demandé explicitement ne se masque pas lui-même.
    assert.deepStrictEqual(ids(M.filtrer(l, 'x', { sauf: ['comédie'] })), [1, 2, 3]);
    M.retablirGenre('COMÉDIE');
    assert.ok(!M.genreMasque('Comédie'));
});

test('les listes survivent à un rechargement et préviennent la page', () => {
    const w = loadScripts(['masquage.js']);
    let n = 0;
    w.addEventListener('masquage:change', () => { n++; });
    w.MH.masquage.masquerGenre('Horreur');
    assert.strictEqual(n, 1);
    const stocke = JSON.parse(w.localStorage.getItem('inko_masquage'));
    assert.deepStrictEqual(JSON.parse(JSON.stringify(stocke.genres)), ['Horreur']);
    w.localStorage.setItem('inko_masquage', '{pas du json');
    assert.deepStrictEqual(JSON.parse(JSON.stringify(w.MH.masquage.lire())), { oeuvres: [], genres: [] });
});

test('les réglages listent et rétablissent', () => {
    const w = loadScripts(['global.js', 'masquage.js'], { url: 'http://localhost:8088/parametres.html' });
    const M = w.MH.masquage;
    M.masquerOeuvre({ source: 's', id: 'z', titre: '<b>Zeta</b>' });
    M.masquerGenre('Isekai');
    const zone = w.document.createElement('div');
    w.document.body.appendChild(zone);
    M.panneau(zone);
    assert.ok(zone.textContent.includes('<b>Zeta</b>'), 'le titre est échappé');
    assert.ok(zone.textContent.includes('Isekai'));
    zone.querySelector('[data-retablir-id="z"]').click();
    assert.ok(!M.oeuvreMasquee('s', 'z'));
    const champ = zone.querySelector('#masqGenre');
    champ.value = 'Horreur';
    zone.querySelector('#masqGenreForm').dispatchEvent(new w.Event('submit', { cancelable: true }));
    assert.ok(M.genreMasque('horreur'));
    zone.querySelector('[data-retablir-genre="Isekai"]').click();
    assert.ok(!M.genreMasque('Isekai'));
});
