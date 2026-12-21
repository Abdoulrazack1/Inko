// STA-09 : plusieurs objectifs — période en cours, entrées abîmées, comptage par type.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'stats-objectifs.js'), 'utf8');
function charger(goal) {
    const window = { MH: { isNovelSource: (s) => s === 'roman-src' }, UserData: { getGoal: () => goal || {} } };
    vm.runInNewContext(SRC, { window });
    return window.MHStatsObjectifs;
}
const O = charger();

test('bornes : la semaine va du lundi au dimanche, le mois et l’année entiers', () => {
    const jeudi = new Date(2026, 11, 17);
    assert.deepStrictEqual({ ...O.bornes('semaine', jeudi) }, { du: '2026-12-14', au: '2026-12-20' });
    assert.deepStrictEqual({ ...O.bornes('semaine', new Date(2026, 11, 20)) }, { du: '2026-12-14', au: '2026-12-20' });
    assert.deepStrictEqual({ ...O.bornes('semaine', new Date(2026, 11, 14)) }, { du: '2026-12-14', au: '2026-12-20' });
    assert.deepStrictEqual({ ...O.bornes('mois', new Date(2028, 1, 10)) }, { du: '2028-02-01', au: '2028-02-29' });
    assert.deepStrictEqual({ ...O.bornes('annee', jeudi) }, { du: '2026-01-01', au: '2026-12-31' });
});

test('propre : écarte ce qui ne se lit pas, et les heures comptent tout', () => {
    assert.strictEqual(O.propre({ mesure: 'pages', periode: 'mois', cible: 3 }), null);
    assert.strictEqual(O.propre({ mesure: 'chapitres', periode: 'mois', cible: 0 }), null);
    assert.strictEqual(O.propre({ mesure: 'chapitres', periode: 'jour', cible: 3 }), null);
    assert.strictEqual(O.propre({ mesure: 'heures', periode: 'mois', cible: '10', format: 'roman', id: 'x' }).format, 'tous');
    assert.strictEqual(O.propre({ mesure: 'chapitres', periode: 'mois', cible: 5, format: 'bd' }).format, 'tous');
    assert.strictEqual(O.propre({ mesure: 'terminees', periode: 'annee', cible: 12, format: 'roman' }).cible, 12);
});

test('lire : une liste synchronisée abîmée ne casse rien', () => {
    const L = charger({ liste: [null, { mesure: 'chapitres', periode: 'semaine', cible: 20 }, 'x'] }).lire();
    assert.strictEqual(L.length, 1);
    assert.strictEqual(charger({ liste: 'non' }).lire().length, 0);
});

test('valeur : par type de lecture, d’après la source', () => {
    const rep = { chapitres: 9, terminees: 2, secondes: 5400,
        parSource: { 'roman-src': { chapitres: 4, terminees: 1 }, mangadex: { chapitres: 5, terminees: 1 } } };
    const o = (mesure, format) => O.propre({ mesure, periode: 'mois', cible: 10, format });
    assert.strictEqual(O.valeur(o('chapitres', 'tous'), rep), 9);
    assert.strictEqual(O.valeur(o('chapitres', 'roman'), rep), 4);
    assert.strictEqual(O.valeur(o('chapitres', 'manga'), rep), 5);
    assert.strictEqual(O.valeur(o('terminees', 'roman'), rep), 1);
    assert.strictEqual(O.valeur(o('heures', 'tous'), rep), 1.5);
    assert.strictEqual(O.valeur(o('heures', 'tous'), { ...rep, secondes: null }), null);
});

test('phrase : dit la mesure, le type et la période', () => {
    const o = O.propre({ mesure: 'chapitres', periode: 'mois', cible: 20, format: 'roman' });
    assert.strictEqual(O.phrase(o, 4), '4 / 20 chapitres en romans ce mois-ci');
    assert.strictEqual(O.phrase(O.propre({ mesure: 'heures', periode: 'semaine', cible: 5 }), 1.5), '1,5 / 5 heures cette semaine');
    assert.strictEqual(O.phrase(O.propre({ mesure: 'heures', periode: 'semaine', cible: 5 }), null), 'Pas encore mesuré · objectif 5 heures cette semaine');
});
