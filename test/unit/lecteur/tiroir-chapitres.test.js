// LEC-04 — le tiroir des chapitres du lecteur d’images.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const lire = (f) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', f), 'utf8');

const window = {};
vm.runInNewContext(lire('assets/js/lecteur-tiroir.js'), { window });
const entrees = window.MHLecteur.tiroirEntrees;
const CH = [
    { id: 'a', chapter: '1', title: 'Le départ' },
    { id: 'b', chapter: '2', title: 'La forêt', volume: 1 },
    { id: 'c', chapter: '12', title: 'Été' },
    { id: 'd', chapter: '12.5', title: 'Bonus' },
    { id: 'e', chapter: 'Extra', title: 'Hors-série' },
];

test('du dernier au premier par défaut, les numéros absents à la fin, et l’ordre inverse sur demande', () => {
    assert.deepStrictEqual([...entrees(CH)].map(x => x.id), ['d', 'c', 'b', 'a', 'e']);
    assert.deepStrictEqual([...entrees(CH, { ordre: 'asc' })].map(x => x.id), ['a', 'b', 'c', 'd', 'e']);
});

test('lu, téléchargé et en cours sont marqués ; le tome est gardé', () => {
    const e = entrees(CH, { lus: new Set(['a']), dl: new Set(['b']), courant: 'c', ordre: 'asc' });
    assert.deepStrictEqual([e[0].lu, e[1].dl, e[2].courant, e[0].courant], [true, true, true, false]);
    assert.strictEqual(e[1].volume, '1');
    assert.strictEqual(e[0].volume, '');
});

test('un filtre en chiffres cherche le début du numéro, un mot cherche le titre sans accents', () => {
    assert.deepStrictEqual([...entrees(CH, { filtre: '12', ordre: 'asc' })].map(x => x.id), ['c', 'd']);
    assert.deepStrictEqual([...entrees(CH, { filtre: '12,5' })].map(x => x.id), ['d']);
    assert.deepStrictEqual([...entrees(CH, { filtre: 'ETE' })].map(x => x.id), ['c']);
    assert.deepStrictEqual([...entrees(CH, { filtre: 'foret' })].map(x => x.id), ['b']);
    assert.deepStrictEqual([...entrees(CH, { filtre: 'zzz' })], []);
});

test('le tiroir est branché : bouton, touche C réservée, script chargé avant chapitre.js', () => {
    assert.match(lire('assets/js/lecteur-barres.js'), /id="btnChapTiroir"[^>]*aria-expanded="false"/);
    assert.match(lire('assets/js/lecteur-barres.js'), /btnChapTiroir'\)\?\.addEventListener\('click', L\.basculerTiroir\)/);
    const clavier = lire('assets/js/lecteur-clavier.js');
    assert.match(clavier, /'c', 'C'/);
    assert.match(clavier, /case 'c': case 'C': L\.basculerTiroir\(\); return;/);
    const html = lire('chapitre.html');
    assert.ok(html.indexOf('lecteur-tiroir.js') > 0 && html.indexOf('lecteur-tiroir.js') < html.indexOf('assets/js/chapitre.js'));
});
