// CPT-15 : la feuille « Limites » d'un compte — lecture des champs.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
dom.window.eval(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'quotas-comptes.js'), 'utf8'));
const { lireFormulaire } = dom.window.MH.quotasComptes;

test('quota vide et toutes les sources : aucune limite', () => {
    assert.deepStrictEqual(JSON.parse(JSON.stringify(lireFormulaire({ importsMo: '', toutes: true, sources: [] }))), { corps: {} });
});
test('quota et sources choisies', () => {
    assert.deepStrictEqual(JSON.parse(JSON.stringify(lireFormulaire({ importsMo: '500', toutes: false, sources: ['a'] }))), { corps: { importsMo: 500, sources: ['a'] } });
});
test('erreurs dites en clair', () => {
    assert.match(lireFormulaire({ importsMo: '-3', toutes: true, sources: [] }).erreur, /nombre entier/);
    assert.match(lireFormulaire({ importsMo: '', toutes: false, sources: [] }).erreur, /au moins une source/);
});
test('chapitres par jour : vide, zéro, ou une faute', () => {
    const lu = (c) => JSON.parse(JSON.stringify(lireFormulaire({ importsMo: '', chapitresJour: c, toutes: true, sources: [] })));
    assert.deepStrictEqual([lu(''), lu('0'), lu('20')], [{ corps: {} }, { corps: { chapitresJour: 0 } }, { corps: { chapitresJour: 20 } }]);
    assert.match(lu('2,5').erreur, /nombre entier/);
});
