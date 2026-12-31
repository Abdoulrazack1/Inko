// Chercher par titre, auteur, ISBN ou catégorie : le même calcul sur le hub et le téléphone.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../../web/assets/js/recherche-champs.js');

const LIVRES = [
    { title: 'Les Misérables, tome I', author: 'Hugo, Victor' }, { title: 'Victor Hugo raconté', author: 'Hugo, Adèle' },
    { title: 'Les Misérables', author: 'Un Autre' }, { title: 'Les Misérables' },
];
const aller = async (o, reponse = LIVRES) => {
    const vus = [];
    const r = await C.chercher({ source: {}, livre: async () => ({ titre: 'Les Misérables : édition abrégée', auteurs: ['Victor Hugo'] }), lancer: async (q, by) => { vus.push([q, by]); return { total: 99, results: reponse }; }, ...o });
    return { r, vus };
};

test('ISBN : 10 ou 13 chiffres, tirets et préfixe compris, clé vérifiée', () => {
    for (const n of ['978-2-07-040850-4', '9782070408504', 'ISBN 2070408507', 'isbn-13: 978 2 07 040850 4']) assert.equal(C.isbn(n), '9782070408504', n);
    assert.equal(C.isbn('080442957X'), '9780804429573');
    for (const n of ['9782070408505', '2070408508', '1984', '20th Century Boys', '', null]) assert.equal(C.isbn(n), null, String(n));
    assert.deepEqual([C.critereDe('', '9782070408504'), C.critereDe('', 'Germinal'), C.critereDe('nimporte', 'x'), C.critereDe('author', 'x')], ['isbn', '', '', 'author']);
});

test('sans critère, la source reçoit la recherche telle quelle', async () => {
    const { r, vus } = await aller({ q: 'hugo' });
    assert.deepEqual([vus, r.total], [[['hugo', undefined]], 99]);
});

test('une source qui ne déclare rien : on trie ce qu’elle rend', async () => {
    assert.deepEqual((await aller({ by: 'author', q: 'victor hugo' })).r.results.map((m) => m.title), ['Les Misérables, tome I']);
    assert.equal((await aller({ by: 'title', q: 'miserables' })).r.total, 3, 'sans accents');
    const { r, vus } = await aller({ by: 'subject', q: 'policier' });
    assert.deepEqual([vus, r.sansCritere, r.results], [[], true, []], 'une catégorie ne se devine pas');
});

test('une source qui déclare le critère le reçoit, la catégorie dans sa langue', async () => {
    assert.deepEqual((await aller({ by: 'author', q: 'Zola', source: { searchBy: ['author'] } })).vus, [['Zola', 'author']]);
    assert.deepEqual((await aller({ by: 'subject', q: 'Poésie', source: { searchBy: ['subject'], subjectLang: 'en' } })).vus, [['poetry', 'subject']]);
    assert.deepEqual((await aller({ by: 'subject', q: 'Poésie', source: { searchBy: ['subject'] } })).vus, [['Poésie', 'subject']]);
    assert.deepEqual((await aller({ by: 'subject', q: 'constructor', source: { searchBy: ['subject'], subjectLang: 'en' } })).vus, [['constructor', 'subject']]);
});

test('ISBN : traduit en titre et auteur, puis cherché', async () => {
    const { r, vus } = await aller({ q: '978-2-07-040850-4' });
    assert.deepEqual(vus, [['Les Misérables', undefined]], 'sans le sous-titre de l’édition');
    assert.deepEqual(r.results.map((m) => m.author), ['Hugo, Victor', undefined], 'un autre auteur est écarté, un auteur absent non');
    assert.deepEqual((await aller({ by: 'isbn', q: '9782070408504', livre: async () => null })).r, { total: 0, results: [], livre: null });
    assert.deepEqual((await aller({ by: 'isbn', q: '123' })).vus, []);
});

test('Open Library : ce qu’on lui demande, ce qu’on en garde', async () => {
    let u;
    assert.deepEqual(await C.livreDe('9782070408504', async (url) => { u = url; return { docs: [{ title: 'T', author_name: ['A'] }] }; }), { titre: 'T', auteurs: ['A'] });
    assert.match(u, /^https:\/\/openlibrary\.org\/search\.json\?isbn=9782070408504&/);
    for (const d of [null, {}, { docs: [] }, { docs: [{}] }]) assert.equal(await C.livreDe('9782070408504', async () => d), null);
});
