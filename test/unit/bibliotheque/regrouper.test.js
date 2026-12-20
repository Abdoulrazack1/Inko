// BIB-14 — regrouper la bibliothèque en sections repliables.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'bibliotheque-groupes.js'), 'utf8');
const window = {};
vm.runInNewContext(SRC, { window, Intl });
const { aplatir } = window.MHGroupes;
const L = [
    { mangaId: 'a', status: 'completed', source: 'mangadex', category: 'Action' },
    { mangaId: 'b', status: 'reading', source: 'novelbin', perso: { author: 'Zola' } },
    { mangaId: 'c', status: 'reading', source: 'mangadex', perso: { author: 'Balzac' } },
    { mangaId: 'd', status: 'zzz', source: 'weebcentral', category: 'action' },
];
const resume = (l) => [...l].map(x => (x.__groupe ? `[${x.libelle}·${x.n}]` : x.mangaId)).join(' ');

test('par statut : ordre de lecture, inconnu en dernier, ordre interne gardé', () => {
    assert.strictEqual(resume(aplatir(L, 'statut')), '[En cours·2] b c [Terminé·1] a [Sans statut·1] d');
});

test('une section repliée garde son en-tête et cache ses séries', () => {
    const r = aplatir(L, 'statut', { replies: new Set(['reading']) });
    assert.strictEqual(resume(r), '[En cours·2] [Terminé·1] a [Sans statut·1] d');
    assert.strictEqual(r[0].replie, true);
});

test('par auteur, catégorie, source et type', () => {
    assert.strictEqual(resume(aplatir(L, 'auteur')), '[Balzac·1] c [Zola·1] b [Auteur non renseigné·2] a d');
    assert.strictEqual(resume(aplatir(L, 'categorie')), '[Action·2] a d [Sans catégorie·2] b c');
    assert.strictEqual(resume(aplatir(L, 'source', { nomSource: (s) => ({ mangadex: 'MangaDex', novelbin: 'NovelBin', weebcentral: 'WeebCentral' })[s] })),
        '[MangaDex·2] a c [NovelBin·1] b [WeebCentral·1] d');
    assert.strictEqual(resume(aplatir(L, 'type', { estRoman: (s) => s === 'novelbin' })), '[Mangas·3] a c d [Romans·1] b');
});

test('un mode inconnu rend la liste telle quelle', () => {
    assert.strictEqual(aplatir(L, ''), L);
    assert.strictEqual(aplatir(L, 'nimporte'), L);
});
