// PAGE-03/04 (mémoire du catalogue) et PAGE-07 (tri d'une liste).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

const CLE = 'inko_catalogue_ctx';
const charger = (depart) => {
    const win = loadScripts([]);
    win.localStorage.clear();
    if (depart !== undefined) win.localStorage.setItem(CLE, typeof depart === 'string' ? depart : JSON.stringify(depart));
    return { win, M: loadInto(win) };
};
const loadInto = (win) => { win.eval(require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'catalogue-memoire.js'), 'utf8')); return win.MHCatalogueMemoire; };

test('chaque source garde ses filtres, et l’ancien format est repris', () => {
    const { M } = charger({ source: 'mangadex', tags: ['a'], sort: 'latest', view: 'list' });
    assert.deepEqual([...M.filtres('mangadex').tags], ['a']);
    assert.equal(M.vue(), 'list');
    M.garder('sushiscan', { tags: ['b'], year: 2020 }, 'grid');
    assert.deepEqual([...M.filtres('mangadex').tags], ['a']);
    assert.deepEqual([...M.filtres('sushiscan').tags], ['b']);
    assert.equal(M.filtres('sushiscan').year, '2020');
    assert.deepEqual([...M.filtres('jamais-vue').tags], []);
});

test('un stockage abîmé ne casse pas le catalogue', () => {
    for (const faux of ['{{', '3', 'null', '{"sources":{"x":7}}', '{"sources":{"x":{"tags":"oups"}}}']) {
        assert.deepEqual([...charger(faux).M.filtres('x').tags], [], faux);
    }
});

test('la place n’est reprise qu’en revenant, sur la même adresse et la même source', () => {
    const { win, M } = charger();
    let type = 'back_forward';
    Object.defineProperty(win.performance, 'getEntriesByType', { configurable: true, value: () => [{ type }] });
    M.garderPlace({ source: 'a', tout: false, resultats: [{ id: 1 }], y: 900 });
    assert.equal(M.reprendrePlace('a', false).y, 900);
    assert.equal(M.reprendrePlace('b', false), null);
    assert.equal(M.reprendrePlace('a', true), null);
    type = 'navigate';
    assert.equal(M.reprendrePlace('a', false), null);
});

test('trier une liste n’en change pas l’ordre propre', () => {
    const win = loadScripts(['liste-outils.js']);
    const l = [{ title: 'Tome 10', addedAt: '2026-01-01' }, { title: 'tome 2', addedAt: '2026-03-01' }, { title: 'Éden', addedAt: null }];
    const noms = (m) => win.MHListe.trier(l, m).map((x) => x.title).join('|');
    assert.equal(noms('titre'), 'Éden|tome 2|Tome 10');
    assert.equal(noms('recent'), 'tome 2|Tome 10|Éden');
    assert.equal(noms('manuel'), 'Tome 10|tome 2|Éden');
});
