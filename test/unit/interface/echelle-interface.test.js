// A11-03 : taille de l'interface — le facteur choisi, plafonné par la largeur.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

test('le facteur suit le choix, sans descendre sous 360 px utiles', () => {
    const { Theme } = loadScripts(['storage.js', 'theme.js']);
    const e = Theme.echelleEffective;
    assert.strictEqual(e('150', 1280), 150);
    assert.strictEqual(e(150, 390), 108);
    assert.strictEqual(e(130, 320), 100, 'un écran déjà étroit ne s’agrandit pas');
    assert.strictEqual(e(90, 320), 90, 'réduire ne déborde jamais');
    assert.strictEqual(e('42', 1280), 100, 'une valeur hors liste revient à 100');
    assert.strictEqual(e(undefined, 1280), 100);
});

test('appliquer pose le zoom sur la racine, et 100 % l’enlève', () => {
    const w = loadScripts(['storage.js', 'theme.js'], { url: 'http://localhost:8088/catalogue.html' });
    Object.defineProperty(w, 'innerWidth', { value: 1280, configurable: true });
    assert.strictEqual(w.Theme.applyEchelle('130'), 130);
    assert.strictEqual(w.document.documentElement.style.zoom, '1.3');
    assert.strictEqual(w.Theme.applyEchelle('100'), 100);
    assert.strictEqual(w.document.documentElement.style.zoom, '');
    assert.ok(w.Theme.champsApparence.includes('echelle'), 'emportée avec l’apparence');
});

test('le lecteur garde sa taille', () => {
    const w = loadScripts(['storage.js', 'theme.js'], { url: 'http://localhost:8088/chapitre.html' });
    Object.defineProperty(w, 'innerWidth', { value: 1280, configurable: true });
    assert.strictEqual(w.Theme.applyEchelle('150'), 100);
    assert.strictEqual(w.document.documentElement.style.zoom, '');
});
