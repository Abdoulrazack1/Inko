// PAGE-05 et PAGE-01 — ce qu'on choisit tient, et ne casse rien plus tard.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

function avecPrefs(script, prefs = {}) {
    const win = loadScripts([script]);
    win.Storage = { getPref: (k) => prefs[k], setPref: (k, v) => { prefs[k] = v; } };
    return win;
}
const S = ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase() }));
const ids = (l) => l.map((s) => s.id).join('');

test('une source écartée le reste ; une nouvelle source est interrogée d’office', () => {
    const R = avecPrefs('recherche-sources.js').MHRechercheSources;
    assert.equal(ids(R.retenues(S)), 'abc');
    assert.equal(R.basculer(S, 'b', false), true);
    assert.equal(ids(R.retenues(S)), 'ac');
    assert.equal(ids(R.retenues([...S, { id: 'd' }])), 'acd');
    assert.equal(R.basculer(S, 'b', true), true);
    assert.equal(ids(R.retenues(S)), 'abc');
});

test('on ne peut pas tout écarter, et une préférence illisible ne vide pas la recherche', () => {
    const R = avecPrefs('recherche-sources.js').MHRechercheSources;
    R.basculer(S, 'a', false); R.basculer(S, 'b', false);
    assert.equal(R.basculer(S, 'c', false), false);
    assert.equal(ids(R.retenues(S)), 'c');
    assert.equal(ids(R.retenues([S[0]])), 'a', 'les autres ont été désinstallées');
    assert.equal(ids(avecPrefs('recherche-sources.js', { rechercheSansSources: '{{' }).MHRechercheSources.retenues(S)), 'abc');
});

test('accueil : toujours les sept blocs, une fois chacun (SOC-09 : « Clubs de lecture »)', () => {
    const { valider } = avecPrefs('accueil-blocs.js').MHAccueilBlocs;
    const defaut = [...valider(null).ordre];
    assert.equal(defaut.length, 7);
    const v = valider(JSON.stringify({ ordre: ['shelfDecouvrir', 'shelfDecouvrir', 'inconnu'], caches: ['shelfNew', 'inconnu'] }));
    assert.equal(v.ordre[0], 'shelfDecouvrir');
    assert.deepEqual([...v.ordre].sort(), [...defaut].sort());
    assert.deepEqual([...v.caches], ['shelfNew']);
    for (const faux of ['{{', 3, { ordre: 'x', caches: 4 }]) assert.deepEqual([...valider(faux).ordre], defaut);
});
