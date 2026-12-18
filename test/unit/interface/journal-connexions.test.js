// CPT-16 — le résumé du journal compte les échecs récents, pas les anciens.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { extraire } = require('../../helpers/extraire');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'parametres.js'), 'utf8');
const echecsRecents = new Function(extraire(SRC, '    function echecsRecents(lignes, maintenant = Date.now()) {') + 'return echecsRecents;')();

test('échecs des 30 derniers jours seulement', () => {
    const now = Date.parse('2026-12-18T10:00:00Z'), j = (n) => new Date(now - n * 86400e3).toISOString();
    assert.strictEqual(echecsRecents([
        { reussie: false, at: j(1) }, { reussie: false, at: j(29) }, { reussie: false, at: j(31) }, { reussie: true, at: j(1) },
    ], now), 2);
    assert.strictEqual(echecsRecents([], now), 0);
});
