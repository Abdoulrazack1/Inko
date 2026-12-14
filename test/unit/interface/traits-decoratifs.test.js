// Un trait décoratif de bouton redonne sa géométrie entière, sinon la zone tactile
// globale (top 50 %, translate, 24/44 px minimum) en fait un pavé qui masque le libellé.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const lire = (f) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'css', f), 'utf8').replace(/\r\n/g, '\n');
const regle = (css, sel) => { const i = css.indexOf(sel + ' {'); assert.ok(i >= 0, sel); return css.slice(i, css.indexOf('}', i)); };
const REMISE = ['top: auto', 'transform: none', 'min-width: 0', 'min-height: 0', 'pointer-events: none'];

test('l’onglet actif de la bibliothèque garde un trait de 2 px', () => {
    const r = regle(lire('bibliotheque.css'), '.lib-cat.on::after');
    for (const x of REMISE) assert.ok(r.includes(x), x);
});

test('la barre d’avancement du scan reste une barre', () => {
    const r = regle(lire('global.css'), '#btnRefresh.spinning::after');
    for (const x of REMISE) assert.ok(r.includes(x), x);
});

test('la sonde qui le surveille est inscrite au lanceur', () => {
    const L = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'scripts', 'qualite', 'sondes', 'lancer.js'), 'utf8');
    assert.strictEqual((L.match(/'traits-decoratifs'/g) || []).length, 2, 'dans SONDES et DYNAMIQUES');
});
