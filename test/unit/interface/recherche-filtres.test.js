// DEC-02 : filtres avancés de la recherche globale.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');
// Les objets viennent de la fenêtre jsdom : on compare leur contenu.
const ici = (x) => JSON.parse(JSON.stringify(x));

const S = (source) => ({ source, sourceName: source.toUpperCase() });
const OEUVRES = [
    { title: 'A', genres: ['Action', 'Drame'], langues: ['fr'], year: 2012, sources: [S('alpha'), S('beta')] },
    { title: 'B', genres: ['Comédie'], langues: ['fr', 'en'], year: 2019, sources: [S('alpha')] },
    { title: 'C', genres: ['action', 'Romance'], langues: ['en'], year: 2021, sources: [S('beta')] },
    { title: 'D', genres: ['COMEDIE'], langues: ['en'], sources: [S('beta')] },
];
const charger = () => loadScripts(['recherche-filtres.js']).MH.filtresRecherche;
const titres = (F, f) => ici(F.appliquer(OEUVRES, f).map((w) => w.title));

test('les genres se rapprochent sans casse ni accents, du plus courant au plus rare', () => {
    const F = charger();
    const o = F.options(OEUVRES);
    assert.deepStrictEqual(ici(o.genres.map((g) => [g.cle, g.nom, g.n])),
        [['action', 'Action', 2], ['comedie', 'Comédie', 2], ['drame', 'Drame', 1], ['romance', 'Romance', 1]]);
    assert.deepStrictEqual([o.anMin, o.anMax], [2012, 2021]);
    assert.deepStrictEqual(ici(o.sources.map((s) => [s.id, s.n])), [['beta', 3], ['alpha', 2]]);
});

test('garder, écarter, années, langues, sources', () => {
    const F = charger();
    const f = F.vide();
    assert.deepStrictEqual(titres(F, f), ['A', 'B', 'C', 'D']);
    F.basculerGenre(f, 'action');
    assert.deepStrictEqual(titres(F, f), ['A', 'C']);
    F.basculerGenre(f, 'romance');
    F.basculerGenre(f, 'romance');
    assert.deepStrictEqual(ici(f.exclus), ['romance']);
    assert.deepStrictEqual(titres(F, f), ['A']);
    F.basculerGenre(f, 'romance');
    assert.deepStrictEqual(ici([f.inclus, f.exclus]), [['action'], []]);

    const g = F.vide();
    g.anMin = 2015;
    // D n'a pas d'année : il ne passe pas.
    assert.deepStrictEqual(titres(F, g), ['B', 'C']);
    const l = { ...F.vide(), langues: ['fr'], sources: ['beta'] };
    assert.deepStrictEqual(titres(F, l), ['A']);
});

test('l’adresse garde le filtre, aller et retour', () => {
    const F = charger();
    const f = { ...F.vide(), inclus: ['action'], exclus: ['romance'], anMin: 2010, langues: ['fr'], sources: ['beta'] };
    const p = F.ecrire(new URLSearchParams('q=lame'), f);
    assert.strictEqual(p.toString(), 'q=lame&g=action%2C-romance&an=2010-&l=fr&s=beta');
    assert.deepStrictEqual(ici(F.lire(p)), ici(f));
    assert.strictEqual(F.actifs(F.lire(new URLSearchParams('g=+Comédie&an=-2020'))), 2);
    assert.deepStrictEqual(ici(F.lire(new URLSearchParams('g=+Comédie')).inclus), ['comedie']);
    assert.strictEqual(F.ecrire(p, F.vide()).toString(), 'q=lame');
});
