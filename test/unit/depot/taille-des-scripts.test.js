// ING-04 : un script d'interface ne dépasse pas 1 200 lignes. Ceux qui
// dépassaient déjà ont un plafond, qui ne peut que baisser : on sort une
// partie dans son fichier, puis on descend le chiffre.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const DOSSIER = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');
const PLAFOND = 1200;
const RESTE = {
    'global.js': 4210, 'bibliotheque.js': 2170, 'serie.js': 2140, 'api.js': 1950, 'parametres.js': 1850,
    'profil.js': 1460, 'chapitre.js': 1440, 'catalogue.js': 1430, 'lecture.js': 1340,
};
const lignes = (f) => fs.readFileSync(path.join(DOSSIER, f), 'utf8').split('\n').length;

test('aucun script ne grossit au-delà de son plafond', () => {
    const trop = fs.readdirSync(DOSSIER).filter((f) => f.endsWith('.js') && lignes(f) > (RESTE[f] || PLAFOND))
        .map((f) => `${f} : ${lignes(f)} lignes, plafond ${RESTE[f] || PLAFOND}`);
    assert.deepEqual(trop, [], 'sortir une partie dans un fichier chargé à la demande (MH.charger)');
});

test('un plafond trop large se resserre', () => {
    const lache = Object.keys(RESTE).filter((f) => RESTE[f] - lignes(f) > 60).map((f) => `${f} : ${lignes(f)} lignes pour ${RESTE[f]}`);
    assert.deepEqual(lache, [], 'baisser le chiffre dans ce fichier');
});
