// CPT-14 — la photo de profil : ce qui est accepté, et son adresse.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { lire, chemin, OCTETS_MAX } = require('../lib/photo-profil');

// Un PNG de 1 × 1 pixel.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('une vraie image est acceptée, avec son type lu dans les octets', () => {
    const r = lire('data:image/png;base64,' + PNG);
    assert.strictEqual(r.type, 'image/png');
    assert.match(r.v, /^[0-9a-f]{12}$/);
    // Le type annoncé ne compte pas : seuls les octets décident.
    assert.strictEqual(lire('data:image/webp;base64,' + PNG).type, 'image/png');
});

test('refusés : SVG, texte déguisé, autre schéma, trop lourd', () => {
    assert.ok(lire('data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')).erreur);
    assert.ok(lire('data:image/png;base64,' + Buffer.from('<!doctype html><script>x</script>').toString('base64')).erreur);
    assert.ok(lire('https://exemple.test/a.png').erreur);
    assert.ok(lire(null).erreur);
    const lourd = Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.alloc(OCTETS_MAX)]);
    assert.match(lire('data:image/png;base64,' + lourd.toString('base64')).erreur, /trop lourde/);
});

test('le chemin porte la version, pour un cache long', () => {
    assert.strictEqual(chemin({ id: 7, photo_v: 'abc123' }), '/users/7/photo?v=abc123');
    assert.strictEqual(chemin({ id: 7, photo_v: null }), null);
    assert.strictEqual(chemin(null), null);
});
