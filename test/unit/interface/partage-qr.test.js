// SOC-03 : partager une liste par QR.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RACINE = path.join(__dirname, '..', '..', '..');
const SRC = fs.readFileSync(path.join(RACINE, 'web', 'assets', 'js', 'partage-qr.js'), 'utf8');
const window = { MH: {} };
vm.runInNewContext(SRC, { window, URL });
const { lienValide, tailleModule } = window.MH.partagerLien._interne;

test('lienValide : seulement http et https', () => {
    assert.strictEqual(lienValide('https://hub.exemple/liste.html?id=4'), true);
    assert.strictEqual(lienValide('http://192.168.1.5:8088/liste.html?id=4'), true);
    assert.strictEqual(lienValide('javascript:alert(1)'), false);
    assert.strictEqual(lienValide('file:///etc/passwd'), false);
    assert.strictEqual(lienValide('pas un lien'), false);
    assert.strictEqual(lienValide(undefined), false);
});

test('tailleModule : un QR lisible, qui tient sur un téléphone', () => {
    assert.strictEqual(tailleModule(29), 8);
    assert.strictEqual(tailleModule(37), 6);
    assert.strictEqual(tailleModule(177), 3);
    for (const n of [21, 29, 37, 45, 57]) assert.ok(n * tailleModule(n) <= 240, `${n} modules`);
});

test('la feuille de partage est branchée sur la liste et sur sa page publique', () => {
    const detail = fs.readFileSync(path.join(RACINE, 'web', 'assets', 'js', 'collection-detail.js'), 'utf8');
    const publique = fs.readFileSync(path.join(RACINE, 'web', 'assets', 'js', 'liste.js'), 'utf8');
    assert.match(detail, /MH\.partagerLien\(\{ titre: 'Partager la liste'/);
    assert.match(publique, /id="plQr"/);
    assert.match(publique, /MH\.partagerLien\(/);
});
