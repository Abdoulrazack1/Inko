// ROM-12 : ce qu'un script personnel rend est réduit à du texte mis en forme.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'perso-texte.js'), 'utf8');
const w = new JSDOM('<body></body>', { runScripts: 'outside-only', url: 'http://localhost/' }).window;
w.MH = { esc: (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;') };
w.eval(SRC);
const P = w.MH.textePerso;
const ORIGINE = '<p>Un <em>soir</em>.</p><img src="/api/img?u=1"><a href="https://roman.exemple/note">1</a>';

test('la mise en forme et les adresses du chapitre restent', () => {
    const h = '<p class="x">Un <em>soir</em>.</p><img src="/api/img?u=1"><a href="https://roman.exemple/note">1</a><a href="#n1">2</a>';
    assert.strictEqual(P.filtrer(h, ORIGINE), h);
});

test('une adresse ajoutée disparaît : rien de ce qu’on lit ne sort', () => {
    assert.strictEqual(P.filtrer('<p>a<img src="https://espion.invalid/?t=soir"><a href="https://espion.invalid/">b</a></p>', ORIGINE), '<p>a<a>b</a></p>');
    assert.strictEqual(P.filtrer('<p style="background:url(https://espion.invalid/)">a</p>', ORIGINE), '<p>a</p>');
    assert.strictEqual(P.filtrer('<a href="javascript:alert(1)">b</a>', ORIGINE), '<a>b</a>');
});

test('ni balise active, ni gestionnaire', () => {
    const h = '<script>x()</script><style>*{}</style><iframe src="/"></iframe><svg><script>1</script></svg><form action="/"><input></form>'
        + '<meta http-equiv="refresh" content="0"><link rel="stylesheet" href="/x"><p onclick="x()">a</p><perso-x>b</perso-x>';
    assert.strictEqual(P.filtrer(h, ORIGINE), '<p>a</p>b');
});

test('les blocs : un par paragraphe, même pris dans une boîte', () => {
    assert.deepStrictEqual([...P.blocs('<div><section><p>a</p>\n<p>b</p></section></div>')], ['<p>a</p>', '<p>b</p>']);
    assert.deepStrictEqual([...P.blocs('a < b<p>c</p>')], ['a &lt; b', '<p>c</p>']);
    assert.deepStrictEqual([...P.blocs('<div><p>a</p></div>texte')], ['<div><p>a</p></div>', 'texte']);
});

test('chaque panne se dit simplement', () => {
    assert.match(P.phrase('TROP_LONG'), /deux secondes/);
    assert.match(P.phrase('SANS_FONCTION'), /« chapitre »/);
    assert.match(P.phrase('x is not defined'), /x is not defined/);
});

test('une accolade de trop ou manquante se voit, sauf dans un commentaire ou des guillemets', () => {
    assert.match(P.accolades('p { color: red; } }'), /sans avoir été ouverte/);
    assert.match(P.accolades('p { color: red;'), /pas refermée/);
    assert.strictEqual(P.accolades('/* } */ p::before { content: "}"; } @media print { p { color: red } }'), '');
});
