// UXD-30 : le score SUS, calculé comme dans la méthode d'origine.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const g = { window: { MH: {} } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'essai-personne.js'), 'utf8'), g);
const { score, avis } = g.window.MH.essaiPersonne;

test('le score va de 0 à 100, une phrase sur deux à l’envers', () => {
    assert.equal(score([5, 1, 5, 1, 5, 1, 5, 1, 5, 1]), 100);
    assert.equal(score([1, 5, 1, 5, 1, 5, 1, 5, 1, 5]), 0);
    assert.equal(score(Array(10).fill(3)), 50);
    assert.equal(score([4, 2, 4, 2, 4, 2, 4, 2, 5, 1]), 80);
});
test('un questionnaire incomplet n’a pas de score', () => {
    for (const r of [[], [1, 2, 3], Array(10).fill(0), Array(10).fill(6), null]) assert.equal(score(r), null);
});
test('68, la moyenne connue, sépare simple et à améliorer', () => {
    assert.deepEqual([90, 68, 67.5, 20].map(avis), ['Très simple à utiliser', 'Plutôt simple', 'À améliorer', 'Difficile à utiliser']);
});
