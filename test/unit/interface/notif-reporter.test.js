// MAJ-07 : le libellé du report dit quand la notification reviendra.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { extraire } = require('../../helpers/extraire');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'notifications.js'), 'utf8');
const libelleReport = new Function(extraire(SRC, '    function libelleReport(h) {') + 'return libelleReport;')();

test('libellé du report', () => {
    assert.strictEqual(libelleReport(1), 'dans 1 heure');
    assert.strictEqual(libelleReport(3), 'dans 3 heures');
    assert.strictEqual(libelleReport(24), 'demain');
    assert.strictEqual(libelleReport(168), 'dans une semaine');
});
