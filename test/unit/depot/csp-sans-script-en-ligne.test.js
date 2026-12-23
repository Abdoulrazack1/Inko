// SEC-03 — la CSP n'autorise plus aucun script en ligne : aucune page ne doit
// en réintroduire, ni aucun gabarit un gestionnaire `on…=` en attribut.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (f) => fs.readFileSync(path.join(RACINE, f), 'utf8');
const pages = [
    ...fs.readdirSync(path.join(RACINE, 'web')).filter(f => f.endsWith('.html')).map(f => 'web/' + f),
    'desktop-tauri/ui/index.html',
];
const scripts = fs.readdirSync(path.join(RACINE, 'web', 'assets', 'js')).filter(f => f.endsWith('.js')).map(f => 'web/assets/js/' + f);
// Hors commentaires : une ligne qui commence par // ou * en est un.
const code = (s) => s.split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
const GESTIONNAIRE = /<[a-z][^>]*\son[a-z]+\s*=\s*["']/i;

test('aucune page n’a de <script> en ligne', () => {
    const fautifs = pages.filter(f => /<script(?![^>]*\bsrc=)[^>]*>\s*\S/i.test(lire(f)));
    assert.deepStrictEqual(fautifs, []);
});

test('aucune page ni aucun gabarit JS n’écrit de gestionnaire on…= en attribut', () => {
    const fautifs = [];
    for (const f of [...pages, ...scripts]) {
        code(lire(f)).split('\n').forEach((l, i) => { if (GESTIONNAIRE.test(l)) fautifs.push(`${f}:${i + 1}`); });
    }
    assert.deepStrictEqual(fautifs, []);
});

test('les remplaçants sont bien lus par global.js', () => {
    const g = lire('web/assets/js/global.js');
    assert.match(g, /const r = t\.dataset\.repli;/);
    assert.match(g, /document\.addEventListener\('keydown', ouvrirCarte\);/);
    assert.match(lire('web/assets/js/recherche.js'), /class="se-card" data-href="/);
});

test('la CSP de la webview Tauri n’autorise plus le script en ligne', () => {
    const csp = JSON.parse(lire('desktop-tauri/src-tauri/tauri.conf.json')).app.security.csp;
    const scriptSrc = csp.split(';').map(d => d.trim()).find(d => d.startsWith('script-src '));
    assert.strictEqual(scriptSrc, "script-src 'self'");
    assert.doesNotMatch(csp, /connect-src[^;]*https:/);
});
