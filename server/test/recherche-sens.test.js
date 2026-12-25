// DEC-11 : chercher par l'histoire, contre un faux Ollama et une fausse source.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-sens-'));
process.env.INKO_REGLAGES_DIR = dossier;
process.env.INKO_CATALOGUES_DIR = path.join(dossier, 'catalogues');
const M = require('../lib/moteurs'), S = require('../lib/recherche-sens');

// Un « sens » de neuf nombres : un par sujet. Le français et l'anglais y tombent au même endroit.
const SUJETS = [/cuisin|cook|chef/i, /fantasy|dragon|elf/i, /foot|soccer/i, /robot|mecha/i, /amour|love/i, /mer|pirate/i, /école|school/i, /guerre|war/i, /./];
const vecteur = (t) => SUJETS.map((r, i) => (r.test(t) ? (i === 8 ? .2 : 1) : 0));
let srv, url, demandes = [], modeles = [{ name: 'llama3:8b' }];
before(async () => {
    srv = http.createServer((req, res) => {
        let corps = '';
        req.on('data', (d) => { corps += d; });
        req.on('end', () => {
            const rendre = (n, x) => { res.writeHead(n, { 'content-type': 'application/json' }); res.end(JSON.stringify(x)); };
            if (req.url === '/api/tags') return rendre(200, { models: modeles });
            if (req.url !== '/api/embed') return rendre(404, {});
            const d = JSON.parse(corps);
            demandes.push(d);
            rendre(200, { model: d.model, embeddings: d.input.map(vecteur) });
        });
    });
    await new Promise((f) => srv.listen(0, '127.0.0.1', f));
    url = `http://127.0.0.1:${srv.address().port}`;
});
after(async () => { S._internes.oublier(); await new Promise((f) => srv.close(f)); fs.rmSync(dossier, { recursive: true, force: true }); });
async function appeler(route, body = {}, params = {}) {
    let statut = 200, rendu;
    await route({ body, params }, { status(n) { statut = n; return this; }, json(x) { rendu = x; return this; } }, (e) => { throw e; });
    return { statut, ...rendu };
}

const longue = (t) => t + ' ' + 'x'.repeat(80);
const LIVRES = [
    ['a', 'Delicious', longue('A chef cooks monsters while exploring a dragon dungeon.')], ['b', 'Goal', longue('A soccer team fights for the cup.')],
    ['c', 'Steel', longue('Pilots of a giant robot in a war.')], ['d', 'Bistro', longue('A young cook opens a small restaurant in Paris.')],
    ['e', 'Court', 'Trop court.'], ['f', 'Rose', longue('A chef and a dragon.'), 'pornographic'],
].map(([id, title, description, contentRating]) => ({ id, title, description, contentRating: contentRating || 'safe', tags: ['Drama'] }));
const source = (id, l) => ({ id, name: 'Source ' + id, popular: async ({ offset }) => { source.lues = (source.lues || 0) + 1; return { results: offset ? [] : l }; } });

test('le bon modèle se trouve seul ; sans lui, on dit quoi faire', async () => {
    assert.match((await appeler(M.regler, { url }, { type: 'sens' })).error, /ollama pull bge-m3/);
    modeles = [{ name: 'llama3:8b' }, { name: 'nomic-embed-text:latest' }, { name: 'bge-m3:latest' }];
    assert.deepEqual(await appeler(M.regler, { url }, { type: 'sens' }), { statut: 200, url, cle: false, modele: 'bge-m3:latest' });
    assert.match((await appeler(M.regler, { url: url + '/ailleurs' }, { type: 'sens' })).error, /Ollama/);
    assert.equal((await appeler(S.chercher, { q: 'cuisine' })).statut, 404, 'rien n’est relevé');
});

test('une phrase trouve l’histoire, dans une autre langue que le résumé', async () => {
    const loader = require('../extensions/loader');
    const vrai = loader.getAll;
    loader.getAll = () => [{ id: 's1', name: 'Source s1' }];
    try {
        await S.lancer({ sources: [source('vide', [{ id: 'z', title: 'Sans résumé' }]), source('s1', LIVRES)], pause: 0 });
        const e = await appeler(S.etat);
        assert.deepEqual([e.oeuvres, e.enCours, e.echec, e.ailleurs], [4, null, null, null], 'ni l’adulte, ni les résumés trop courts');
        const r = await appeler(S.chercher, { q: 'Une histoire de cuisine dans un monde de fantasy' });
        assert.deepEqual(r.groups.map((g) => g.items[0].title), ['Delicious', 'Bistro']);
        assert.equal(r.groups[0].sourceName, 'Source s1');
        assert.ok(!('h' in r.groups[0].items[0]));
        // Une source retirée depuis n'est plus proposée.
        loader.getAll = () => [];
        assert.deepEqual((await appeler(S.chercher, { q: 'cuisine' })).groups, []);
    } finally { loader.getAll = vrai; }
});

test('relever encore ne recalcule que ce qui a changé, et un autre modèle repart de zéro', async () => {
    demandes = [];
    await S.lancer({ sources: [source('s1', LIVRES.map((m) => (m.id === 'b' ? { ...m, description: longue('A soccer team, and love.') } : m)))], pause: 0 });
    assert.deepEqual(demandes.map((d) => d.input.length), [1]);
    assert.equal(S._internes.lire().oeuvres.length, 4);
    assert.equal(fs.readdirSync(process.env.INKO_CATALOGUES_DIR).length, 2, 'l’ancien relevé est parti');
    modeles = [{ name: 'nomic-embed-text:latest' }];
    await appeler(M.regler, { url }, { type: 'sens' });
    assert.equal((await appeler(S.etat)).oeuvres, 0);
    demandes = [];
    await S.lancer({ sources: [source('s1', LIVRES)], pause: 0 });
    assert.equal(demandes[0].input.length, 4);
    assert.match(demandes[0].input[0], /^search_document: /);
});

test('une source muette ou un moteur coupé ne perdent pas le relevé', async () => {
    await S.lancer({ sources: [{ id: 'k', name: 'K', popular: async () => { throw new Error('non'); } }], pause: 0 });
    assert.equal((await appeler(S.etat)).oeuvres, 4);
    await appeler(M.oublier, {}, { type: 'sens' });
    assert.deepEqual(await appeler(S.etat).then((e) => [e.moteur, e.oeuvres]), [false, 0]);
    assert.equal((await appeler(S.regler, {})).statut, 404);
});
