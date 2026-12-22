// PER-10, PER-11, MOB-08 : ce qui part dans les installeurs, et les versions
// des greffons Capacitor.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

test('PER-10 : les captures du README ne partent pas dans l’installeur Windows', () => {
    const prep = lire('desktop-tauri', 'prep.js');
    assert.match(prep, /robocopy\(path\.join\(ROOT, 'web'\), path\.join\(RES, 'frontend'\)\);/);
    assert.ok(!fs.existsSync(path.join(ROOT, 'web', 'assets', 'screenshots')), 'les captures vivent dans docs/images, hors du front livré');
});

test('PER-10 : ni le paquet mobile ni la précache ne les embarquent', () => {
    const mobile = lire('scripts', 'mobile', 'build-mobile-www.js');
    const dossiers = /const DOSSIERS = \[([^\]]*)\]/.exec(mobile)[1];
    assert.ok(!/screenshots/.test(dossiers));
    assert.ok(!/screenshots/.test(lire('web', 'service-worker.js')));
});

test('PER-11 : les grosses bibliothèques ne sont pas précachées pour toutes les pages', () => {
    const sw = lire('web', 'service-worker.js');
    for (const lourd of ['pdf.worker', 'three.min', 'gsap']) {
        assert.ok(!sw.includes(lourd), `${lourd} ne doit pas entrer dans la précache`);
    }
});

test('MOB-08 : tous les greffons Capacitor sur la même version majeure', () => {
    const pkg = JSON.parse(lire('package.json'));
    const tous = { ...pkg.dependencies, ...pkg.devDependencies };
    const majeures = Object.entries(tous).filter(([n]) => n.startsWith('@capacitor/'))
        .map(([n, v]) => [n, /(\d+)/.exec(v)[1]]);
    assert.ok(majeures.length >= 10, 'les greffons sont bien déclarés');
    const ensemble = new Set(majeures.map(([, m]) => m));
    assert.strictEqual(ensemble.size, 1, 'versions majeures mêlées : ' + JSON.stringify(majeures));
});
