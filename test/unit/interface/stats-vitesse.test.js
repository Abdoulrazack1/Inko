// STA-06 : les phrases du bloc « Vitesse de lecture ».
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'stats-vitesse.js'), 'utf8');
const window = { MH: {} };
vm.runInNewContext(SRC, { window });
const V = window.MHStatsVitesse;

test('duree : lisible à toutes les échelles', () => {
    assert.deepStrictEqual([12, 59, 240, 3600, 3600 * 6 + 20 * 60, 3600 * 30, 3600 * 24 * 3 + 3600 * 4, 3600 * 72].map(V.duree),
        ['12 s', '59 s', '4 min', '1 h', '6 h 20', '30 h', '3 j 4 h', '3 j']);
    assert.strictEqual(V.duree(null), '');
});

test('phrases : sans mesure, on le dit ; avec, on donne le chiffre', () => {
    assert.match(V.phraseVitesse({ secondesParChapitre: null }), /^Pas encore assez de lectures mesurées/);
    assert.strictEqual(V.phraseVitesse({ secondesParChapitre: 240, jours: 12, chapitres: 80 }), 'En moyenne, 4 min par chapitre, mesuré sur 12 jours de lecture (80 chapitres).');
    assert.strictEqual(V.phraseRattrapage({ rattrapage: { nombre: 0 } }), 'Tu es à jour sur toutes tes séries en cours.');
    assert.strictEqual(V.phraseRattrapage({ rattrapage: { nombre: 2, chapitres: 45, secondes: 13500 } }), 'Pour tout rattraper : environ 3 h 45 (45 chapitres non lus dans 2 séries).');
    assert.strictEqual(V.phraseRattrapage({ rattrapage: { nombre: 1, chapitres: 1, secondes: null } }), '1 chapitre non lu dans 1 série.');
});
