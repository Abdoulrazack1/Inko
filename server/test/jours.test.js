// Un chapitre lu à 0 h 30 à Paris compte pour ce jour-là, pas pour la veille.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
delete process.env.STATS_TZ;
const { jour, serieEnCours, plusLongueSerie, derniersMois } = require('../lib/jours');
const P = 'Europe/Paris';

test('le jour est celui du lecteur, été comme hiver', () => {
    assert.equal(jour(new Date('2026-12-12T23:30:00Z')), '2026-12-13');
    assert.equal(jour(new Date('2026-07-01T22:30:00Z')), '2026-07-02');
    assert.equal(jour(new Date('2026-12-12T23:30:00Z'), 'America/New_York'), '2026-12-12');
});

test('série en cours : passe les mois, vit encore si on n’a pas lu aujourd’hui', () => {
    const jours = ['2026-02-27', '2026-02-28', '2026-03-01'];
    assert.equal(serieEnCours(jours, '2026-03-01'), 3);
    assert.equal(serieEnCours(jours, '2026-03-02'), 3, 'la journée n’est pas finie');
    assert.equal(serieEnCours(jours, '2026-03-03'), 0);
    assert.equal(serieEnCours([], '2026-03-03'), 0);
});

test('plus longue série, dans le désordre et avec un trou', () => {
    assert.equal(plusLongueSerie(['2026-03-30', '2026-03-29', '2026-03-28', '2026-03-25', '2026-03-24']), 3);
    assert.equal(plusLongueSerie([]), 0);
});

test('les derniers mois se terminent par le mois du lecteur', () => {
    // 1er janvier à Paris, encore le 31 décembre pour un serveur en UTC.
    assert.deepEqual(derniersMois(3, new Date('2026-12-31T23:30:00Z'), P), ['2026-11', '2026-12', '2027-01']);
    assert.equal(derniersMois(36, new Date('2026-12-13T12:00:00Z'), P)[0], '2024-01');
});
