// SRC-12 : un catalogue OPDS comme source, contre un faux catalogue HTTP et de vrais EPUB.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.INKO_REGLAGES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-opds-'));
process.env.INKO_LIVRES_DIR = path.join(process.env.INKO_REGLAGES_DIR, 'livres');
const S = require('../lib/mes-serveurs');
const loader = require('../extensions/loader');
const reglages = require('../lib/reglages-sources');
const Image = require('../controllers/image.controller');
const epub = require('../lib/epub-lecture');
const { zipDe, livre, PNG } = require('./helpers/epub');

/** Appelle une route du module comme Express le ferait. */
async function appeler(route, corps, params = {}) {
    let statut = 200, rendu;
    const res = { status(n) { statut = n; return this; }, json(x) { rendu = x; return this; } };
    await route({ body: corps, params }, res, (e) => { throw e; });
    return { statut, ...rendu };
}
const image = async (url) => {
    const r = { statut: 200, corps: null };
    const res = { req: { headers: {} }, status(n) { r.statut = n; return this; }, set() { return this; }, end(b) { r.corps = b; return this; } };
    await Image.proxy({ query: { u: url } }, res);
    return r;
};

const ATOM = 'application/atom+xml;profile=opds-catalog;kind=';
const entree = (n, { type = 'application/epub+zip', rel = 'http://opds-spec.org/acquisition', image: img = true, plus = '' } = {}) => `<entry><title>Livre ${n}</title><id>urn:${n}</id>
  <author><name>Jules Verne</name></author><dc:language>fr</dc:language><dcterms:issued>1871</dcterms:issued><category term="x" label="Roman"/>
  <content type="html">&lt;p&gt;Un &lt;b&gt;résumé&lt;/b&gt; &amp;amp; plus&lt;/p&gt;</content>${plus}
  ${img ? `<link rel="http://opds-spec.org/image" type="image/png" href="couv/${n}.png"/>` : ''}<link rel="${rel}" type="${type}" href="fichier/${n}.epub?cle=SECRET-DU-FLUX"/></entry>`;
const flux = (dedans) => `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/">${dedans}</feed>`;
const rayon = (nom, href, kind, rel = 'subsection') => `<entry><title>${nom}</title><link rel="${rel}" type="${ATOM}${kind}" href="${href}"/></entry>`;

