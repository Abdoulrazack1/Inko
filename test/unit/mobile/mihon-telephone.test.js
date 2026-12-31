// SRC-13 : les extensions Mihon sur le téléphone. Le module natif est joué par
// un faux greffon ; ici, on vérifie que ses sources deviennent des sources
// d'Inko, et que l'app reliée à un PC montre aussi celles du PC.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const js = (f) => lire('web', 'assets', 'js', f);
const simple = (x) => JSON.parse(JSON.stringify(x));

const FICHE = { url: '/manga/é?x=1/2', titre: 'Yotsuba', couverture: 'https://site.example/c.jpg', auteur: 'A', description: 'D', genres: ['Comédie'], statut: 'ongoing' };

function telephone({ sources, hub = null, pc = {} } = {}) {
    const dom = new JSDOM('<!doctype html><html><body><script data-extensions=""></script></body></html>', { url: 'https://localhost/sources.html', runScripts: 'outside-only' });
    const w = dom.window, appels = [], distants = [];
    w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
    w.console = { log() {}, warn() {}, error() {} };
    const etat = { sources: sources || [{ id: '-42', nom: 'Site', lang: 'fr', recents: true, adresse: 'https://site.example', visible: true, contenu: 'mixte', version: '1.4.2' }, { id: '43', nom: 'Cachée', lang: 'de', visible: false, contenu: 'sur', version: '1' }] };
    w.Capacitor = { Plugins: { InkoMihon: { async demander({ action, donnees }) {
        appels.push({ action, ...donnees });
        if (action === 'sources') return simple(etat);
        if (action === 'page') return { suite: donnees.page < 3, series: Array.from({ length: 15 }, (_, i) => ({ ...FICHE, url: `/m/${donnees.page}-${i}` })) };
        if (action === 'fiche') return FICHE;
        if (action === 'chapitres') return { chapitres: [{ url: '/c/1', nom: 'Chapitre 1', numero: 1, equipe: null, date: null }, { url: '/c/x', nom: 'Hors série', numero: -1, equipe: 'E', date: '2026-01-01T00:00:00Z' }] };
        if (action === 'pages') return { nombre: 2 };
        if (action === 'reglages') return { reglages: [{ cle: 'x:hd', type: 'toggle', libelle: 'HD', aide: '' }], valeurs: { 'x:hd': false } };
        if (action === 'installer') throw new Error('La signature de cette extension n’est pas celle de son dépôt.');
        return {};
    } } } };
    w.INKO_AUTONOME = true;
    if (hub) w.INKO_HUB = hub;
    w.fetch = async (url) => {
        const chemin = String(url).replace(hub + '/api', '').split('?')[0];
        if (hub && String(url).startsWith(hub)) { distants.push(chemin); if (chemin in pc) return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => pc[chemin], text: async () => JSON.stringify(pc[chemin]) }; }
        return { ok: false, status: 503, headers: { get: () => null }, json: async () => ({}), text: async () => '{}' };
    };
    w.INKO_EXTENSIONS = { charger() {} };
    w.eval(js('mihon-telephone.js')); w.eval(js('sources-embarquees.js')); w.eval(js('api.js') + '\n;window.API = window.API || API;'); w.eval(js('api-extensions.js'));
    return { w, appels, etat, distants, moteur: w.INKO_SOURCES_EMBARQUEES };
}

test('les sources visibles d’une extension rejoignent la liste, avec leur contenu', async () => {
    const { w } = telephone(), l = simple(await w.API.sources.list());
    assert.deepEqual(l.map((s) => s.id), ['mangadex', 'tel--42']);
    assert.deepEqual([l[1].contenu, l[1].nsfw, l[1].lang, l[1].type], ['mixte', false, 'fr', 'manga']);
});

test('les pages de Mihon sont découpées à la taille demandée, sans relire deux fois', async () => {
    const { moteur, appels } = telephone();
    const a = await moteur.repondre('/sources/tel--42/mangas/popular?limit=20&offset=0');
    const b = await moteur.repondre('/sources/tel--42/mangas/popular?limit=20&offset=20');
    const c = await moteur.repondre('/sources/tel--42/mangas/popular?limit=20&offset=40');
    assert.deepEqual([a.results.length, b.results.length, c.results.length], [20, 20, 5]);
    assert.deepEqual([a.total > 20, c.total], [true, 45]);
    assert.deepEqual(appels.filter((x) => x.action === 'page').map((x) => x.page), [1, 2, 3]);
});

