// DEC-03 : la page d'un auteur ne garde que ses œuvres, une carte par œuvre.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');
const ici = (x) => JSON.parse(JSON.stringify(x));

test('le même nom, sans casse, accents ni ordre, et parmi plusieurs auteurs', () => {
    const { MHAuteur: A } = loadScripts(['noms-auteurs.js']);
    assert.strictEqual(A.memeAuteur({ author: 'Eiichirō Oda' }, 'oda eiichiro'), true);
    assert.strictEqual(A.memeAuteur({ authors: ['Tite Kubo', 'ODA, Eiichiro'] }, 'Eiichiro Oda'), true);
    assert.strictEqual(A.memeAuteur({ author: 'Ohba Tsugumi, Obata Takeshi' }, 'Takeshi Obata'), true);
    assert.strictEqual(A.memeAuteur({ author: 'Oda' }, 'Eiichiro Oda'), false);
    assert.strictEqual(A.memeAuteur({ title: 'Oda Eiichiro, la vie' }, 'Eiichiro Oda'), false);
    assert.strictEqual(A.memeAuteur({ authors: [{ name: 'Kubo Tite' }] }, 'Tite Kubo'), true);
});

test('une carte par œuvre, toutes sources réunies, la plus récente d’abord', () => {
    const { MHAuteur: A } = loadScripts(['noms-auteurs.js']);
    const oeuvres = A.regrouper([
        { source: 'a', sourceName: 'A', items: [{ id: '1', title: 'Wanted!', author: 'Oda Eiichiro', year: 1992 }, { id: '2', title: 'One Piece', author: 'Oda Eiichiro', year: 1997 }, { id: '3', title: 'Oda, biographie', author: 'Autre' }] },
        { source: 'b', sourceName: 'B', items: [{ id: 'x', title: 'ONE PIECE', authors: ['Eiichiro Oda'] }] },
    ], 'Eiichiro Oda');
    assert.deepStrictEqual(ici(oeuvres.map((w) => [w.title, w.year, w.sources.map((s) => s.source + ':' + s.id)])),
        [['One Piece', 1997, ['a:2', 'b:x']], ['Wanted!', 1992, ['a:1']]]);
});
