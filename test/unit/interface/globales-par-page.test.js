// ARC-06 : chaque page charge les scripts qui posent ce qu'elle appelle.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { analyser, verifier } = require('../../../scripts/qualite/verifier-globales');

test('chaque page charge ce qu’elle appelle', () => {
    assert.deepStrictEqual(verifier().map(m => `${m.fichier}:${m.ligne} ${m.manque} — ${m.pages.join(', ')}`), []);
});

test('l’analyse voit les appels masqués par « ?. », les alias et les poses', () => {
    const r = analyser(`
        const M = window.MH;
        window.MH?.absent?.('x');
        M.parAlias();
        window.MH = Object.assign(window.MH || {}, { a, b: 1 });
        window.MH.c = function () {};
        const UserData = { file() {} };
        s.src = 'assets/js/autre.js';
        for (const f of ['un.js', 'deux.js']) charger(f);`);
    assert.ok(r.lit.has('MH.absent') && r.lit.has('MH.parAlias'));
    for (const p of ['MH.a', 'MH.b', 'MH.c', 'UserData.file']) assert.ok(r.pose.has(p), p);
    assert.deepStrictEqual([...r.charge], ['assets/js/autre.js', 'assets/js/un.js', 'assets/js/deux.js']);
});
