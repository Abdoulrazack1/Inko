// STA-06 — le calcul pur de la vitesse de lecture.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const V = require('../lib/vitesse-lecture');

const a = (j, h, m = 0, s = 0) => new Date(2026, 11, j, h, m, s);

test('rapport des secondes aux chapitres, sur les jours qui ont les deux', () => {
    const temps = [{ jour: '2026-12-01', secondes: 600 }, { jour: '2026-12-02', secondes: 900 }, { jour: '2026-12-03', secondes: 300 }, { jour: '2026-12-04', secondes: 7200 }];
    const lus = [];
    for (let i = 0; i < 4; i++) lus.push(a(1, 10, i));
    for (let i = 0; i < 4; i++) lus.push(a(2, 10, i));
    for (let i = 0; i < 4; i++) lus.push(a(3, 10, i));
    lus.push(a(5, 10));   // un jour sans temps mesuré : ignoré
    assert.deepStrictEqual(V.vitesse(temps, lus), { secondesParChapitre: 150, jours: 3, chapitres: 12, secondes: 1800 });
});

test('un marquage en lot (plus de 3 à la même seconde) ne compte pas', () => {
    const temps = [1, 2, 3].map((j) => ({ jour: `2026-12-0${j}`, secondes: 1000 }));
    const lus = [];
    for (const j of [1, 2, 3]) for (let i = 0; i < 4; i++) lus.push(a(j, 9, i));
    for (let i = 0; i < 50; i++) lus.push(a(2, 20, 0, 0));
    assert.strictEqual(V.vitesse(temps, lus).chapitres, 12);
    // 3 à la même seconde, c'est encore une lecture plausible (chapitres courts, retour hors ligne).
    assert.strictEqual(V.vitesse(temps, [...lus, a(3, 21), a(3, 21), a(3, 21)]).chapitres, 15);
});

test('pas de chiffre sous 3 jours ou 10 chapitres', () => {
    const lus = Array.from({ length: 20 }, (_, i) => a(1, 8, i));
    assert.strictEqual(V.vitesse([{ jour: '2026-12-01', secondes: 3000 }], lus).secondesParChapitre, null);
    const peu = [a(1, 8), a(2, 8), a(3, 8)];
    assert.strictEqual(V.vitesse([1, 2, 3].map((j) => ({ jour: `2026-12-0${j}`, secondes: 100 })), peu).secondesParChapitre, null);
});

test('rattrapage : la plus longue d’abord, total, et sans vitesse pas de durée', () => {
    const favs = [{ mangaId: 'a', nonLus: 3 }, { mangaId: 'b', nonLus: 0 }, { mangaId: 'c', nonLus: '12' }];
    const r = V.rattrapage(favs, 240);
    assert.deepStrictEqual(r.series.map((s) => [s.mangaId, s.secondes]), [['c', 2880], ['a', 720]]);
    assert.deepStrictEqual([r.chapitres, r.secondes, r.nombre], [15, 3600, 2]);
    assert.strictEqual(V.rattrapage(favs, null).secondes, null);
    assert.strictEqual(V.rattrapage(favs, 10, 1).series.length, 1);
});
