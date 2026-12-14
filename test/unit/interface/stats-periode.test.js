// STA-02 : les bornes et les écarts de la comparaison de périodes.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');
const P = loadScripts(['stats-periode.js']).MHStatsPeriode;
const dit = (l) => l.map((p) => p.du + '>' + p.au).join(' ');

test('une période en cours se compare au même nombre de jours', () => {
    assert.equal(dit(P.periodes('mois', new Date(2026, 11, 14))), '2026-12-01>2026-12-14 2026-11-01>2026-11-14');
    assert.equal(dit(P.periodes('mois', new Date(2026, 2, 31))), '2026-03-01>2026-03-31 2026-02-01>2026-02-28');
    assert.equal(dit(P.periodes('mois', new Date(2026, 0, 5))), '2026-01-01>2026-01-05 2025-12-01>2025-12-05');
    assert.equal(dit(P.periodes('annee', new Date(2028, 1, 29))), '2028-01-01>2028-02-29 2027-01-01>2027-02-28');
});

test('la période précédente a la même longueur, changement d’heure compris', () => {
    assert.equal(dit([P.precedente({ du: '2026-03-25', au: '2026-04-03' })]), '2026-03-15>2026-03-24');
    assert.equal(dit([P.precedente({ du: '2026-01-01', au: '2026-01-01' })]), '2025-12-31>2025-12-31');
});

test('un écart depuis zéro ou sans mesure n’est pas un pourcentage', () => {
    assert.equal(P.ecart(15, 10), '+50 %');
    assert.equal(P.ecart(5, 10), '−50 %');
    assert.equal(P.ecart(3, 0), 'nouveau');
    assert.equal(P.ecart(0, 0), '=');
    assert.equal(P.ecart(null, 4), '—');
    assert.equal(P.duree(3660), '1 h 01');
    assert.equal(P.duree(null), 'non mesuré');
});
