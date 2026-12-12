// SEC-29 : les requêtes AniList publiques passent par le serveur, qui n'en
// relaie que quelques-unes, fixées par nom. Ces cas ne touchent pas le réseau.
'use strict';
const test = require('node:test');
const assert = require('node:assert');

const A = require('../controllers/anilist.controller');

function appeler(nom, query) {
    return new Promise((resolve, reject) => {
        const res = {
            statut: 200,
            status(c) { this.statut = c; return this; },
            json(b) { resolve({ statut: this.statut, corps: b }); },
            set() { return this; },
        };
        A.publique({ params: { nom }, query }, res, reject);
    });
}

test('une requête inconnue est refusée : le client ne fournit jamais de GraphQL', async () => {
    const r = await appeler('Viewer', { query: 'query { Viewer { id } }' });
    assert.strictEqual(r.statut, 404);
});

test('les paramètres sont bornés et validés', async () => {
    assert.strictEqual((await appeler('note', { id: 'abc' })).statut, 400);
    assert.strictEqual((await appeler('fiche', { id: '-3' })).statut, 400);
    assert.strictEqual((await appeler('recherche', {})).statut, 400);
    const P = A._internes.PUBLIQUES;
    assert.strictEqual(P.recherche.variables({ s: 'x'.repeat(5000) }).s.length, 200);
    assert.deepStrictEqual(P.note.variables({ id: '42', autre: 'ignoré' }), { id: 42 });
    assert.deepStrictEqual(P.mal.variables({ ids: '1,2' }), { ids: [1, 2] });
    for (const ids of ['', 'a', '1,-2', Array(51).fill(1).join(',')]) {
        assert.strictEqual((await appeler('mal', { ids })).statut, 400, 'ids=' + ids.slice(0, 10));
    }
});

test('les requêtes relayées ne demandent rien de personnel', () => {
    for (const [nom, def] of Object.entries(A._internes.PUBLIQUES)) {
        assert.ok(!/Viewer|MediaList|mediaListEntry|User\b/.test(def.query), nom + ' : requête publique seulement');
    }
});

test('les suggestions disent lesquelles sont pour adultes', () => {
    const { suggestions, SIM_QUERY } = A._internes;
    assert.match(SIM_QUERY, /isAdult/);
    const r = suggestions([
        { mediaRecommendation: { id: 1, isAdult: true, title: { romaji: 'A' } } },
        { mediaRecommendation: { id: 2, isAdult: false, title: { romaji: 'B' } } },
        { mediaRecommendation: null },
    ]);
    assert.deepStrictEqual(r.map(x => x.contentRating), ['adult', null]);
});
