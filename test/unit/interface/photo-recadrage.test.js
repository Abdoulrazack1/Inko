// CPT-14 — recadrer la photo de profil : l'image couvre toujours le carré.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const lire = (f) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', f), 'utf8');
const window = {};
vm.runInNewContext(lire('assets/js/photo-recadrage.js'), { window });
const { borner, source } = window.MHRecadrage._interne;

test('au zoom 1, le petit côté remplit le carré et le décalage est borné', () => {
    const b = borner({ l: 1000, h: 500 }, 200, { zoom: 1, x: 999, y: 50 });
    assert.deepStrictEqual([b.l, b.h, b.zoom], [400, 200, 1]);
    assert.strictEqual(b.x, 100);     // l'image ne découvre pas le bord
    assert.strictEqual(b.y, 0);       // déjà à la hauteur exacte
    assert.strictEqual(borner({ l: 100, h: 100 }, 200, { zoom: 9 }).zoom, 4);
    assert.strictEqual(borner({ l: 100, h: 100 }, 200, { zoom: 0.2 }).zoom, 1);
});

test('la zone copiée suit le cadrage', () => {
    // Centré : le carré du milieu d'une image paysage.
    assert.deepStrictEqual({ ...source({ l: 1000, h: 500 }, 200, { zoom: 1, x: 0, y: 0 }) }, { sx: 250, sy: 0, cote: 500 });
    // Image glissée à droite au maximum : on garde le bord gauche.
    assert.deepStrictEqual({ ...source({ l: 1000, h: 500 }, 200, { zoom: 1, x: 100, y: 0 }) }, { sx: 0, sy: 0, cote: 500 });
    // Zoom 2 : un carré deux fois plus petit, toujours centré.
    assert.deepStrictEqual({ ...source({ l: 1000, h: 500 }, 200, { zoom: 2, x: 0, y: 0 }) }, { sx: 375, sy: 125, cote: 250 });
});

test('le profil charge le recadrage à la demande et l’en-tête retombe sur la lettre', () => {
    assert.match(lire('assets/js/profil.js'), /MH\.charger\('assets\/js\/photo-recadrage\.js'\)/);
    assert.match(lire('assets/js/global.js'), /data-repli="lettre" data-repli-lettre=/);
    assert.match(lire('assets/js/global.js'), /r === 'lettre' && t\.parentNode/);
});
