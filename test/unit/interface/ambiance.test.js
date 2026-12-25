// LEC-22 : le son qui va avec une série. Les sons eux-mêmes sont mesurés dans
// test/e2e/ambiance-lecteurs.spec.js : il faut un navigateur pour les rendre.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { loadScripts } = require('../../helpers/dom');

const w = loadScripts(['ambiance.js', 'ambiance-ecran.js', 'ambiance-sons.js'], { html: '<body></body>', url: 'http://localhost/lecture.html' });
const { deviner } = w.MHAmbiance;

test('le genre le plus parlant décide, en français comme en anglais', () => {
    for (const [genres, son] of [
        [['Action', 'Adventure'], 'vent'], [['Romance', 'School Life'], 'pluie'], [['Tranche de vie'], 'nuit'],
        [['Action', 'Horror'], 'orage'], [['Action', 'Martial Arts'], 'cloches'], [['Science-fiction', 'Romance'], 'nappe'],
        [['Fantasy', 'Action'], 'feu'], [['Détective'], 'train'], [['Sports'], 'mer'], [['Shōjo'], 'pluie'], [[{ name: 'Mystère' }], 'vent'],
    ]) assert.equal(deviner(genres).son, son, JSON.stringify(genres));
    // Le mot entier : « Warm » n'est pas la guerre, « Backstory » n'est pas l'histoire.
    assert.equal(deviner(['Stepmother']).genre, '');
    assert.deepEqual({ ...deviner([]) }, { son: 'pluie', genre: '' });
    assert.equal(deviner(['Action', 'Horror']).genre, 'Horror');
});

test('chaque son proposé existe, a son nom et un signe que la police sait tracer', () => {
    const { SONS } = w.MHAmbianceEcran;
    assert.deepEqual(Object.keys(SONS).sort(), [...w.MHSons.possibles].sort());
    const connus = require('../../../scripts/build/gen-signes.js').signes();
    for (const [id, [nom, signe]] of Object.entries(SONS)) assert.ok(nom && connus.includes(signe), `${id} : ${signe}`);
    const code = fs.readFileSync(path.join(__dirname, '../../../web/assets/js/ambiance.js'), 'utf8');
    for (const [, son] of code.matchAll(/^ {8}\['(\w+)', '/gm)) assert.ok(SONS[son], `${son} : genre sans son`);
});
