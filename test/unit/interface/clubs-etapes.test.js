// SOC-09 : découper une série en étapes, et dire où l'on en est.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../../web/assets/js/clubs-etapes');

const chapitres = (n, tome = () => null) => Array.from({ length: n }, (_, i) => ({ chapter: String(i + 1), volume: tome(i + 1) }));
const bouts = (l) => l.map((e) => [e.du, e.au]);

test('par nombre de chapitres : des dates régulières, et pas d’étape d’un seul chapitre à la fin', () => {
    const l = E.decouper(chapitres(25), { du: 1, au: 25, par: 12, jours: 7, debut: '2026-12-23' });
    assert.deepEqual(l, [{ nom: null, du: 1, au: 12, pour: '2026-12-30' }, { nom: null, du: 13, au: 25, pour: '2027-01-06' }]);
    assert.deepEqual(bouts(E.decouper(chapitres(30), { du: 1, au: 30, par: 12, jours: 0 })), [[1, 12], [13, 24], [25, 30]]);
    assert.equal(E.decouper(chapitres(3), { du: 1, au: 3, par: 1, jours: 0 }).length, 3);
    assert.deepEqual(E.decouper(chapitres(10), { du: 40, au: 50, par: 5, jours: 7 }), []);
    assert.deepEqual(E.decouper(chapitres(10), { du: NaN, au: 5, par: 5, jours: 7 }).length, 0);
});

test('un bonus 12.5 se lit avec le 12, un doublon de traduction ne compte pas', () => {
    const l = [...chapitres(24), { chapter: '12.5' }, { chapter: '12' }, { chapter: 'Extra' }];
    assert.deepEqual(bouts(E.decouper(l, { du: 1, au: 24, par: 12, jours: 0 })), [[1, 12.5], [13, 24]]);
});

test('par tome : son nom, et la même longueur pour la fin sans tome', () => {
    const l = chapitres(26, (n) => (n <= 8 ? '1' : n <= 16 ? 2 : null));
    assert.equal(E.aDesTomes(l), true);
    assert.equal(E.aDesTomes(chapitres(5)), false);
    const e = E.decouper(l, { du: 1, au: 26, par: 'tome', jours: 7, debut: '2026-12-23' });
    assert.deepEqual(e.map((x) => [x.nom, x.du, x.au]), [['Tome 1', 1, 8], ['Tome 2', 9, 16], [null, 17, 26]]);
    // On peut commencer au milieu d'un tome.
    assert.deepEqual(bouts(E.decouper(l, { du: 5, au: 16, par: 'tome', jours: 0 })), [[5, 8], [9, 16]]);
});

test('où l’on en est', () => {
    const l = E.decouper(chapitres(30), { du: 1, au: 30, par: 10, jours: 0 });
    assert.deepEqual([0, 9, 10, 29, 30, undefined].map((n) => E.enCours(l, n)), [0, 0, 1, 2, -1, 0]);
    assert.equal(E.chapitres(l[1]), 'Chapitres 11 à 20');
    assert.equal(E.chapitres({ du: 4, au: 4 }), 'Chapitre 4');
});

test('l’échéance se dit comme on parle', () => {
    const dire = (d, role) => role + ' ' + d.getDate();
    const dites = ['', '2026-12-20', '2026-12-23', '2026-12-24', '2026-12-27', '2027-01-10'].map((j) => E.echeance(j, dire, '2026-12-23'));
    assert.deepEqual(dites, ['', 'C’était pour le jourMois 20', 'À finir aujourd’hui', 'À finir demain', 'À finir pour jourSeul 27', 'À finir pour le jourMois 10']);
    // Le passage à l'heure d'été ne fait pas perdre un jour.
    assert.equal(E.apres('2026-03-28', 7), '2026-04-04');
    assert.equal(E.ecart('2026-03-28', '2026-04-04'), 7);
});
