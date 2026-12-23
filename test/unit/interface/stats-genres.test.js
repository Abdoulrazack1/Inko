// Ce que tu lis : des genres comptés en chapitres, sans doublon de nom (UXD-114).
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

const { window } = loadScripts(['genres.js', 'stats-genres.js']);
const compter = (...a) => JSON.parse(JSON.stringify(window.MHStatsGenres.compter(...a)));
const n = (k) => Array.from({ length: k }, () => ({}));

test('deux noms du même genre n’en font qu’un, sous le nom le plus lu', () => {
    const l = compter({ a: n(30), b: n(20) }, { 's|a': ['Sci-fi', 'Action'], 't|b': ['Science-fiction'] });
    assert.deepStrictEqual(l.map((g) => [g.nom, g.chapitres, g.part]), [['Sci-fi', 50, 100], ['Action', 30, 60]]);
    assert.deepStrictEqual(l[0].series, ['a', 'b'], 'la série la plus lue d’abord');
});

test('un genre sans signe se compte par son nom ; une série sans genre connu ne compte pas', () => {
    const l = compter({ a: n(3), b: n(2), c: n(9), d: [] }, { 's|a': ['Pain', 'pain ', 'Café'], 's|b': ['Café'], 's|d': ['Pain'] });
    assert.deepStrictEqual(l.map((g) => [g.nom, g.chapitres, g.part]), [['Café', 5, 100], ['Pain', 3, 60]]);
    assert.deepStrictEqual(compter({}, null), []);
});