test('la fiche garde ce que la liste savait quand l’extension ne le redit pas', async () => {
    const { w, moteur } = telephone(), natif = w.Capacitor.Plugins.InkoMihon, avant = natif.demander;
    natif.demander = async (d) => (d.action === 'fiche' ? { url: d.donnees.url, titre: 'Yotsuba', auteur: 'B', genres: [] } : avant(d));
    const [vue] = (await moteur.repondre('/sources/tel--42/mangas/popular?limit=5')).results;
    const f = simple(await moteur.repondre(`/sources/tel--42/mangas/${vue.id}`));
    assert.deepEqual([f.cover, f.description, f.tags, f.author], [vue.cover, 'D', ['Comédie'], 'B']);
});

test('une série, ses chapitres et ses pages : les adresses font l’aller-retour', async () => {
    const { w, moteur, appels } = telephone();
    const r = await moteur.repondre('/sources/tel--42/mangas/search?q=yotsuba');
    const id = r.results[0].id;
    assert.match(id, /^[\w-]+$/);
    assert.match(r.results[0].cover, /^https:\/\/localhost\/_inko_mihon_\/couverture\/-42\/[\w-]+$/);
    assert.equal((await moteur.repondre(`/sources/tel--42/mangas/${id}`)).id, id, 'la fiche garde l’identifiant demandé');
    assert.equal(appels.at(-1).url, '/m/1-0');
    const ch = (await moteur.repondre(`/sources/tel--42/mangas/${id}/chapters`)).results;
    assert.deepEqual(ch.map((c) => c.chapter), [1, 0]);
    const p = await moteur.repondre(`/sources/tel--42/chapters/${encodeURIComponent(ch[0].id)}/pages`);
    assert.deepEqual(simple(appels.at(-1)), { action: 'pages', source: '-42', serie: '/m/1-0', chapitre: '/c/1' });
    assert.equal(p.pages.length, 2);
    assert.match(p.pages[1].url, /\/page\/-42\/[\w-]+\/[\w-]+\/1$/);
    assert.equal(w.INKO_MIHON.attendue('tel-1'), true);
});

test('un refus d’installation arrive tel quel, et une source retirée quitte la liste', async () => {
    const { w, etat } = telephone();
    await w.API.sources.list();
    await assert.rejects(w.API.sources.extensionsAgir('telephone', ['a.b'], 'installer', ['fr']), /La signature/);
    etat.sources = [];
    await w.API.sources.extensionsAgir('telephone', ['a.b'], 'retirer', []);
    assert.deepEqual(simple(await w.API.sources.list()).map((s) => s.id), ['mangadex']);
});

test('mode strict : le téléphone ne contacte pas la source', async () => {
    const { w, moteur, appels } = telephone();
    await moteur.pret;
    w.MH = { modeStrict: () => true };
    await assert.rejects(moteur.repondre('/sources/tel--42/mangas/popular'), (e) => e.code === 'MODE_STRICT');
    assert.equal(appels.some((x) => x.action === 'page'), false);
});

test('reliée à un PC, l’app montre aussi ses sources et sa recherche ; PC éteint, les siennes', async () => {
    const pc = {
        '/sources': [{ id: 'mangadex', name: 'Doublon' }, { id: 'srvabc123-7', name: 'Mihon du PC' }],
        '/search-all': { groups: [{ source: 'mangadex', items: [] }, { source: 'srvabc123-7', items: [{ id: '1', title: 'T', cover: 'https://srvabc123.inko.invalid/c' }] }] },
    };
    const { w } = telephone({ hub: 'http://192.168.1.5:8088', pc });
    assert.deepEqual(simple(await w.API.sources.list()).map((s) => s.name), ['MangaDex', 'Site (FR)', 'Mihon du PC']);
    const g = simple(await w.API.mangas.searchAll('t')).groups;
    assert.deepEqual(g.map((x) => x.source), ['mangadex', 'tel--42', 'srvabc123-7']);
    assert.match(g[2].items[0].cover, /^http:\/\/192\.168\.1\.5:8088\/api\/img\?u=/, 'une image que seul le PC sait servir passe par lui');

    const eteint = telephone({ hub: 'http://192.168.1.5:8088' });
    eteint.w.INKO_HORS_LIGNE = true;
    assert.deepEqual(simple(await eteint.w.API.sources.list()).map((s) => s.id), ['mangadex', 'tel--42']);
    assert.equal(eteint.distants.includes('/sources'), false);
});

