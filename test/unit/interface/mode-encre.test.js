// ============================================================
// test/unit/interface/mode-encre.test.js — le mode liseuse (LEC-19)
// ------------------------------------------------------------
// Sur un écran à encre électronique, une animation laisse des traînées
// et un gris clair disparaît. Le mode liseuse coupe les mouvements,
// passe en noir sur blanc, et peut faire un éclair noir à chaque page
// pour effacer les restes de l'image précédente.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('../../helpers/dom');

const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8');

test('le mode liseuse pose data-encre et charge sa feuille une seule fois', () => {
    const w = loadScripts(['storage.js', 'theme.js']);
    const html = w.document.documentElement;
    assert.strictEqual(html.hasAttribute('data-encre'), false);
    w.Storage.setPref('encre', 'oui');
    assert.strictEqual(w.Theme.applyEncre('oui'), true);
    assert.strictEqual(html.hasAttribute('data-encre'), true);
    w.Theme.applyEncre('oui');
    const liens = w.document.querySelectorAll('#feuilleEncre');
    assert.strictEqual(liens.length, 1);
    assert.match(liens[0].getAttribute('href'), /encre\.css$/);
    assert.strictEqual(w.MH.encreActive(), true);
    w.Storage.setPref('encre', 'non');
    w.Theme.applyEncre('non');
    assert.strictEqual(html.hasAttribute('data-encre'), false);
    assert.strictEqual(w.MH.encreActive(), false);
});

test("l'éclair ne part qu'en mode liseuse, et se coupe", () => {
    const w = loadScripts(['storage.js', 'theme.js']);
    assert.strictEqual(w.MH.eclairEncre(), false);
    w.Storage.setPref('encre', 'oui');
    w.Theme.applyEncre();
    assert.strictEqual(w.MH.eclairEncre(), true);
    assert.ok(w.document.querySelector('.encre-eclair'));
    w.Storage.setPref('encre_flash', 'non');
    assert.strictEqual(w.MH.eclairEncre(), false);
});

test("le mode liseuse s'emporte avec l'apparence, et rien d'autre ne passe", () => {
    const w = loadScripts(['storage.js', 'theme.js']);
    assert.ok(w.Theme.champsApparence.includes('encre'));
    const r = w.Theme.importerApparence({ format: 'inko-apparence', version: 1, reglages: { encre: 'oui', encre_flash: 'peut-être' } });
    assert.ok([...r.appliques].includes('encre'));
    assert.ok([...r.refuses].includes('encre_flash'));
    assert.strictEqual(w.document.documentElement.hasAttribute('data-encre'), true);
});

test('les pages tournées appellent l’éclair, la feuille est préchargée', () => {
    assert.match(lire('web', 'assets', 'js', 'chapitre.js'), /eclairEncre\?\.\(\)/);
    assert.match(lire('web', 'assets', 'js', 'lecture.js'), /eclairEncre/);
    assert.match(lire('scripts', 'build', 'gen-precache.js'), /\/assets\/css\/encre\.css/);
    const css = lire('web', 'assets', 'css', 'encre.css');
    assert.match(css, /animation:\s*none/);
    assert.match(css, /\.encre-eclair/);
    const p = lire('web', 'parametres.html');
    assert.match(p, /id="segEncre"/);
    assert.match(p, /id="segEncreFlash"/);
});
