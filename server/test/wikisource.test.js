// Wikisource : ce que la source écarte, et sa politesse envers le site. Sans réseau.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const path = require('path');

const RELU = { title: 'Catégorie:Bon pour export' };
const PAGES = {
    1: { pageid: 1, title: 'Roman', categories: [RELU] },
    2: { pageid: 2, title: 'Interdit', categories: [RELU, { title: 'Catégorie:Texte à caractère pédophile' }] },
    3: { pageid: 3, title: 'Leste', categories: [RELU, { title: 'Catégorie:Romans érotiques' }] },
    4: { pageid: 4, title: 'Brouillon' },
    5: { pageid: 5, title: 'Roman/01', categories: [] },
};
const TEXTES = {
    1: '<div class="mw-parser-output"><div class="ws-noexport"><span itemprop="author">Une Autrice</span></div><a href="/wiki/Roman/01" title="Roman/01">Le départ</a></div>',
    5: '<div class="mw-parser-output"><style>.x{}</style><p onclick="x()">Il <a href="/wiki/Y">partit</a>.</p><script>alert(1)</script><img src="//evil.example/x.png"><img src="//upload.wikimedia.org/a.png" alt="Carte"></div>',
};

/** Une extension neuve, dont les réponses viennent d'ici. */
function source({ statuts = [] } = {}) {
    const demandes = [];
    let enCours = 0, simultanees = 0;
    const avant = axios.defaults.adapter;
    axios.defaults.adapter = async (config) => {
        simultanees = Math.max(simultanees, ++enCours);
        await new Promise((r) => setTimeout(r, 2));
        enCours--;
        const q = new URL(axios.getUri(config)).searchParams;
        demandes.push(q);
        const statut = statuts.shift() || 200;
        let d = { query: { pages: Object.values(PAGES) } };
        if (q.get('action') === 'parse') d = { parse: { title: PAGES[q.get('pageid')].title, text: TEXTES[q.get('pageid')] || TEXTES[5] } };
        else if (q.get('list') === 'allpages') d = { query: { allpages: [{ pageid: 5, title: 'Roman/01' }] } };
        else if (q.get('list') === 'categorymembers') d = { query: { categorymembers: Object.values(PAGES).slice(0, 3) } };
        else if (q.get('pageids')) d = { query: { pages: q.get('pageids').split('|').map((i) => PAGES[i]) } };
        return { data: JSON.stringify(d), status: statut, statusText: '', headers: { 'retry-after': '1' }, config, request: {} };
    };
    const f = path.join(__dirname, '..', '..', 'extensions-community', 'wikisource', 'index.js');
    delete require.cache[require.resolve(f)];
    const ext = require('../../scripts-ci/contrats-extensions/harnais').charger('wikisource');
    return { ext, demandes, simultanees: () => simultanees, fin: () => { axios.defaults.adapter = avant; } };
}

test('les œuvres écartées n’apparaissent dans aucune liste', async (t) => {
    const s = source(); t.after(s.fin);
    for (const [nom, liste] of [['lues', s.ext.popular()], ['récentes', s.ext.latest()], ['recherche', s.ext.search({ q: 'roman' })]]) {
        assert.deepEqual((await liste).results.map((x) => x.title), ['Roman'], nom);
    }
});

test('ni fiche, ni sommaire, ni texte pour une œuvre écartée, même par un détour', async (t) => {
    const s = source(); t.after(s.fin);
    for (const id of ['2', '3']) {
        await assert.rejects(s.ext.getManga(id), /pas proposée/);
        await assert.rejects(s.ext.getChapters(id), /pas proposée/);
        await assert.rejects(s.ext.getText(`${id}:${id}`), /pas proposée/);
        await assert.rejects(s.ext.getText(`1:${id}`), /étranger/);
    }
});

test('le texte rendu ne garde ni script, ni lien, ni image d’un autre site', async (t) => {
    const s = source(); t.after(s.fin);
    const [c] = (await s.ext.getChapters('1')).results;
    assert.deepEqual([c.id, c.title], ['1:5', 'Le départ']);
    const { content } = await s.ext.getText(c.id);
    assert.match(content, /<p>Il partit\.<\/p>/);
    assert.match(content, /<img src="https:\/\/upload\.wikimedia\.org\/a\.png" alt="Carte">/);
    assert.doesNotMatch(content, /script|alert|onclick|evil|style|href/);
});

test('une demande à la fois, et une seconde tentative quand le site dit d’attendre', async (t) => {
    const s = source({ statuts: [429] }); t.after(s.fin);
    await Promise.all([s.ext.getManga('1'), s.ext.latest()]);
    assert.equal(s.simultanees(), 1);
    assert.equal(s.demandes[0].toString(), s.demandes[1].toString(), 'la première demande est refaite');
});
