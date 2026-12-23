// STA-03 : le temps de lecture regroupé par série, source, genre et auteur.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

const S = [
    { mangaId: 'a', source: 'mangadex', titre: 'Alpha', auteur: 'Oda', secondes: 600 },
    { mangaId: 'b', source: 'mangadex', titre: 'Bêta', auteur: 'oda ', secondes: 300 },
    { mangaId: 'c', source: 'weebcentral', titre: null, auteur: null, secondes: 900 },
    { mangaId: 'd', source: null, titre: 'Delta', auteur: 'Urasawa', secondes: 60 },
];
const T = () => loadScripts(['stats-temps.js']).MHStatsTemps;
const simple = (x) => JSON.parse(JSON.stringify(x));

test('par série : une ligne chacune, avec son lien', () => {
    const l = simple(T().regrouper(S, 'serie'));
    assert.deepStrictEqual(l.map((x) => x.nom), ['Alpha', 'Bêta', 'c', 'Delta']);
    assert.strictEqual(l[0].lien, 'serie.html?id=a&source=mangadex');
});

test('par source et par auteur : sommes, plus long d’abord, l’inconnu en dernier', () => {
    const src = simple(T().regrouper(S, 'source', { nomSource: (s) => s.toUpperCase() }));
    assert.deepStrictEqual(src.map((x) => [x.nom, x.secondes, x.series]), [['MANGADEX', 900, 2], ['WEEBCENTRAL', 900, 1], ['Source inconnue', 60, 1]]);
    const aut = simple(T().regrouper(S, 'auteur'));
    assert.deepStrictEqual(aut.map((x) => [x.nom, x.secondes]), [['Oda', 900], ['Urasawa', 60], ['Auteur non renseigné', 900]]);
});

test('par genre : une série de deux genres compte dans les deux', () => {
    const tags = { 'mangadex|a': ['Action', 'Aventure'], 'mangadex|b': ['action'], 'weebcentral|c': [] };
    const g = simple(T().regrouper(S, 'genre', { tags }));
    assert.deepStrictEqual(g.map((x) => [x.nom, x.secondes, x.series]), [['Action', 900, 2], ['Aventure', 600, 1], ['Genre inconnu', 960, 2]]);
});

test('le bloc : un tableau avec en-têtes, le choix de vue retenu', async () => {
    const html = '<!doctype html><html><body><div id="stTemps" hidden></div></body></html>';
    const w = loadScripts([], { html });
    const prefs = {};
    w.Storage = { getPref: (k) => prefs[k], setPref: (k, v) => { prefs[k] = v; } };
    w.MH.html = (s, ...v) => ({ toString: () => s.reduce((a, x, i) => a + x + (i < v.length ? (Array.isArray(v[i]) ? v[i].map(String).join('') : String(v[i] ?? '').replace(/</g, (c) => (typeof v[i] === 'object' ? c : '&lt;'))) : ''), '') });
    w.API = { me: { tempsSeries: async () => ({ series: S, total: 1860 }) } };
    w.eval(require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'stats-temps.js'), 'utf8'));
    const el = w.document.getElementById('stTemps');
    await w.MHStatsTemps.monter(el);
    assert.strictEqual(el.hidden, false);
    assert.deepStrictEqual([...el.querySelectorAll('thead th')].map((t) => t.getAttribute('scope')), ['col', 'col', 'col']);
    assert.strictEqual(el.querySelectorAll('tbody th[scope="row"]').length, 4);
    el.querySelector('[data-vue="auteur"]').click();
    assert.strictEqual(prefs.statsTempsVue, 'auteur');
    assert.strictEqual(el.querySelector('[data-vue="auteur"]').getAttribute('aria-pressed'), 'true');
    assert.match(el.querySelector('caption').textContent, /par auteur/);
});

test('un fichier importé a son nom, ouvre son lecteur, et se range sous « Mes fichiers »', () => {
    const series = [{ mangaId: '7', source: 'fichier', secondes: 120 }, { mangaId: '8', source: 'fichier', secondes: 40 }];
    const fichiers = { 7: { id: 7, title: 'Le puits', type: 'epub' } };
    assert.deepStrictEqual(simple(T().regrouper(series, 'serie', { fichiers, lienFichier: (id, type) => `lecteur:${id}:${type}` })).map((x) => [x.nom, x.lien]),
        [['Le puits', 'lecteur:7:epub'], ['Fichier retiré', '']]);
    assert.deepStrictEqual(simple(T().regrouper(series, 'source', { nomSource: () => 'non' })).map((x) => [x.nom, x.secondes, x.series]), [['Mes fichiers', 160, 2]]);
});
