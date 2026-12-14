// BIB-10 — un tri et un affichage par catégorie, et leur ordre.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

function monter(depart = {}) {
    const win = loadScripts(['bibliotheque-categories.js']);
    const prefs = { ...depart }, envoyes = [];
    win.Storage = { getPref: (k) => prefs[k], setPref: (k, v) => { prefs[k] = v; } };
    win.API = { isLoggedIn: () => true, me: { saveSettings: async (d) => { envoyes.push(d); } } };
    return { win, C: win.MHCategories, prefs, envoyes };
}
const TITRE = { tri: 'title', vue: 'list' }, RECENT = { tri: 'recent', vue: 'grid' };
const egal = (a, b) => assert.deepStrictEqual(a && { ...a }, b);

test('rien n’est retenu tant qu’on ne l’a pas demandé', () => {
    const { C, envoyes } = monter();
    C.retenir('Semaine', TITRE);
    assert.equal(C.pour('Semaine'), null);
    assert.equal(envoyes.length, 0);
});

test('chaque catégorie garde le sien ; les autres suivent « Tout »', () => {
    const { C } = monter();
    C.activer(true, '__all', RECENT);
    C.retenir('Semaine', TITRE);
    egal(C.pour('Semaine'), TITRE);
    egal(C.pour('Fini'), RECENT);
    C.activer(false, '__all', RECENT);
    assert.equal(C.pour('Semaine'), null);
    C.activer(true, '__all', TITRE);
    egal(C.pour('Semaine'), TITRE);
    egal(C.pour('__all'), RECENT);
});

test('renommée, elle garde ses réglages ; supprimée, elle les oublie, sur le serveur aussi', () => {
    const { C, envoyes } = monter();
    C.activer(true, 'A', TITRE);
    C.retenir('__all', RECENT);
    C.renommer('A', 'B');
    egal(C.pour('B'), TITRE);
    C.renommer('B', null);
    egal(C.pour('B'), RECENT);
    const dernier = envoyes.at(-1).libCatReglages;
    assert.equal(typeof dernier, 'string', 'un objet serait fusionné, et la catégorie reviendrait');
    assert.deepEqual(Object.keys(JSON.parse(dernier).par), ['__all']);
});

test('les réglages du compte l’emportent ; illisibles, ils ne cassent rien', () => {
    const { C } = monter({ libCatReglages: JSON.stringify({ actif: true, par: { A: RECENT } }) });
    egal(C.pour('A'), RECENT);
    C.recevoir(JSON.stringify({ actif: true, par: { A: TITRE, __proto__x: 3 } }));
    egal(C.pour('A'), TITRE);
    C.recevoir('{{{');
    assert.equal(C.actif(), false);
});
