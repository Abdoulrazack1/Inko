// HUB-02 : aide.json suit docs/guides/aide.md, son texte ne peut rien injecter,
// et la recherche ignore accents et casse.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('../../helpers/dom');
const { lire, ancre } = require('../../../scripts/build/gen-aide');
const RACINE = path.join(__dirname, '..', '..', '..');

test('aide.json est à jour', () => {
    const md = fs.readFileSync(path.join(RACINE, 'docs/guides/aide.md'), 'utf8');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(RACINE, 'web/assets/aide.json'), 'utf8')), lire(md));
});

test('sujets, listes numérotées, code entre barrières et liens', () => {
    const [s, t] = lire('# Aide\n\nintro\n\n## J\'ai perdu « ça »\n\n1. Un\n   suite\n2. [Deux](http://x)\n\n```sh\na  b\n\nc\n```\n\n## Autre\n\n### Sous\n- x\n');
    assert.equal(s.id, 'j-ai-perdu-ca');
    assert.equal(s.titre, 'J\'ai perdu « ça »');
    assert.deepEqual(s.blocs, [['ol', 'Un suite'], ['ol', 'Deux'], ['code', 'a  b\n\nc']]);
    assert.deepEqual(t.blocs, [['h', 'Sous'], ['li', 'x']]);
    assert.equal(ancre('Windows bloque l\'installeur'), 'windows-bloque-l-installeur');
});

test('le texte est échappé avant d’être enrichi, et la recherche ignore les accents', () => {
    const win = loadScripts(['aide.js']);
    win.MH.esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const { corps, filtrer } = win.MHAide;
    assert.equal(corps([['ol', '**a** <img src=x>'], ['ol', 'b'], ['li', '`c<d`']]),
        '<ol><li><strong>a</strong> &lt;img src=x&gt;</li><li>b</li></ol><ul><li><code>c&lt;d</code></li></ul>');
    const sujets = [{ id: 'a', titre: 'Sauvegarder', blocs: [['p', 'Une copie chiffrée']] }, { id: 'b', titre: 'Téléphone', blocs: [] }];
    assert.deepEqual(filtrer(sujets, 'CHIFFREE sauvegarder'), ['a']);
    assert.deepEqual(filtrer(sujets, 'telephone'), ['b']);
    assert.deepEqual(filtrer(sujets, ''), ['a', 'b']);
    assert.deepEqual(filtrer(sujets, 'rien'), []);
});
