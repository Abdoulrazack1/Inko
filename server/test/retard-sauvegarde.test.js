// SAU-05 : prévenir quand aucune sauvegarde récente n'existe, jamais à tort.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { retardSauvegarde } = require('../lib/backup');

const J = 86400_000, maintenant = Date.parse('2026-12-13T12:00:00Z');
const copie = (jours, avant = null) => ({ at: new Date(maintenant - jours * J), avant });
const r = (o) => retardSauvegarde({ maintenant, depuis: 3600, ...o });

test('récente : rien ; ancienne : le nombre de jours ; aucune : null', () => {
    assert.equal(r({ liste: [copie(2), copie(20)] }), false);
    assert.deepEqual(r({ liste: [copie(9)] }), { jours: 9 });
    assert.deepEqual(r({ liste: [] }), { jours: null });
});
test('un instantané « avant retrait » ne compte pas comme une sauvegarde', () => {
    assert.deepEqual(r({ liste: [copie(0, 'retrait'), copie(30)] }), { jours: 30 });
});
test('serveur qui vient de démarrer : la passe automatique n’a pas encore eu lieu', () => {
    assert.equal(r({ liste: [copie(30)], depuis: 60 }), false);
    const avant = process.env.DISABLE_BACKUPS;
    process.env.DISABLE_BACKUPS = '1';
    try { assert.deepEqual(r({ liste: [copie(30)], depuis: 60 }), { jours: 30 }, 'désactivée : elle ne viendra pas'); } finally {
        if (avant === undefined) delete process.env.DISABLE_BACKUPS; else process.env.DISABLE_BACKUPS = avant;
    }
});
