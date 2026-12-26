// API-03 : les listes de catalogue sont servies sans attendre la source
// (stale-while-revalidate), survivent au redémarrage, et une source en panne
// ne vide plus l'accueil.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.NODE_ENV = 'test';
process.env.LIST_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-listes-'));

const { test, after } = require('node:test');
const assert = require('node:assert');
const L = require('../lib/listes-cache');

after(() => { fs.rmSync(process.env.LIST_CACHE_DIR, { recursive: true, force: true }); });

const attendre = (ms) => new Promise(r => setTimeout(r, ms));

test('absente : on attend la source une fois, même pour des demandes simultanées', async () => {
    L._vider();
    let appels = 0;
    const produire = async () => { appels++; await attendre(30); return { results: [{ id: 'a' }] }; };
    const [r1, r2] = await Promise.all([L.servir('k1', produire), L.servir('k1', produire)]);
    assert.strictEqual(appels, 1);
    assert.strictEqual(r1.etat, 'MISS');
    assert.deepStrictEqual(r2.valeur, { results: [{ id: 'a' }] });
    const r3 = await L.servir('k1', produire);
    assert.strictEqual(r3.etat, 'HIT');
    assert.strictEqual(appels, 1);
});

test('périmée : servie tout de suite, rafraîchie derrière', async () => {
    L._vider();
    await L.servir('k2', async () => ({ results: [{ id: 'vieux' }] }));
    let lacher;
    const lente = () => new Promise(r => { lacher = () => r({ results: [{ id: 'neuf' }] }); });
    const t0 = Date.now();
    const r = await L.servir('k2', lente, { frais: 0 });
    assert.ok(Date.now() - t0 < 50, 'la liste périmée ne doit pas attendre la source');
    assert.strictEqual(r.etat, 'STALE');
    assert.deepStrictEqual(r.valeur.results[0].id, 'vieux');
    lacher();
    await attendre(20);
    const apres = await L.servir('k2', lente);
    assert.strictEqual(apres.etat, 'HIT');
    assert.strictEqual(apres.valeur.results[0].id, 'neuf');
});

test('source en panne : la dernière liste connue reste servie', async () => {
    L._vider();
    await L.servir('k3', async () => ({ results: [{ id: 'ok' }] }));
    const panne = async () => { throw Object.assign(new Error('HTTP 503'), { status: 503 }); };
    const r = await L.servir('k3', panne, { frais: 0 });
    assert.strictEqual(r.etat, 'STALE');
    assert.strictEqual(r.valeur.results[0].id, 'ok');
});

test('sans liste connue, la panne remonte comme avant', async () => {
    L._vider();
    await assert.rejects(L.servir('k4', async () => { throw new Error('HTTP 503'); }), /503/);
});

test('une liste vide n’est jamais gardée', async () => {
    L._vider();
    let n = 0;
    const vide = async () => { n++; return { results: [] }; };
    await L.servir('k5', vide);
    const r = await L.servir('k5', vide);
    assert.strictEqual(r.etat, 'MISS');
    assert.strictEqual(n, 2);
});

test('la copie disque survit au redémarrage', async () => {
    L._vider();
    await L.servir('k6', async () => ({ results: [{ id: 'persistant' }] }));
    await attendre(20);
    L._vider();   // « redémarrage » : la mémoire est vide
    const r = await L.servir('k6', async () => { throw new Error('ne doit pas être appelée'); });
    assert.strictEqual(r.etat, 'HIT');
    assert.strictEqual(r.valeur.results[0].id, 'persistant');
});

test('la clé ignore les paramètres volatils et l’ordre', () => {
    assert.strictEqual(L.cleDe('s', 'populaires', { limit: '20', page: '2', prio: 'haute', _: '123' }),
        L.cleDe('s', 'populaires', { page: '2', limit: '20' }));
    assert.notStrictEqual(L.cleDe('s', 'populaires', { page: '1' }), L.cleDe('s', 'populaires', { page: '2' }));
    assert.notStrictEqual(L.cleDe('s', 'populaires', {}), L.cleDe('s', 'nouveautes', {}));
});

test('le contrôleur sert les populaires depuis le cache et le dit', async () => {
    L._vider();
    const loader = require('../extensions/loader');
    const vrai = loader.get;
    let appels = 0;
    loader.get = (id) => (id === 'fausseliste' ? {
        id: 'fausseliste', name: 'Fausse', capabilities: ['popular'],
        async popular() { appels++; return { results: [{ id: 'p1', title: 'Un' }] }; },
    } : vrai(id));
    const M = require('../controllers/manga.controller');
    const appeler = () => new Promise((ok, ko) => {
        const entetes = {};
        const res = { set(k, v) { entetes[k] = v; return this; }, status() { return this; }, json(b) { ok({ corps: b, entetes }); } };
        M.popular({ query: { source: 'fausseliste', limit: '20' }, params: {}, headers: {} }, res, ko);
    });
    try {
        const a = await appeler();
        const b = await appeler();
        assert.strictEqual(a.entetes['X-Inko-Cache'], 'MISS');
        assert.strictEqual(b.entetes['X-Inko-Cache'], 'HIT');
        assert.strictEqual(b.corps.results[0].id, 'p1');
        assert.strictEqual(appels, 1, 'la source n’est appelée qu’une fois');
    } finally { loader.get = vrai; }
});

test('une liste valable un jour reste servie, périmée, au-delà de 24 h (C8)', async (t) => {
    L._vider();
    const JOUR = 24 * 3600 * 1000, vrai = Date.now;
    t.after(() => { Date.now = vrai; });
    await L.servir('livres', async () => ({ results: [{ id: 'l' }] }), { frais: JOUR });
    await L.servir('scans', async () => ({ results: [{ id: 's' }] }));
    Date.now = () => vrai() + 3 * JOUR;
    const lente = () => new Promise(() => {});
    assert.equal((await L.servir('livres', lente, { frais: JOUR })).etat, 'STALE');
    L._vider();
    assert.equal((await L.servir('livres', lente, { frais: JOUR })).etat, 'STALE', 'la copie sur disque aussi');
    assert.equal((await L.servir('scans', async () => ({ results: [{ id: 'neuf' }] }))).etat, 'MISS');
});

test('les réglages d’une source changent : ses listes s’oublient, pas celles des autres', async () => {
    L._vider();
    const a = L.cleDe('srv1-42', 'populaires', {}), b = L.cleDe('srv1-421', 'populaires', {});
    for (const k of [a, b]) await L.servir(k, async () => ({ results: [{ id: 'x' }] }));
    await L.oublier('srv1-42');
    assert.equal((await L.servir(a, async () => ({ results: [{ id: 'y' }] }))).etat, 'MISS');
    assert.equal((await L.servir(b, async () => ({ results: [] }))).etat, 'HIT');
});
