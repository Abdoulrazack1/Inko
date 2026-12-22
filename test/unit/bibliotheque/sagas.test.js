// BIB-15 : l'ordre d'une saga et ce qui vient ensuite.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const js = (f) => fs.readFileSync(path.join(__dirname, '../../../web/assets/js', f), 'utf8');

const window = { MH: {} };
new Function('window', js('sagas.js'))(window);
new Function('window', js('bibliotheque-groupes.js'))(window);
const S = window.MH.sagas;
const favs = [
    { mangaId: 'c', title: 'Kaze : la fin', saga: 'Kaze', sagaRang: 3 },
    { mangaId: 'a', title: 'Kaze no Uta', saga: 'Kaze', sagaRang: 1, status: 'completed' },
    { mangaId: 'x', title: 'Atelier Yoru' },
    { mangaId: 'b', title: 'Kaze : le retour', saga: 'Kaze', sagaRang: 2, status: 'completed' },
];

test('la suivante est celle qu’on n’a pas finie, dans l’ordre', () => {
    assert.deepEqual(S.series(favs, 'Kaze').map((f) => f.mangaId), ['a', 'b', 'c']);
    assert.equal(S.suivante(favs, 'a').mangaId, 'c', 'une série terminée est sautée');
    assert.equal(S.suivante(favs, 'c'), null);
    assert.equal(S.suivante(favs, 'x'), null, 'hors saga');
});

test('un nom est proposé d’après les titres', () => {
    assert.equal(S.nomPropose([{ title: 'Kaze no Uta' }, { title: 'Kaze : la fin' }]), 'Kaze');
    assert.equal(S.nomPropose([{ title: 'Kaze : la fin' }, { title: 'Kaze : le retour' }]), 'Kaze');
    assert.equal(S.nomPropose([{ title: 'Atelier Yoru' }, { title: 'Kaze' }]), 'Atelier Yoru');
    assert.equal(S.nomPropose([]), '');
});

test('regrouper par saga garde l’ordre de lecture, hors saga en dernier', () => {
    const l = window.MHGroupes.aplatir(favs, 'saga');
    assert.deepEqual(l.map((f) => (f.__groupe ? f.libelle : f.mangaId)), ['Kaze', 'a', 'b', 'c', 'Hors saga', 'x']);
});
