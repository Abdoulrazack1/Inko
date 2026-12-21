// UXD-30 : le calcul du score SUS.
const test = require('node:test');
const assert = require('node:assert/strict');
const { scorer, lire, bilan } = require('../../../scripts/qualite/sus');

test('le score suit le calcul de Brooke', () => {
    assert.equal(scorer([5, 1, 5, 1, 5, 1, 5, 1, 5, 1]), 100);
    assert.equal(scorer([1, 5, 1, 5, 1, 5, 1, 5, 1, 5]), 0);
    assert.equal(scorer([3, 3, 3, 3, 3, 3, 3, 3, 3, 3]), 50);
});

test('une réponse hors de 1 à 5, ou un nombre de réponses faux, est refusé', () => {
    assert.throws(() => scorer([6, 1, 5, 1, 5, 1, 5, 1, 5, 1]), /hors de 1 à 5/);
    assert.throws(() => scorer([5, 1]), /dix réponses/);
    assert.throws(() => lire('P1, 5, 1, x, 1, 5, 1, 5, 1, 5, 1'), /ligne 1 \(P1\)/);
});

test('le bilan fait la moyenne et dit s’il y a assez de personnes', () => {
    const b = bilan(lire('# essai\nP1, 5, 1, 5, 1, 5, 1, 5, 1, 5, 1\n\nP2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3\n'));
    assert.equal(b.moyenne, 75);
    assert.equal(b.personnes.length, 2);
    assert.equal(b.assez, false);
});
