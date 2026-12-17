// ARC-05 : le type `Favori` (scripts/qualite/types/globales.d.ts) décrit ce que l'API rend.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const lire = (...p) => fs.readFileSync(path.join(__dirname, '..', '..', ...p), 'utf8').replace(/\r\n/g, '\n');

test('mêmes champs dans le type et dans la réponse', () => {
    const type = /interface Favori \{([\s\S]*?)\n\}/.exec(lire('scripts', 'qualite', 'types', 'globales.d.ts'))[1];
    const reponse = /async function getFavorites[\s\S]*?const enFavori = r => \(\{([\s\S]*?)\n        \}\);/.exec(lire('server', 'controllers', 'compte', 'favoris.js'))[1].replace(/\/\/.*/g, '');
    const champs = [...type.matchAll(/^ {4}(\w+)\??:/gm)].map(m => m[1]).sort();
    assert.deepStrictEqual([...reponse.matchAll(/(\w+): /g)].map(m => m[1]).sort(), champs);
    assert.ok(champs.length > 10);
});
