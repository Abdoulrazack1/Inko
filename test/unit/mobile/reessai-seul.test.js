// Réessayer quand un site demande d'attendre (MOB-37) : combien de temps, combien de fois.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const JS = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');

const w = { MH: {} };
w.window = w;
vm.runInNewContext(fs.readFileSync(path.join(JS, 'reessai-seul.js'), 'utf8'), w);
const { attente } = w.MH.reessaiSeul;

test('de plus en plus tard, trois fois au plus', () => {
    assert.deepEqual([0, 1, 2, 3, 9].map((n) => attente(n, 0)), [10, 30, 60, 0, 0]);
});

test('jamais avant ce que le site demande, et pas du tout si c’est trop long', () => {
    assert.equal(attente(0, 42), 42);
    assert.equal(attente(2, 5), 60);
    assert.equal(attente(0, 3600), 0);
});
