// test/controle-parental.test.js — CPT-11 : règles du profil enfant, sans base.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const CP = require('../lib/controle-parental');
const { _filtrerListe } = require('../middleware/parental');

const enfant = { classification: 'enfant', sources: null, plage: null, fuseau: null };
const ado = { ...enfant, classification: 'ado' };

test('classification : enfant écarte suggestif et adulte, ado seulement adulte', () => {
    const sur = { contentRating: 'safe' }, sugg = { contentRating: 'suggestive' }, adulte = { contentRating: 'erotica' };
    const inconnu = { title: 'Sans note' }, ecchi = { tags: ['Action', 'Ecchi'] }, hentai = { tags: [{ name: 'Hentai' }] };
    assert.deepStrictEqual([sur, sugg, adulte, inconnu, ecchi, hentai].map((m) => CP.oeuvrePermise(enfant, m)), [true, false, false, true, false, false]);
    assert.deepStrictEqual([sur, sugg, adulte, inconnu, ecchi, hentai].map((m) => CP.oeuvrePermise(ado, m)), [true, true, false, true, true, false]);
    assert.strictEqual(CP.oeuvrePermise({ ...enfant, classification: 'tous' }, adulte), true);
    assert.strictEqual(CP.oeuvrePermise(null, adulte), true, 'sans contrôle, rien ne change');
});

test('sources : liste permise, et source pour adultes refusée sous « tous »', () => {
    const c = { ...ado, sources: ['a'] };
    assert.strictEqual(CP.sourcePermise(c, { id: 'a' }), true);
    assert.strictEqual(CP.sourcePermise(c, { id: 'b' }), false);
    assert.strictEqual(CP.sourcePermise(ado, { id: 'x', nsfw: true }), false);
    assert.strictEqual(CP.sourcePermise({ ...ado, classification: 'tous' }, { id: 'x', nsfw: true }), true);
    assert.strictEqual(CP.sourcePermise(ado, null), false);
});

test('horaires : la plage ouvre de l’heure de début à l’heure de fin, minuit compris', () => {
    const a = (h) => new Date(Date.UTC(2026, 0, 5, h, 30));
    const c = { ...enfant, plage: '8-20', fuseau: 'UTC' };
    assert.deepStrictEqual([7, 8, 19, 20].map((h) => CP.ouvert(c, a(h))), [false, true, true, false]);
    const soir = { ...c, plage: '18-24' };
    assert.deepStrictEqual([17, 18, 23, 0].map((h) => CP.ouvert(soir, a(h))), [false, true, true, false]);
    assert.strictEqual(CP.ouvert({ ...c, plage: null }, a(3)), true);
    assert.match(CP.messageFerme(c), /de 8 h à 20 h/);
    assert.strictEqual(CP.plageValide('8-25'), null);
});

test('listes : les œuvres refusées sont retirées, les groupes des sources fermées aussi', () => {
    const c = { ...enfant, sources: ['a'] };
    const l = _filtrerListe(c, { results: [{ id: 1, contentRating: 'safe' }, { id: 2, contentRating: 'pornographic' }] }, () => null);
    assert.deepStrictEqual(l.results.map((m) => m.id), [1]);
    assert.strictEqual(l.filteredOut, 1);
    const g = _filtrerListe(c, { groups: [{ source: 'a', items: [{ id: 1 }, { id: 2, contentRating: 'suggestive' }] }, { source: 'b', items: [{ id: 3 }] }] },
        (id) => ({ id }));
    assert.deepStrictEqual(g.groups.map((x) => [x.source, x.items.map((m) => m.id)]), [['a', [1]]]);
});
