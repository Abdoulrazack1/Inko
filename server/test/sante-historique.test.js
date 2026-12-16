// SRC-06 : historique de santé des sources — causes en français, sept jours, dernière panne.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const H = require('../lib/sante-historique');

test('la cause d’une panne se dit en français, sans jargon', () => {
    assert.match(H.cause('Site source indisponible (HTTP 403)'), /refuse l’accès/);
    assert.match(H.cause('Just a moment... Cloudflare'), /vérification/);
    assert.match(H.cause('timeout of 15000ms exceeded'), /pas à temps/);
    assert.match(H.cause('getaddrinfo ENOTFOUND exemple.test'), /domaine/);
    assert.match(H.cause('unable to verify the first certificate'), /certificat/);
    assert.match(H.cause('HTTP 429'), /limite/);
    assert.match(H.cause('', { vide: true }), /structure a sans doute changé/);
    assert.match(H.cause('Quelque chose de neuf'), /^Erreur de la source : Quelque chose de neuf/);
});

test('sept jours glissants, une disponibilité, et la dernière panne', () => {
    const maintenant = Date.UTC(2026, 11, 16, 12, 30);
    const h0 = H.heureDe(maintenant);
    const r = H.resumer([
        { heure: h0, oks: 9, fails: 1, vides: 0, erreur: 'HTTP 403' },          // aujourd'hui
        { heure: h0 - 30, oks: 0, fails: 3, vides: 0, erreur: 'ETIMEDOUT' },      // hier
        { heure: h0 - 24 * 6, oks: 5, fails: 0, vides: 0, erreur: null },        // il y a 6 jours
        { heure: h0 - 24 * 9, oks: 0, fails: 9, vides: 0, erreur: 'trop vieux' }, // hors fenêtre
    ], maintenant);
    assert.strictEqual(r.jours.length, 7);
    assert.deepStrictEqual(r.jours.map((j) => j.dispo), [100, null, null, null, null, 0, 90]);
    assert.strictEqual(r.dispo, 77.8);
    assert.strictEqual(r.dernierePanne.at, h0 * 3600000);
    assert.match(r.dernierePanne.cause, /refuse l’accès/);
    assert.strictEqual(H.resumer([], maintenant).dispo, null);
    assert.strictEqual(H.resumer([], maintenant).dernierePanne, null);
});

test('les événements s’accumulent par source et par heure avant de partir en base', () => {
    H._enAttente.clear();
    const t = Date.UTC(2026, 11, 16, 8, 5);
    H.noter('s1', 'ok', null, t);
    H.noter('s1', 'ok', null, t + 60000);
    H.noter('s1', 'echec', 'HTTP 503', t + 120000);
    H.noter('s1', 'vide', null, t + 3600000);
    H.noter('', 'ok');
    const lots = [...H._enAttente.values()];
    assert.strictEqual(lots.length, 2);
    assert.deepStrictEqual(lots[0], { id: 's1', heure: H.heureDe(t), oks: 2, fails: 1, vides: 0, erreur: 'HTTP 503' });
    assert.strictEqual(lots[1].vides, 1);
    H._enAttente.clear();
});
