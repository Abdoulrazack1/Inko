// PAGE-09 — le filtre de date du journal : 7 ou 30 derniers jours, ou un mois.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { extraire } = require('../../helpers/extraire');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'notes.js'), 'utf8');
const { dansPeriode, moisDe } = new Function(
    extraire(SRC, '    function moisDe(d) {') + extraire(SRC, '    function dansPeriode(d, periode, maintenant = Date.now()) {')
    + 'return { dansPeriode, moisDe };')();

const MAINTENANT = new Date(2026, 11, 17, 12).getTime();
const ilYa = (j) => new Date(MAINTENANT - j * 864e5).toISOString();

test('sans période, tout passe ; une date illisible ne passe aucun filtre', () => {
    assert.strictEqual(dansPeriode('n’importe', ''), true);
    assert.strictEqual(dansPeriode('pas une date', 'j7', MAINTENANT), false);
    assert.strictEqual(moisDe('pas une date'), '');
});

test('7 et 30 derniers jours', () => {
    assert.strictEqual(dansPeriode(ilYa(3), 'j7', MAINTENANT), true);
    assert.strictEqual(dansPeriode(ilYa(8), 'j7', MAINTENANT), false);
    assert.strictEqual(dansPeriode(ilYa(29), 'j30', MAINTENANT), true);
    assert.strictEqual(dansPeriode(ilYa(31), 'j30', MAINTENANT), false);
});

test('un mois, en heure locale', () => {
    assert.strictEqual(moisDe(new Date(2026, 0, 31, 23, 30)), '2026-01');
    assert.strictEqual(dansPeriode(new Date(2026, 10, 2).toISOString(), '2026-11', MAINTENANT), true);
    assert.strictEqual(dansPeriode(new Date(2026, 9, 31).toISOString(), '2026-11', MAINTENANT), false);
});

test('la page offre le filtre de date et la sélection multiple', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'notes.html'), 'utf8');
    for (const id of ['jrFiltreDate', 'jrSelect', 'jrSelBar', 'jrSelExport', 'jrSelSuppr', 'jrSelTout', 'jrSelFin']) {
        assert.ok(html.includes(`id="${id}"`), id);
    }
    assert.match(SRC, /exporterMarkdown\(choisies\(\)\)/);
});
