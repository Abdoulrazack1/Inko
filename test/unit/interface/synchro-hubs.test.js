// SAU-09 : ce que la carte « Un deuxième hub » dit du dernier passage.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

test('le bilan se lit en trois nombres, et la question dit où ça partirait', () => {
    const { faits, question } = loadScripts(['synchro-hubs.js']).MHSynchroHubs;
    assert.deepEqual(JSON.parse(JSON.stringify(faits({ recus: 1, envoyes: 3, retires: 0 }))), [[1, 'reçu ici'], [3, 'envoyés là-bas'], [0, 'retiré']]);
    assert.equal(faits(null).length, 0);
    assert.equal(faits({ arret: { ici: 1, labas: 0 } }).length, 0);
    assert.equal(question({ ici: 0, labas: 40 }), 'La synchronisation retirerait 40 éléments sur l’autre hub. Rien n’a été fait.');
    assert.equal(question({ ici: 1, labas: 12 }), 'La synchronisation retirerait 12 éléments sur l’autre hub et 1 élément ici. Rien n’a été fait.');
});
