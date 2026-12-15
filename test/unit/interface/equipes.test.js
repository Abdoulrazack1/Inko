// FIC-03 : préférer une équipe de traduction, et masquer les autres.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');
// Les tableaux viennent de la fenêtre jsdom : on compare leur contenu.
const ici = (x) => JSON.parse(JSON.stringify(x));

const v = (id, scanlator, lang = 'en') => ({ id, scanlator, lang, pages: 10 });
const CHAPS = [
    { id: 'b3', chapter: 3, lang: 'fr', scanlator: 'Bêta' },
    { id: 'b2', chapter: 2, lang: 'fr', scanlator: 'Bêta', versions: [v('a2', 'Alpha'), v('b2', 'Bêta', 'fr')] },
    { id: 'a1', chapter: 1, lang: 'en', scanlator: 'Alpha', versions: [v('a1', 'Alpha'), v('g1', 'Gamma')] },
];

test('les équipes, de la plus fournie à la moins fournie', () => {
    const { MH } = loadScripts(['equipes.js']);
    assert.deepStrictEqual(ici(MH.equipes.lister(CHAPS).map((e) => [e.nom, e.chapitres])), [['Alpha', 2], ['Bêta', 2], ['Gamma', 1]]);
});

test('préférer remplace la version, masquer retire les autres', () => {
    const { MH } = loadScripts(['equipes.js']);
    const pref = MH.equipes.appliquer(CHAPS, { equipe: 'Alpha', masquer: false });
    assert.deepStrictEqual(ici(pref.map((c) => [c.chapter, c.id, c.scanlator])), [[3, 'b3', 'Bêta'], [2, 'a2', 'Alpha'], [1, 'a1', 'Alpha']]);
    const seule = MH.equipes.appliquer(CHAPS, { equipe: 'Alpha', masquer: true });
    assert.deepStrictEqual(ici(seule.map((c) => c.id)), ['a2', 'a1']);
    assert.strictEqual(MH.equipes.appliquer(CHAPS, null), CHAPS, 'sans préférence, la liste telle quelle');
});

test('le choix est gardé série par série', () => {
    const { MH } = loadScripts(['equipes.js']);
    MH.equipes.ecrire('mangadex', 'm1', { equipe: 'Alpha', masquer: true });
    assert.deepStrictEqual(ici(MH.equipes.lire('mangadex', 'm1')), { equipe: 'Alpha', masquer: true });
    assert.strictEqual(MH.equipes.lire('mangadex', 'm2'), null);
    MH.equipes.ecrire('mangadex', 'm1', { equipe: '' });
    assert.strictEqual(MH.equipes.lire('mangadex', 'm1'), null);
});
