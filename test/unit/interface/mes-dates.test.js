// FIC-14 : ce que la lecture propose, et ce que la saisie refuse.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'serie-dates.js'), 'utf8');
const window = { MH: { date: (d) => `${d.getDate()}/${d.getMonth() + 1}` } };
vm.runInNewContext(SRC, { window });
const D = window.MHSerieDates;
const tel = (x) => (x ? { ...x } : x);

test('aProposer : seulement ce qui manque, jamais une fin avant le début', () => {
    assert.deepStrictEqual(tel(D.aProposer({ suggestion: { debut: '2026-03-01', fin: '2026-04-02' } })), { debut: '2026-03-01', fin: '2026-04-02' });
    assert.deepStrictEqual(tel(D.aProposer({ debut: '2026-02-10', suggestion: { debut: '2026-03-01', fin: '2026-04-02' } })), { debut: null, fin: '2026-04-02' });
    assert.strictEqual(D.aProposer({ debut: '2026-05-01', suggestion: { debut: '2026-03-01', fin: '2026-04-02' } }), null);
    assert.strictEqual(D.aProposer({ debut: 'x', fin: 'y', suggestion: { debut: '2026-03-01', fin: '2026-04-02' } }), null);
    assert.strictEqual(D.aProposer({ suggestion: {} }), null);
});

test('erreur : futur, ordre et relectures', () => {
    const auj = '2026-12-18';
    assert.strictEqual(D.erreur({ debut: '2026-01-01', fin: '2026-02-01', relectures: 2 }, auj), null);
    assert.strictEqual(D.erreur({ debut: null, fin: null, relectures: 0 }, auj), null);
    assert.match(D.erreur({ debut: '2027-01-01', fin: null, relectures: 0 }, auj), /futur/);
    assert.match(D.erreur({ debut: '2026-03-01', fin: '2026-02-01', relectures: 0 }, auj), /suivre/);
    assert.match(D.erreur({ debut: null, fin: null, relectures: 1.5 }, auj), /Relectures/);
    assert.match(D.erreur({ debut: null, fin: null, relectures: 1000 }, auj), /Relectures/);
});

test('phraseProposition', () => {
    assert.strictEqual(D.phraseProposition({ debut: '2026-03-01', fin: null }), 'commencée le 1/3');
    assert.strictEqual(D.phraseProposition({ debut: '2026-03-01', fin: '2026-04-02' }), 'commencée le 1/3, finie le 2/4');
});
