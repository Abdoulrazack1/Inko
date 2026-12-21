// DEC-04 : « Non lus » = populaires et récents réunis, moins ce qui est commencé.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

test('populaires puis récents, sans doublon, sans les séries commencées', () => {
    const { MHGenre } = loadScripts(['genre.js']);
    const p = [{ id: 'a' }, { id: 'b' }, { id: 3 }];
    const r = [{ id: 'b' }, { id: 'c' }, { id: 'd' }];
    const ids = MHGenre.nonLus(p, r, new Set(['a', '3', 'd'])).map((m) => m.id);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(ids)), ['b', 'c']);
    assert.strictEqual(MHGenre.nonLus([], null, new Set()).length, 0);
});
