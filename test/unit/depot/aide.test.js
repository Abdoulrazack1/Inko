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

test('chaque sujet est rangé dans un thème que la page connaît', () => {
    const js = fs.readFileSync(path.join(RACINE, 'web/assets/js/aide.js'), 'utf8');
    const themes = [...(/const THEMES = \[([\s\S]+?)\n {4}\];/.exec(js) || [])[1].matchAll(/nom: '([^']+)'/g)].map((m) => m[1]);
    const sujets = lire(fs.readFileSync(path.join(RACINE, 'docs/guides/aide.md'), 'utf8'));
    assert.deepEqual(sujets.filter((s) => !themes.includes(s.theme)).map((s) => s.titre), [], 'ajoute « <!-- thème : … --> » sous le titre');
    assert.deepEqual(themes.filter((t) => !sujets.some((s) => s.theme === t)), []);
    const debut = [...(/const DEBUT = \[([\s\S]+?)\n {4}\];/.exec(js) || [])[1].matchAll(/id: '([^']+)'/g)].map((m) => m[1]);
    assert.equal(debut.length, 4);
    assert.deepEqual(debut.filter((id) => !sujets.some((s) => s.id === id)), []);
});

test('sujets, listes numérotées, code entre barrières et liens', () => {
    const [s, t] = lire('# Aide\n\nintro\n\n## J\'ai perdu « ça »\n<!-- thème : Lire -->\n\n1. Un\n   suite\n2. [Deux](http://x)\n\n```sh\na  b\n\nc\n```\n\n## Autre\n\n### Sous\n- x\n');
    assert.equal(s.id, 'j-ai-perdu-ca');
    // L'espace des guillemets et de la ponctuation double ne coupe pas la ligne.
    assert.equal(s.titre, 'J\'ai perdu «\u00a0ça\u00a0»');
    assert.deepEqual([s.theme, t.theme], ['Lire', '']);
    assert.deepEqual(s.blocs, [['ol', 'Un suite'], ['ol', 'Deux'], ['code', 'a  b\n\nc']]);
    assert.deepEqual(t.blocs, [['h', 'Sous'], ['li', 'x']]);
    assert.equal(ancre('Windows bloque l\'installeur'), 'windows-bloque-l-installeur');
});

test('le texte est échappé avant d’être enrichi, et la recherche ignore les accents', () => {
    const win = loadScripts(['aide.js']);
    win.MH.esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const { corps, filtrer, extrait } = win.MHAide;
    assert.equal(corps([['ol', '**a** <img src=x>'], ['ol', 'b'], ['li', '`c<d`']]),
        '<ol><li><strong>a</strong> &lt;img src=x&gt;</li><li>b</li></ol><ul><li><code>c&lt;d</code></li></ul>');
    const sujets = [{ id: 'a', titre: 'Sauvegarder', blocs: [['p', 'Une copie chiffrée']] }, { id: 'b', titre: 'Téléphone', blocs: [] }];
    assert.deepEqual(filtrer(sujets, 'CHIFFREE sauvegarder'), ['a']);
    assert.deepEqual(filtrer(sujets, 'telephone'), ['b']);
    assert.deepEqual(filtrer(sujets, ''), ['a', 'b']);
    assert.deepEqual(filtrer(sujets, 'rien'), []);
    // Le titre qui répond passe devant ; un mot court commence un mot.
    const deux = [{ id: 'x', titre: 'Autre', blocs: [['p', 'Le téléphone et son EPC.']] }, { id: 'y', titre: 'Mon téléphone', blocs: [['p', 'Sur le PC.']] }];
    assert.deepEqual(filtrer(deux, 'telephone'), ['y', 'x']);
    assert.deepEqual(filtrer(deux, 'pc'), ['y']);
    assert.equal(extrait({ blocs: [['p', 'Avant.'], ['p', 'Le **Téléphone** <b> est là.']] }, 'telephone'), 'Le <mark>Téléphone</mark> &lt;b&gt; est là.');
});
