// LEC-20 — la page vient du côté où l'on lit.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { extraire } = require('../../helpers/extraire');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'chapitre.js'), 'utf8');
const origineGlisse = new Function(extraire(SRC, '    function origineGlisse(sens, direction) {') + 'return origineGlisse;')();

test('en LTR la page suivante vient de la droite, en RTL de la gauche', () => {
    assert.strictEqual(origineGlisse(1, 'ltr'), 30);
    assert.strictEqual(origineGlisse(1, 'rtl'), -30);
    assert.strictEqual(origineGlisse(-1, 'ltr'), -30);
    assert.strictEqual(origineGlisse(-1, 'rtl'), 30);
    assert.strictEqual(origineGlisse(0, 'rtl'), 0);
});
