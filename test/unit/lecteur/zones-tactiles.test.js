// LEC-02 — où toucher la planche pour tourner la page.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

function zones(rs) {
    const win = loadScripts(['lecteur-zones.js']);
    return win.MHLecteur.zones({ rs: { direction: 'ltr', zones: 'cotes', zonesInverse: '0', ...rs } });
}
/** Ce que fait un toucher en (x, y), en pourcentages : 1, -1, ou 0 (la barre). */
const toucher = (rs, x, y) => (zones(rs).rectangles().find((z) => x >= z.x && x < z.x + z.l && y >= z.y && y < z.y + z.h) || { sens: 0 }).sens;

test('« Côtés » suit le sens de lecture', () => {
    assert.deepEqual([10, 50, 90].map((x) => toucher({}, x, 50)), [-1, 0, 1]);
    assert.deepEqual([10, 50, 90].map((x) => toucher({ direction: 'rtl' }, x, 50)), [1, 0, -1]);
});

test('les autres gabarits gardent « suite » et « retour », quel que soit le sens', () => {
    for (const direction of ['ltr', 'rtl']) {
        assert.deepEqual([[50, 5], [10, 50], [50, 50], [90, 50], [50, 95]].map(([x, y]) => toucher({ direction, zones: 'l' }, x, y)), [-1, -1, 0, 1, 1]);
        assert.deepEqual([[50, 5], [10, 50], [50, 50]].map(([x, y]) => toucher({ direction, zones: 'liseuse' }, x, y)), [0, -1, 1]);
        assert.deepEqual([[10, 50], [90, 50], [50, 90], [50, 30]].map(([x, y]) => toucher({ direction, zones: 'bords' }, x, y)), [1, 1, -1, 0]);
    }
});

test('inverser échange tout ; « Aucune » ne laisse rien ; une valeur inconnue retombe sur « Côtés »', () => {
    assert.equal(toucher({ zones: 'liseuse', zonesInverse: '1' }, 50, 50), -1);
    assert.equal(zones({ zones: 'aucune' }).rectangles().length, 0);
    assert.equal(toucher({ zones: 'autre' }, 90, 50), 1);
});

test('les zones ne se chevauchent pas et tiennent dans la planche', () => {
    for (const nom of ['cotes', 'l', 'liseuse', 'bords']) {
        const r = zones({ zones: nom }).rectangles();
        for (const a of r) {
            assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.l <= 100 && a.y + a.h <= 100, nom);
            for (const b of r) if (a !== b) assert.ok(a.x + a.l <= b.x || b.x + b.l <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, nom);
        }
    }
});
