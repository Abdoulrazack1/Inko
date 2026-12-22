// ============================================================
// test/unit/lecteur/comparer-traductions.test.js — deux sources côte à côte
// ------------------------------------------------------------
// Vérifié dans Chromium (sources simulées) : « Blue Lock », chapitre 12 chez
// la source A (10 pages) ; la source B le titre « BLUE LOCK » (même œuvre,
// proposée), la source C « Blue Lock: Episode Nagi » (autre œuvre, écartée),
// la source de romans n'est pas proposée. Chapitre « 12.0 » chez B retrouvé,
// 13 pages. À 40 % de la colonne A, la colonne B est à 40 %.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const lire = (f) => fs.readFileSync(path.join(__dirname, '..', '..', '..', f), 'utf8');
const window = {};
// eslint-disable-next-line no-new-func
new Function('window', 'document', lire('web/assets/js/comparer.js'))(window, undefined);
const { norm, chapitreEquivalent, positionCorrespondante, definition, plusNette } = window.MH.comparer;

test('la même œuvre est reconnue malgré la casse, les accents et la ponctuation', () => {
    assert.equal(norm('BLUE LOCK'), norm('Blue Lock'));
    assert.equal(norm('Kimetsu no Yaiba'), norm('kimetsu-no-yaiba'));
    assert.equal(norm('Pokémon'), norm('Pokemon'));
    assert.notEqual(norm('Blue Lock: Episode Nagi'), norm('Blue Lock'), 'un spin-off n\'est pas la même série');
});

test('le chapitre se retrouve par son NUMÉRO, pas par son identifiant', () => {
    const chez = [{ id: 'x1', chapter: '11' }, { id: 'x2', chapter: '12.0' }, { id: 'x3', chapter: '12.5' }];
    assert.equal(chapitreEquivalent(chez, '12').id, 'x2');
    assert.equal(chapitreEquivalent(chez, '12.5').id, 'x3');
    assert.equal(chapitreEquivalent(chez, '13'), null);
    assert.equal(chapitreEquivalent(chez, '?'), null, 'numéro inconnu : rien plutôt qu\'un faux chapitre');
});

test('le défilement suit la PROPORTION du chapitre, d\'une colonne à l\'autre', () => {
    // A : 10 000 px pour 800 de vue ; B : 14 300 px.
    assert.equal(positionCorrespondante(0, 10000, 800, 14300, 800), 0);
    assert.equal(positionCorrespondante(9200, 10000, 800, 14300, 800), 13500, 'fin → fin');
    assert.equal(positionCorrespondante(3680, 10000, 800, 14300, 800), 5400, '40 % → 40 %');
    assert.equal(positionCorrespondante(100, 500, 800, 14300, 800), 0, 'colonne sans défilement');
});

test('la page est branchée : sources d\'images seulement, retour au lecteur, entrée dans le lecteur', () => {
    const js = lire('web/assets/js/comparer.js');
    assert.match(js, /!MH\.isNovelSource\?\.\(s\.id\)/);
    assert.match(js, /API\.mangas\.pagesFor\(/);
    assert.match(lire('web/assets/js/api.js'), /pagesFor: \(source, chapterId\) =>/);
    const lecteur = require('../../helpers/source-lecteur').sourceLecteur();
    assert.match(lecteur, /comparer = `comparer\.html\?manga=\$\{encodeURIComponent\(manga\.id\)\}&chapter=/);
    assert.match(lecteur, /id="rsComparer" href="\$\{MH\.esc\(comparer\)\}"/);
    assert.match(lecteur, /id="rsNette" href="\$\{MH\.esc\(comparer\)\}&amp;nette=1"/);
    assert.match(lire('web/comparer.html'), /<script src="assets\/js\/comparer\.js"><\/script>/);
});

test('LEC-21 : la définition est la largeur habituelle, sans les doubles pages', () => {
    const p = (l, h) => ({ l, h });
    assert.equal(definition([p(800, 1200), p(1600, 1200), p(810, 1200)]), 800, 'la double page de 1 600 px ne compte pas');
    assert.equal(definition([p(1600, 1200)]), 1600, 'seule, elle vaut mieux que rien');
    assert.equal(definition([p(0, 0), p(700, 1000)]), 700, 'une image en échec ne tire pas vers zéro');
    assert.equal(definition([]), 0);
});

test('LEC-21 : « plus nette » demande un écart qui se voit', () => {
    assert.ok(plusNette(1600, 800));
    assert.ok(!plusNette(880, 800), '10 % de plus ne se remarque pas');
    assert.ok(!plusNette(1600, 0), 'rien à comparer tant que l’autre n’est pas mesurée');
});
