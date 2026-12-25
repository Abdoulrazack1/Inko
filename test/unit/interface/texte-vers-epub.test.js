// FMT-07 : texte, Markdown et DOCX convertis en EPUB avant l'import.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { TextDecoder } = require('util');
const { loadScripts } = require('../../helpers/dom');

function V() {
    const w = loadScripts([]);
    w.TextDecoder = TextDecoder;
    w.eval(require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'texte-vers-epub.js'), 'utf8'));
    return w.MH.versEpub;
}
const simple = (x) => JSON.parse(JSON.stringify(x));

test('les formats reconnus, et le nom du fichier produit', () => {
    const v = V();
    for (const n of ['a.txt', 'b.MD', 'c.markdown', 'd.docx']) assert.ok(v.aConvertir(n), n);
    for (const n of ['a.epub', 'b.doc', 'c.pdf', '']) assert.ok(!v.aConvertir(n), n);
    assert.strictEqual(v.nomEpub('Mon roman.md'), 'Mon roman.epub');
});

test('UTF-8 d’abord, sinon Windows-1252', () => {
    const v = V();
    assert.strictEqual(v.decoder(Buffer.from('\uFEFFÉté', 'utf8')), 'Été');
    assert.strictEqual(v.decoder(Buffer.from([0x45, 0x74, 0xe9])), 'Eté');
});

test('Markdown : titres, emphase, listes, citations, et rien d’exécutable', () => {
    const v = V();
    const b = simple(v.blocsMarkdown('# Livre\n\n## Un\nDu **gras** et de l’*italique*,\nsur deux lignes.\n\n- a\n- b\n\n1. x\n\n> dit-elle\n\n---\n\n<script>alert(1)</script>'));
    assert.deepStrictEqual(b.map((x) => x.niveau || 0), [1, 2, 0, 0, 0, 0, 0, 0]);
    assert.strictEqual(b[2].html, '<p>Du <strong>gras</strong> et de l’<em>italique</em>, sur deux lignes.</p>');
    assert.strictEqual(b[3].html, '<ul><li>a</li><li>b</li></ul>');
    assert.strictEqual(b[4].html, '<ol><li>x</li></ol>');
    assert.strictEqual(b[5].html, '<blockquote><p>dit-elle</p></blockquote>');
    assert.strictEqual(b[6].html, '<hr/>');
    assert.strictEqual(b[7].html, '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
});

test('texte brut : « Chapitre 2 » seul sur sa ligne fait un chapitre', () => {
    const v = V();
    const b = simple(v.blocsTexte('Préface courte.\n\nChapitre 1\n\nIl était une fois\nune ligne.\n\nCHAPITRE II : La suite\n\nFin.'));
    assert.deepStrictEqual(b.map((x) => x.niveau || 0), [0, 1, 0, 1, 0]);
    assert.strictEqual(b[2].html, '<p>Il était une fois<br/>une ligne.</p>');
    const c = simple(v.chapitres(b, 'Titre'));
    assert.deepStrictEqual(c.map((x) => x.titre), ['Titre', 'Chapitre 1', 'CHAPITRE II : La suite']);
});

test('chapitres : découpe au plus haut niveau présent, les autres restent des sous-titres', () => {
    const v = V();
    const c = simple(v.chapitres(v.blocsMarkdown('## A\ntexte\n### a1\nplus\n## B\nfin'), 'Livre'));
    assert.deepStrictEqual(c.map((x) => x.titre), ['A', 'B']);
    assert.ok(c[0].html.includes('<h2>a1</h2>'));
});

test('DOCX : styles de titre, gras, italique, listes, paragraphes vides ignorés', () => {
    const v = V();
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const xml = `<?xml version="1.0"?><w:document ${W}><w:body>
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Premier</w:t></w:r></w:p>
      <w:p><w:r><w:t xml:space="preserve">Un </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>gros</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t> mot &lt;b&gt;</w:t></w:r></w:p>
      <w:p></w:p>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>point</w:t></w:r></w:p>
      <w:p><w:pPr><w:pStyle w:val="Titre2"/></w:pPr><w:r><w:t>Sous</w:t></w:r></w:p>
    </w:body></w:document>`;
    const b = simple(v.blocsDocx(xml));
    assert.deepStrictEqual(b.map((x) => x.niveau || 0), [1, 0, 0, 2]);
    assert.strictEqual(b[1].html, '<p>Un <strong>gros</strong><em> mot &lt;b&gt;</em></p>');
    assert.strictEqual(b[2].html, '<ul><li>point</li></ul>');
});

test('le titre du livre : pas « Chapitre 1 », mais « Livre de la jungle » oui', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'texte-vers-epub.js'), 'utf8');
    const re = new RegExp(/NUMERO_SEUL = \/(.+)\/i;/.exec(src)[1], 'i');
    for (const t of ['Chapitre 1', 'CHAPTER IV : Départ', 'Prologue', 'Épilogue']) assert.ok(re.test(t), t);
    for (const t of ['Livre de la jungle', 'Livre e2e', 'Partie de campagne', 'La Traversée']) assert.ok(!re.test(t), t);
});