let srv, base, vus = [], id, src;
before(async () => {
    srv = http.createServer((q, r) => {
        const u = new URL(q.url, 'http://x'), p = u.pathname;
        vus.push(p + u.search);
        const xml = (d) => { r.writeHead(200, { 'content-type': 'application/atom+xml' }); r.end(d); };
        const n = (/(\d+)\.(epub|png)$/.exec(p) || [])[1];
        if (p === '/protege') { r.writeHead(403, { server: 'cloudflare' }); return r.end('Just a moment...'); }
        if (q.headers.authorization !== 'Basic ' + Buffer.from('moi:secret').toString('base64')) { r.writeHead(401); return r.end(); }
        if (p === '/opds') { r.writeHead(301, { location: '/opds/' }); return r.end(); }
        if (p === '/opds/') return xml(flux(`<link rel="search" type="application/opensearchdescription+xml" href="/opds/osd.xml"/>${rayon('Par auteur', 'auteurs', 'navigation')}${rayon('Récents', 'recents', 'acquisition', 'http://opds-spec.org/sort/new')}`));
        if (p === '/opds/auteurs') return xml(flux(rayon('V', 'v?page=1', 'acquisition')));
        if (p === '/opds/recents') return xml(flux(entree(30)));
        if (p === '/opds/osd.xml') return xml('<OpenSearchDescription><Url type="text/html" template="/chercher?q={searchTerms}"/><Url type="application/atom+xml" template="/opds/cherche?q={searchTerms}&amp;p={startPage?}&amp;l={language?}"/></OpenSearchDescription>');
        if (p === '/opds/cherche') return xml(flux(entree(40)));
        if (p === '/opds/v') {
            const page = +u.searchParams.get('page');
            return xml(flux((page < 3 ? `<link rel="next" type="${ATOM}acquisition" href="v?page=${page + 1}"/>` : '')
                + entree(page * 2) + entree(page * 2 + 1) + (page === 1 ? entree(90, { type: 'application/pdf' }) + entree(91, { rel: 'http://opds-spec.org/acquisition/buy' }) + entree(92, { image: false }) + entree(93, { plus: '<category term="y" label="Littérature érotique"/>' }) : '')));
        }
        if (/\/fichier\//.test(p)) { r.writeHead(200); return r.end(n === '3' ? 'pas un livre' : livre({ protege: n === '4' })); }
        if (/\/couv\//.test(p)) { r.writeHead(200, { 'content-type': 'image/png' }); return r.end(PNG); }
        r.writeHead(404); return r.end();
    });
    await new Promise((f) => srv.listen(0, '127.0.0.1', f));
    base = `http://127.0.0.1:${srv.address().port}/opds`;
});
after(async () => { await new Promise((f) => srv.close(f)); fs.rmSync(process.env.INKO_REGLAGES_DIR, { recursive: true, force: true }); });

test('connexion : redirection du même serveur suivie, mauvais mot de passe et page ordinaire refusés', async () => {
    assert.match((await appeler(S.enregistrer, { type: 'opds', url: base, utilisateur: 'moi', secret: 'faux' })).error, /refuse/);
    assert.match((await appeler(S.enregistrer, { type: 'opds', url: base + '/couv/1.png', utilisateur: 'moi', secret: 'secret' })).error, /ne mène pas à un catalogue OPDS/);
    assert.match((await appeler(S.enregistrer, { type: 'opds', url: base.replace('/opds', '/protege') })).error, /n’accepte que les navigateurs/);
    const r = await appeler(S.enregistrer, { type: 'opds', nom: 'Étagère', url: base, utilisateur: 'moi', secret: 'secret' });
    id = r.serveur.id; src = loader.get(id);
    assert.deepEqual([src.name, src.type], ['Étagère', 'book']);
    assert.deepEqual(reglages.schema(src)[0].options.map((o) => o.libelle), ['Choisi par le catalogue', 'Par auteur', 'Récents']);
});

test('catalogue : descend jusqu’aux livres, tourne les pages, ne garde que les livres offerts', async () => {
    const r = await src.popular({ limit: 24 });
    assert.deepEqual(r.results.map((m) => m.title), ['Livre 30'], 'sans rayon choisi, les nouveautés valent mieux qu’une liste d’auteurs');
    src.configure({ rayon: reglages.schema(src)[0].options[1].valeur });
    const a = await src.popular({ limit: 5 });
    assert.deepEqual(a.results.map((m) => m.title), ['Livre 2', 'Livre 3', 'Livre 90', 'Livre 92'], 'ni vente, ni emprunt ; l’érotique reste dans l’espace +18');
    assert.ok(a.total > 4);
    const b = await src.popular({ limit: 4, offset: 5 });
    assert.deepEqual([b.results.map((m) => m.title), b.total], [['Livre 4', 'Livre 5', 'Livre 6', 'Livre 7'], 9]);
    const [m] = a.results;
    assert.deepEqual([m.author, m.year, m.tags, m.langs, m.description], ['Jules Verne', 1871, ['Roman'], ['fr'], 'Un résumé & plus']);
    assert.doesNotMatch(JSON.stringify(a), /SECRET-DU-FLUX|127\.0\.0\.1/, 'ni la clé du flux ni son adresse ne sortent');
    assert.equal((await image(m.cover)).statut, 200);
});

test('recherche : par le modèle que le catalogue publie', async () => {
    assert.deepEqual((await src.search({ q: 'île & mystère' })).results.map((m) => m.title), ['Livre 40']);
    assert.ok(vus.includes('/opds/cherche?q=%C3%AEle%20%26%20myst%C3%A8re&p=1&l='), vus.at(-1));
});

test('lecture : le sommaire du livre, ses images, et rien de dangereux', async () => {
    const [m] = (await src.popular({ limit: 4 })).results;
    const { results } = await src.getChapters(m.id);
    assert.deepEqual(results.map((c) => c.title), ['Chapitre premier', 'Chapitre II', 'Chapitre III']);
    const un = await src.getText(results[0].id);
    assert.equal(un.title, 'Chapitre premier');
    assert.match(un.content, /<h1>Le titre<\/h1>/, 'la page de titre ouvre le premier chapitre');
    assert.match(un.content, /<p>Un <em>début<\/em>, l’été\u00a0! lien<\/p>/);
    assert.doesNotMatch(un.content, /Deuxième texte/);
    const deux = await src.getText(results[1].id);
    assert.match(deux.content, /Deuxième texte[\s\S]*Suite dans un autre fichier/);
    assert.doesNotMatch(deux.content, /<h2>Chapitre II<\/h2>|Troisième/);
    const tout = (await Promise.all(results.map((c) => src.getText(c.id)))).map((x) => x.content).join('');
    assert.doesNotMatch(tout, /script|onclick|onerror|javascript:|alert|style=|<a |<div|iframe/i);
    const adresse = /<img src="([^"]+)" alt="Une &lt;carte&gt;" loading="lazy">/.exec(tout)[1].replace(/&amp;/g, '&');
    assert.equal((await image(adresse)).corps.length, PNG.length);
    assert.equal((await image(adresse.replace('carte.png', 'autre.png'))).statut, 403);
    assert.equal(vus.filter((v) => v.includes('/fichier/2.epub')).length, 1, 'le fichier n’est rapporté qu’une fois');
});

