// SRC-09 : Wikisource en anglais. Sans réseau.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const path = require('path');

/** Une extension neuve ; `repondre(url)` rend { data }. */
function source(t, id, repondre) {
    const avant = axios.defaults.adapter;
    t.after(() => { axios.defaults.adapter = avant; });
    axios.defaults.adapter = async (config) => (
        { status: 200, statusText: '', headers: {}, config, request: {}, ...repondre(new URL(axios.getUri(config))) }
    );
    const f = path.join(__dirname, '..', '..', 'extensions-community', id, 'index.js');
    delete require.cache[require.resolve(f)];
    return { ext: require('../../scripts/extensions/contrats/harnais').charger(id) };
}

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
            : { title: 'A Novel/Chapter 1', text: '<div class="mw-parser-output"><p>She <a href="/x">left</a>.</p><div class="licenseContainer licenseBanner"><p>This work is in the public domain.</p><div class="licensetpl"><p><span>Public domain</span><span>false</span></p></div></div></div>' } };
    } else if (q.get('list') === 'allpages') d = { query: { allpages: [{ pageid: 5, title: 'A Novel/Chapter 1' }] } };
    else if (q.get('prop') === 'templates') d = { query: { pages: [{ pageid: 1, title: 'A Novel', templates: [{ title: 'Index:A Novel.djvu' }] }] } };
    else if (q.get('prop') === 'revisions') d = { query: { pages: [{ title: 'Index:A Novel.djvu', revisions: [{ slots: { main: { content: '{{x|Title=A Novel\n|Image=9\n|Pages=<pagelist 1=1 />}}' } } }] }] } };
    else if (q.get('prop') === 'imageinfo') d = { query: { pages: [{ title: 'File:A Novel.djvu', imageinfo: [{ thumburl: 'https://thumb.wikimedia.org/x/page1-500px-A_Novel.djvu.jpg?utm_source=x' }] }] } };
    else if (q.get('pageids')) d = { query: { pages: q.get('pageids').split('|').map((i) => LIVRES[i]) } };
    return { data: JSON.stringify(d) };
});

test('Wikisource en anglais : fiche, sommaire et texte', async (t) => {
    const { ext } = wiki(t);
    const [livre] = (await ext.search({ q: 'novel' })).results;
    assert.deepEqual(livre.langs, ['en']);
    assert.equal(livre.cover, 'https://thumb.wikimedia.org/x/page9-500px-A_Novel.djvu.jpg', 'la couverture vient du livre numérisé');
    const fiche = await ext.getManga(livre.id);
    assert.deepEqual([fiche.author, fiche.year], ['An Author', 1897]);
    const [c] = (await ext.getChapters(livre.id)).results;
    assert.deepEqual([c.id, c.title, c.lang], ['1:5', 'Departure', 'en']);
    assert.equal((await ext.getText(c.id)).content, '<p>She left.</p>', 'l’encart de licence du site n’est pas du texte');
});

test('Wikisource en anglais : les œuvres écartées ne se montrent ni ne s’ouvrent', async (t) => {
    const { ext } = wiki(t);
    assert.deepEqual((await ext.popular()).results.map((x) => x.title), ['A Novel']);
    for (const id of ['2', '3']) await assert.rejects(ext.getManga(id), /pas proposée/);
});
