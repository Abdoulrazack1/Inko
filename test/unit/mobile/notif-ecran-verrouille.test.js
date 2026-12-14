// Écran verrouillé : le titre de l'œuvre suit le réglage « contenu sensible »
// du téléphone. Ni le canal ni le message ne l'imposent.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');

test('le canal « chapitres » est créé privé sur l’écran verrouillé', () => {
    const natif = fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'natif.js'), 'utf8');
    const canal = /PN\.createChannel\(\{([\s\S]*?)\}\)/.exec(natif);
    assert.ok(canal, 'la création du canal doit rester repérable');
    assert.match(canal[1], /id: 'chapitres'/);
    assert.match(canal[1], /visibility: 0,/, '1 (public) imposerait le titre sur l’écran verrouillé');
});

test('le message FCM ne force pas l’affichage public', () => {
    const fcm = fs.readFileSync(path.join(ROOT, 'server', 'lib', 'push-fcm.js'), 'utf8');
    assert.match(fcm, /visibility: 'PRIVATE'/);
    assert.ok(!/visibility: 'PUBLIC'/.test(fcm));
});
