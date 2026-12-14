// HUB-03 : versions.json suit CHANGELOG.md, et son texte ne peut rien injecter.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('../../helpers/dom');
const { lire } = require('../../../scripts/build/gen-versions');
const RACINE = path.join(__dirname, '..', '..', '..');

test('versions.json est à jour', () => {
    const md = fs.readFileSync(path.join(RACINE, 'CHANGELOG.md'), 'utf8');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(RACINE, 'web/assets/versions.json'), 'utf8')), lire(md));
});

test('titres, listes coupées sur deux lignes, code et liens', () => {
    const [v, w] = lire('# J\n\n## 3.0.0 — Neuf\n\nUn\ntexte.\n- a [b](http://x)\n  suite\n- c\n\n    code\n      encore\n\n## 2.0\n\n### S\nx\n\n## Avant\n\nhors');
    assert.equal(v.titre, 'Neuf');
    assert.deepEqual(v.blocs, [['p', 'Un texte.'], ['li', 'a b suite'], ['li', 'c'], ['code', 'code\n  encore']]);
    assert.deepEqual(w.blocs, [['h', 'S'], ['p', 'x']]);
});

test('le texte est échappé avant d’être enrichi', () => {
    const win = loadScripts(['versions.js']);
    win.MH.esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const { corps } = win.MHVersions;
    assert.equal(corps([['li', '**a** <img src=x>'], ['p', '`b<c`']]), '<ul><li><strong>a</strong> &lt;img src=x&gt;</li></ul><p><code>b&lt;c</code></p>');
});
