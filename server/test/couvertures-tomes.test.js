// FIC-12 : la couverture de chaque tome, lue chez MangaDex. Le service est simulé.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../lib/couvertures-tomes');

const A = 'a1c7c817-4e59-43b7-9365-09675a149a6f', B = 'b2c7c817-4e59-43b7-9365-09675a149a6f';
const c = (volume, locale, fileName) => ({ attributes: { volume, locale, fileName } });
const service = (vus, couvertures) => async (o) => {
    vus.push(o);
    if (o.url.endsWith('/manga')) return { data: [{ id: B, attributes: { title: { en: 'One Piece Party' }, altTitles: [] } }, { id: A, attributes: { title: { en: 'One Piece' }, altTitles: [{ ja: 'ワンピース' }] } }] };
    return { data: couvertures.slice(o.params.offset, o.params.offset + 100) };
};

test('rangées par tome, une par langue, la dernière mise en ligne', () => {
    const l = T.ranger(A, [c('10', 'ja', 'dix.jpg'), c('2', 'ja', 'vieille.jpg'), c('2', 'ja', 'neuve.jpg'), c('2', 'fr', 'fr.png'), c(null, 'ja', 'affiche.jpg'), c(null, 'ja', 'affiche2.jpg'), c('2.5', 'ja', 'demi.jpg'),
        c('3', 'ja', '../../vol.jpg'), c('4', '<b>', 'quatre.jpg'), {}]);
    assert.deepEqual(l.map((x) => `${x.tome} ${x.langue}`), ['2 fr', '2 ja', '2.5 ja', '4 ja', '10 ja', 'null ja', 'null ja']);
    assert.equal(l[1].url, `https://uploads.mangadex.org/covers/${A}/neuve.jpg`);
    assert.equal(l[1].vignette, l[1].url + '.512.jpg');
});

test('une série de MangaDex ne cherche rien par titre ; la suite est demandée page par page', async () => {
    T._cache.clear?.();
    const vus = [], tout = Array.from({ length: 130 }, (_, i) => c(String(i + 1), 'ja', `t${i + 1}.jpg`));
    const r = await T.chercher({ id: A }, service(vus, tout));
    assert.equal(r.couvertures.length, 130);
    assert.deepEqual(vus.map((v) => [v.url.split('/').pop(), v.params.offset]), [['cover', 0], ['cover', 100]]);
    await T.chercher({ id: A }, service(vus, tout));
    assert.equal(vus.length, 2, 'la réponse est gardée');
});

test('une autre source passe par le titre exact, dans n’importe quelle langue', async () => {
    const vus = [];
    const r = await T.chercher({ titre: 'ワンピース' }, service(vus, [c('1', 'ja', 'un.jpg')]));
    assert.equal(vus[1].params['manga[]'], A);
    assert.equal(r.site, `https://mangadex.org/title/${A}`);
    assert.deepEqual(await T.chercher({ titre: 'One Pie' }, service([], [])), { couvertures: [], site: null });
});

test('une panne est dite, sans être retenue ; sans titre, rien n’est demandé', async () => {
    await assert.rejects(T.chercher({ titre: 'Panne' }, async () => { throw new Error('coupé'); }));
    const res = { status(s) { this.s = s; return this; }, json(b) { this.b = b; } };
    await T.servir({ query: { source: 'mangadex', id: 'pas-un-uuid' } }, res);
    assert.equal(res.s, 400);
});
