// A11-07 — découper une planche en cases, dans l'ordre où on les lit.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

const W = 320, H = 460;
/** Une planche : fond blanc, cases grises, [x, y, largeur, hauteur]. */
function planche(cases, fond = 255) {
    const px = new Uint8ClampedArray(W * H * 4).fill(fond);
    for (const [x, y, l, h, ton = 120] of cases) for (let r = y; r < y + h; r++) px.fill(ton, (r * W + x) * 4, (r * W + x + l) * 4);
    return px;
}
const win = loadScripts(['lecteur-texte.js', 'lecteur-ecoute.js'], {});
win.MH = win.MH || {};
const { decouperCases } = win.MHLecteur.ecoute({ manga: { id: 'm' } }, { langues: [] }, null);
const lire = (px, droite) => decouperCases(px, W, H, droite).map((c) => [c.x * W, c.y * H, c.l * W, c.h * H].map(Math.round));

test('trois rangées, la deuxième en deux cases : l’ordre suit le sens de lecture', () => {
    const haut = [10, 10, 300, 120], g = [10, 140, 140, 150], d = [160, 140, 150, 150], bas = [10, 300, 300, 150];
    const px = planche([haut, g, d, bas]);
    assert.deepEqual(lire(px, false), [haut, g, d, bas]);
    assert.deepEqual(lire(px, true), [haut, d, g, bas]);
});
test('une grande case à droite de deux petites se lit d’abord dans un manga', () => {
    const grande = [170, 10, 140, 440], un = [10, 10, 150, 200], deux = [10, 220, 150, 230];
    assert.deepEqual(lire(planche([grande, un, deux]), true), [grande, un, deux]);
    assert.deepEqual(lire(planche([grande, un, deux]), false), [un, deux, grande]);
});
test('un fond noir coupe aussi ; un titre rejoint sa case ; une pleine page reste entière', () => {
    assert.equal(lire(planche([[10, 10, 300, 200], [10, 230, 300, 220]], 0), false).length, 2);
    assert.deepEqual(lire(planche([[60, 6, 200, 12], [10, 26, 300, 200], [10, 240, 300, 210]]), false), [[10, 6, 300, 220], [10, 240, 300, 210]]);
    assert.deepEqual(lire(planche([[0, 0, W, H]]), true), [[0, 0, W, H]]);
    assert.deepEqual(lire(planche([]), true), [[0, 0, W, H]]);
});