test('la carte de la page Sources gère le téléphone, et reliée elle renvoie au PC pour les siennes', async () => {
    const carte = async (hub) => {
        const { w } = telephone({ hub }), boutons = [];
        w.document.body.insertAdjacentHTML('beforeend', '<p id="mihonDetail"></p><div id="mihonActions"></div>');
        await w.INKO_MIHON.peindre((nom) => boutons.push(nom), () => {});
        return [w.document.getElementById('mihonDetail').textContent, boutons];
    };
    const [seule, boutons] = await carte(null), [reliee] = await carte('http://192.168.1.5:8088');
    assert.deepEqual(boutons, ['Parcourir les extensions', 'Gérer']);
    assert.doesNotMatch(seule, /PC/);
    assert.match(reliee, /1 source dans ton catalogue, sur ce téléphone\. Celles de ton PC s’installent depuis le PC/);
});

test('le hub refuse qu’un appareil relié installe un moteur, une extension ou un dépôt (SEC-27)', () => {
    const routes = lire('server', 'routes', 'index.js').split('\n').filter((l) => /^router\.post\s*\('\/instance\/(serveurs\/:id\/(extensions|depots)|moteur-mihon)'/.test(l));
    assert.equal(routes.length, 3);
    for (const l of routes) assert.match(l, /adminRequired, pasDepuisUnAppareil,/);
});

test('le service worker demande deux images d’extension à la fois, et garde les couvertures', async () => {
    const vm = require('node:vm');
    const ecoute = {}, garde = new Map(), attente = [];
    let ouvertes = 0, plus = 0, demandees = 0;
    const cache = { match: async (r) => garde.get(r.url)?.clone(), put: async (r, x) => { garde.set(r.url, x); }, keys: async () => [] };
    const ici = 'http://localhost', partis = new Set(['parti']);
    const self = { location: new URL(ici + '/service-worker.js'), addEventListener: (n, f) => { ecoute[n] = f; }, clients: { get: async (id) => (partis.has(id) ? undefined : { id }) }, skipWaiting() {} };
    vm.runInNewContext(lire('web', 'service-worker.js'), {
        self, URL, Response, console, setTimeout, caches: { open: async () => cache, match: async () => undefined, keys: async () => [] },
        fetch: async () => { demandees++; plus = Math.max(plus, ++ouvertes); await new Promise((f) => { attente.push(f); }); ouvertes--; return new Response('image', { headers: { 'Content-Type': 'image/png' } }); },
    });
    const demander = (chemin, clientId = 'page') => {
        let r;
        ecoute.fetch({ request: { method: 'GET', url: ici + '/_inko_mihon_/' + chemin, destination: 'image', headers: new Headers() }, clientId, respondWith: (p) => { r = p; } });
        return r;
    };
    const souffler = () => new Promise((f) => { setTimeout(f, 5); });
    const toutes = [0, 1, 2, 3].map((i) => demander(`couverture/1/${i}`)), quittee = demander('page/1/a/b/0', 'parti');
    for (let i = 0; i < 6; i++) { await souffler(); attente.splice(0).forEach((f) => f()); }
    assert.deepEqual((await Promise.all(toutes)).map((r) => [r.status, r.headers.get('content-type')]), Array(4).fill([200, 'image/png']));
    assert.equal(plus, 2);
    assert.equal((await quittee).type, 'error', 'la page quittée ne retient pas les images de la suivante');
    assert.equal(demandees, 4);
    assert.equal(await (await demander('couverture/1/0')).text(), 'image');
    assert.equal(demandees, 4, 'une couverture déjà vue ne se redemande pas');
});

test('les réglages d’une extension passent par le téléphone, même en mode strict', async () => {
    const { w, moteur, appels } = telephone();
    await moteur.pret;
    w.MH = { modeStrict: () => true };
    assert.equal(simple(await w.INKO_MIHON.reglages('tel--42')).reglages[0].libelle, 'HD');
    await w.INKO_MIHON.enregistrerReglages('tel--42', { 'x:hd': true });
    assert.deepEqual(simple(appels.filter((x) => x.action !== 'sources')), [{ action: 'reglages', source: '-42' }, { action: 'regler', source: '-42', valeurs: { 'x:hd': true } }]);
    assert.equal(appels.at(-1).action, 'sources', 'les listes gardées repartent de zéro');
});
