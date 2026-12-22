// ============================================================
// test/unit/lecteur/lecteur-voisins.test.js — un seul « chapitre suivant », qui
// saute les entrées vides
// ------------------------------------------------------------
// Trois endroits du lecteur calculaient le voisin d'un chapitre : la barre
// d'outils, le bloc « À suivre » et l'enchaînement automatique triaient par
// `a.chapter - b.chapter`, les touches N/P par un tri robuste. Sur une liste
// qui contient « Extra », le premier tri rend NaN et l'ordre devient celui
// du moteur JS : la flèche et le bloc « À suivre » pouvaient désigner deux
// chapitres différents.
//
// Et une entrée sans page (la source la liste, ne fournit rien) arrêtait la
// lecture sur un écran d'erreur, sans issue vers la suite. On ne peut le
// savoir qu'en l'ouvrant : le champ `pages` des listes vaut 0 pour
// « inconnu » chez la plupart des extensions.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = require('../../helpers/source-lecteur').sourceLecteur()
    .replace(/\r\n/g, '\n');

// Extrait une fonction de premier niveau du module (indentation de 4).
const fonction = (nom) => {
    const i = SRC.indexOf(`    function ${nom}(`);
    assert.notEqual(i, -1, `${nom} doit rester repérable`);
    return SRC.slice(i, SRC.indexOf('\n    }\n', i) + 6);
};

function lecteur(chapters, courant, vides = [], lus = []) {
    const store = new Map([['inko_chapitres_vides', JSON.stringify(vides)]]);
    const sessionStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    const code = `
        const CLE_VIDES = 'inko_chapitres_vides';
        ${fonction('chapitresTries')}
        ${fonction('neighborChapter')}
        const sautables = new Set(lus);
        const numeroDe = (c) => { const n = parseFloat(c.chapter); return Number.isFinite(n) ? n : null; };
        ${fonction('enDouble')}
        ${fonction('chapitresVides')}
        return { neighborChapter, chapitresTries };`;
    // eslint-disable-next-line no-new-func
    return new Function('chapters', 'currentChap', 'sessionStorage', 'lus', code)(
        chapters, chapters.find(c => c.id === courant), sessionStorage, lus);
}

const LISTE = [
    { id: 'c3', chapter: '3' }, { id: 'x', chapter: 'Extra' },
    { id: 'c1', chapter: '1' }, { id: 'c2', chapter: '2' },
];

test('les numéros non numériques passent en fin de liste, sans casser l\'ordre', () => {
    const { chapitresTries } = lecteur(LISTE, 'c1');
    assert.deepStrictEqual(chapitresTries().map(c => c.id), ['c1', 'c2', 'c3', 'x']);
});

test('voisins dans les deux sens, null aux extrémités', () => {
    assert.equal(lecteur(LISTE, 'c1').neighborChapter(1).id, 'c2');
    assert.equal(lecteur(LISTE, 'c2').neighborChapter(-1).id, 'c1');
    assert.equal(lecteur(LISTE, 'c1').neighborChapter(-1), null);
    assert.equal(lecteur(LISTE, 'x').neighborChapter(1), null);
});

test('« pages: 0 » ne veut pas dire vide : les extensions l\'écrivent pour « inconnu »', () => {
    // weebcentral, sushiscan, chireads, novelbin… posent `pages: 0` sur
    // TOUS leurs chapitres. Les sauter rendrait la lecture impossible.
    const liste = [{ id: 'a', chapter: '1', pages: 0 }, { id: 'b', chapter: '2', pages: 0 }, { id: 'c', chapter: '3', pages: 0 }];
    assert.equal(lecteur(liste, 'a').neighborChapter(1).id, 'b');
    assert.equal(lecteur(liste, 'c').neighborChapter(-1).id, 'b');
    const ext = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'extensions-community', 'weebcentral', 'index.js'), 'utf8');
    assert.match(ext, /pages: 0,/, 'si weebcentral cesse d\'écrire pages: 0, ce test peut être revu');
});

test('une entrée déjà ouverte pour rien dans la session est sautée', () => {
    const liste = [{ id: 'a', chapter: '1' }, { id: 'b', chapter: '2' }, { id: 'c', chapter: '3' }];
    assert.equal(lecteur(liste, 'a', ['b']).neighborChapter(1).id, 'c');
});

test('le bloc « À suivre », la barre d\'outils et l\'enchaînement passent par le même voisin', () => {
    assert.ok(!/\.sort\(\(a, b\) => a\.chapter - b\.chapter\)/.test(SRC),
        'plus aucun tri par soustraction directe des numéros');
    assert.match(fonction('renderNextChapter'), /neighborChapter\(1\)/);
    assert.match(fonction('chapitreSuivant'), /neighborChapter\(1\)/);
    assert.match(fonction('renderToolbar'), /neighborChapter\(-1\)[\s\S]*neighborChapter\(1\)/);
});

test('au dernier chapitre, le lecteur dit pourquoi il n\'y a pas de suite', () => {
    const i = SRC.indexOf('    const FINS = {'), fins = SRC.slice(i, SRC.indexOf('\n    };\n', i));
    for (const statut of ['completed', 'cancelled', 'hiatus', 'autre']) assert.match(fins, new RegExp(`${statut}: \\{ signe:`), statut);
    assert.match(fonction('renderNextChapter'), /el\.innerHTML = finDeSerie\(/);
});

test('un chapitre vide atteint en tournant les chapitres enchaîne dans le même sens', () => {
    const i = SRC.indexOf('if (!totalPages) {');
    const bloc = SRC.slice(i, SRC.indexOf('\n            }\n', i));
    assert.match(bloc, /retenirChapitreVide\(chapterId\)/);
    assert.match(bloc, /location\.replace\(urlChapitre\(suite, saut\)\)/);
    assert.match(bloc, /showError\('Ce chapitre ne contient aucune page', neighborChapter\(1\)\)/);
});

test('LEC-08 : le même numéro dans une autre langue n\'est pas la suite', () => {
    const l = [{ id: '1fr', chapter: '1', lang: 'fr' }, { id: '1en', chapter: '1', lang: 'en' },
        { id: '2en', chapter: '2', lang: 'en' }, { id: '2fr', chapter: '2', lang: 'fr' }, { id: '3en', chapter: '3', lang: 'en' }];
    assert.equal(lecteur(l, '1fr').neighborChapter(1).id, '2fr', 'et dans la langue qu\'on lit');
    assert.equal(lecteur(l, '2fr').neighborChapter(1).id, '3en', 'à défaut, l\'autre langue');
    assert.equal(lecteur(l, '2en').neighborChapter(-1).id, '1en');
    // Deux parties d'un même chapitre, ou deux tomes qui repartent à 1 : rien n'est sauté.
    assert.equal(lecteur([{ id: 'a', chapter: '1', lang: 'fr' }, { id: 'b', chapter: '1', lang: 'fr' }], 'a').neighborChapter(1).id, 'b');
    assert.equal(lecteur([{ id: 'a', chapter: '1', lang: 'fr', volume: 1 }, { id: 'b', chapter: '1', lang: 'en', volume: 2 }], 'a').neighborChapter(1).id, 'b');
});

test('LEC-08 : les chapitres déjà lus se sautent en avançant, jamais en reculant', () => {
    const l = [1, 2, 3, 4].map(n => ({ id: 'c' + n, chapter: String(n) }));
    assert.equal(lecteur(l, 'c1', [], [2, 3]).neighborChapter(1).id, 'c4');
    assert.equal(lecteur(l, 'c4', [], [2, 3]).neighborChapter(-1).id, 'c3');
});
