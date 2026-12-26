// ============================================================
// test/unit/mobile/sources-du-telephone.test.js — toutes les sources, sans PC
// ------------------------------------------------------------
// Sur le téléphone, seule MangaDex apparaissait alors que treize sources
// étaient dans le paquet : la page demandait la liste dès son ouverture, bien
// avant que les extensions soient lues, et n'en redemandait jamais d'autre.
// Quatre bibliothèques de romans ne rendaient aucun titre, et aucun chapitre
// de roman ne pouvait s'ouvrir. Ces tests JOUENT le parcours, avec de fausses
// extensions et un réseau factice.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createHash, webcrypto } = require('crypto');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const MOTEUR = lire('web', 'assets', 'js', 'sources-embarquees.js');
const API_JS = lire('web', 'assets', 'js', 'api.js');
const ADAPTATEUR = lire('web', 'assets', 'js', 'extensions-navigateur.js');
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const simple = (x) => JSON.parse(JSON.stringify(x));

/** Une extension de roman, telle que le dépôt les écrit. */
const ROMANS = `module.exports = { id: 'romans', name: 'Romans', lang: 'en', type: 'novel', version: '2.1.0',
    baseUrl: 'https://romans.example', imageHosts: ['romans.example'], capabilities: ['popular', 'search'],
    async popular(p) { return { total: 1, results: [{ id: 'r1', title: 'Un roman', tags: [], recu: p }] }; },
    async search(p) { return { total: 2, results: [{ id: 'r1', title: 'Gardé', tags: ['Drame'], recu: p }, { id: 'r2', title: 'Retiré', tags: ['Horreur'] }] }; },
    async getManga(id) { return { id, title: 'Un roman' }; },
    async getChapters() { return [{ id: 'c1' }]; },
    async getText(id) { return { title: 'Chapitre ' + id, html: '<p>Il pleuvait.</p>' }; } };`;
const ADULTE = "module.exports = { id: 'adulte', name: 'Adulte', lang: 'fr', nsfw: true, capabilities: ['search'], async search() { throw new Error('Panne'); }, async popular() { return { results: [] }; }, async getManga() { return {}; }, async getChapters() { return []; }, async getPages() { return []; } };";

/** Le téléphone : les fichiers du paquet arrivent après `delai` ms. */
function telephone({ delai = 20, fichiers = { romans: ROMANS, adulte: ADULTE }, empreintes, api = false, adaptateur = true } = {}) {
    const dom = new JSDOM(`<!doctype html><html><body><script data-extensions="${Object.keys(fichiers)}"></script></body></html>`,
        { url: 'https://localhost/index.html', runScripts: 'outside-only' });
    const w = dom.window;
    Object.defineProperty(w, 'crypto', { value: webcrypto, configurable: true });
    w.TextEncoder = TextEncoder;
    w.console = { log() {}, warn() {}, error() {} };
    const hashes = empreintes || Object.fromEntries(Object.entries(fichiers).map(([id, s]) => [id, createHash('sha256').update(s).digest('hex')]));
    w.fetch = async (url) => {
        await pause(delai);
        const id = /^extensions\/([^/]+)\/index\.js$/.exec(url)?.[1];
        if (url === 'extensions/hashes.json') return { ok: true, json: async () => hashes };
        if (id) return { ok: true, text: async () => fichiers[id] };
        return { ok: true, json: async () => ({ total: 0, data: [] }), text: async () => '{}' };
    };
    if (adaptateur) w.INKO_EXTENSIONS = { charger: (id, src) => { const m = { exports: {} }; new Function('module', src)(m); return m.exports; } };
    w.INKO_AUTONOME = true;
    w.eval(MOTEUR);
    if (api) w.eval(API_JS + '\n;window.API = window.API || API;');
    return w;
}

test('la liste attend les extensions au lieu de rendre MangaDex seule', async () => {
    const w = telephone(), liste = simple(await w.INKO_SOURCES_EMBARQUEES.repondre('/sources'));
    assert.deepEqual(liste.map((s) => s.id), ['mangadex', 'romans', 'adulte']);
    const [mangadex, romans, adulte] = liste;
    assert.ok(mangadex.capabilities.includes('search'), 'sans quoi les pages écartent MangaDex de la recherche');
    assert.equal(mangadex.contenu, 'mixte');
    assert.equal(romans.type, 'novel', 'sans quoi un roman s’ouvre dans le lecteur d’images');
    assert.deepEqual([romans.version, romans.imageHosts, romans.contenu], ['2.1.0', ['romans.example'], 'sur']);
    assert.deepEqual([adulte.nsfw, adulte.contenu, adulte.type], [true, 'adulte', 'manga']);
});

