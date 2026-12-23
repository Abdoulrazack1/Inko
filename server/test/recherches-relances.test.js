// DEC-08 — les recherches enregistrées, relancées par le hub.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { passer, fusionner } = require('../lib/recherches-relances');

const JOUR = 24 * 3600e3;
const T0 = Date.parse('2026-12-20T08:00:00Z');
const SOURCES = { mangadex: { id: 'mangadex', type: 'manga' }, roman: { id: 'roman', type: 'novel' }, rouge: { id: 'rouge', type: 'manga', nsfw: true } };

/** Une base réduite à ce que lit et écrit la relance. */
function faussesTables(comptes) {
    const etats = new Map();   // « compte|recherche » → ligne
    return {
        etats,
        query: async (sql, p = []) => {
            if (/FROM user_settings/.test(sql)) {
                return [comptes.filter((c) => !/AND s\.user_id/.test(sql) || c.id === p[0])
                    .map((c) => ({ user_id: c.id, data: JSON.stringify({ userdata: { recherches: c.recherches } }) }))];
            }
            if (/^SELECT recherche_id/.test(sql)) return [[...etats.values()].filter((e) => e.user_id === p[0])];
            if (/^DELETE/.test(sql)) { for (const id of p[1]) etats.delete(p[0] + '|' + id); return [{}]; }
            if (/^INSERT INTO recherches_relances/.test(sql)) {
                etats.set(p[0] + '|' + p[1], { user_id: p[0], recherche_id: p[1], vus: p[2], sources: p[3], verifie_ms: p[4] });
                return [{}];
            }
            throw new Error('requête inattendue : ' + sql);
        },
    };
}
const groupe = (source, items, plus = {}) => ({ source, sourceName: source, lang: 'fr', items, ...plus });
function monter(comptes, catalogue) {
    const pool = faussesTables(comptes), envois = [], cherches = [];
    return {
        pool, envois, cherches,
        passer: (maintenant, plus = {}) => passer({
            pool, maintenant, sourceDe: (id) => SOURCES[id] || null, controleDe: async () => null,
            chercher: async (q) => { cherches.push(q); return catalogue(q); },
            notifier: async (u, n) => envois.push([u, n.title, n.body, n.link]), ...plus,
        }),
    };
}

test('le premier passage note l’existant, le suivant n’annonce que le neuf, une fois par jour', async () => {
    let items = [{ id: 1, title: 'A', status: 'completed' }, { id: 2, title: 'B', status: 'ongoing' }];
    const m = monter([{ id: 7, recherches: [{ id: 'r1', nom: 'Terminés', q: 'berserk', type: 'all', statut: 'completed', filtres: '', alerte: true }] }],
        () => [groupe('mangadex', items)]);
    assert.deepStrictEqual(await m.passer(T0), { relancees: 1, envoyees: 0 });
    items = [...items, { id: 3, title: 'C', status: 'completed' }, { id: 4, title: 'D', status: 'ongoing' }];
    assert.deepStrictEqual(await m.passer(T0 + 3600e3), { relancees: 0, envoyees: 0 }, 'moins d’un jour après : rien');
    assert.deepStrictEqual(await m.passer(T0 + JOUR), { relancees: 1, envoyees: 1 });
    assert.deepStrictEqual(m.envois, [[7, '« Terminés » : 1 nouveauté', 'C', '/recherche.html?q=berserk&st=completed']]);
    assert.deepStrictEqual(await m.passer(T0 + 2 * JOUR), { relancees: 1, envoyees: 0 }, 'déjà annoncé');
});

test('une source qui répond pour la première fois se note sans s’annoncer', async () => {
    let groupes = [groupe('mangadex', [{ id: 1, title: 'A' }]), groupe('roman', [], { error: 'en panne' })];
    const m = monter([{ id: 1, recherches: [{ id: 'r1', nom: 'x', q: 'x', alerte: true }] }], () => groupes);
    await m.passer(T0);
    groupes = [groupe('mangadex', [{ id: 1, title: 'A' }]), groupe('roman', [{ id: 9, title: 'Ancien' }])];
    assert.strictEqual((await m.passer(T0 + JOUR)).envoyees, 0, 'revenue de panne : son catalogue n’est pas neuf');
    groupes = [groupe('mangadex', [{ id: 1, title: 'A' }]), groupe('roman', [{ id: 9, title: 'Ancien' }, { id: 10, title: 'Neuf' }])];
    assert.strictEqual((await m.passer(T0 + 2 * JOUR)).envoyees, 1);
    assert.strictEqual(m.envois[0][2], 'Neuf');
});

