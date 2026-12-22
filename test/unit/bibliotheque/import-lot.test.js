// FMT-10 : les noms composés par le gabarit, avant tout renommage ou export.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'import-lot.js'), 'utf8');
const window = {};
vm.runInNewContext(SRC, { window });
const L = window.MH.importLot;
const f = (id, title, meta, type = 'cbz') => ({ id, title, type, meta });
const rendu = (items, g) => L.noms(items, g).map((l) => l.nom);

test('« Série v01 » : la fiche d’abord, sinon ce que le titre laisse deviner', () => {
    assert.deepStrictEqual([...rendu([
        f(1, 'peu importe', { serie: 'Berserk', tome: '3' }),
        f(2, 'Naruto Vol. 12'),
        f(3, 'One_Piece_T5'),
        f(4, 'x', { serie: 'Akira', numero: '3.5' }),
    ], '{série} v{tome}')], ['Berserk v03', 'Naruto v12', 'One_Piece v05', 'Akira v03.5']);
});

test('la série se devine sans se tromper de mot', () => {
    const simple = (t) => { const c = L.cleSerie(t); return c && `${c.nom} / ${c.tome}`; };
    for (const [titre, attendu] of [['Berserk T. 3', 'Berserk / 3'], ['Berserk - Tome 03.cbz', 'Berserk / 3'], ['Naruto Volume 12', 'Naruto / 12'], ['Akira v2', 'Akira / 2'],
        ['One Piece #104', 'One Piece / 104'], ['One_Piece_T5', 'One_Piece / 5'], ['Part 1', null], ['Fahrenheit 451', null], ['Catch-22', null], ['1 - 2', null]]) assert.equal(simple(titre), attendu, titre);
});

test('au-delà de 99 tomes, tous prennent trois chiffres', () => {
    assert.deepStrictEqual([...rendu([f(1, 'One Piece T5'), f(2, 'One Piece T104')], '{série} v{tome}')], ['One Piece v005', 'One Piece v104']);
});

test('une information absente laisse le titre, et le dit', () => {
    const [a, b] = L.noms([f(1, 'Un roman', {}, 'epub'), f(2, 'Autre', {})], '{série} v{tome}');
    assert.deepStrictEqual([a.nom, a.manque], ['Un roman', 'série']);
    assert.strictEqual(b.nom, 'Autre');
    assert.strictEqual(L.noms([f(1, 'Z')], '{titre} {volume}')[0].manque, '{volume}');
    assert.strictEqual(L.noms([f(1, 'Z')], '   ')[0].manque, 'nom');
    assert.strictEqual(L.noms([f(1, 'X T2')], '{SERIE} v{Tome}')[0].nom, 'X T2');   // un nom d'un caractère n'est pas une série
    assert.strictEqual(L.noms([f(1, 'Xy T2')], '{SERIE} v{Tome}')[0].nom, 'Xy v02');
});

test('jamais deux fois le même nom, sauf entre deux types', () => {
    const m = { serie: 'Berserk', tome: '1' };
    assert.deepStrictEqual([...rendu([f(1, 'a', m), f(2, 'b', m), f(3, 'c', m, 'pdf')], '{série} v{tome}')], ['Berserk v01', 'Berserk v01 (2)', 'Berserk v01']);
});

test('nomSur : refuse ce qu’un disque refuse', () => {
    assert.strictEqual(L.nomSur('Re:Zero / Arc 1?'), 'Re - Zero Arc 1');
    assert.strictEqual(L.nomSur('../../etc/passwd'), 'etc passwd');
    assert.strictEqual(L.nomSur('Fin...'), 'Fin');
    assert.strictEqual(L.nomSur('con'), 'con_');
    assert.ok(L.nomSur('a'.repeat(400)).length <= 150);
});
