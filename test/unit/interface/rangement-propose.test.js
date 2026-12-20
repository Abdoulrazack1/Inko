// BIB-22 : un rangement proposé d'après les genres et les habitudes.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

const R = () => loadScripts(['rangement-propose.js']).MHRangement;
const simple = (l) => JSON.parse(JSON.stringify(l));

test('les genres se lisent sous toutes leurs formes, sans doublon', () => {
    assert.deepStrictEqual(simple(R().genresDe({ tags: ['Action', { name: 'Comédie' }], genres: [{ nom: 'action' }, ''] })), ['Action', 'Comédie']);
    assert.deepStrictEqual(simple(R().genresDe(null)), []);
});

test('les habitudes : le genre que porte la plupart des séries d’une catégorie', () => {
    const h = R().habitudes([
        { categorie: 'Frissons', genres: ['Horreur', 'Drame'] },
        { categorie: 'Frissons', genres: ['horreur'] },
        { categorie: 'Frissons', genres: ['Mystère'] },
        { categorie: 'Seule', genres: ['Cuisine'] },
    ]);
    assert.strictEqual(h.get('horreur'), 'Frissons');
    assert.ok(!h.has('cuisine'), 'une seule série ne fait pas une habitude');
});

test('proposer : habitudes et catégories existantes d’abord, puis groupes de trois', () => {
    const rangees = [{ categorie: 'Frissons', genres: ['Horreur'] }, { categorie: 'Frissons', genres: ['Horreur', 'Drame'] }];
    const non = [
        { mangaId: 'a', genres: ['Horreur', 'Action'] },
        { mangaId: 'b', genres: ['Romance'] },
        { mangaId: 'c', genres: ['romance', 'Comédie'] },
        { mangaId: 'd', genres: ['Romance'] },
        { mangaId: 'e', genres: ['Sport'] },
        { mangaId: 'f', genres: ['Sport'] },
        { mangaId: 'g', genres: ['Isekai'] },
        { mangaId: 'h', genres: [] },
    ];
    const p = simple(R().proposer(non, rangees, { categories: ['Frissons', 'Isekai'] }));
    assert.deepStrictEqual(p.map((x) => [x.categorie, x.existe, x.series.join('')]), [
        ['Frissons', true, 'a'],   // habitude
        ['Isekai', true, 'g'],     // le genre porte le nom d'une catégorie
        ['Romance', false, 'bcd'], // nouveau groupe de trois
    ]);
    // « Sport » n'a que deux séries : pas de proposition ; « h » n'a pas de genre.
});

test('les genres sont demandés à la source trois à la fois, et une erreur n’arrête rien', async () => {
    const w = loadScripts(['rangement-propose.js']);
    let enCours = 0, pic = 0;
    w.API = { mangas: { getFrom: async (s, id) => {
        enCours++; pic = Math.max(pic, enCours);
        await new Promise((r) => setTimeout(r, 5));
        enCours--;
        if (id === 'x3') throw new Error('source muette');
        return { tags: ['Action'] };
    } } };
    const favs = Array.from({ length: 8 }, (_, i) => ({ mangaId: 'x' + i, source: 's' })).concat([{ mangaId: 'sans-source' }]);
    const avance = [];
    const g = await w.MHRangement.chargerGenres(favs, (a, t) => avance.push(`${a}/${t}`));
    assert.strictEqual(pic, 3);
    assert.strictEqual(g.size, 7);
    assert.ok(!g.has('x3'));
    assert.strictEqual(avance.at(-1), '8/8');
});

test('les genres déjà vus sur l’appareil ne sont pas redemandés', async () => {
    const w = loadScripts(['rangement-propose.js']);
    w.localStorage.setItem('inko_tags_series', JSON.stringify({ 's|connu': ['Horreur'] }));
    const demandes = [];
    w.API = { mangas: { getFrom: async (s, id) => { demandes.push(id); return { tags: ['Action'] }; } } };
    const g = await w.MHRangement.chargerGenres([{ mangaId: 'connu', source: 's' }, { mangaId: 'neuf', source: 's' }]);
    assert.deepStrictEqual(demandes, ['neuf']);
    assert.deepStrictEqual([...g.get('connu')], ['Horreur']);
    w.localStorage.removeItem('inko_tags_series');
});
