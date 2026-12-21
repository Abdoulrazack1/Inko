// UXD-24 : les touches des lecteurs, modifiables et sans conflit.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const code = fs.readFileSync(path.join(__dirname, '../../../web/assets/js/touches-lecteur.js'), 'utf8');

function charger() {
    const prefs = {}, w = { Storage: { getPref: (k) => prefs[k], setPref: (k, v) => { prefs[k] = v; } } };
    new Function('window', 'document', code)(w, {});
    return { T: w.MHTouches, prefs };
}
const touche = (T, id) => T.liste().find((a) => a.id === id).touche;

test('sans réglage, chaque touche garde son sens, majuscule comprise', () => {
    const { T } = charger();
    for (const k of ['n', 'f', 'ArrowRight', '=', '?', ' ']) assert.equal(T.canonique(k, 'images'), k);
    assert.equal(T.canonique('N', 'images'), 'n');
});

test('une touche choisie agit, l’ancienne ne fait plus rien', () => {
    const { T } = charger();
    assert.equal(T.choisir('chapSuiv', 'k').echange, null);
    assert.equal(T.canonique('k', 'romans'), 'n');
    assert.equal(T.canonique('n', 'images'), '');
    T.choisir('chapSuiv', '');
    assert.equal(T.canonique('k', 'images'), 'k', 'retirée');
});

test('deux actions du même lecteur échangent leurs touches', () => {
    const { T, prefs } = charger();
    assert.equal(T.choisir('signet', 'g').echange, 'Toutes les planches');
    assert.deepEqual([touche(T, 'signet'), touche(T, 'grille')], ['g', 'b']);
    T.choisir('signet', 'b');
    assert.equal(prefs.raccourcis_lecteur, '{}', 'revenir aux touches d’origine ne garde rien');
});

test('« f » sert dans chaque lecteur sans conflit', () => {
    const { T } = charger();
    assert.equal(T.choisir('chercher', 'g').echange, null);
    assert.equal(touche(T, 'grille'), 'g');
    assert.equal(T.canonique('g', 'romans'), 'f');
    assert.equal(T.canonique('g', 'images'), 'g');
    assert.equal(T.choisir('notes', 'f').echange, 'Plein écran', 'une action commune heurte les deux lecteurs');
    T.reinitialiser();
    assert.equal(touche(T, 'chercher'), 'f');
});
