// Les fichiers d'une source et la recherche par critère, par les vraies routes du contrôleur.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('http');
const loader = require('../extensions/loader');
const M = require('../controllers/manga.controller');
const F = require('../lib/fichiers-source');
const { valider } = require('../lib/formes-extensions');
const Suivi = require('../lib/suivi/commun');
const image = require('../controllers/image.controller');
const { livre } = require('./helpers/epub');

const EPUB = livre(), vraiGet = loader.get, vraiTous = loader.getAll, vraiPrivee = image._internes.ipIsPrivate;
let site, hub, base, recherches = [];
const sources = {};
before(async () => {
    site = http.createServer((q, r) => { r.writeHead(200, { 'content-length': q.url === '/x.epub' ? EPUB.length : 5 }); r.end(q.url === '/x.epub' ? EPUB : '<html'); });
    await new Promise((f) => site.listen(0, '127.0.0.1', f));
    const url = `http://127.0.0.1:${site.address().port}`;
    const source = (id, plus) => ({
        id, name: id, capabilities: ['search', 'manga', 'files'], getManga: async () => ({ id: '1', title: 'Les: Misérables', author: 'Victor Hugo' }),
        search: async (o) => { recherches.push(o); return { results: [{ id: '1', title: 'Les Misérables', author: 'Victor Hugo' }, { id: '2', title: 'Hugo', author: 'X' }] }; },
        getFiles: async () => ({ files: [{ id: 'epub', format: 'epub', url: url + '/x.epub', droits: 'libre' }, { id: 'page', format: 'pdf', url: url + '/page', droits: 'libre' }] }), ...plus,
    });
    sources.ouverte = source('ouverte');
    sources.sansdroits = source('sansdroits', { getFiles: async () => ({ files: [{ id: 'epub', format: 'epub', url }] }) });
    sources.isolee = source('isolee', { isolee: true, hotesDeclares: ['livres.example'] });
    sources.secrete = source('secrete', { getFiles: async () => ({ files: [{ id: 'epub', format: 'epub', droits: 'catalogue' }] }), openFile: async () => EPUB });
    sources.sans = source('sans', { capabilities: ['search', 'manga'] });
    loader.get = (id) => sources[id] || null;
    loader.getAll = () => Object.values(sources);
    image._internes.ipIsPrivate = (ip) => ip !== '127.0.0.1';
    const app = express();
    app.get('/:sourceId/search', M.search);
    app.get('/partout', M.searchAll);
    app.get('/:sourceId/:id/files', M.files);
    app.get('/:sourceId/:id/files/:fileId', M.file);
    app.use((e, _q, r, _n) => { r.status(e.status || 500).json({ error: e.message }); });
    hub = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    base = `http://127.0.0.1:${hub.address().port}`;
});
after(() => { loader.get = vraiGet; loader.getAll = vraiTous; image._internes.ipIsPrivate = vraiPrivee; delete Suivi.requete.http; for (const s of [hub, site]) { s.closeAllConnections(); s.close(); } });
const lire = async (c) => { const r = await fetch(base + c); return { statut: r.status, ...await r.json() }; };

test('la liste ne donne jamais l’adresse, et une source sans fichiers rend une liste vide', async () => {
    assert.deepEqual((await lire('/ouverte/1/files')).files[0], { id: 'epub', format: 'epub', label: '', size: null, lang: '', droits: 'libre' });
    assert.deepEqual((await lire('/sans/1/files')).files, []);
    assert.equal((await lire('/sans/1/files/epub')).statut, 501);
});

test('sans mention de droits, la réponse est refusée', async () => {
    assert.equal((await lire('/sansdroits/1/files')).statut, 502);
    const f = { id: 'a', format: 'epub', url: 'https://x/a', droits: 'libre' };
    assert.ok(valider('fichiers', 's', { files: [f] }));
    for (const faux of [{ droits: 'copie' }, { format: 'exe' }, { url: 'file:///etc/passwd' }, { id: '../x' }]) assert.throws(() => valider('fichiers', 's', { files: [{ ...f, ...faux }] }), /forme inattendue/);
});

test('le livre arrive entier, nommé d’après sa fiche ; autre chose qu’un livre est refusé', async () => {
    for (const s of ['ouverte', 'secrete']) {
        const r = await fetch(`${base}/${s}/1/files/epub`);
        assert.equal(decodeURIComponent(r.headers.get('x-nom-fichier')), 'Victor Hugo - Les Misérables.epub');
        assert.equal(Number(r.headers.get('content-length')), EPUB.length);
        assert.deepEqual(Buffer.from(await r.arrayBuffer()), EPUB);
    }
    assert.equal((await lire('/ouverte/1/files/page')).statut, 415);
    assert.equal((await lire('/ouverte/1/files/autre')).statut, 404);
});

test('une extension isolée ne fait rien télécharger hors de ses sites', async () => {
    assert.equal((await lire('/isolee/1/files/epub')).statut, 403);
    const s = sources.isolee;
    for (const u of ['https://livres.example/a', 'https://cdn.livres.example/a']) F.controler(s, u);
    for (const u of ['http://livres.example/a', 'https://pirelivres.example/a', 'https://autre.example']) assert.throws(() => F.controler(s, u), /hors de ses sites/, u);
});

test('recherche : auteur trié, ISBN traduit une seule fois, Open Library muet dit clairement', async () => {
    assert.deepEqual((await lire('/ouverte/search?q=hugo&by=author')).results.map((m) => m.id), ['1']);
    let appels = 0;
    Suivi.requete.http = async (o) => { appels++; assert.match(o.url, /openlibrary\.org\/search\.json\?isbn=9782070408504/); return { status: 200, data: { docs: [{ title: 'Les Misérables', author_name: ['Victor Hugo'] }] } }; };
    recherches = [];
    const r = await lire('/ouverte/search?q=2070408507');
    assert.deepEqual([r.results.map((m) => m.id), r.livre.titre, recherches[0].q, recherches[0].by], [['1'], 'Les Misérables', 'Les Misérables', undefined]);
    const p = await lire('/partout?q=978-2-07-040850-4');
    assert.ok(p.groups.every((g) => g.items.length === 1 && !g.error));
    assert.equal(appels, 1);
    Suivi.requete.http = async () => ({ status: 503, data: '' });
    const e = await lire('/ouverte/search?q=9780804429573&by=isbn');
    assert.deepEqual([e.statut, /Open Library ne répond pas/.test(e.error)], [502, true]);
});
