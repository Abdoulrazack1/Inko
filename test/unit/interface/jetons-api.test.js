// INT-03 : la ligne d'un jeton d'API dit sa portée, son échéance et son dernier usage.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

test('portée, échéance et usage, en clair', () => {
    const w = loadScripts(['jetons-api.js'], { html: '<!doctype html><html><body><div id="cardJetonsApi"></div></body></html>' });
    const r = w.MHJetonsApi.resume;
    const t = Date.parse('2026-12-16T12:00:00Z');
    assert.strictEqual(r({ portee: 'lecture', expireLe: '2027-01-15T12:00:00Z', utiliseLe: null }, t), 'Lecture seule · expire dans 30 jours · jamais servi');
    assert.strictEqual(r({ portee: 'ecriture', expireLe: null, utiliseLe: null }, t), 'Lecture et écriture · sans échéance · jamais servi');
    assert.strictEqual(r({ portee: 'lecture', expireLe: '2026-12-17T00:00:00Z', utiliseLe: null }, t), 'Lecture seule · expire demain · jamais servi');
    assert.strictEqual(r({ portee: 'lecture', expire: true, expireLe: '2026-12-01T00:00:00Z', utiliseLe: null }, t), 'Lecture seule · expiré · jamais servi');
});
