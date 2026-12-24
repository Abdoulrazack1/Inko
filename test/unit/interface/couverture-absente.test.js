// Un livre du domaine public n'a souvent aucune couverture (Wikisource,
// Gutenberg) : la carte montrait un rectangle vide. Toute couverture d'œuvre
// passe donc par le dessin de secours, dès le premier affichage.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const JS = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');

// Ce ne sont pas des couvertures (des pages du lecteur), ou la liste ne garde que les œuvres qui en ont une.
const AUTRES = new Set(['lecteur-reactions.js', 'lecteur-reperes.js', 'source-actuelle.js', 'cloche.js']);

test('aucune couverture ne s’affiche sans dessin de secours', () => {
    const nues = [];
    for (const f of fs.readdirSync(JS).filter((x) => x.endsWith('.js') && !AUTRES.has(x))) {
        fs.readFileSync(path.join(JS, f), 'utf8').split('\n').forEach((l, i) => {
            if (/^\s*(\*|\/\/)/.test(l) || !/MH\.cover\(/.test(l)) return;
            if (!/placeholderCover|repli|data-repli="cacher"/.test(l)) nues.push(`${f}:${i + 1}`);
        });
    }
    assert.deepEqual(nues, []);
});
