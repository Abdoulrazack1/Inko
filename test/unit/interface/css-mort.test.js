'use strict';
// PER-06 : les règles CSS mortes ne reviennent pas, et l'outil qui les trouve
// ne prend pas une classe fabriquée par un script pour une classe morte.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { juge, plagesMortes, retirer } = require('../../../scripts/qualite/css-mort');

const purge = (css, corpus) => retirer(css, plagesMortes(css, juge(corpus)));

test('aucune règle des feuilles ne vise une classe que rien ne pose', () => {
    const morte = juge();
    const dir = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'css');
    const restes = fs.readdirSync(dir).filter(f => f.endsWith('.css'))
        .flatMap(f => plagesMortes(fs.readFileSync(path.join(dir, f), 'utf8'), morte).map(p => `${f} : ${p.selecteur}`));
    assert.deepEqual(restes, [], 'node scripts/qualite/css-mort.js --retirer les ôte');
});

test('une classe fabriquée par un script est vivante', () => {
    const js = "el.className = 'etat-' + x; y = `rang-${n}`; z = `${n}-actif`; t = `<i class=\"${k ? 'l' + k : ''}\">`;";
    const morte = juge(js);
    for (const c of ['etat-lu', 'rang-3', 'onglet-actif', 'l4']) assert.equal(morte(c), false, c);
    for (const c of ['carte', 'liste', 'fiche']) assert.equal(morte(c), true, c);
});

test('un sélecteur groupé garde ses membres vivants ; un bloc vidé disparaît', () => {
    assert.equal(purge('.a, .morte { x: 1 }\n', 'class="a"').trim(), '.a { x: 1 }');
    assert.equal(purge('.a { x: 1 }\n@media (max-width: 9px) {\n  .morte { x: 1 }\n}\n', 'class="a"').trim(), '.a { x: 1 }');
});

test('une classe citée par :not() ou :is(), ou dans un texte, ne condamne rien', () => {
    for (const css of ['.a:not(.morte) { x: 1 }', '.a:is(.morte, .a) { x: 1 }', '.a[href=".morte"] { x: 1 }', '@keyframes k { 50.5% { x: 1 } }', '.a::after { content: "}.morte{" }']) {
        assert.equal(purge(css, 'class="a"'), css);
    }
});

test('le titre part avec ses règles, pas un commentaire qui en sert d’autres', () => {
    assert.equal(purge('.a { x: 1 }\n/* Cartes */\n.m1 { x: 1 }\n.m2 { x: 1 }   /* note */\n/* Suite */\n.a { y: 2 }\n', 'class="a"'),
        '.a { x: 1 }\n/* Suite */\n.a { y: 2 }\n');
    assert.equal(purge('.b { z: 1 }\n/* Commun */\n.m1 { x: 1 }\n.a { y: 2 }\n', 'a b'), '.b { z: 1 }\n/* Commun */\n.a { y: 2 }\n');
});
