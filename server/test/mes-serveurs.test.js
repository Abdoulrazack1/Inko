// SRC-12 : Komga, Kavita et Suwayomi comme sources, contre de faux serveurs HTTP.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.INKO_REGLAGES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-serveurs-'));
const S = require('../lib/mes-serveurs');
const loader = require('../extensions/loader');
const Image = require('../controllers/image.controller');

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.alloc(80)]);
const REUSSI = Symbol('png');
/** Un faux serveur ; `repondre({ chemin, q, corps, entetes, methode })` rend un objet, REUSSI ou un code. */
async function serveur(repondre) {
    const vus = [];
    const srv = http.createServer((req, res) => {
        let corps = '';
        req.on('data', (d) => { corps += d; });
        req.on('end', () => {
            const u = new URL(req.url, 'http://x');
            const demande = { chemin: u.pathname, q: u.searchParams, corps: corps ? JSON.parse(corps) : null, entetes: req.headers, methode: req.method };
            vus.push(demande);
            const r = repondre(demande);
            if (typeof r === 'number') { res.writeHead(r, r === 302 ? { location: 'http://127.0.0.1:1/vol' } : {}); return res.end(); }
            if (r === REUSSI) { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG); }
            res.writeHead(200, { 'content-type': 'application/json', ...(r.__entetes || {}) });
            res.end(JSON.stringify(r.__corps || r));
        });
    });
    await new Promise((f) => srv.listen(0, '127.0.0.1', f));
    return { url: `http://127.0.0.1:${srv.address().port}`, vus, fermer: () => new Promise((f) => srv.close(f)) };
}
/** Appelle une route du module comme Express le ferait. */
async function appeler(route, corps, params = {}) {
    let statut = 200, rendu;
    const res = { status(n) { statut = n; return this; }, json(x) { rendu = x; return this; } };
    await route({ body: corps, params }, res, (e) => { throw e; });
    return { statut, ...rendu };
}
const image = async (url) => {
    const r = { statut: 200, corps: null, entetes: {} };
    const res = { req: { headers: {} }, status(n) { r.statut = n; return this; }, set(k, v) { r.entetes[k] = v; return this; }, end(b) { r.corps = b; return this; } };
    await Image.proxy({ query: { u: url } }, res);
    return r;
};

const SERIE = {
    id: '0ABC', name: 'dossier', booksCount: 2,
    metadata: { title: 'Ma série', status: 'ENDED', genres: ['Action'], tags: [], language: 'fr', ageRating: 12, summary: 'Un résumé', alternateTitles: [] },
    booksMetadata: { authors: [{ name: 'Une Autrice', role: 'writer' }], releaseDate: '2019-04-01' },
};
const komga = ({ chemin, q, entetes }) => {
    if (entetes['x-api-key'] !== 'cle-komga') return 401;
    if (/\/thumbnail$|\/pages\/\d+$/.test(chemin)) return REUSSI;
    if (chemin === '/api/v1/series/0ABC') return SERIE;
    if (chemin === '/api/v1/series/0ABC/books') return { last: true, content: [
        { id: 'L1', name: 'T1', number: 1, metadata: { title: 'Tome 1', numberSort: 1 }, media: { pagesCount: 2, mediaProfile: 'DIVINA' } },
        { id: 'L2', name: 'Roman', number: 2, metadata: { title: 'Roman', numberSort: 2 }, media: { pagesCount: 9, mediaProfile: 'EPUB' } },
    ] };
    if (chemin === '/api/v1/books/L1/pages') return [{ number: 1, mediaType: 'image/jpeg' }, { number: 2, mediaType: 'image/tiff' }];
    const adulte = { ...SERIE, id: '0ADULTE', metadata: { ...SERIE.metadata, title: 'Adulte', ageRating: 18 } };
    return { totalElements: 2, content: q.get('size') === '1' ? [SERIE] : [SERIE, adulte] };
};

let k, id;
before(async () => { k = await serveur(komga); });
after(async () => { await k.fermer(); fs.rmSync(process.env.INKO_REGLAGES_DIR, { recursive: true, force: true }); });

