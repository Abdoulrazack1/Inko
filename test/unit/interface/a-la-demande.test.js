// ING-05 — un script chargé à la demande arrive après DOMContentLoaded : s'il
// n'attend que cet instant, il ne démarre jamais, sans la moindre erreur.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('../../helpers/dom');

const WEB = path.join(__dirname, '..', '..', '..', 'web');
const JS = path.join(WEB, 'assets', 'js');
const lire = (f) => fs.readFileSync(path.join(JS, f), 'utf8');
const demandes = new Set(fs.readdirSync(JS).filter((f) => f.endsWith('.js'))
    .flatMap((f) => [...lire(f).matchAll(/\bcharger\??\.?\(\s*['"]\/?assets\/js\/([\w.-]+\.js)['"]/g)].map((m) => m[1])));

test('un script chargé à la demande démarre même après le chargement de la page', () => {
    assert.ok(demandes.size > 60);
    const sourds = [...demandes].filter((f) => /(document|window)\.addEventListener\(\s*'(DOMContentLoaded|load)'/.test(lire(f)) && !/readyState/.test(lire(f)));
    assert.deepEqual(sourds, [], 'tester document.readyState avant d’attendre DOMContentLoaded');
});

test('un script chargé à la demande est gardé pour le mode hors-ligne', () => {
    const sw = fs.readFileSync(path.join(WEB, 'service-worker.js'), 'utf8');
    assert.deepEqual([...demandes].filter((f) => !sw.includes(`'/assets/js/${f}'`)), []);
});

test('les rubriques : un seul chargement, ce qui attendait passe ensuite, un geste ne se perd pas', async () => {
    const w = loadScripts([], { html: '<div class="set-card" data-groupe="aide"><button id="b">Voir</button></div>' });
    const charges = [];
    let ok;
    const pret = new Promise((r) => { ok = r; });
    w.MH = { charger: (s) => { charges.push(s); return pret; } };
    w.requestIdleCallback = () => {};
    w.eval(lire('parametres-rubriques.js'));
    const R = w.MHRubriques, fait = [];
    R.quand('aide', () => fait.push('attente'));
    assert.deepEqual(charges, [], '« quand » attend sans rien demander');
    w.document.getElementById('b').addEventListener('click', () => fait.push('clic'));
    w.document.getElementById('b').click();
    assert.deepEqual(fait, [], 'le clic attend le script');
    ok(); await R.ouvrir('aide'); await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(fait, ['attente', 'clic']);
    assert.equal(charges.length, 1);
    R.quand('aide', () => fait.push('tout de suite'));
    assert.equal(fait.at(-1), 'tout de suite');
    w.close();
});
