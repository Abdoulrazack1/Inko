// UXD-105 : ranger par jour les épisodes des sept jours qui viennent.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

const w = loadScripts([], { url: 'http://localhost:8088/tendances.html' });
w.MH.locale = () => 'fr-FR';
w.document.addEventListener = () => {};            // la page elle-même ne démarre pas : seul le calcul est essayé
w.eval(require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'tendances.js'), 'utf8'));
const { laSemaine } = w.MHTendances;

const MIDI = new w.Date(2026, 11, 29, 12);          // un mardi, à deux jours du Nouvel An
const o = (titre, jours, h = 18) => ({ titre, anime: { le: jours === null ? null : new w.Date(2026, 11, 29 + jours, h).toISOString() } });
const noms = (l) => [...l].map((x) => x.titre);

test('chaque épisode est à son jour, dans l’ordre des heures, même passé minuit de l’an', () => {
    const { jours, reste } = laSemaine([o('b', 0, 20), o('a', 0, 9), o('nouvel an', 3), o('dernier', 6, 23), o('trop tard', 7, 0), o('hier', -1), o('sans date', null)], MIDI);
    assert.strictEqual(jours.length, 7);
    assert.deepStrictEqual([...jours].map((j) => noms(j.oeuvres)), [['a', 'b'], [], [], ['nouvel an'], [], [], ['dernier']]);
    assert.strictEqual(jours[3].date.getDate(), 1);
    assert.strictEqual(jours[3].date.getFullYear(), 2027);
    assert.deepStrictEqual(noms(reste), ['trop tard', 'hier', 'sans date']);
});

test('sous quatre épisodes, pas de semaine : tout reste en grille', () => {
    const l = [o('a', 0), o('b', 1), o('c', 2), o('d', null)];
    const r = laSemaine(l, MIDI);
    assert.strictEqual(r.jours, null);
    assert.deepStrictEqual(noms(r.reste), ['a', 'b', 'c', 'd']);
});
