// FIC-11 : l'édition d'une œuvre, lue chez MangaUpdates. Le service est simulé.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../lib/edition');

const FICHES = {
    1: { title: 'Alpha Gaiden', associated: [], publishers: [{ publisher_name: 'Autre', type: 'Original' }] },
    2: { title: 'Alpha &amp; Beta', associated: [{ title: 'アルファ' }, { title: 'Alpha &amp; Beta' }, { title: 'L&#039;Alpha' }], url: 'https://www.mangaupdates.com/series/abc',
        authors: [{ name: 'ODA Eiichiro', type: 'Author' }, { name: 'ODA Eiichiro', type: 'Artist' }],
        publishers: [{ publisher_name: 'Shueisha', type: 'Original' }, { publisher_name: 'Viz', type: 'English' }],
        publications: [{ publication_name: 'Weekly Shounen Jump', publisher_name: 'Shueisha' }] },
};
const service = (vus) => async (o) => {
    vus.push(o.url);
    if (o.url.endsWith('/series/search')) return { results: [{ hit_title: 'Alpha Gaiden', record: { series_id: 1 } }, { hit_title: 'Alpha &amp; Beta', record: { series_id: 2 } }] };
    return FICHES[o.url.split('/').pop()] || null;
};

test('la fiche au titre exact, sans doublon ni entité, demandée une seule fois', async () => {
    const vus = [];
    const f = await E.chercher('alpha & BETA', service(vus));
    assert.deepEqual(f.titres, ['Alpha & Beta', 'アルファ', "L'Alpha"]);
    assert.deepEqual([f.auteurs, f.dessinateurs, f.editeurs, f.editeursTraduits, f.magazines], [['ODA Eiichiro'], ['ODA Eiichiro'], ['Shueisha'], ['Viz'], ['Weekly Shounen Jump']]);
    assert.equal(f.site, 'https://www.mangaupdates.com/series/abc');
    assert.equal(vus.length, 2, 'le bon titre passe devant');
    await E.chercher('Alpha & Beta', service(vus));
    assert.equal(vus.length, 2, 'la réponse est gardée');
});

test('un titre seulement ressemblant ne donne rien, un site étranger non plus', async () => {
    assert.equal(await E.chercher('Alpha', service([])), null);
    assert.equal(E.lire({ title: 'x', url: 'javascript:alert(1)' }).site, null);
});

test('une panne est dite, sans être retenue', async () => {
    await assert.rejects(E.chercher('Panne', async () => { throw new Error('coupé'); }));
    assert.equal(E._cache.get(E.norme('Panne')), undefined);
    const res = { status(c) { this.c = c; return this; }, json(b) { this.b = b; } };
    await E.servir({ query: {} }, res);
    assert.equal(res.c, 400);
});
