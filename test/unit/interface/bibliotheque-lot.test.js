// BIB-06 : les morceaux purs des actions en lot de la bibliothèque.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RACINE = path.join(__dirname, '..', '..', '..');
const SRC = fs.readFileSync(path.join(RACINE, 'web', 'assets', 'js', 'bibliotheque-lot.js'), 'utf8');
const window = {};
vm.runInNewContext(SRC, { window });
const L = window.MHLot;

test('aLire : seulement les non lus, du plus ancien au plus récent, hors-série à la fin', () => {
    const chap = [{ id: 'c3', chapter: '3' }, { id: 'x', chapter: 'Extra' }, { id: 'c1', chapter: '1' }, { id: 'c2', chapter: '2,5' }];
    assert.deepStrictEqual([...L.aLire(chap, new Set(['c1'])).map(c => c.id)], ['c2', 'c3', 'x']);
    assert.strictEqual(L.aLire(null, new Set()).length, 0);
});

test('cellule : guillemets, point-virgule, et formules neutralisées', () => {
    assert.strictEqual(L.cellule('Simple'), 'Simple');
    assert.strictEqual(L.cellule('a;b'), '"a;b"');
    assert.strictEqual(L.cellule('dit "oui"'), '"dit ""oui"""');
    assert.strictEqual(L.cellule('=SOMME(A1)'), "'=SOMME(A1)");
    assert.strictEqual(L.cellule('-3'), "'-3");
    assert.strictEqual(L.cellule(null), '');
});

test('csv : en-tête, BOM, une ligne par série', () => {
    const t = L.csv([{ mangaId: 'm1', title: 'Un', source: 's', status: 'reading', category: 'C', etiquettes: ['a', 'b'], addedAt: '2026-12-01T10:00:00Z' }],
        { statuts: { reading: 'En cours' }, lus: { m1: [1, 2] } });
    assert.ok(t.startsWith('\ufeff'));
    assert.deepStrictEqual(t.slice(1).trim().split('\r\n'), [L.COLONNES.join(';'), 'Un;s;m1;En cours;2;C;a, b;2026-12-01']);
});

test('nomFichier : la date du jour', () => {
    assert.strictEqual(L.nomFichier(new Date(2026, 0, 5)), 'inko-selection-2026-01-05.csv');
});
