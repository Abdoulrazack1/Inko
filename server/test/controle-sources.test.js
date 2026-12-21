// SRC-11 — le contrôle quotidien des sources.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../lib/controle-sources');

test('classer : réponse, liste vide, erreur', () => {
    assert.deepStrictEqual(C.classer({ count: 3 }, null), { etat: 'ok', cause: null });
    assert.strictEqual(C.classer({ count: 0 }, null).etat, 'vide');
    assert.match(C.classer({ count: 0 }, null).cause, /sans résultat/);
    const p = C.classer(null, new Error('Request failed with status code 403'));
    assert.strictEqual(p.etat, 'panne');
    assert.match(p.cause, /403/);
});

test('changements : une panne dite une seule fois, et le retour dit aussi', () => {
    const ok = (id) => ({ id, nom: id, etat: 'ok' });
    const ko = (id) => ({ id, nom: id, etat: 'panne', cause: 'x' });
    // Premier passage : ce qui est cassé est signalé.
    let ch = C.changements(null, [ok('a'), ko('b')]);
    assert.deepStrictEqual(ch.tombees.map((s) => s.id), ['b']);
    // Toujours cassée le lendemain : rien de neuf.
    ch = C.changements([ok('a'), ko('b')], [ok('a'), ko('b')]);
    assert.deepStrictEqual([ch.tombees.length, ch.revenues.length], [0, 0]);
    // a tombe, b revient.
    ch = C.changements([ok('a'), ko('b')], [ko('a'), ok('b')]);
    assert.deepStrictEqual([ch.tombees.map((s) => s.id), ch.revenues.map((s) => s.id)], [['a'], ['b']]);
});

test('message : une phrase par cas, rien quand rien ne change', () => {
    assert.strictEqual(C.message({ tombees: [], revenues: [] }), null);
    const un = C.message({ tombees: [{ nom: 'SushiScan', cause: 'Le site refuse l’accès (403).' }], revenues: [] });
    assert.strictEqual(un.title, 'La source SushiScan ne répond plus');
    assert.match(un.body, /403/);
    const deux = C.message({ tombees: [{ nom: 'A' }, { nom: 'B' }], revenues: [{ nom: 'C' }] });
    assert.strictEqual(deux.title, '2 sources ne répondent plus');
    assert.match(deux.body, /A, B/);
    assert.match(deux.body, /De nouveau disponible : C/);
    assert.strictEqual(C.message({ tombees: [], revenues: [{ nom: 'C' }] }).title, 'La source C répond de nouveau');
});

test('controler : les sources une par une, jamais en parallèle', async () => {
    let actives = 0, max = 0;
    const tester = async (s) => {
        actives++; max = Math.max(max, actives);
        await new Promise((r) => setTimeout(r, 5));
        actives--;
        if (s.id === 'b') throw new Error('getaddrinfo ENOTFOUND b.example');
        return { count: s.id === 'c' ? 0 : 1 };
    };
    const r = await C.controler({ sources: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }], tester });
    assert.strictEqual(max, 1);
    assert.deepStrictEqual(r.sources.map((s) => [s.id, s.etat]), [['a', 'ok'], ['b', 'panne'], ['c', 'vide']]);
    assert.match(r.sources[1].cause, /nom de domaine/);
});

test('passer : rapport gardé, administrateurs prévenus d’une panne nouvelle seulement', async () => {
    const reglages = new Map();
    const pool = {
        async query(sql, p) {
            if (/^SELECT v FROM app_settings/.test(sql)) return [[reglages.has(p[0]) ? { v: reglages.get(p[0]) } : undefined]];
            if (/^INSERT INTO app_settings/.test(sql)) { reglages.set(p[0], p[1]); return [{}]; }
            if (/FROM users WHERE role = 'admin'/.test(sql)) return [[{ id: 1 }, { id: 7 }]];
            throw new Error('requête inattendue : ' + sql);
        },
    };
    const envoyees = [];
    const notifier = async (uid, n) => { envoyees.push([uid, n.type, n.title]); };
    let panne = true;
    const sources = [{ id: 'x', name: 'X' }];
    const tester = async () => { if (panne) throw new Error('timeout of 15000ms exceeded'); return { count: 2 }; };

    await C.passer({ pool, sources, tester, notifier });
    assert.deepStrictEqual(envoyees, [[1, 'source', 'La source X ne répond plus'], [7, 'source', 'La source X ne répond plus']]);
    assert.strictEqual(JSON.parse(reglages.get(C.CLE)).sources[0].etat, 'panne');

    envoyees.length = 0;
    await C.passer({ pool, sources, tester, notifier });
    assert.deepStrictEqual(envoyees, []);                       // toujours en panne : pas redit

    panne = false;
    await C.passer({ pool, sources, tester, notifier });
    assert.deepStrictEqual(envoyees.map((e) => e[2]), ['La source X répond de nouveau', 'La source X répond de nouveau']);
    assert.strictEqual((await C.lire(pool)).sources[0].etat, 'ok');
});

test('servirLancement : répond tout de suite, sans attendre les sources', async () => {
    // Un passage déjà en route sur une source qui tarde : la demande s'y joint.
    let finir;
    const lente = new Promise((r) => { finir = () => r({ count: 1 }); });
    const pool = { query: async () => [[undefined]] };
    const passage = C.passer({ pool, sources: [{ id: 'x', name: 'X' }], tester: () => lente, notifier: async () => {} });
    const res = { status(c) { this.code = c; return this; }, json(j) { this.corps = j; } };
    C.servirLancement({}, res);
    assert.strictEqual(res.code, 202);
    assert.deepStrictEqual(res.corps, { enCours: true });
    finir();
    assert.strictEqual((await passage).sources[0].etat, 'ok');
});
