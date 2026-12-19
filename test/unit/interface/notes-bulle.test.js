// ROM-13 : reconnaître un appel de note et lire le texte de la note.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'notes-bulle.js'), 'utf8');

function monter(html) {
    const dom = new JSDOM(`<body><div id="z">${html}</div></body>`, { runScripts: 'outside-only' });
    dom.window.eval(SRC);
    return { w: dom.window, z: dom.window.document.getElementById('z'), N: dom.window.MHNotesBulle };
}

test('appels : repère court, exposant, ou marqué par le livre ; pas un lien ordinaire', () => {
    const { z, N } = monter(`
        <p>Texte<a id="r1" href="#n1">[1]</a> et <sup><a href="#n2">note</a></sup>
        <a href="#n3" data-noteref>voir</a> <a href="#n1">Chapitre suivant</a> <a href="#absent">2</a>
        <a href="https://ailleurs.exemple/#n1">1</a> <a href="#n4">*</a></p>
        <p id="n1">1. Première note.</p><p id="n2">Deuxième.</p><p id="n3">Troisième.</p><p id="n4">Étoile.</p>`);
    const liens = [...z.querySelectorAll('a')];
    assert.deepStrictEqual(liens.map((a) => N.estAppel(a, z)), [true, true, true, false, false, false, true]);
    assert.strictEqual(N.armer(z), 4);
});

test('texte : la cible, son paragraphe si c’est une ancre vide, sans le lien de retour ni le numéro', () => {
    const { z, N } = monter(`
        <p><a id="appel1" href="#FN1">1</a></p>
        <div class="footnote"><p><a name="FN1"></a><a href="#appel1">[1]</a> Le mot vient du <b>latin</b>. <a href="#appel1">↩</a></p></div>`);
    const appel = z.querySelector('a[href="#FN1"]');
    const cible = z.querySelector('a[name="FN1"]');
    assert.strictEqual(N.texteNote(cible, appel), 'Le mot vient du latin.');
});

test('la bulle s’ouvre au clic, sans suivre le lien, puis se ferme sur Échap', () => {
    const { w, z, N } = monter(`<p>Texte<a href="#n1">2</a></p><aside id="n1">2. Une note <script>x</script>sûre.</aside>`);
    N.armer(z);
    const lien = z.querySelector('a');
    const ev = new w.MouseEvent('click', { bubbles: true, cancelable: true });
    lien.dispatchEvent(ev);
    assert.strictEqual(ev.defaultPrevented, true);
    const bulle = w.document.querySelector('.note-bulle');
    assert.ok(bulle);
    assert.strictEqual(bulle.querySelector('.note-bulle-texte').textContent, 'Une note sûre.');
    assert.strictEqual(bulle.querySelector('script'), null);
    assert.strictEqual(lien.getAttribute('aria-expanded'), 'true');
    w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.strictEqual(w.document.querySelector('.note-bulle'), null);
    assert.strictEqual(lien.getAttribute('aria-expanded'), 'false');
});

test('les deux lecteurs de texte chargent et arment la bulle', () => {
    const racine = path.join(__dirname, '..', '..', '..', 'web');
    for (const page of ['lecture.html', 'localreader.html']) assert.match(fs.readFileSync(path.join(racine, page), 'utf8'), /assets\/js\/notes-bulle\.js/, page);
    assert.match(fs.readFileSync(path.join(racine, 'assets', 'js', 'lecture.js'), 'utf8'), /MHNotesBulle\?\.armer\(el\)/);
    const local = fs.readFileSync(path.join(racine, 'assets', 'js', 'localreader.js'), 'utf8');
    assert.match(local, /MHNotesBulle\?\.armer\(document\.getElementById\('lrText'\)\)/);
    // L'EPUB marque ses appels (epub:type="noteref") : la recopie le garde.
    assert.match(local, /noteref[\s\S]{0,120}data-noteref/);
});
