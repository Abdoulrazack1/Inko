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

// ── FIC-04 : un seul exemplaire par chapitre, pour les sources qui rendent tout ──
const c = (id, chapter, lang, scanlator, title = '', volume = null) => ({ id, chapter, lang, scanlator, title, volume });
const forme = (l) => ici(l.map((x) => [x.id, (x.versions || []).map((v) => v.id).join(' ')]));

test('deux langues ou deux équipes ne font qu’une rangée', () => {
    const { MH } = loadScripts(['equipes.js']);
    const l = [c('a2', 2, 'en', 'Alpha'), c('f2', 2, 'fr', 'Bêta'), c('g2', 2, 'fr', 'Gamma'), c('a1', 1, 'en', 'Alpha')];
    assert.deepStrictEqual(forme(MH.equipes.regrouper(l)), [['a2', 'a2 f2 g2'], ['a1', '']]);
    assert.strictEqual(MH.equipes.regrouper(CHAPS), CHAPS, 'rien à regrouper : la liste telle quelle');
    // Le même titre remis en ligne juste après : un seul chapitre.
    assert.deepStrictEqual(forme(MH.equipes.regrouper([c('x', 3, 'fr', null, 'Chapitre 3'), c('y', 3, 'fr', null, 'chapitre  3')])), [['x', 'x y']]);
});

test('ce qui n’est pas le même chapitre reste séparé', () => {
    const { MH } = loadScripts(['equipes.js']);
    const garde = (l) => assert.strictEqual(MH.equipes.regrouper(l).length, l.length, JSON.stringify(l));
    garde([c('a', 5, 'fr', 'Alpha', 'Partie 1'), c('b', 5, 'fr', 'Alpha', 'Partie 2')]);              // deux parties
    garde([c('a', 1, 'fr', 'Alpha', '', 1), c('b', 1, 'fr', 'Bêta', '', 2)]);                         // numérotation reprise à chaque tome
    garde([c('a', 1, 'fr', null, 'Chapitre 1'), c('m', 2, 'fr', null, ''), c('b', 1, 'fr', null, 'Chapitre 1')]);
    garde([c('a', 0, '', 'Alpha', 'Bonus'), c('b', 0, '', 'Bêta', 'Annonce')]);                       // numéro inconnu
    garde([c('a', null, 'fr', 'Alpha'), c('b', null, 'en', 'Bêta')]);
});

test('sa langue d’abord, et la version ouverte garde sa place dans le lecteur', () => {
    const { MH } = loadScripts(['equipes.js']);
    const l = [c('a3', 3, 'en', 'Alpha'), c('f3', 3, 'fr', 'Bêta'), c('a2', 2, 'en', 'Alpha'), c('g2', 2, 'fr', 'Gamma'), c('f2', 2, 'fr', 'Bêta'), c('a1', 1, 'en', 'Alpha')];
    const E = MH.equipes, ids = (x) => ici(x.map((y) => y.id));
    assert.deepStrictEqual(ids(E.appliquer(E.regrouper(l), null, ['fr', 'en'])), ['f3', 'g2', 'a1']);
    assert.deepStrictEqual(ids(E.appliquer(E.regrouper(l), { equipe: 'Bêta' }, ['fr', 'en'])), ['f3', 'f2', 'a1']);
    // Ouvrir la version de Bêta : la suite reste chez Bêta quand elle l'a.
    const lecteur = E.pourLecture(l, 'f2', null, ['fr', 'en']);
    assert.deepStrictEqual(ids(lecteur), ['f3', 'f2', 'a1']);
    assert.strictEqual(lecteur[1].chapter, 2);
    // Ouvrir l'anglaise : on ne change pas de langue en tournant la page.
    assert.deepStrictEqual(ids(E.pourLecture(l, 'a3', null, ['fr', 'en'])), ['a3', 'a2', 'a1']);
    assert.deepStrictEqual(ids(E.pourLecture(l, 'inconnu', null, ['fr', 'en'])), ['f3', 'g2', 'a1']);
});
