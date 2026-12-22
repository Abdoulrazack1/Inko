// FIC-08 — où reprendre sur une autre source, et laquelle proposer d'abord.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { correspondance, ranger } = require('../../helpers/dom').loadScripts(['serie-secours.js'], {}).MHSecours;
const chapitres = (...n) => n.map((chapter) => ({ id: 'c' + chapter, chapter: String(chapter) }));

test('le même numéro d’abord, sinon le premier d’après, jamais un chapitre d’avant', () => {
    const l = chapitres(12, 11, 10, 9);
    assert.strictEqual(correspondance(l, '10').exact.id, 'c10');
    assert.strictEqual(correspondance(l, '10.5').exact, null);
    assert.strictEqual(correspondance(l, '10.5').chapitre.id, 'c11');
    assert.strictEqual(correspondance(l, '40').chapitre, null);
    assert.strictEqual(correspondance(l, null).chapitre.id, 'c9', 'jamais ouverte : on commence au début');
});

test('le compte ignore les doublons d’équipes ; une source vide n’est pas proposée', () => {
    const r = correspondance([...chapitres(1, 2, 2, 3), { id: 'x', chapter: null }], '2');
    assert.deepStrictEqual([r.total, r.dernier], [3, 3]);
    assert.strictEqual(correspondance([], '1'), null);
});

test('la source qui a le bon chapitre passe devant celle qui va plus loin sans lui', () => {
    const s = (nom, l) => ({ nom, c: correspondance(l, '5') });
    assert.deepStrictEqual(Array.from(ranger([s('loin', chapitres(1, 90)), s('juste', chapitres(4, 5)), s('mieux', chapitres(5, 60))]), (x) => x.nom), ['mieux', 'juste', 'loin']);
});
