// Gallica : lecture du XML de la BnF et respect des droits. Sans réseau.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const path = require('path');

const notice = (ark, titre, { sujet = 'Bandes dessinées -- France', droits = 'domaine public' } = {}) => `<srw:record><srw:recordData><oai_dc:dc>
  <dc:identifier>https://gallica.bnf.fr/ark:/12148/${ark}</dc:identifier><dc:title>${titre}</dc:title>
  <dc:creator>Töpffer, Rodolphe (1799-1846). Auteur du texte</dc:creator><dc:date>1860</dc:date><dc:language>fre</dc:language>
  <dc:publisher>Garnier frères (Paris)</dc:publisher><dc:subject>${sujet}</dc:subject><dc:rights xml:lang="fre">${droits}</dc:rights>
</oai_dc:dc></srw:recordData></srw:record>`;
const NOTICES = {
    bpt6k100001a: notice('bpt6k100001a', 'Monsieur Jabot &amp; C&#x2019;est tout / Töpffer'),
    bpt6k100002b: notice('bpt6k100002b', 'Écarté', { sujet: 'Littérature érotique' }),
    bpt6k100003c: notice('bpt6k100003c', 'Protégé', { droits: 'conditions spécifiques d’utilisation' }),
};

function source(t, { statut = 200, telephone = false } = {}) {
    const demandes = [];
    const avant = axios.defaults.adapter;
    t.after(() => { axios.defaults.adapter = avant; });
    axios.defaults.adapter = async (config) => {
        const u = new URL(axios.getUri(config));
        demandes.push(u);
        if (telephone && statut >= 400) throw Object.assign(new Error('refus'), { response: { status: statut, data: '' } });
        const ark = (u.searchParams.get('ark') || '').split('/').pop();
        let data = '';
        if (u.pathname.endsWith('/sru')) data = `<srw:searchRetrieveResponse><srw:numberOfRecords>312</srw:numberOfRecords><srw:records>${NOTICES.bpt6k100001a}${NOTICES.bpt6k100002b}${notice('cb32747578p/date', 'Un périodique')}</srw:records></srw:searchRetrieveResponse>`;
        else if (u.pathname.endsWith('/OAIRecord')) data = NOTICES[ark] || '';
        else if (u.pathname.endsWith('/Pagination')) data = '<livre><structure><nbVueImages>112</nbVueImages></structure><pages><page><ordre>1</ordre></page></pages></livre>';
        return { data, status: statut, statusText: '', headers: {}, config, request: {} };
    };
    const f = path.join(__dirname, '..', '..', 'extensions-community', 'gallica', 'index.js');
    delete require.cache[require.resolve(f)];
    return { ext: require('../../scripts/extensions/contrats/harnais').charger('gallica'), demandes };
}

test('catalogue : le rayon choisi, libre de droits, sans périodique ni œuvre écartée', async (t) => {
    const { ext, demandes } = source(t);
    const r = await ext.popular({ limit: 24, offset: 48 });
    assert.equal(r.total, 312);
    assert.deepEqual(r.results.map((m) => [m.id, m.title, m.author, m.year, m.langs]), [['bpt6k100001a', 'Monsieur Jabot & C’est tout', 'Töpffer, Rodolphe', 1860, ['fr']]]);
    assert.deepEqual(r.results[0].tags, ['Bandes dessinées']);
    const q = demandes[0].searchParams;
    assert.equal(q.get('startRecord'), '49');
    assert.match(q.get('query'), /access any "fayes".*bandes dessinées.* not \(/);
    ext.configure({ rayon: 'litterature' });
    await ext.latest({});
    assert.match(demandes[1].searchParams.get('query'), /dewey any "8".* sortby indexationdate\/sort\.descending$/);
});

test('recherche : tous les livres, et rien d’injecté dans la requête', async (t) => {
    const { ext, demandes } = source(t);
    await ext.search({ q: 'Jules "Verne") or (access any "fano' });
    const q = demandes[0].searchParams.get('query');
    assert.match(q, /metadata all "Jules Verne or access any fano"/);
    assert.doesNotMatch(q, /bandes dessinées/);
});

test('un livre se lit par tranches, jusqu’à la dernière page', async (t) => {
    const { ext } = source(t);
    const fiche = await ext.getManga('bpt6k100001a');
    assert.match(fiche.description, /Garnier frères \(Paris\), 1860[\s\S]*Source gallica\.bnf\.fr \/ BnF$/);
    const { results } = await ext.getChapters('bpt6k100001a');
    assert.deepEqual(results.map((c) => [c.title, c.pages]), [['Pages 1 à 50', 50], ['Pages 51 à 100', 50], ['Pages 101 à 112', 12]]);
    const { pages } = await ext.getPages(results[2].id);
    assert.equal(pages.length, 12);
    assert.equal(pages[11].url, 'https://openapi.bnf.fr/image/iiif/gallica/1.0.0/image/v3/ark:/12148/bpt6k100001a/f112/full/1200,/0/default.jpg');
});

test('un document protégé ou écarté ne s’ouvre par aucun chemin', async (t) => {
    const { ext } = source(t);
    for (const [ark, motif] of [['bpt6k100002b', /pas proposée/], ['bpt6k100003c', /libre de droits/], ['../../x', /introuvable/]]) {
        await assert.rejects(ext.getManga(ark), motif);
        await assert.rejects(ext.getChapters(ark), motif);
        await assert.rejects(ext.getPages(`${ark}:1-50`), /pas proposée|libre de droits|introuvable/);
    }
});

test('le quota se dit clairement, sur le hub comme au téléphone', async (t) => {
    for (const telephone of [false, true]) await assert.rejects(source(t, { statut: 429, telephone }).ext.popular(), /réessaie dans une minute/);
});

test('un 400 de la BnF vise la recherche, pas la source, sur PC comme sur téléphone', async (t) => {
    for (const telephone of [false, true]) {
        await assert.rejects(source(t, { statut: 400, telephone }).ext.search({ q: 'Série datée' }), { code: 'RECHERCHE_REFUSEE', status: 422, message: /d’autres mots/ });
        await assert.rejects(source(t, { statut: 500, telephone }).ext.search({ q: 'Série datée' }), (e) => e.code !== 'RECHERCHE_REFUSEE' && /HTTP 500/.test(e.message));
        await assert.rejects(source(t, { statut: 400, telephone }).ext.popular({}), /HTTP 400/, 'un catalogue refusé reste une panne');
    }
});

test('recherche par auteur, titre ou catégorie : dans le champ demandé', async (t) => {
    const { ext, demandes } = source(t);
    for (const [by, champ] of [['author', 'dc.creator'], ['title', 'dc.title'], ['subject', 'dc.subject'], [undefined, 'metadata']]) {
        await ext.search({ q: 'hugo', by });
        assert.ok(demandes.at(-1).searchParams.get('query').includes(`(${champ} all "hugo")`), champ);
    }
});
