// DEC-07 : l'aperçu rapide — résumé coupé au mot, ligne des chapitres.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

test('le résumé tient dans la feuille et se coupe au mot', () => {
    const { MH } = loadScripts(['apercu-rapide.js']);
    const A = MH.apercuRapide;
    assert.strictEqual(A.resumeCourt('  Un   court\n résumé. '), 'Un court résumé.');
    const long = ('mot ').repeat(400);
    const r = A.resumeCourt(long);
    assert.ok(r.length <= 601, String(r.length));
    assert.ok(r.endsWith('mot…'), r.slice(-10));
    assert.strictEqual(A.resumeCourt(null), '');
});

test('la ligne des chapitres lit le total, ou la liste, et le plus grand numéro', () => {
    const { MH } = loadScripts(['apercu-rapide.js']);
    const L = MH.apercuRapide.ligneChapitres;
    assert.strictEqual(L({ total: 128, results: [{ chapter: '128' }, { chapter: '12,5' }, { chapter: 'Extra' }] }), '128 chapitres · dernier : 128');
    assert.strictEqual(L([{ chapter: '1' }]), '1 chapitre · dernier : 1');
    assert.strictEqual(L({ results: [{ chapter: 'Prologue' }, { chapter: 'Fin' }] }), '2 chapitres');
    assert.strictEqual(L({ results: [], total: 0 }), 'Aucun chapitre disponible sur cette source');
});
