// FEA-21 : les étiquettes dans la bibliothèque — affichées, cliquables, cherchables, posées en masse.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const lire = (...p) => fs.readFileSync(path.join(__dirname, '..', '..', '..', ...p), 'utf8').replace(/\r\n/g, '\n');

test('« #prêté » dans la recherche filtre sur l’étiquette, sinon sur le titre', () => {
    const B = require('../../helpers/source-lecteur').sourcePage('bibliotheque.js');
    const debut = B.indexOf("        const tagQ = q.startsWith('#')");
    const fin = B.indexOf('        if (filter.type === \'status\')', debut);
    assert.ok(debut > 0 && fin > debut);
    const filtrer = new Function('q', 'favsOfKind', B.slice(debut, fin) + '\nreturn list.map(f => f.title);');
    const favs = () => [
        { title: 'Berserk', etiquettes: ['prêté'] },
        { title: 'Prêtre', etiquettes: [] },
        { title: 'Monster' },
    ];
    assert.deepStrictEqual(filtrer('#prêté', favs), ['Berserk'], 'l’étiquette, pas le titre qui lui ressemble');
    assert.deepStrictEqual(filtrer('prêt', favs), ['Prêtre']);
    assert.deepStrictEqual(filtrer('#', favs), ['Berserk', 'Prêtre', 'Monster'], 'un # seul ne vide pas la liste');
});

test('chaque étiquette est un bouton, échappé, qui remplit la recherche', () => {
    const B = require('../../helpers/source-lecteur').sourcePage('bibliotheque.js');
    assert.match(B, /class="lib2-tag" data-tag="\$\{MH\.esc\(t\)\}"/);
    assert.match(B, /champ\.value = '#' \+ tag\.dataset\.tag; render\(\);/);
    assert.match(require('../../helpers/source-lecteur').sourcePage('bibliotheque.js'), /id: 'etiquettes', ico: 'pin', libelle: 'Étiquettes', act: \(\) => surLot\('etiquettes'\)/);
    assert.match(lire('web', 'assets', 'js', 'bibliotheque-actions.js'), /const retirer = morceaux\.filter\(x => x\.startsWith\('-'\)\)\.map\(x => x\.slice\(1\)\);/);
    assert.match(lire('web', 'assets', 'js', 'api.js'), /etiquettes: +\(mangaIds, ajouter = \[\], retirer = \[\]\) => request\('POST', '\/me\/favorites\/etiquettes'/);
});
