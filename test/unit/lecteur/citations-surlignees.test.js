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

const web = (...p) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', ...p), 'utf8');
const SRC = web('assets', 'js', 'surlignages.js');

function charger(html) {
    const dom = new JSDOM(`<div id="novelContent">${html}</div>`, { runScripts: 'outside-only' });
    dom.window.eval(SRC);
    const M = dom.window.MHSurlignages;
    return {
        ...M, zone: dom.window.document.getElementById('novelContent'),
        citationsDe: (notes, id) => Array.from(M.citationsDe(notes, id), (c) => c.texte),
        plagesCitees: (zone, l) => Array.from(M.plagesCitees(zone, l), (p) => Array.from(p)).flat(),
    };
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

test('une note se lit en extrait et annotation, et se réécrit à l’identique', () => {
    const { lire } = charger('');
    assert.deepEqual({ ...lire('« Le vent  se leva. »\n\nLe début du voyage.\n#chap1') }, { extrait: 'Le vent se leva.', annotation: 'Le début du voyage.\n#chap1' });
    assert.deepEqual({ ...lire('« Le vent se leva. »') }, { extrait: 'Le vent se leva.', annotation: '' });
    assert.equal(lire('Une pensée, sans citation'), null);
});

test('l’export suit l’ordre du livre, un titre par chapitre', () => {
    const { enMarkdown } = charger('');
    const notes = [
        { chapterNum: 2, page: 10, body: '« La nuit tombait sur le col »' },
        { chapterNum: 1, page: 60, body: '« Un feu au loin, minuscule »\n\nLe phare ?' },
        { chapterNum: 1, page: 5, body: '« Le vent se leva sur la plaine »' },
        { chapterNum: 1, page: 1, body: 'Une note sans citation : elle reste au journal.' },
    ];
    assert.equal(enMarkdown('La Traversée', notes, (n) => 'Chapitre ' + n.chapterNum),
        '# La Traversée\n\n## Chapitre 1\n\n> Le vent se leva sur la plaine\n\n> Un feu au loin, minuscule\n\nLe phare ?\n\n## Chapitre 2\n\n> La nuit tombait sur le col\n');
});

test('branché aux deux lecteurs de texte, au journal, et sans toucher au DOM du chapitre', () => {
    const lecture = require('../../helpers/source-lecteur').sourcePage('lecture.js');
    assert.equal(lecture.split('redessiner();   // FEA-14 : les nœuds ont changé').length - 1, 2,
        'redessiné après chaque passage de la recherche (F), qui découpe les nœuds de texte');
    for (const page of ['lecture.html', 'localreader.html']) assert.match(web(page), /assets\/js\/surlignages\.js/, page);
    assert.ok(!/insertBefore|surroundContents|createElement\('mark'\)/.test(SRC));
    const ui = web('assets', 'js', 'notes-ui.js');
    assert.strictEqual((ui.match(/dispatchEvent\(new CustomEvent\('notes:change'\)\)/g) || []).length, 2, 'ajout/modification et suppression');
    const css = web('assets', 'css', 'lecture.css');
    for (const c of ['jaune', 'vert', 'bleu', 'rose']) {
        assert.match(css, new RegExp(`\n::highlight\\(inko-cite-${c}\\) \\{[^}]*background-color`), c);
        assert.match(css, new RegExp(`\\.lecture-eink ::highlight\\(inko-cite-${c}\\) \\{[^}]*text-decoration`), c + ' sans couleur');
    }
});