test('chaque source annoncée porte les mêmes champs que celles du hub', async () => {
    const [une] = await telephone().INKO_SOURCES_EMBARQUEES.repondre('/sources');
    const hub = /function manifest\(\) \{([\s\S]*?)\n\}/.exec(lire('server', 'extensions', 'loader.js'));
    assert.ok(hub, 'manifest() doit être lisible');
    for (const [, champ] of hub[1].matchAll(/^ {8}(\w+):/gm)) assert.ok(champ in une, `champ absent sur le téléphone : ${champ}`);
});

test('un chapitre de roman s’ouvre sans PC', async () => {
    const r = await telephone().INKO_SOURCES_EMBARQUEES.repondre('/sources/romans/chapters/c1/text');
    assert.equal(r.html, '<p>Il pleuvait.</p>');
});

test('la source choisie est gardée pendant que le paquet se charge', async () => {
    const w = telephone({ api: true });
    assert.equal(w.API.sources.current, 'mangadex', 'sans choix : la source qui répond toujours à un téléphone');
    w.localStorage.setItem('mh_source', 'romans');
    w.API.sources.current = 'romans';
    assert.equal(w.API.sources.current, 'romans', 'elle retombait sur MangaDex jusqu’à la fin du chargement');
    const r = await w.API.mangas.popular({ limit: 5 });
    assert.equal(r.results[0].title, 'Un roman');
    assert.equal(r.results[0].recu.limit, 5);
    w.API.sources.current = 'inconnue';
    assert.equal(w.API.sources.current, 'mangadex');
});

test('la source écrite dans l’adresse d’une série n’est jamais remplacée (MOB-15)', () => {
    // Série de la bibliothèque, venue d'une source que ce téléphone n'a pas :
    // elle s'ouvrait chez MangaDex, « 0 chapitre ».
    const w = telephone({ api: true });
    w.history.replaceState(null, '', '/serie.html?id=7&source=autre');
    w.API.sources.current = 'autre';
    assert.equal(w.API.sources.current, 'autre');
});

test('les fichiers du téléphone ont la forme que « Mes fichiers » sait lire (MOB-15)', async () => {
    const w = telephone({ api: true });
    w.INKO_FICHIERS_LOCAUX = { lister: async () => [{ id: 'l1', title: 'Un livre' }] };
    const r = simple(await w.API.local.list());
    assert.deepEqual(r, { items: [{ id: 'l1', title: 'Un livre' }], quota: null });
});

test('ouvrir une série d’une autre source ne change pas celle du catalogue', () => {
    const w = telephone({ api: true });
    w.API.sources.current = 'mangadex';
    w.API.sources.pourLaPage('romans');
    assert.equal(w.API.sources.current, 'romans', 'la page parle à la source de la série');
    assert.equal(w.localStorage.getItem('mh_source'), 'mangadex', 'le choix gardé n’a pas bougé');
    w.API.sources.current = 'mangadex';
    assert.equal(w.API.sources.current, 'mangadex', 'choisir une source l’emporte');
});

test('les filtres et les genres exclus arrivent à la source, comme sur le hub', async () => {
    const r = simple(await telephone().INKO_SOURCES_EMBARQUEES.repondre('/sources/romans/mangas/search?q=pluie&limit=10&status=fini&excludedTags=horreur'));
    assert.deepEqual(r.results.map((m) => m.title), ['Gardé']);
    assert.equal(r.results[0].recu.q, 'pluie');
    assert.equal(r.results[0].recu.filters.status, 'fini');
});

test('« Rechercher partout » interroge toutes les sources, et une panne n’arrête pas les autres', async () => {
    const r = simple(await telephone().INKO_SOURCES_EMBARQUEES.repondre('/search-all?q=pluie&limit=1'));
    assert.deepEqual(r.groups.map((g) => [g.source, g.items.length, g.error || '']), [['mangadex', 0, ''], ['romans', 1, ''], ['adulte', 0, 'Panne']]);
});

test('une source en panne le dit avec son nom, jamais avec un message de machine', async () => {
    const w = telephone({ fichiers: { romans: ROMANS } }), M = w.INKO_SOURCES_EMBARQUEES;
    await M.pret;
    const s = M.parId('romans');
    const dire = async (err, enLigne = true) => {
        Object.defineProperty(w.navigator, 'onLine', { value: enLigne, configurable: true });
        s.popular = async () => { throw err; };
        return M.repondre('/sources/romans/mangas/popular').then(() => assert.fail('la panne doit remonter'), (e) => e);
    };
    const refuse = await dire(Object.assign(new Error('Requête refusée (403)'), { response: { status: 403 } }));
    assert.deepEqual([refuse.status, refuse.sourceNom], [502, 'Romans']);
    assert.match(refuse.message, /refuse l’accès/);
    assert.equal((await dire(new Error('Command failed: curl (HTTP 429)'))).status, 429);
    for (const m of ['Failed to fetch', '"[object Object]" is not valid JSON', 'Command failed: curl -s https://x']) {
        assert.doesNotMatch((await dire(new Error(m))).message, /fetch|JSON|curl|http/i);
    }
    assert.equal((await dire(new Error('Le site a changé d’adresse.'))).message, 'Le site a changé d’adresse.');
    const coupe = await dire(new Error('Failed to fetch'), false);
    assert.equal(coupe.horsLigne, true);
});

