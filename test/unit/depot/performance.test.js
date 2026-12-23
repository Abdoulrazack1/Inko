// ING-09 — le poids de chaque page est suivi, et une hausse se voit.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..');
const P = require(path.join(RACINE, 'scripts', 'qualite', 'performance.js'));
const suivi = JSON.parse(fs.readFileSync(path.join(RACINE, 'docs', 'audit', 'performance.json'), 'utf8'));

test('une correction passe, un module de trop non', () => {
    const avant = { a: { total: 100 }, b: { total: 20 } };
    assert.deepEqual(P.hausses(avant, { a: { total: 102.9 }, b: { total: 20.9 } }), []);
    assert.deepEqual(P.hausses(avant, { a: { total: 103.5 }, b: { total: 21.2 } }).map((h) => h.page), ['a', 'b']);
    assert.deepEqual(P.hausses(avant, { a: { total: 60 } }), [], 'maigrir ne coûte rien');
});

test('une page nouvelle passe, sauf au-delà du plafond', () => {
    assert.deepEqual(P.hausses({}, { neuve: { total: 50 } }), []);
    assert.equal(P.hausses({}, { neuve: { total: P.PLAFOND + 1 } })[0].plafond, true);
});

test('la mesure compte le HTML, les styles et les scripts de la page', () => {
    const m = P.mesurer().accueil;
    assert.ok(m.html > 1 && m.css > 5 && m.js > 20 && m.fichiers > 10, JSON.stringify(m));
    assert.ok(Math.abs(m.html + m.css + m.js - m.total) < 0.3);
});

test('le suivi couvre toutes les pages et garde les versions publiées', () => {
    const pages = fs.readdirSync(path.join(RACINE, 'web')).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5));
    assert.deepEqual(pages.filter((p) => !suivi.pages[p]), [], 'lancer node scripts/qualite/performance.js --ecrire');
    assert.deepEqual(Object.keys(suivi.pages).filter((p) => !pages.includes(p)), [], 'pages disparues');
    assert.ok(suivi.versions.length >= 7);
    assert.equal(fs.readFileSync(path.join(RACINE, 'docs', 'audit', 'PERFORMANCE.md'), 'utf8'), P.rapport(suivi), 'le rapport suit le relevé');
});
