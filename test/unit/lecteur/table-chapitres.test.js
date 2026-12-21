// ROM-09 — l'état de chaque chapitre dans la table du lecteur de romans.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { extraire } = require('../../helpers/extraire');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'lecture.js'), 'utf8');
const etatsChapitres = new Function(extraire(SRC, '    function etatsChapitres(liste, lus, telecharges, annotes, courant) {') + 'return etatsChapitres;')();

test('ordre croissant, et les trois marques par chapitre', () => {
    const r = etatsChapitres(
        [{ id: 'c10', chapter: '10' }, { id: 'c2', chapter: '2', title: 'Le départ' }, { id: 9, chapter: '9.5' }],
        new Set(['c2']), new Set(['9']), new Map([['c10', 3]]), 'c10');
    assert.deepStrictEqual(JSON.parse(JSON.stringify(r)), [
        { id: 'c2', titre: 'Le départ', lu: true, dl: false, notes: 0, courant: false },
        { id: '9', titre: 'Chapitre 9.5', lu: false, dl: true, notes: 0, courant: false },
        { id: 'c10', titre: 'Chapitre 10', lu: false, dl: false, notes: 3, courant: true },
    ]);
});

test('le lecteur réserve la touche C et la ferme avec Échap', () => {
    assert.match(SRC, /case 'c': case 'C': basculerTableChapitres\(\); break;/);
    assert.match(SRC, /fermerRecherche\(\); fermerTableChapitres\(\); break;/);
});
