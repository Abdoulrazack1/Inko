// SRC-03 — le journal des versions d'une extension, servi par le hub.
'use strict';
const test = require('node:test');
const assert = require('node:assert');

test('journal des versions : la plus récente d’abord, identifiant contrôlé', async () => {
    const { journalVersions } = require('../controllers/extensions.controller');
    const rep = (cb) => ({ status(c) { this.c = c; return this; }, json(d) { cb(this.c || 200, d); } });
    const [statut, corps] = await new Promise((ok) => journalVersions({ params: { id: 'chireads' } }, rep((c, d) => ok([c, d])), (e) => ok([500, e])));
    assert.strictEqual(statut, 200);
    assert.ok(corps.versions.length >= 2);
    assert.ok(corps.versions[0].version.localeCompare(corps.versions[1].version, undefined, { numeric: true }) > 0, 'la plus récente d’abord');
    const [s400] = await new Promise((ok) => journalVersions({ params: { id: '../x' } }, rep((c, d) => ok([c, d])), (e) => ok([500, e])));
    assert.strictEqual(s400, 400);
});
