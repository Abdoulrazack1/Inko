// LEC-18 — lire à la manette ou à la télécommande.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const lire = (f) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', f), 'utf8');

const window = {};
vm.runInNewContext(lire('assets/js/manette.js'), { window, navigator: {}, document: {}, performance: { now: () => 0 } });
const { actions, defilementStick, touche } = window.MHManette._interne;
const presses = (...ix) => { const b = Array(17).fill(false); ix.forEach(i => { b[i] = true; }); return b; };

test('un appui lance son action une fois, au moment où il commence', () => {
    const tenus = { depuis: {}, dernier: {}, t: 0 };
    assert.deepStrictEqual([...actions(presses(), presses(15), tenus)], ['pageSuiv']);
    tenus.t = 100;
    assert.deepStrictEqual([...actions(presses(15), presses(15), tenus)], []);
    assert.deepStrictEqual([...actions(presses(15), presses(), tenus)], []);
    assert.deepStrictEqual([...actions(presses(), presses(7, 1), tenus)].sort(), ['chapSuiv', 'retour']);
});

test('tenir la croix répète la page, pas le changement de chapitre', () => {
    const tenus = { depuis: {}, dernier: {}, t: 0 };
    actions(presses(), presses(14, 6), tenus);
    tenus.t = 300;
    assert.deepStrictEqual([...actions(presses(14, 6), presses(14, 6), tenus)], []);
    tenus.t = 500;
    assert.deepStrictEqual([...actions(presses(14, 6), presses(14, 6), tenus)], ['pagePrec']);
    tenus.t = 560;
    assert.deepStrictEqual([...actions(presses(14, 6), presses(14, 6), tenus)], []);
    tenus.t = 700;
    assert.deepStrictEqual([...actions(presses(14, 6), presses(14, 6), tenus)], ['pagePrec']);
});

test('le stick a une zone morte et accélère vers le bord', () => {
    assert.strictEqual(defilementStick(0.1), 0);
    assert.strictEqual(defilementStick(-0.2), 0);
    assert.ok(defilementStick(0.5) > 0 && defilementStick(0.5) < defilementStick(1));
    assert.ok(defilementStick(-1) < 0);
    assert.strictEqual(defilementStick(undefined), 0);
});

test('les touches de télécommande deviennent des actions', () => {
    assert.strictEqual(touche('MediaTrackNext'), 'chapSuiv');
    assert.strictEqual(touche('ChannelDown'), 'chapPrec');
    assert.strictEqual(touche('MediaFastForward'), 'pageSuiv');
    assert.strictEqual(touche('a'), null);
});

test('les deux lecteurs chargent la manette et la branchent', () => {
    for (const page of ['chapitre.html', 'lecture.html']) assert.match(lire(page), /assets\/js\/manette\.js/);
    assert.match(lire('assets/js/lecteur-clavier.js'), /window\.MHManette\.brancher\(\{/);
    assert.match(lire('assets/js/lecture.js'), /window\.MHManette\?\.brancher\(\{/);
});
