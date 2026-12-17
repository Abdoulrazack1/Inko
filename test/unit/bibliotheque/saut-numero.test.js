// FIC-06 — un numéro tapé mène à ce chapitre, ou au plus proche.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { indexNumero } = require('../../helpers/dom').loadScripts(['serie-chapitres.js'], {}).MHChapitres;
const liste = [1003, 1002, 1000, 999, '998.5', 'Bonus', null].map((n, i) => ({ id: 'c' + i, chapter: n }));

test('numéro exact, décimal à la virgule ou au point', () => {
    assert.strictEqual(indexNumero(liste, '1000'), 2);
    assert.strictEqual(indexNumero(liste, ' 998,5 '), 4);
    assert.strictEqual(indexNumero(liste, '998.5'), 4);
});

test('numéro absent : le plus proche', () => {
    assert.strictEqual(indexNumero(liste, '1001'), 1);   // 1002 et 1000 à égale distance : le premier rencontré
    assert.strictEqual(indexNumero(liste, '5000'), 0);
});

test('pas un numéro, ou aucun numéro lisible : -1', () => {
    assert.strictEqual(indexNumero(liste, 'bonus'), -1);
    assert.strictEqual(indexNumero(liste, '12 bis'), -1);
    assert.strictEqual(indexNumero(liste, ''), -1);
    assert.strictEqual(indexNumero([{ chapter: 'Extra' }], '3'), -1);
});
