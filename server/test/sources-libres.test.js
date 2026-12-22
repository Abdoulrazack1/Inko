// SRC-09 : Pepper&Carrot et Wikisource en anglais. Sans réseau.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const path = require('path');

/** Une extension neuve ; `repondre(url, methode)` rend { status, data }. */
function source(t, id, repondre) {
    const demandes = [];
    const avant = axios.defaults.adapter;
    t.after(() => { axios.defaults.adapter = avant; });
    axios.defaults.adapter = async (config) => {
        const url = new URL(axios.getUri(config));
        demandes.push(`${String(config.method).toUpperCase()} ${url.pathname}`);
        const r = repondre(url, config.method);
        return { status: 200, statusText: '', headers: {}, config, request: {}, ...r };
    };
    const f = path.join(__dirname, '..', '..', 'extensions-community', id, 'index.js');
    delete require.cache[require.resolve(f)];
    return { ext: require('../../scripts/extensions/contrats/harnais').charger(id), demandes };
}

const INDEX = [
    { name: 'ep02_Rainbow-potions', total_pages: 6, translated_languages: ['en', 'fr'] },
    { name: 'ep01_Potion-of-Flight', total_pages: 4, translated_languages: ['en', 'fr', 'cn'] },
    { name: '../../evil', total_pages: 4, translated_languages: ['en'] },
    { name: 'ep03_The-secret-ingredients', total_pages: 8, translated_languages: ['en'] },
];
const pepper = (t) => source(t, 'peppercarrot', (url, methode) => {
    if (url.pathname.endsWith('/episodes.json')) return { data: INDEX };
    return { status: methode === 'head' && url.pathname.endsWith('P03.jpg') ? 404 : 200, data: '' };
});

test('Pepper&Carrot : les épisodes dans l’ordre, en français, sinon en anglais', async (t) => {
    const { ext } = pepper(t);
    const [oeuvre] = (await ext.popular()).results;
    assert.equal(oeuvre.cover, 'https://www.peppercarrot.com/0_sources/ep01_Potion-of-Flight/low-res/fr_Pepper-and-Carrot_by-David-Revoy_E01.jpg');
    assert.match(oeuvre.description, /David Revoy, licence Creative Commons Attribution 4\.0/, 'la licence demande de nommer l’auteur');
    const { results } = await ext.getChapters(oeuvre.id);
    assert.deepEqual(results.map((c) => c.id), ['fr:ep01_Potion-of-Flight', 'fr:ep02_Rainbow-potions', 'en:ep03_The-secret-ingredients']);
    assert.equal(results[0].title, 'Potion of Flight');
});

test('Pepper&Carrot : du titre aux crédits, planches animées comprises', async (t) => {
    const { ext } = pepper(t);
    const { pages } = await ext.getPages('fr:ep01_Potion-of-Flight');
    assert.deepEqual(pages.map((p) => p.url.split('_').pop()), ['E01P00.jpg', 'E01P01.jpg', 'E01P02.jpg', 'E01P03.gif', 'E01P04.jpg', 'E01P05.jpg']);
    assert.equal((await ext.getChapters('pepper-et-carrot')).results[0].pages, pages.length, 'la liste annonce le bon nombre de pages');
    await assert.rejects(ext.getPages('fr:ep03_The-secret-ingredients'), /introuvable/, 'pas de langue inventée');
    await assert.rejects(ext.getPages('en:../../evil'), /introuvable/);
});

test('Pepper&Carrot : au téléphone, du texte pour réponse et une erreur pour un 404', async (t) => {
    const { ext } = source(t, 'peppercarrot', (url) => {
        if (url.pathname.endsWith('/episodes.json')) return { data: JSON.stringify(INDEX) };
        if (url.pathname.endsWith('P03.jpg')) throw Object.assign(new Error('Requête refusée (404)'), { response: { status: 404 } });
        return { data: '' };
    });
    const { pages } = await ext.getPages('fr:ep01_Potion-of-Flight');
    assert.deepEqual([pages.length, pages[3].url.slice(-4)], [6, '.gif']);
});

test('Pepper&Carrot : langue et définition se règlent', async (t) => {
    const { ext } = pepper(t);
    ext.configure({ langue: 'cn', qualite: 'hi-res' });
    const [un, deux] = (await ext.getChapters('pepper-et-carrot')).results;
    assert.deepEqual([un.lang, deux.lang], ['cn', 'en']);
    const [page] = (await ext.getPages(un.id)).pages;
    assert.match(page.url, /\/hi-res\/cn_/);
    assert.match(page.urlSaver, /\/low-res\/cn_/);
});

test('Pepper&Carrot : la recherche ne répond qu’à son titre et à son auteur', async (t) => {
    const { ext } = pepper(t);
    for (const [q, n] of [['Pepper & Carrot', 1], ['pepper et carrot', 1], ['Révoy', 1], ['one piece', 0]]) {
        assert.equal((await ext.search({ q })).results.length, n, q);
    }
});

const PRET = { title: 'Category:Ready for export' };
const LIVRES = {
    1: { pageid: 1, title: 'A Novel', categories: [PRET, { title: 'Category:1897 works' }] },
    2: { pageid: 2, title: 'Hidden', categories: [PRET, { title: 'Category:Erotic literature' }] },
    3: { pageid: 3, title: 'Hidden too', categories: [PRET, { title: 'Category:19th century erotic verse' }] },
    5: { pageid: 5, title: 'A Novel/Chapter 1', categories: [] },
};
const wiki = (t) => source(t, 'wikisource-en', (url) => {
    const q = url.searchParams;
    let d = { query: { pages: Object.values(LIVRES) } };
    if (q.get('action') === 'parse') {
        d = { parse: q.get('pageid') === '1'
            ? { title: 'A Novel', text: '<div class="mw-parser-output"><div class="ws-noexport"><span id="ws-author">An Author</span><span id="ws-year">1897</span></div><a href="/wiki/A_Novel/Chapter_1" title="A Novel/Chapter 1">Departure</a></div>' }
            : { title: 'A Novel/Chapter 1', text: '<div class="mw-parser-output"><p>She <a href="/x">left</a>.</p></div>' } };
    } else if (q.get('list') === 'allpages') d = { query: { allpages: [{ pageid: 5, title: 'A Novel/Chapter 1' }] } };
    else if (q.get('pageids')) d = { query: { pages: q.get('pageids').split('|').map((i) => LIVRES[i]) } };
    return { data: JSON.stringify(d) };
});

test('Wikisource en anglais : fiche, sommaire et texte', async (t) => {
    const { ext } = wiki(t);
    const [livre] = (await ext.search({ q: 'novel' })).results;
    assert.deepEqual(livre.langs, ['en']);
    const fiche = await ext.getManga(livre.id);
    assert.deepEqual([fiche.author, fiche.year], ['An Author', 1897]);
    const [c] = (await ext.getChapters(livre.id)).results;
    assert.deepEqual([c.id, c.title, c.lang], ['1:5', 'Departure', 'en']);
    assert.match((await ext.getText(c.id)).content, /<p>She left\.<\/p>/);
});

test('Wikisource en anglais : les œuvres écartées ne se montrent ni ne s’ouvrent', async (t) => {
    const { ext } = wiki(t);
    assert.deepEqual((await ext.popular()).results.map((x) => x.title), ['A Novel']);
    for (const id of ['2', '3']) await assert.rejects(ext.getManga(id), /pas proposée/);
});
