// ============================================================
// test/unit/lecteur/citations-surlignees.test.js — FEA-14 : les passages cités
// restent visibles quand on rouvre le chapitre.
// ------------------------------------------------------------
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'lecture.js'), 'utf8');
const morceau = (de, a) => {
    const i = SRC.indexOf(de), j = SRC.indexOf(a, i);
    assert.ok(i > 0 && j > i, `bloc repérable : ${de}`);
    return SRC.slice(i, j);
};
const CODE = morceau('    const ACCENTS_PLIES = {', '    let rechercheOuverte')
    + '    const CITATION_MIN = 12;\n'
    + morceau('    const ATTACHE_CITATION', '    async function surlignerCitations(')
    + 'return { citationsDe, plagesCitees };';

function charger(html) {
    const dom = new JSDOM(`<div id="novelContent">${html}</div>`);
    const { document, NodeFilter } = dom.window;
    const f = new Function('document', 'NodeFilter', CODE)(document, NodeFilter);
    return { ...f, zone: document.getElementById('novelContent') };
}

test('seules les notes de CE chapitre qui commencent par une citation comptent', () => {
    const { citationsDe } = charger('');
    const notes = [
        { chapterId: 'c1', body: '« Il marchait sous la pluie depuis des heures »\n\nBelle image.' },
        { chapterId: 'c1', body: 'Pas de citation ici, juste une pensée.' },
        { chapterId: 'c2', body: '« Une citation d’un autre chapitre, assez longue »' },
        { chapterId: 'c1', body: '« trop court »' },
        { chapterId: 'c1', body: '« Un passage coupé à six cents caractères et qui continue…»' },
    ];
    assert.deepStrictEqual(citationsDe(notes, 'c1'), [
        'Il marchait sous la pluie depuis des heures',
        'Un passage coupé à six cents caractères et qui continue',
    ]);
});

test('le passage est retrouvé malgré les espaces, la casse, les accents et les balises', () => {
    const { plagesCitees, zone } = charger(
        '<p>Premier paragraphe.</p><p>Le  héros   <em>marchait</em>\n sous la PLUIE depuis des heures, trempé.</p>');
    const r = plagesCitees(zone, ['le heros marchait sous la pluie depuis des heures']);
    assert.strictEqual(r.length, 1);
    assert.strictEqual(r[0].toString().replace(/\s+/g, ' '), 'Le héros marchait sous la PLUIE depuis des heures');
});

test('un passage à cheval sur deux paragraphes est suivi de l’un à l’autre', () => {
    const { plagesCitees, zone } = charger('<p>Avant. Il ouvrit la porte.</p><p>Dehors, la nuit tombait vite.</p><p>Après.</p>');
    const r = plagesCitees(zone, ['Il ouvrit la porte. Dehors, la nuit']);
    assert.deepStrictEqual(r.map(x => x.toString()), ['Il ouvrit la porte.', 'Dehors, la nuit']);
});

test('un texte changé à la source : rien de surligné, pas d’erreur', () => {
    const { plagesCitees, zone } = charger('<p>Un tout autre texte, réécrit depuis.</p>');
    assert.deepStrictEqual(plagesCitees(zone, ['Il marchait sous la pluie depuis des heures']), []);
});

test('branché au rendu du chapitre et aux changements du journal, sans toucher au DOM', () => {
    assert.match(SRC, /armerCitation\(\);   \/\/ audit AMEL-44\n?\r?\n?\s*surlignerCitations\(\);/);
    assert.match(SRC, /CSS\.highlights\.set\('inko-cite', new window\.Highlight\(\.\.\.plages\)\)/);
    assert.strictEqual(SRC.split('dessinerCitations();   // FEA-14 : les nœuds ont changé').length - 1, 2,
        'redessiné après chaque passage de la recherche (F), qui découpe les nœuds de texte');
    const ui = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'notes-ui.js'), 'utf8');
    assert.strictEqual((ui.match(/dispatchEvent\(new CustomEvent\('notes:change'\)\)/g) || []).length, 2, 'ajout/modification et suppression');
    const css = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'css', 'lecture.css'), 'utf8');
    assert.match(css, /::highlight\(inko-cite\) \{[^}]*text-decoration: underline/);
});