test('une extension modifiée est écartée, les autres restent', async () => {
    const bonne = createHash('sha256').update(ROMANS).digest('hex');
    const w = telephone({ empreintes: { romans: bonne, adulte: 'f'.repeat(64) } });
    assert.deepEqual(simple(await w.INKO_SOURCES_EMBARQUEES.repondre('/sources')).map((s) => s.id), ['mangadex', 'romans']);
});

test('sans l’adaptateur, la liste répond quand même', async () => {
    const w = telephone({ adaptateur: false });
    assert.equal((await w.INKO_SOURCES_EMBARQUEES.repondre('/sources')).length, 1);
});

// ── Le corps des réponses ───────────────────────────────────

/** Une extension qui lit une adresse et rend ce qu'axios lui a donné. */
const LECTRICE = `const axios = require('axios');
    module.exports = { id: 'lectrice', name: 'L', capabilities: [], async popular() { return {}; }, async getManga(o) { return (await axios.get('https://exemple.test/a', o)).data; }, async getChapters() { return []; } };`;
function lectrice(donnees, { natif = true, strict = false, statut = 200 } = {}) {
    const w = new JSDOM('<!doctype html>', { url: 'https://localhost/', runScripts: 'outside-only' }).window;
    const vus = [];
    w.console = { log() {}, warn() {}, error() {} };
    if (natif) w.Capacitor = { Plugins: { CapacitorHttp: { request: async (c) => { vus.push(c); return { status: statut, data: donnees, headers: { 'Retry-After': '3' } }; } } } };
    else w.fetch = async (u) => { vus.push(u); return { ok: true, status: 200, text: async () => donnees }; };
    if (strict) w.MH = { modeStrict: () => true };
    w.eval(ADAPTATEUR);
    return { ext: w.INKO_EXTENSIONS.charger('lectrice', LECTRICE), vus };
}

test('un JSON décodé par Android redevient du texte quand l’extension en demande', async () => {
    const { ext } = lectrice({ total: 3 });
    assert.equal(await ext.getManga({ responseType: 'text' }), '{"total":3}');
    assert.deepEqual(simple(await ext.getManga({})), { total: 3 });
});

test('les paramètres d’une demande partent dans l’adresse, comme avec axios', async () => {
    const { ext, vus } = lectrice('ok');
    await ext.getManga({ params: { q: 'un deux', page: 2, lang: ['fr', 'en'], vide: null } });
    assert.equal(vus[0].url, 'https://exemple.test/a?q=un+deux&page=2&lang%5B%5D=fr&lang%5B%5D=en');
});

test('un JSON reçu en texte est décodé, une page web reste une page web', async () => {
    assert.deepEqual(simple(await lectrice('{"a":1}', { natif: false }).ext.getManga({})), { a: 1 });
    assert.equal(await lectrice('{"a":1}', { natif: false }).ext.getManga({ responseType: 'text' }), '{"a":1}');
    assert.equal(await lectrice('<p>12</p>').ext.getManga({}), '<p>12</p>');
});

test('une extension qui veut lire le refus elle-même le reçoit, avec le délai annoncé', async () => {
    const { ext } = lectrice('trop vite', { statut: 429 });
    assert.equal(await ext.getManga({ validateStatus: () => true }), 'trop vite');
    await assert.rejects(ext.getManga({}), (e) => e.response.status === 429 && e.response.headers['retry-after'] === '3');
});

test('en mode strict, aucune extension ne contacte sa source depuis le téléphone', async () => {
    const { ext, vus } = lectrice({}, { strict: true });
    await assert.rejects(ext.getManga({}), /Mode strict/);
    assert.equal(vus.length, 0);
});

// ── Les liens qu'on donne ───────────────────────────────────

test('un lien partagé part du PC, jamais du téléphone lui-même', () => {
    const w = telephone({ api: true });
    assert.equal(w.API.lien('serie.html?id=1'), '', 'sans PC, aucune adresse ne marcherait ailleurs');
    w.INKO_HUB = 'http://192.168.1.20:3000';
    assert.equal(w.API.lien('serie.html?id=1'), 'http://192.168.1.20:3000/serie.html?id=1');
    assert.equal(w.API.lien(), 'http://192.168.1.20:3000/index.html');
    w.INKO_AUTONOME = false;
    assert.equal(w.API.lien('serie.html?id=1'), 'https://localhost/serie.html?id=1');
});
