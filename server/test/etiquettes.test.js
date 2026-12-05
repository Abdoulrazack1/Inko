// FEA-21 : la forme unique des étiquettes, et ses bornes.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const E = require('../lib/etiquettes');

test('une intention, une étiquette', () => {
    assert.deepStrictEqual(E.normaliser(['À relire', 'à relire', '#à-relire', '##À--Relire-']), ['à-relire']);
    assert.deepStrictEqual(E.normaliser('prêté, Pour Léa ; 2024'), ['prêté', 'pour-léa', '2024']);
});

test('rien d’autre que des lettres, chiffres, - et _', () => {
    assert.deepStrictEqual(E.normaliser(['<img src=x onerror=1>', '"; DROP', '   ', '#']), ['img-srcx-onerror1', 'drop']);
});

test('bornes : 24 caractères, 12 étiquettes', () => {
    assert.strictEqual(E.normaliser(['x'.repeat(40)])[0].length, 24);
    assert.strictEqual(E.normaliser(Array.from({ length: 30 }, (_, i) => 't' + i)).length, 12);
    assert.strictEqual(E.appliquer(E.normaliser(Array.from({ length: 12 }, (_, i) => 'a' + i)), ['de-trop']).length, 12);
});

test('une colonne illisible vaut « aucune », jamais une erreur', () => {
    assert.deepStrictEqual(E.lire(null), []);
    assert.deepStrictEqual(E.lire('{pas du json'), []);
    assert.deepStrictEqual(E.lire('{"a":1}'), []);
    assert.deepStrictEqual(E.lire('["à-relire"]'), ['à-relire']);
    assert.strictEqual(E.ecrire([]), null);
});
