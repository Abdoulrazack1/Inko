// HUB-09 : les plantages du hub, gardés sur la machine, jamais envoyés.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.NODE_ENV = 'test';
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-plantages-'));
process.env.INKO_LOG_DIR = dossier;
const plantages = require('../lib/plantages');
test.after(() => { delete process.env.INKO_LOG_DIR; fs.rmSync(dossier, { recursive: true, force: true }); });

test('un plantage = une ligne bornée, relue la plus récente d’abord', () => {
    assert.deepStrictEqual(plantages.lire(), []);
    assert.strictEqual(plantages.noter('exception', new Error('boum ' + 'x'.repeat(900))), true);
    plantages.noter('promesse', 'refus en texte');
    const l = plantages.lire();
    assert.strictEqual(l.length, 2);
    assert.strictEqual(l[0].type, 'promesse');
    assert.strictEqual(l[0].message, 'refus en texte');
    assert.strictEqual(l[1].type, 'exception');
    assert.ok(l[1].message.length <= 500, 'message borné');
    assert.match(l[1].pile, /plantages\.test\.js/);
    assert.match(l[1].node, /^v\d+/);
    assert.ok(fs.existsSync(path.join(dossier, 'plantages.jsonl')));
});

test('cinquante au plus, une ligne tronquée est ignorée, effacer vide tout', () => {
    for (let i = 0; i < 60; i++) plantages.noter('exception', new Error('n' + i));
    let l = plantages.lire();
    assert.strictEqual(l.length, plantages.MAX);
    assert.strictEqual(l[0].message, 'n59');
    fs.appendFileSync(path.join(dossier, 'plantages.jsonl'), '{"t":"2026-');
    assert.strictEqual(plantages.lire().length, plantages.MAX);
    plantages.effacer();
    assert.deepStrictEqual(plantages.lire(), []);
});

test('sans dossier de journaux, rien n’est écrit et rien ne lève', () => {
    assert.strictEqual(plantages.noter('exception', new Error('x'), null), false);
    assert.deepStrictEqual(plantages.lire(null), []);
});

test('le hub note avant de s’arrêter, et la route est réservée à l’administrateur', () => {
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    assert.match(app, /noter\('exception', e\);[^\n]*\n\s*fermer\('uncaughtException', 1\)/);
    assert.match(app, /noter\('promesse', raison\)/);
    const routes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'index.js'), 'utf8');
    assert.match(routes, /router\.get\s+\('\/instance\/plantages', auth\.authRequired, adminRequired/);
    assert.match(routes, /router\.delete\('\/instance\/plantages', auth\.authRequired, adminRequired/);
});