test('Komga : ajouté une fois la clé acceptée, et la clé ne ressort jamais', async () => {
    assert.equal((await appeler(S.enregistrer, { type: 'komga', url: k.url, secret: 'fausse' })).statut, 502);
    assert.deepEqual((await appeler(S.lister)).serveurs, [], 'un essai raté ne garde rien');
    const r = await appeler(S.enregistrer, { type: 'komga', nom: 'Salon', url: k.url + '/', secret: 'cle-komga' });
    id = r.serveur.id;
    assert.equal(r.serveur.url, k.url);
    assert.equal((await appeler(S.essayer, { type: 'komga', url: k.url, secret: 'cle-komga' })).statut, 409, 'pas deux fois le même');
    const vu = JSON.stringify([await appeler(S.lister), loader.manifest()]);
    assert.doesNotMatch(vu, /cle-komga/);
    assert.doesNotMatch(JSON.stringify(loader.manifest()), /127\.0\.0\.1/, 'les autres comptes ne voient pas l’adresse');
    assert.doesNotMatch(fs.readFileSync(path.join(process.env.INKO_REGLAGES_DIR, 'serveurs.json'), 'utf8'), /cle-komga/, 'chiffrée sur le disque');
});

test('Komga : catalogue, fiche, livres et pages', async () => {
    const src = loader.get(id);
    assert.equal(src.name, 'Salon');
    const [m, ...autres] = (await src.popular({ limit: 24 })).results;
    assert.deepEqual([m.id, m.title, m.author, m.status, m.year, m.tags], [`${id}-0ABC`, 'Ma série', 'Une Autrice', 'completed', 2019, ['Action']]);
    assert.equal(autres.length, 0, 'une série 18+ reste dans l’espace +18');
    assert.equal((await src.popular({ adult: '1' })).results.length, 2);
    const { results } = await src.getChapters(m.id);
    assert.deepEqual(results.map((c) => c.title), ['Tome 1'], 'un EPUB n’a pas de planches');
    const { pages } = await src.getPages('L1');
    assert.match(pages[1].url, /pages\/2\?convert=jpeg&inko=/, 'un format que le navigateur ne lit pas est converti');
    await assert.rejects(src.getManga('srv000000-0ABC'), /introuvable/i, 'la série d’un autre serveur');
});

test('images : servies avec la clé, refusées sans signature juste', async () => {
    const m = await loader.get(id).getManga(`${id}-0ABC`);
    assert.match(m.cover, new RegExp(`^https://${id}\\.inko\\.invalid/api/v1/series/0ABC/thumbnail\\?inko=`));
    const r = await image(m.cover);
    assert.deepEqual([r.statut, r.entetes['Content-Type'], r.corps.length], [200, 'image/png', PNG.length]);
    for (const faux of [m.cover.replace(/inko=.*/, ''), m.cover.replace('0ABC', '0XYZ'), m.cover.replace('/api/v1/series/0ABC/thumbnail', '/api/v2/users'), m.cover.replace(id, 'srv000000')]) {
        assert.equal((await image(faux)).statut, 403, faux);
    }
    assert.ok(!k.vus.some((v) => /users|0XYZ/.test(v.chemin)), 'rien de tout cela n’est parti vers le serveur');
});

test('changer l’adresse redemande la clé', async () => {
    const r = await appeler(S.essayer, { id, url: 'http://192.168.1.9:1' });
    assert.deepEqual([r.statut, r.error], [400, 'Clé d’accès requise.']);
    assert.equal((await appeler(S.essayer, { id, url: k.url })).ok, true, 'même serveur : la clé gardée suffit');
});

test('adresses : ce qui est permis, et pourquoi', () => {
    const { normaliser } = S._internes;
    assert.equal(normaliser('192.168.1.20:25600/'), 'http://192.168.1.20:25600');
    assert.equal(normaliser('http://komga:25600/lib/'), 'http://komga:25600/lib');
    assert.equal(normaliser('https://manga.exemple.fr'), 'https://manga.exemple.fr');
    for (const [url, motif] of [['http://manga.exemple.fr', /https/], ['http://a:b@192.168.1.2', /identifiant/], ['http://169.254.169.254', /pas celle/], ['file:///etc/passwd', /invalide/]]) {
        assert.throws(() => normaliser(url), motif, url);
    }
});

