// FEA-08 : une source qui ne donne plus rien depuis une semaine propose de
// migrer ses séries — sans crier au loup quand c'est le PC qui dormait.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'sources-mortes.js'), 'utf8');

function charger() {
    const magasin = new Map();
    const localStorage = {
        getItem: (k) => (magasin.has(k) ? magasin.get(k) : null),
        setItem: (k, v) => magasin.set(k, String(v)),
    };
    const window = { MH: {} };
    new Function('window', 'localStorage', SRC)(window, localStorage);
    return window.MH.sourcesMortes;
}

const J = 86400000;
const MAINTENANT = Date.parse('2026-11-24T22:00:00Z');
const il_y_a = (jours) => new Date(MAINTENANT - jours * J).toISOString();
const serie = (source, checkedAt, extra = {}) => ({
    mangaId: source + '-' + Math.random().toString(36).slice(2), source, title: 'T',
    status: 'reading', notify: true, addedAt: il_y_a(200), checkedAt, ...extra,
});

test('le cas du 24 novembre : SushiScan muette depuis 13 jours, WeebCentral vérifiée ce soir', () => {
    const M = charger();
    const favs = [
        serie('weebcentral', il_y_a(0.1)), serie('weebcentral', il_y_a(0.2)),
        serie('sushiscan', il_y_a(13.4)), serie('sushiscan', il_y_a(20)), serie('sushiscan', null),
        serie('chireads', null),                       // jamais vérifiée avec succès
    ];
    const r = M.sourcesMortes(favs, { maintenant: MAINTENANT });
    assert.deepStrictEqual(r.map(m => [m.source, m.series.length, m.raison]), [
        ['sushiscan', 3, 'muette'], ['chireads', 1, 'muette'],
    ]);
    assert.strictEqual(r[0].jours, 13);
    assert.strictEqual(r[1].jours, 200, 'sans aucun succès, on compte depuis l’ajout');
    assert.strictEqual(M.phrase(r[0], 'SushiScan'),
        'SushiScan ne donne plus de chapitres pour tes séries depuis 13 jours : 3 séries en dépendent.');
});

test('PC éteint dix jours : aucun scan récent, aucune alerte', () => {
    const M = charger();
    const favs = [serie('weebcentral', il_y_a(10)), serie('sushiscan', il_y_a(25))];
    assert.deepStrictEqual(M.sourcesMortes(favs, { maintenant: MAINTENANT }), []);
});

test('… sauf si le serveur voit la source échouer en ce moment', () => {
    const M = charger();
    const favs = [serie('sushiscan', il_y_a(25))];
    const sante = [{ id: 'sushiscan', okAt: null, streak: 4, pauseMs: 30000 }];
    const r = M.sourcesMortes(favs, { maintenant: MAINTENANT, sante });
    assert.deepStrictEqual(r.map(m => m.source), ['sushiscan']);
});

test('une source qui a répondu récemment au serveur est vivante', () => {
    const M = charger();
    const favs = [serie('weebcentral', il_y_a(0.1)), serie('sushiscan', il_y_a(25))];
    const sante = [{ id: 'sushiscan', okAt: MAINTENANT - 3600000, streak: 0 }];
    assert.deepStrictEqual(M.sourcesMortes(favs, { maintenant: MAINTENANT, sante }), []);
});

test('les séries que le scan n’examine pas ne comptent pas comme muettes', () => {
    const M = charger();
    const favs = [
        serie('weebcentral', il_y_a(0.1)),
        serie('mangadex', il_y_a(90), { status: 'completed' }),
        serie('mangadex', il_y_a(90), { status: 'dropped' }),
        serie('novelbin', il_y_a(90), { notify: false }),
    ];
    assert.deepStrictEqual(M.sourcesMortes(favs, { maintenant: MAINTENANT }), []);
});

test('ajoutée il y a trois jours et pas encore vérifiée : trop tôt pour conclure', () => {
    const M = charger();
    const favs = [serie('weebcentral', il_y_a(0.1)), serie('chireads', null, { addedAt: il_y_a(3) })];
    assert.deepStrictEqual(M.sourcesMortes(favs, { maintenant: MAINTENANT }), []);
});

test('une source désinstallée est signalée tout de suite, même ses séries terminées', () => {
    const M = charger();
    const favs = [serie('weebcentral', il_y_a(0.1)), serie('ancienne', il_y_a(1), { status: 'completed' })];
    const r = M.sourcesMortes(favs, { maintenant: MAINTENANT, connues: ['weebcentral'] });
    assert.deepStrictEqual(r.map(m => [m.source, m.raison]), [['ancienne', 'absente']]);
    assert.strictEqual(M.phrase(r[0], 'ancienne'), 'La source « ancienne » n’est plus installée : 1 série en dépend.');
    // Liste des sources inconnue (hub muet) : on ne conclut rien.
    assert.deepStrictEqual(M.sourcesMortes(favs, { maintenant: MAINTENANT, connues: null }), []);
});

test('« Plus tard » repousse la proposition d’une semaine, source par source', () => {
    const M = charger();
    const t0 = Date.now();
    M.remettre('sushiscan', t0);
    assert.strictEqual(M.repoussee('sushiscan', t0 + 6 * J), true);
    assert.strictEqual(M.repoussee('sushiscan', t0 + 8 * J), false);
    assert.strictEqual(M.repoussee('chireads', t0), false);
});

test('la page charge le module et la bibliothèque l’appelle', () => {
    const module = fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'sources-mortes.js'), 'utf8');
    assert.match(module, /charger\('assets\/js\/migration\.js'\);[^\n]*\n\s*MH\.migrerEnMasse\(/,
        'le bouton appelle MH.migrerEnMasse : il amène migration.js avant');
    const js = fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'bibliotheque.js'), 'utf8');
    assert.match(js, /charger\('assets\/js\/sources-mortes\.js'\)\s*\.then\(\(\) => MH\.sourcesMortes\.signaler\(/);
});
