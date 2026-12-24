// BIB-16 — le tome de chaque chapitre, tel que la source le donne.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { tomesDe, parTome } = require('../../helpers/dom').loadScripts(['serie-chapitres.js'], {}).MHChapitres;
const liste = (l) => l.map(([chapter, volume]) => ({ id: 'c' + chapter, chapter, volume }));

test('un trou entre deux chapitres du même tome est comblé, pas les autres', () => {
    const t = tomesDe(liste([[7, null], [6, '2'], [5, null], [4, '2'], [3, null], [2, 1], [1, '1']]));
    assert.deepStrictEqual([...t.values()], ['1', '1', null, '2', '2', '2', null]);
});

test('source muette, un seul tome, ou trop peu de chapitres rangés : pas de regroupement', () => {
    assert.strictEqual(tomesDe(liste([[2, null], [1, '']])).size, 0);
    assert.strictEqual(tomesDe(liste([[2, '1'], [1, '1']])).size, 0);
    assert.strictEqual(tomesDe(liste([[6, null], [5, null], [4, null], [3, null], [2, '2'], [1, '1']])).size, 0);
});

test('les groupes suivent l’ordre de la liste, sans perdre un chapitre', () => {
    const l = liste([[4, null], [3, '2'], [2, '1'], [1, '1']]);
    assert.deepStrictEqual([...parTome(l, tomesDe(l))].map((g) => [g.tome, g.chapitres.map((c) => c.chapter)]).map(String), ['Array', ',4', '2,3', '1,2,1'].slice(1));
});

test('l’image d’un tome : sa langue, puis une autre pour les tomes qui manquent, en petit', () => {
    const w = require('../../helpers/dom').loadScripts(['serie-couvertures.js']);
    w.MH.proxify = (u) => u;
    const { parTome: images } = w.MHCouvertures;
    const c = (tome, langue) => ({ tome, langue, vignette: `${langue}${tome}.jpg.512.jpg` });
    const m = images([c('1', 'ja'), c('02', 'ja'), c('1', 'fr'), c(null, 'fr'), c('hors-série', 'fr')], 'fr');
    assert.deepStrictEqual([...m].map(String), ['1,fr1.jpg.256.jpg', '2,ja02.jpg.256.jpg']);
});