test('une redirection n’est pas suivie : elle emporterait la clé', async (t) => {
    const s = await serveur(() => 302); t.after(s.fermer);
    const r = await appeler(S.enregistrer, { type: 'komga', url: s.url, secret: 'x' });
    assert.match(r.error, /redirige/);
});

test('Kavita : la clé ouvre une session, rouverte quand elle expire', async (t) => {
    let jeton = 'j1';
    const s = await serveur(({ chemin, q, entetes, methode }) => {
        if (chemin === '/api/Plugin/authenticate') return q.get('apiKey') === 'cle-kavita' ? { token: jeton } : 401;
        if (chemin === '/api/image/series-cover') return q.get('apiKey') === 'cle-kavita' ? REUSSI : 401;
        if (entetes.authorization !== 'Bearer ' + jeton) return 401;
        if (chemin === '/api/Library/libraries') return [{ id: 1 }];
        if (chemin === '/api/Series/all-v2' && methode === 'POST') return { __corps: [{ id: 7, name: 'Une série' }], __entetes: { pagination: '{"totalItems":31}' } };
        if (chemin === '/api/Series/7') return { id: 7, name: 'Une série' };
        if (chemin === '/api/Series/metadata') return { summary: '<p>Bonjour</p>', writers: [{ name: 'Lui' }], genres: [{ title: 'Drame' }], publicationStatus: 2, releaseYear: 2020 };
        if (chemin === '/api/Series/volumes') return [
            { minNumber: 1, chapters: [{ id: 71, minNumber: -100000, pages: 3, files: [{ format: 1 }] }] },
            { minNumber: 100000, chapters: [{ id: 73, minNumber: 100000, title: 'Bonus', isSpecial: true, pages: 1, files: [] }] },
            { minNumber: -100000, chapters: [{ id: 72, minNumber: 2.5, pages: 4, files: [] }, { id: 74, minNumber: 3, pages: 4, files: [{ format: 3 }] }] },
        ];
        if (chemin === '/api/Reader/chapter-info') return { pages: 2 };
        return 404;
    });
    t.after(s.fermer);
    const { serveur: reg } = await appeler(S.enregistrer, { type: 'kavita', url: s.url, secret: 'cle-kavita' });
    const src = loader.get(reg.id);
    const l = await src.popular({ limit: 10, offset: 10 });
    assert.equal(l.total, 31);
    jeton = 'j2';   // la session a expiré
    const f = await src.getManga(l.results[0].id);
    assert.deepEqual([f.description, f.author, f.status, f.tags], ['Bonjour', 'Lui', 'completed', ['Drame']]);
    const { results } = await src.getChapters(f.id);
    assert.deepEqual(results.map((c) => [c.id, c.chapter, c.title]), [['71', 1, 'Tome 1'], ['72', 2.5, null], ['73', 3, 'Bonus']]);
    const { pages } = await src.getPages('72');
    assert.equal(pages.length, 2);
    assert.doesNotMatch(JSON.stringify([f, pages]), /cle-kavita/, 'la clé n’est pas dans les adresses');
    assert.equal((await image(f.cover)).statut, 200);
});