test('le livre complète la fiche que le catalogue laisse courte, même après un redémarrage', async () => {
    const m = (await src.popular({ limit: 4 })).results.find((x) => x.title === 'Livre 92');
    assert.equal(m.cover, null);
    const f = await src.getManga(m.id);
    assert.equal((await image(f.cover)).corps.length, PNG.length, 'la couverture vient du livre');
    await new Promise((r) => setTimeout(r, 700));
    const garde = JSON.parse(fs.readFileSync(path.join(process.env.INKO_REGLAGES_DIR, `livres-${id}.json`), 'utf8'));
    assert.ok(garde.some(([, l]) => l.ouvert && l.titre === 'Livre 92'));
});

test('livre protégé ou fichier faux : dit clairement ; livre inconnu : introuvable', async () => {
    const tous = [...(await src.popular({ limit: 24 })).results];
    const de = (t) => tous.find((m) => m.title === t).id;
    await assert.rejects(src.getChapters(de('Livre 4')), /protégé/);
    await assert.rejects(src.getChapters(de('Livre 3')), /pas rendu de livre EPUB/);
    await assert.rejects(src.getManga(`${id}-ffff`), /introuvable/i);
    await assert.rejects(src.getText('x'), /introuvable/i);
});

test('un EPUB 2 sans sommaire utile se découpe par fichiers, une archive piégée ne casse rien', () => {
    const f = path.join(process.env.INKO_REGLAGES_DIR, 'x.epub');
    fs.writeFileSync(f, livre({ sommaire: false }));
    assert.deepEqual(epub.ouvrir(f).chapitres().map((c) => c.titre), ['Le titre', 'Partie 2', 'Chapitre III']);
    fs.writeFileSync(f, zipDe([['a.txt', 'x']]));
    assert.throws(() => epub.ouvrir(f), /pas un EPUB/);
    fs.writeFileSync(f, Buffer.alloc(300));
    assert.throws(() => epub.ouvrir(f), /illisible/);
    const profond = livre({ corps: '<div>'.repeat(4000) + '<script>alert(1)</script>fin' + '</div>'.repeat(4000) });
    fs.writeFileSync(f, profond);
    const l = epub.ouvrir(f);
    assert.doesNotMatch(l.chapitre(0, (x) => x).html, /<script/);
});

