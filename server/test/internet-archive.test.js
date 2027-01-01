// Internet Archive : rien que des livres de bibliothèques d'avant 1931. Sans réseau.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const path = require('path');

const livre = (identifier, plus = {}) => ({
    identifier, title: 'Vingt mille lieues sous les mers', creator: ['Verne, Jules, 1828-1905', 'Neuville, Alphonse de'], date: '1871-01-01T00:00:00Z',
    language: 'fre', subject: ['Voyages imaginaires; Sous-marins'], publisher: 'Hetzel', collection: ['toronto', 'university'], imagecount: '120', ...plus,
});
const FICHES = {
    vingtmille00vern: livre('vingtmille00vern'),
    depot2019: livre('depot2019', { collection: ['opensource'] }),
    recent00auth: livre('recent00auth', { date: '1957' }),
    emprunt00auth: livre('emprunt00auth', { 'access-restricted-item': 'true' }),
    sansdate00auth: livre('sansdate00auth', { date: undefined }),
    ecarte00auth: livre('ecarte00auth', { subject: 'Erotic literature' }),
};

const FICHIERS = [
    { name: 'v_text.pdf', format: 'Text PDF', size: '1200' }, { name: 'vingt mille.epub', format: 'EPUB', size: '900' }, { name: 'autre.pdf', format: 'Image Container PDF' },
    { name: 'prive.cbz', format: 'Comic Book ZIP', private: 'true' }, { name: 'v.xml', format: 'Metadata' },
];
function source(t, { statut = 200, telephone = false, corps } = {}) {
    const demandes = [];
    const avant = axios.defaults.adapter;
    t.after(() => { axios.defaults.adapter = avant; });
    axios.defaults.adapter = async (config) => {
        const u = new URL(axios.getUri(config));
        demandes.push({ u, agent: config.headers['User-Agent'] });
        if (telephone && statut >= 400) throw Object.assign(new Error('refus'), { response: { status: statut, data: '' } });
        let data = {};
        if (u.pathname === '/advancedsearch.php') data = { response: { numFound: 48_213, docs: [FICHES.vingtmille00vern, FICHES.ecarte00auth, { identifier: 'sanstitre' }] } };
        else if (u.pathname.startsWith('/metadata/')) { const m = FICHES[u.pathname.split('/').pop()]; if (m) data = { metadata: m, files: FICHIERS }; }
        return { data: corps ?? JSON.stringify(data), status: statut, statusText: '', headers: {}, config, request: {} };
    };
    const f = path.join(__dirname, '..', '..', 'extensions-community', 'internet-archive', 'index.js');
    delete require.cache[require.resolve(f)];
    return { ext: require('../../scripts/extensions/contrats/harnais').charger('internet-archive'), demandes };
}

test('catalogue : les collections de bibliothèques, avant 1931, dans les langues choisies', async (t) => {
    const { ext, demandes } = source(t);
    const r = await ext.popular({ limit: 24, offset: 48 });
    assert.equal(r.total, 10_000, 'le site ne va pas plus loin');
    assert.deepEqual(r.results.map((m) => [m.id, m.author, m.year, m.langs, m.tags]), [['vingtmille00vern', 'Verne, Jules ; Neuville, Alphonse de', 1871, ['fr'], ['Voyages imaginaires', 'Sous-marins']]]);
    const { u, agent } = demandes[0];
    const q = u.searchParams.get('q');
    for (const morceau of ['mediatype:texts', 'collection:(americana OR europeanlibraries OR toronto)', 'TO 1930-12-31]', '-access-restricted-item:true', 'language:(fre OR French OR eng OR English)']) assert.ok(q.includes(morceau), morceau);
    assert.equal(u.searchParams.get('page'), '3');
    assert.equal(u.searchParams.get('sort[]'), 'downloads desc');
    assert.match(agent, /^Inko\//, 'le site refuse un logiciel qui ne dit pas son nom');
    ext.configure({ langue: 'toutes' });
    await ext.latest({});
    assert.doesNotMatch(demandes[1].u.searchParams.get('q'), /language:/);
});

test('recherche : titre ou auteur, sans opérateur venu du champ', async (t) => {
    const { ext, demandes } = source(t);
    await ext.search({ q: 'jules "verne") OR collection:(opensource -mers' });
    const q = demandes[0].u.searchParams.get('q');
    assert.ok(q.includes('(title:"jules" OR creator:"jules") AND (title:"verne" OR creator:"verne") AND (title:"collection" OR'), q);
    assert.ok(q.includes('(title:"mers" OR creator:"mers")'), q);
    assert.ok(!q.includes('collection:(opensource'), q);
});

test('un livre se lit par tranches, pages comptées à partir de zéro sur le site', async (t) => {
    const { ext } = source(t);
    const { results } = await ext.getChapters('vingtmille00vern');
    assert.deepEqual(results.map((c) => [c.title, c.pages, c.lang]), [['Pages 1 à 50', 50, 'fr'], ['Pages 51 à 100', 50, 'fr'], ['Pages 101 à 120', 20, 'fr']]);
    const { pages } = await ext.getPages(results[0].id);
    assert.equal(pages.length, 50);
    assert.equal(pages[0].url, 'https://archive.org/download/vingtmille00vern/page/n0_w1200.jpg');
    assert.equal((await ext.getPages(results[2].id)).pages.at(-1).url, 'https://archive.org/download/vingtmille00vern/page/n119_w1200.jpg');
});

test('fichiers : ceux que le site a tirés du livre, un par format ; critère cherché dans son champ', async (t) => {
    const { ext, demandes } = source(t);
    assert.deepEqual((await ext.getFiles('vingtmille00vern')).files, [
        { id: 'pdf', format: 'pdf', url: 'https://archive.org/download/vingtmille00vern/v_text.pdf', size: 1200, droits: 'domaine-public' },
        { id: 'epub', format: 'epub', url: 'https://archive.org/download/vingtmille00vern/vingt%20mille.epub', size: 900, droits: 'domaine-public' },
    ]);
    await ext.search({ q: 'jules verne', by: 'author' });
    assert.match(demandes.at(-1).u.searchParams.get('q'), /creator:"jules" AND creator:"verne"/);
});

test('dépôt d’internaute, livre récent, à emprunter, sans date ou écarté : fermé par tous les chemins', async (t) => {
    const { ext } = source(t);
    for (const id of ['depot2019', 'recent00auth', 'emprunt00auth', 'sansdate00auth', 'ecarte00auth']) {
        await assert.rejects(ext.getManga(id), /pas proposée/, id);
        await assert.rejects(ext.getChapters(id), /pas proposée/, id);
        await assert.rejects(ext.getFiles(id), /pas proposée/, id);
        await assert.rejects(ext.getPages(id + ':1-50'), /pas proposée/, id);
    }
    for (const id of ['inconnu00auth', '../x']) await assert.rejects(ext.getManga(id), /introuvable/, id);
});

test('refus et réponse illisible se disent clairement, sur le hub comme au téléphone', async (t) => {
    for (const telephone of [false, true]) await assert.rejects(source(t, { statut: 429, telephone }).ext.popular(), /réessaie dans une minute/);
    await assert.rejects(source(t, { corps: '<html>' }).ext.popular(), /illisible/);
});
