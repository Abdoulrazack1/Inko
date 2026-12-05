// EXT-16 : les tâches de fond gardent un écart minimal entre deux appels à
// une même source ; ce qui est attendu à l'écran n'est jamais retardé.
'use strict';
process.env.SOURCE_ESPACEMENT_FOND_MS = '120';
const { test } = require('node:test');
const assert = require('node:assert');
const o = require('../lib/ordonnanceur');

test('un scan de fond n’envoie plus ses requêtes en rafale', async () => {
    const departs = [];
    await Promise.all(Array.from({ length: 4 }, () =>
        o.planifier('poli-a', 'normale', async () => { departs.push(Date.now()); }, { patient: true })));
    const ecarts = departs.slice(1).map((t, i) => t - departs[i]);
    assert.ok(ecarts.every(e => e >= 110), `écarts ${ecarts.join(', ')} ms : au moins ${o.ESPACEMENT_FOND} ms attendus`);
});

test('une requête à l’écran passe sans attendre le plancher du fond', async () => {
    const fond = Array.from({ length: 3 }, () =>
        o.planifier('poli-b', 'normale', async () => {}, { patient: true }));
    const t0 = Date.now();
    await o.planifier('poli-b', 'haute', async () => {});
    assert.ok(Date.now() - t0 < 60, `la lecture a attendu ${Date.now() - t0} ms`);
    await Promise.all(fond);
});

test('deux sources différentes ne s’attendent pas', async () => {
    const t0 = Date.now();
    await Promise.all(['poli-c', 'poli-d', 'poli-e'].map(id =>
        o.planifier(id, 'normale', async () => {}, { patient: true })));
    assert.ok(Date.now() - t0 < 60);
});
