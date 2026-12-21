// FIC-03 : MangaDex nomme l'équipe de chaque chapitre et garde les autres versions.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const axios = require('axios');

const groupe = (name) => ({ type: 'scanlation_group', attributes: { name } });
const ch = (id, chapter, lang, nom) => ({ id, attributes: { chapter: String(chapter), translatedLanguage: lang, pages: 10 }, relationships: nom ? [groupe(nom)] : [] });
const FLUX = [ch('a2', 2, 'en', 'Alpha'), ch('b2', 2, 'fr', 'Bêta'), ch('a1', 1, 'en', 'Alpha'), ch('x1', 1, 'en', null)];

let demandes = [];
const creer = axios.create;
axios.create = () => ({ get: async (path, { params }) => { demandes.push({ path, params }); return { data: { total: FLUX.length, data: FLUX } }; } });
const md = require('../extensions/mangadex/index.js');
axios.create = creer;

test('les équipes sont demandées, nommées, et les versions gardées', async () => {
    const r = await md.getChapters('m1', { lang: 'fr,en' });
    assert.deepStrictEqual(demandes[0].params['includes[]'], ['scanlation_group']);
    const deux = r.results.find((c) => c.chapter === 2);
    assert.strictEqual(deux.id, 'b2', 'la version habituelle reste la française');
    assert.strictEqual(deux.scanlator, 'Bêta');
    assert.deepStrictEqual(deux.versions.map((v) => [v.id, v.scanlator]), [['a2', 'Alpha'], ['b2', 'Bêta']]);
    const un = r.results.find((c) => c.chapter === 1);
    assert.deepStrictEqual(un.versions.map((v) => v.scanlator), ['Alpha', null]);
    assert.strictEqual(r.total, 2, 'toujours un chapitre par numéro');
});
