// CPT-15 — limites par compte : validation, sans base.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Q = require('../lib/quotas-comptes');

test('valider : quota en Mo entier, sources en liste non vide', () => {
    assert.deepStrictEqual(Q.valider({ importsMo: 500 }), { limites: { importsMo: 500 } });
    assert.deepStrictEqual(Q.valider({ importsMo: '' }), { limites: {} });
    assert.strictEqual(Q.valider({ importsMo: 1.5 }).champ, 'importsMo');
    assert.strictEqual(Q.valider({ importsMo: Q.IMPORTS_MAX_MO + 1 }).champ, 'importsMo');
    assert.deepStrictEqual(Q.valider({ sources: ['a', 'a', 'b'] }), { limites: { sources: ['a', 'b'] } });
    assert.deepStrictEqual(Q.valider({ chapitresJour: '0' }), { limites: { chapitresJour: 0 } });
    assert.strictEqual(Q.valider({ chapitresJour: 2.5 }).champ, 'chapitresJour');
    assert.strictEqual(Q.valider({ sources: [] }).champ, 'sources');
    assert.strictEqual(Q.valider({ sources: ['../x'] }).champ, 'sources');
    assert.deepStrictEqual(Q.valider(null), { limites: {} });
});

test('de, quotaImports, sourcesLimitees : lus depuis app_settings, sans prendre les clés étrangères', async () => {
    Q._oublier();
    const pool = { async query() { return [[{ v: JSON.stringify({ 3: { importsMo: 10 }, 4: { sources: ['a'] }, __proto__x: { sources: ['z'] } }) }]]; } };
    assert.deepStrictEqual(await Q.de(3, pool), { importsMo: 10 });
    assert.strictEqual(await Q.quotaImports(3, 2048, pool), 10 * 1024 * 1024);
    assert.strictEqual(await Q.quotaImports(9, 2048, pool), 2048 * 1024 * 1024);
    assert.strictEqual(await Q.sourcesLimitees(pool), true);
    Q._oublier();
});