test('Suwayomi : ses sources deviennent des sources, page par page', async (t) => {
    const s = await serveur(({ corps }) => {
        const { query, variables: v = {} } = corps;
        if (/sources \{/.test(query)) return { data: { sources: { nodes: [
            { id: '0', displayName: 'Local source', lang: 'localsourcelang' },
            { id: '2499283573021220255', displayName: 'Un site (EN)', lang: 'en', isNsfw: false, supportsLatest: true },
            { id: '99', displayName: 'Autre', lang: 'all', isNsfw: true, supportsLatest: false },
        ] } } };
        if (/fetchSourceManga/.test(query)) {
            const { page, type, source } = v.input;
            assert.equal(source, '2499283573021220255');
            if (type === 'SEARCH') return { data: { fetchSourceManga: { hasNextPage: false, mangas: [{ id: 500, title: v.input.query, thumbnailUrl: null }] } } };
            return { data: { fetchSourceManga: { hasNextPage: page < 3, mangas: Array.from({ length: 7 }, (_, i) => ({ id: page * 10 + i, title: `${type} ${page}.${i}`, thumbnailUrl: `/api/v1/manga/${page * 10 + i}/thumbnail` })) } } };
        }
        if (/fetchChapters/.test(query) && v.id === 11) return { data: null, errors: [{ message: 'Exception while fetching data (/fetchChapters) : No chapters found\njava.lang.Exception: No chapters found\n\tat suwayomi.X(Y.kt:1)' }] };
        if (/fetchChapters/.test(query) && v.id === 12) return { data: null, errors: [{ message: 'Exception while fetching data (/fetchChapters) : HTTP error 403\njava.lang.Exception: HTTP error 403\n\tat suwayomi.X(Y.kt:1)' }] };
        if (/fetchChapters/.test(query)) return { data: { fetchChapters: { chapters: [{ id: 9, name: 'Chapitre 4', chapterNumber: 4, scanlator: 'Équipe', uploadDate: '1700000000000', pageCount: -1 }] } } };
        if (/fetchChapterPages/.test(query)) return { data: { fetchChapterPages: { pages: ['/api/v1/manga/10/chapter/1/page/0'] } } };
        if (/fetchManga\(/.test(query)) return { errors: [{ message: 'site en panne' }] };
        if (/manga\(id/.test(query)) return { data: { manga: { id: v.id, title: 'Gardée', author: 'A', artist: 'A', status: 'ONGOING', genre: ['Action'], description: 'Un **mot**, [un lien](https://a.example/x).', thumbnailUrl: '/api/v1/manga/10/thumbnail?fetchedAt=5' } } };
        return { errors: [{ message: 'requête inattendue' }] };
    });
    t.after(s.fermer);
    const essai = await appeler(S.essayer, { type: 'suwayomi', url: s.url });
    assert.deepEqual(essai.sources.map((x) => [x.nom, x.lang, x.nsfw]), [['Autre', 'multi', true], ['Un site (EN)', 'en', false]]);
    const { serveur: reg } = await appeler(S.enregistrer, { type: 'suwayomi', nom: 'Suwa', url: s.url, sources: ['2499283573021220255', '12345'] });
    assert.equal(reg.sources, 1, 'une source inconnue du serveur n’est pas gardée');
    assert.deepEqual(loader.manifest().filter((x) => x.serveur && x.serveur.id === reg.id).map((x) => x.name), ['Suwa', 'Un site (EN)']);

    const src = loader.get(`${reg.id}-2499283573021220255`);
    const tout = [];
    for (let offset = 0; ; offset += 5) {
        const r = await src.popular({ limit: 5, offset });
        tout.push(...r.results.map((m) => m.title));
        if (offset + 5 >= r.total) break;
    }
    assert.equal(tout.length, 21); assert.equal(new Set(tout).size, 21, 'ni trou ni doublon entre deux tailles de page');
    assert.equal((await src.latest({ limit: 1 })).results[0].title, 'LATEST 1.0');
    assert.equal((await src.search({ q: 'berserk' })).results[0].title, 'berserk');
    const f = await src.getManga(`${reg.id}-10`);
    assert.equal(f.description, 'Un mot, un lien.', 'les marques Markdown de Suwayomi ne s’affichent pas');
    assert.deepEqual([f.title, f.author, f.status], ['Gardée', 'A', 'ongoing'], 'le site en panne : la fiche gardée par le serveur');
    const [c] = (await src.getChapters(f.id)).results;
    assert.deepEqual([c.id, c.chapter, c.scanlator, c.pages], ['9', 4, 'Équipe', 0]);
    assert.deepEqual(await src.getChapters(`${reg.id}-11`), { total: 0, results: [] }, 'une série sans chapitre n’est pas une panne');
    await assert.rejects(src.getChapters(`${reg.id}-12`), (e) => e.message === 'Suwa : HTTP error 403', 'la pile Java ne s’affiche pas');
    assert.match((await src.getPages('9')).pages[0].url, /\/api\/v1\/manga\/10\/chapter\/1\/page\/0\?inko=/);
});

test('retirer un serveur retire ses sources', async () => {
    assert.equal((await appeler(S.oublier, null, { id })).ok, true);
    assert.equal(loader.get(id), null);
    assert.equal((await appeler(S.oublier, null, { id })).statut, 404);
});