test('une recherche large n’annonce pas chaque jour ce qu’elle avait déjà', async () => {
    const items = Array.from({ length: 900 }, (_, i) => ({ id: i, title: 'T' + i }));
    const m = monter([{ id: 1, recherches: [{ id: 'r1', nom: 'x', q: 'x', alerte: true }] }], () => [groupe('mangadex', items)]);
    await m.passer(T0);
    assert.strictEqual((await m.passer(T0 + JOUR)).envoyees, 0);
    assert.ok([...m.pool.etats.values()][0].vus.length < 12000, 'des empreintes, pas des adresses entières');
});

test('hub sans réseau : rien n’est noté, le passage suivant réessaie', async () => {
    let groupes = [groupe('mangadex', [], { error: 'injoignable' })];
    const m = monter([{ id: 1, recherches: [{ id: 'r1', nom: 'x', q: 'x', alerte: true }] }], () => groupes);
    assert.strictEqual((await m.passer(T0)).relancees, 0);
    groupes = [groupe('mangadex', [{ id: 1, title: 'A' }])];
    assert.strictEqual((await m.passer(T0 + 3600e3)).relancees, 1);
});

test('alerte coupée : rien ; recherche retirée : ce que le hub en savait part avec elle', async () => {
    const comptes = [{ id: 1, recherches: [{ id: 'r1', nom: 'x', q: 'x', alerte: true }, { id: 'r2', nom: 'y', q: 'y', alerte: false }] }];
    const m = monter(comptes, () => [groupe('mangadex', [{ id: 1, title: 'A' }])]);
    await m.passer(T0);
    assert.deepStrictEqual(m.cherches, ['x']);
    assert.strictEqual(m.pool.etats.size, 1);
    comptes[0].recherches = [comptes[0].recherches[1]];
    await m.passer(T0 + JOUR);
    assert.strictEqual(m.pool.etats.size, 0);
});

test('type, genres et auteur se filtrent comme sur la page Recherche', async () => {
    let plus = [];
    const m = monter([{ id: 1, recherches: [
        { id: 'r1', nom: 'Romans', q: 'x', type: 'novel', filtres: 'g=fantasy', alerte: true },
        { id: 'r2', nom: 'Aki Mori', q: 'Aki Mori', filtres: 'au=Aki+Mori', alerte: true }] }],
    (q) => (q === 'x'
        ? [groupe('mangadex', plus.map((t) => ({ id: t, title: t, genres: ['Fantasy'] }))), groupe('roman', plus.map((t) => ({ id: t, title: t, genres: [t === 'E' ? 'Fantasy' : 'Romance'] })))]
        : [groupe('mangadex', plus.map((t) => ({ id: t, title: t, author: t === 'E' ? 'MORI Aki' : 'Ren Sato' })))]));
    await m.passer(T0);
    plus = ['E', 'F'];
    await m.passer(T0 + JOUR);
    assert.deepStrictEqual(m.envois.map((e) => [e[1], e[2]]), [['« Romans » : 1 nouveauté', 'E'], ['Aki Mori : 1 nouvelle œuvre', 'E']]);
});

test('un profil enfant n’est pas prévenu de ce qu’il ne peut pas ouvrir', async () => {
    let plus = [];
    const m = monter([{ id: 1, recherches: [{ id: 'r1', nom: 'x', q: 'x', alerte: true }] }],
        () => [groupe('mangadex', plus), groupe('rouge', plus)]);
    const enfant = { controleDe: async () => ({ classification: 'enfant', sources: null }) };
    await m.passer(T0, enfant);
    plus = [{ id: 1, title: 'Sage' }, { id: 2, title: 'Pas sage', contentRating: 'erotica' }];
    await m.passer(T0 + JOUR, enfant);
    assert.deepStrictEqual(m.envois.map((e) => e[2]), ['Sage']);
});

test('ce que le téléphone avait déjà vu compte aussi, et un seul compte peut être relancé', async () => {
    const f = fusionner({ id: 'r1', vus: ['a'], verifie: 5, sources: ['x'] }, { vus: ['b'], verifie: 9, sources: ['y'] });
    assert.deepStrictEqual([f.vus, f.verifie, f.sources], [['b', 'a'], 9, ['y', 'x']]);
    assert.strictEqual(fusionner({ id: 'r1', vus: [] }, { vus: [], verifie: 1, sources: null }).sources, undefined, 'gardée avant cette règle');
    const r = (id) => ({ id, recherches: [{ id: 'r', nom: 'n' + id, q: 'q' + id, alerte: true }] });
    const m = monter([r(1), r(2)], () => [groupe('mangadex', [])]);
    await m.passer(T0, { userId: 2 });
    assert.deepStrictEqual(m.cherches, ['q2']);
});
