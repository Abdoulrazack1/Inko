// STA-03 : le compteur commun aux trois lecteurs — ce qu'il compte, quand il s'arrête.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('../../helpers/dom');

const { compteur, REPOS } = loadScripts(['temps-lecture.js']).MHTempsLecture;
const S = 1000, MIN = 60 * S;

test('trente secondes de lecture font trente secondes, envoyées une fois', () => {
    const c = compteur(0);
    c.avancer(30 * S);
    assert.strictEqual(c.prendre(), 30);
    assert.strictEqual(c.prendre(), 0);
});

test('sous cinq secondes rien ne part, mais rien ne se perd', () => {
    const c = compteur(0);
    c.avancer(4 * S);
    assert.strictEqual(c.prendre(), 0);
    c.avancer(8 * S);
    assert.strictEqual(c.prendre(), 8);
});

test('en arrière-plan le compteur s’arrête', () => {
    const c = compteur(0);
    c.visible(10 * S, false);
    c.avancer(200 * S);
    c.visible(300 * S, true);
    c.avancer(320 * S);
    assert.strictEqual(c.prendre(), 30);
    // Ouvert dans un onglet qu'on n'a pas encore regardé.
    const cache = compteur(0, false);
    cache.avancer(60 * S);
    assert.strictEqual(cache.prendre(), 0);
});

test('dix minutes sans geste, puis plus rien : ni la nuit, ni la veille', () => {
    const c = compteur(0);
    c.avancer(9 * MIN);
    assert.strictEqual(c.prendre(), 9 * 60);
    c.avancer(8 * 60 * MIN);                       // l'écran est resté allumé
    assert.strictEqual(c.prendre(), 60);
    c.geste(8 * 60 * MIN + S);                     // on revient le matin
    c.avancer(8 * 60 * MIN + 31 * S);
    assert.strictEqual(c.prendre(), 30);
    assert.strictEqual(REPOS, 10 * MIN);
});

test('ce qui est lu en privé est oublié, la suite compte', () => {
    const c = compteur(0);
    c.avancer(20 * S);
    c.jeter(25 * S);
    assert.strictEqual(c.prendre(), 0);
    c.avancer(40 * S);
    assert.strictEqual(c.prendre(), 15);
});

test('une page tournée relance les dix minutes', () => {
    const c = compteur(0);
    for (let m = 9; m <= 45; m += 9) c.geste(m * MIN);
    assert.strictEqual(c.prendre(), 45 * 60);
});

test('les trois lecteurs comptent, et chargent le compteur avant eux', () => {
    const racine = path.join(__dirname, '..', '..', '..', 'web');
    for (const [page, script] of [['chapitre.html', 'chapitre.js'], ['lecture.html', 'lecture.js'], ['localreader.html', 'localreader.js']]) {
        const html = fs.readFileSync(path.join(racine, page), 'utf8');
        const a = html.indexOf('assets/js/temps-lecture.js'), b = html.indexOf(`assets/js/${script}`);
        assert.ok(a > 0 && a < b, page);
        assert.match(fs.readFileSync(path.join(racine, 'assets', 'js', script), 'utf8'), /MH\.compterLaLecture(\?\.)?\(/, script);
    }
});