test('fichiers : tous les formats offerts, sans leur adresse ; un PDF seul n’a pas de chapitres', async () => {
    const tous = (await src.popular({ limit: 24 })).results, de = (t) => tous.find((m) => m.title === t).id;
    const pdf = de('Livre 90');
    assert.deepEqual(await src.getChapters(pdf), { total: 0, results: [], enFichiers: true });
    assert.equal((await src.getManga(pdf)).title, 'Livre 90');
    const r = await src.getFiles(pdf);
    assert.deepEqual(r.files.map((f) => [f.format, f.droits, 'url' in f]), [['pdf', 'catalogue', false]]);
    assert.doesNotMatch(JSON.stringify(r), /SECRET-DU-FLUX/);
    const e = await src.getFiles(de('Livre 2'));
    assert.ok((await src.openFile(de('Livre 2'), e.files[0].id)).subarray(0, 2).equals(Buffer.from('PK')));
    await assert.rejects(src.openFile(pdf, 'autre'), /introuvable/i);
});

test('OPDS 2.0 : le même catalogue écrit en JSON', () => {
    const { lireFlux } = require('../lib/serveurs/opds')._internes;
    const lire = (d) => lireFlux(Buffer.from(typeof d === 'string' ? d : JSON.stringify(d)), 'https://livres.example/opds/accueil.json');
    const ACQ = 'http://opds-spec.org/acquisition', lien = (rel, type, href, plus) => ({ rel, type, href, ...plus });
    const f = lire({
        metadata: { title: 'Bibliothèque', numberOfItems: 12 },
        links: [lien('search', 'application/opds+json', 'cherche{?query,title}', { templated: true }), lien(['next', 'x'], 'application/opds+json', '?page=2')],
        navigation: [{ title: 'Nouveautés', href: 'neufs.json', type: 'application/opds+json', rel: 'http://opds-spec.org/sort/new' }],
        publications: [
            { metadata: { title: { fr: 'Germinal', en: 'Germinal (en)' }, author: [{ name: 'Émile Zola' }, 'Autre'], language: 'fr', published: '1885-03-01', subject: ['Roman', { name: 'Mine' }], description: 'Un <b>résumé</b>' },
                links: [lien(ACQ, 'application/pdf', 'g.pdf'), lien(ACQ + '/open-access', 'application/epub+zip', 'g.epub', { title: 'Avec images' })],
                images: [{ href: 'petit.jpg', width: 100 }, { href: 'grand.jpg', width: 800 }] },
            { metadata: { title: 'À vendre' }, links: [lien(ACQ + '/buy', 'application/epub+zip', 'v.epub')] },
            { metadata: { title: 'Verrouillé' }, links: [lien(ACQ, 'application/vnd.readium.lcp.license.v1.0+json', 'l.lcpl')] },
            { metadata: { title: 'Piégé' }, links: [lien(ACQ, 'application/epub+zip', 'javascript:alert(1)')] }, null, 3, { links: 'x' },
        ],
        groups: [{ metadata: { title: 'Choix' }, links: [lien('self', 'application/opds+json', 'choix.json')], publications: [{ metadata: { title: 'BD' }, links: [lien('download', 'application/vnd.comicbook+zip', 'bd.cbz')] }] }],
    });
    assert.deepEqual(f.livres.map((l) => [l.titre, l.fichiers.map((x) => x.format)]), [['Germinal', ['epub', 'pdf']], ['BD', ['cbz']]], 'ni vente, ni verrou, ni adresse piégée');
    const [g] = f.livres;
    assert.deepEqual([g.lien, g.image, g.auteurs, g.annee, g.langues, g.sujets, g.resume], ['https://livres.example/opds/g.epub', 'https://livres.example/opds/grand.jpg', ['Émile Zola', 'Autre'], 1885, ['fr'], ['Roman', 'Mine'], 'Un résumé']);
    assert.deepEqual([f.suivant, f.nouveautes, f.total, f.rayons.map((r) => r.nom)], ['https://livres.example/opds/accueil.json?page=2', 'https://livres.example/opds/neufs.json', 12, ['Nouveautés', 'Choix']]);
    assert.equal(f.recherche.brut, 'cherche{?query,title}');
    for (const faux of ['{', '{}', '{"publications":3}']) assert.equal(lire(faux), null);
});

