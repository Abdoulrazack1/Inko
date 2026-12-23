// UXD-04 — une couleur se déclare une fois, dans une propriété personnalisée.
//
// Mesuré le 23 décembre 2026 : 362 couleurs écrites dans les feuilles, et 196
// valeurs de secours pour des jetons qui existent toujours. Le même bloc sombre
// (fond, trois textes, deux voiles, quatre signaux) était recopié dans trois
// feuilles, avec deux corrections de contraste et de mode liseuse par copie.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { dansCss, dansScript, tout } = require('../../../scripts/qualite/couleurs-en-dur.js');

test('aucune règle n’écrit une couleur : elle appelle un nom', () => {
    assert.deepEqual(tout().map((t) => `${t.fichier}:${t.ligne} ${t.propriete} : ${t.couleur}`), []);
});

test('ce que le contrôle refuse', () => {
    assert.equal(dansCss('.a { color: #fff; }')[0].couleur, '#fff');
    assert.equal(dansCss('.a { border: 1px solid rgba(12, 12, 14, .7) }')[0].propriete, 'border');
    assert.equal(dansCss('.a { background: linear-gradient(#111, hsl(20, 40%, 50%)); }').length, 2);
    assert.equal(dansCss('.a { color: var(--text, #eee); }').length, 1, 'une valeur de secours ne suit pas le thème');
    assert.equal(dansCss('/* a */\n\n.a { color: #123456; }')[0].ligne, 3);
    const js = dansScript('MH.poserStyle("x", `\n.a{color:#abc}`);\nel.innerHTML = \'<svg stroke="#22c55e">\';');
    assert.deepEqual(js.map((t) => t.ligne), [2, 3]);
});

test('ce qu’il laisse passer', () => {
    for (const css of [
        '.a { --passage: #e8b52f; background: var(--passage); }',
        '.a { box-shadow: 0 2px 8px rgba(0, 0, 0, .3); }',
        '.a { background: rgba(var(--ombre), .7); }',
        '.a { -webkit-mask: linear-gradient(#000, transparent); }',
        '.a::backdrop { background: rgba(20, 20, 20, .5); }',
        '.a { color: #fff', // rien de complet : la feuille est coupée
        '.a { background: url(image.svg#fff); }',
        '#abc { color: red; }',
    ]) assert.deepEqual(dansCss(css), [], css);
});
