// ============================================================
// test/unit/bibliotheque/reco-anilist.test.js — FEA-19 : les recommandations par genres
// croisés, renforcées par celles des lecteurs d'AniList.
// ------------------------------------------------------------
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const racine = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(racine, ...p), 'utf8');
function charger() {
    const window = {};
    const localStorage = { getItem: () => null, setItem() {} };
    new Function('window', 'localStorage', lire('web', 'assets', 'js', 'reco-tags.js'))(window, localStorage);
    return window.MH.recoTags;
}

test('titres pliés : casse, accents, ponctuation ne séparent plus deux catalogues', () => {
    const { plierTitre } = charger();
    assert.strictEqual(plierTitre('Shingeki no Kyojin: Attack on Titan!'), 'shingeki no kyojin attack on titan');
    assert.strictEqual(plierTitre('Hōseki no Kuni'), 'hoseki no kuni');
    assert.strictEqual(plierTitre('L’Attaque des Titans'), 'l attaque des titans');
    assert.strictEqual(plierTitre('  Vinland   SAGA '), 'vinland saga');
});

test('l’index retient la première série aimée qui recommande un titre, et ignore les titres trop courts', () => {
    const { indexAniList } = charger();
    const idx = indexAniList([
        { origine: 'Berserk', titres: ['Vagabond', 'Claymore', 'X'] },
        { origine: 'Vinland Saga', titres: ['vagabond', 'Kingdom'] },
    ]);
    assert.strictEqual(idx.get('vagabond'), 'Berserk');
    assert.strictEqual(idx.get('kingdom'), 'Vinland Saga');
    assert.ok(!idx.has('x'));
});

test('un candidat désigné par les deux signaux passe devant, et on sait pourquoi', () => {
    const { indexAniList, renforcer } = charger();
    const idx = indexAniList([{ origine: 'Berserk', titres: ['Claymore', 'Vagabond'] }]);
    const sortie = renforcer([
        { m: { title: 'Gros score' }, score: 5, communs: ['Action', 'Fantasy'] },
        { m: { title: 'Claymore' }, score: 1, communs: ['Action', 'Fantasy'] },
        { m: { title: 'Autre titre', titleAlt: ['VAGABOND'] }, score: 0.5, communs: ['Action', 'Drame'] },
    ], idx);
    assert.deepStrictEqual(sortie.map(c => c.m.title), ['Claymore', 'Autre titre', 'Gros score']);
    assert.strictEqual(sortie[0].anilist, 'Berserk');
    assert.strictEqual(sortie[2].anilist, undefined);
    assert.deepStrictEqual(renforcer([{ m: { title: 'A' }, score: 2 }], new Map()).map(c => c.score), [2], 'sans AniList : inchangé');
});

test('branchements : accueil, serveur (titres romaji ET anglais)', () => {
    const acc = lire('web', 'assets', 'js', 'accueil.js');
    assert.match(acc, /const idx = await recosAniList\(lectures, notes\);/);
    assert.match(acc, /R\.renforcer\(\[\.\.\.vus\.values\(\)\], idx\)/);
    // carte() échappe `sous` : un MH.esc ici l'échapperait deux fois.
    // Court : la carte coupe à une ligne, et c'est le nom de la série qui compte.
    assert.match(acc, /Fans de « \$\{anilist\} »/);
    const srv = lire('server', 'controllers', 'anilist.controller.js');
    assert.match(srv, /titres: \[m\.title\?\.romaji, m\.title\?\.english\]\.filter\(Boolean\)/);
});
