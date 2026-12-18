// ROM-05 : une police importée se reconnaît à ses octets, et garde un nom lisible.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'polices-perso.js'), 'utf8');
const window = {};
vm.runInNewContext(SRC, { window });
const P = window.MHPolices;
const octets = (t) => Uint8Array.from(Buffer.from(t, 'latin1'));

test('format : d’après les premiers octets, pas d’après le nom', () => {
    assert.strictEqual(P.format(octets('wOF2....')), 'woff2');
    assert.strictEqual(P.format(octets('wOFF....')), 'woff');
    assert.strictEqual(P.format(octets('OTTO....')), 'otf');
    assert.strictEqual(P.format(octets('true....')), 'ttf');
    assert.strictEqual(P.format(Uint8Array.from([0, 1, 0, 0, 9, 9])), 'ttf');
    assert.strictEqual(P.format(octets('<html>')), null);
    assert.strictEqual(P.format(octets('PK\x03\x04')), null);
});

test('une vraie police du dépôt est reconnue', () => {
    const f = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'font', 'bitter-500-4xpPDk.woff2'));
    assert.strictEqual(P.format(new Uint8Array(f)), 'woff2');
});

test('nomDe : sans extension ni tirets, jamais vide', () => {
    assert.strictEqual(P.nomDe('OpenDyslexic-Regular.otf'), 'OpenDyslexic Regular');
    assert.strictEqual(P.nomDe('atkinson_hyperlegible.woff2'), 'atkinson hyperlegible');
    assert.strictEqual(P.nomDe('.ttf'), 'Ma police');
    assert.strictEqual(P.nomDe('x'.repeat(80) + '.ttf').length, 40);
});
