// UXD-09 : la teinte lue sur une couverture — celle qui porte l'image, pas une moyenne.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'serie-couleur.js'), 'utf8');
const window = {};
new Function('window', SRC)(window);
const { teinteDe } = window.MHCouleur;

/** @param {[number, number, number, number][]} zones  [r, v, b, nombre de points] */
const image = (zones) => zones.flatMap(([r, v, b, n]) => Array(n).fill([r, v, b, 255]).flat());
const proche = (a, b, marge = 12) => Math.abs(((a - b + 540) % 360) - 180) <= marge;

test('une couleur franche rend sa teinte', () => {
    assert.ok(proche(teinteDe(image([[200, 40, 40, 100]])).h, 26), 'rouge');
    assert.ok(proche(teinteDe(image([[40, 90, 200, 100]])).h, 262), 'bleu');
});

test('deux couleurs : la plus présente, jamais le mélange des deux', () => {
    const t = teinteDe(image([[200, 40, 40, 70], [40, 90, 200, 30]]));
    assert.ok(proche(t.h, 26), `teinte ${t.h}`);
});

test('le noir, le blanc et le gris ne votent pas', () => {
    const t = teinteDe(image([[0, 0, 0, 60], [255, 255, 255, 60], [120, 120, 120, 60], [30, 140, 90, 40]]));
    assert.ok(proche(t.h, 160, 15), `teinte ${t.h}`);
});

test('une couverture en noir et blanc, même sur papier crème, ne teinte rien', () => {
    assert.equal(teinteDe(image([[20, 20, 20, 50], [240, 240, 238, 50]])), null);
    assert.equal(teinteDe(image([[25, 24, 24, 100], [250, 247, 240, 100]])), null);
});

test('les points transparents sont ignorés', () => {
    assert.equal(teinteDe([200, 40, 40, 0, 200, 40, 40, 10]), null);
    assert.equal(teinteDe([]), null);
});