test('OPDS 2.0 : connecter, chercher et ouvrir un vrai livre', async () => {
    const demandes = [], s2 = http.createServer((q, r) => {
        demandes.push(q.url);
        if (q.url === '/x.epub') { r.writeHead(200); return r.end(livre()); }
        const pub = (t) => ({ metadata: { title: t }, links: [{ rel: 'http://opds-spec.org/acquisition', type: 'application/epub+zip', href: '/x.epub' }] });
        r.writeHead(200, { 'content-type': 'application/opds+json' });
        return r.end(JSON.stringify({ metadata: { title: 'c' }, links: [{ rel: 'search', href: '/s{?query}', templated: true }], publications: [pub(q.url.startsWith('/s') ? 'Trouvé' : 'Accueil')] }));
    });
    await new Promise((f) => s2.listen(0, '127.0.0.1', f));
    try {
        const r = await appeler(S.enregistrer, { type: 'opds', nom: 'Json', url: `http://127.0.0.1:${s2.address().port}/c.json` });
        const x = loader.get(r.serveur.id);
        assert.deepEqual((await x.popular({ limit: 5 })).results.map((m) => m.title), ['Accueil']);
        const [m] = (await x.search({ q: 'été & co', limit: 5 })).results;
        assert.ok(demandes.includes('/s?query=%C3%A9t%C3%A9%20%26%20co'), demandes.join());
        assert.equal((await x.getChapters(m.id)).total, 3);
        await appeler(S.oublier, {}, { id: r.serveur.id });
    } finally { await new Promise((f) => s2.close(f)); }
});

test('retirer le catalogue efface sa correspondance et ses livres', async () => {
    await appeler(S.oublier, {}, { id });
    assert.equal(loader.get(id), null);
    assert.deepEqual(fs.readdirSync(process.env.INKO_LIVRES_DIR), []);
    assert.ok(!fs.existsSync(path.join(process.env.INKO_REGLAGES_DIR, `livres-${id}.json`)));
});

test('Gallica : la recherche et la page suivante reçoivent le filtre que ses rayons portent', () => {
    const { completer, lireFlux } = require('../lib/serveurs/opds')._internes;
    const lu = (a) => { const u = completer(a); return [u.protocol, u.searchParams.get('query'), u.searchParams.get('filter'), u.searchParams.get('startRecord')]; };
    // Adresses relevées sur le site : modèle de recherche, puis lien « next » d'un rayon.
    assert.deepEqual(lu('http://gallica.bnf.fr/services/engine/search/opds?operation=searchRetrieve&version=1.2&query=(gallica%20all%20%22hugo%22)'),
        ['https:', '(gallica all "hugo") and dc.formatspecific all "epub"', 'provenance all "bnf.fr"', null]);
    assert.deepEqual(lu('https://gallica.bnf.fr/opds?query=sdewey+all+%2284%22%29+and+dc.formatspecific+all+%22epub%22&startRecord=15&maximumRecords=15'),
        ['https:', 'sdewey all "84") and dc.formatspecific all "epub"', 'provenance all "bnf.fr"', '15']);
    for (const a of ['https://gallica.bnf.fr/opds', 'https://gallica.bnf.fr/ark:/12148/bpt6k9691769g.epub', 'http://ailleurs.example/opds?query=x']) assert.equal(completer(a).href, a);

    // Une entrée de chaque bibliothèque proposée d'un clic, telle que publiée.
    const f = (liens) => lireFlux(Buffer.from(flux(`<entry><title>T</title>${liens}</entry>`)), 'https://www.ebooksgratuits.com/opds/feed.php');
    assert.equal(f('<link type="application/atom+xml" href="/opds/feed.php?mode=author&amp;id=150" rel="related"/><link type="application/epub+zip" href="https://www.ebooksgratuits.com/newsendbook.php?id=3542&amp;format=epub" rel="http://opds-spec.org/acquisition"/>').livres[0].lien, 'https://www.ebooksgratuits.com/newsendbook.php?id=3542&format=epub');
    assert.equal(f('<link type="application/epub+zip" href="http://gallica.bnf.fr/ark:/12148/bpt6k9691769g.epub" rel="http://opds-spec.org/acquisition" title="Ouvrir le livre"/>').livres.length, 1);
});
