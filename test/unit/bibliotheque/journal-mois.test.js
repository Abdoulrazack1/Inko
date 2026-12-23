// UXD-116 : le journal en un mois. Les cases, les totaux, les plus lues.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

const w = loadScripts(['storage.js', 'global.js', 'journal-mois.js']);
const M = w.MHJournalMois;
const s = (mangaId, chapitres, titre = mangaId) => ({ mangaId, chapitres, titre, cover: null, source: 'x' });
const ACT = [
    { jour: '2026-11-30', series: [s('a', 3), s('b', 1)] },
    { jour: '2026-11-02', series: [s('b', 9, null)] },
    { jour: '2026-10-31', series: [s('c', 50)] },
];

test('novembre 2026 commence un dimanche : six cases vides, puis trente jours', () => {
    const m = M.mois(ACT, [], new Date(2026, 10, 15));
    assert.equal(m.cases.filter((c) => c === null).length, 6);
    assert.equal(m.cases.length, 36);
    assert.equal(m.cases[6].cle, '2026-11-01');
    assert.equal(m.cases.at(-1).lu.length, 2);
});

test('février bissextile, et un mois qui commence un lundi', () => {
    assert.equal(M.mois([], [], new Date(2028, 1, 1)).cases.filter(Boolean).length, 29);
    assert.equal(M.mois([], [], new Date(2026, 5, 1)).cases[0].cle, '2026-06-01');
});

test('les totaux ne comptent que ce mois ; un titre connu un jour sert pour les autres', () => {
    const m = M.mois(ACT, [{ createdAt: '2026-11-30T12:00:00' }, { createdAt: '2026-10-30T12:00:00' }], new Date(2026, 10, 1));
    assert.deepEqual([m.jours, m.chapitres, m.notes], [2, 13, 1]);
    assert.deepEqual([...m.series].map((x) => [x.mangaId, x.chapitres, x.jours, x.titre]), [['b', 10, 2, 'b'], ['a', 3, 1, 'a']]);
});

test('chaque jour se nomme en entier', () => {
    const c = M.mois(ACT, [{ createdAt: '2026-11-30T12:00:00' }], new Date(2026, 10, 1)).cases.at(-1);
    assert.match(M.nomDuJour(c), /30 novembre : a, 1 autre série, 1 note$/);
});
