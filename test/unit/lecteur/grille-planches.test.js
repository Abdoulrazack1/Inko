// LEC-05 — la grille de toutes les planches, branchée au lecteur.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const lire = (f) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', f), 'utf8');

test('la grille passe par l’écouteur commun data-act, et se charge à la demande', () => {
    const src = lire('lecteur-reperes.js');
    assert.match(src, /data-act="page" data-arg="\$\{i \+ 1\}"/);
    assert.match(src, /if \(!MH\.feuille\) \{\s*try \{ await MH\.charger\('assets\/js\/feuille\.js'\);/);
    assert.match(src, /return \{ applyInitialScroll, armerBarreProgression, centerActiveThumb, ouvrirGrille,/);
});

test('la touche G est réservée au lecteur et ouvre la grille', () => {
    const src = lire('lecteur-clavier.js');
    assert.match(src, /'g', 'G'/);
    assert.match(src, /case 'g': case 'G': L\.ouvrirGrille\(\); return;/);
    assert.match(lire('chapitre.js'), /get ouvrirGrille\(\) \{ return ouvrirGrille; \}/);
});
