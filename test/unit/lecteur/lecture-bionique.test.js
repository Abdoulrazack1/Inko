// ROM-14 — quelles fins de mots s'estompent.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { extraire } = require('../../helpers/extraire');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'lecture.js'), 'utf8');
const mot = SRC.match(/    const MOT = .*;\n/)[0];
const queuesBioniques = new Function(mot + extraire(SRC, '    function queuesBioniques(texte) {') + 'return queuesBioniques;')();
const queues = (t) => queuesBioniques(t).map(([a, b]) => t.slice(a, b));

test('le début du mot reste, la fin s’estompe', () => {
    assert.deepStrictEqual(queues('Le lecteur suivait'), ['e', 'eur', 'ait']);
    assert.deepStrictEqual(queues('a été'), ['té']);
});

test('accents, apostrophes et traits d’union restent dans le mot', () => {
    assert.deepStrictEqual(queues('aujourd’hui peut-être'), ['rd’hui', 'être']);
});

test('ponctuation et chiffres seuls à part', () => {
    assert.deepStrictEqual(queues('« Oui ! » 42'), ['ui', '2']);
});
