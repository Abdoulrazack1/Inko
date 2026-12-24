// A11-09 : ce qu'une phrase entendue déclenche, et ce qu'elle ne déclenche pas.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('../../helpers/dom');

const w = loadScripts(['storage.js', 'global.js', 'commandes-vocales.js']);
const { comprendre, PHRASES } = w.MHCommandes;

test('la formule la plus longue gagne : « chapitre suivant » n’est pas « suivant »', () => {
    assert.equal(comprendre('Suivant', 'fr'), 'avancer');
    assert.equal(comprendre('Chapitre suivant.', 'fr'), 'chapSuiv');
    assert.equal(comprendre('va à la page précédente', 'fr'), 'reculer');
    assert.equal(comprendre('Reglages', 'fr'), 'reglages');
    assert.equal(comprendre('zoom arrière', 'fr'), 'zoomMoins');
    assert.equal(comprendre('Next chapter', 'en'), 'chapSuiv');
    assert.equal(comprendre('Go back', 'en'), 'reculer');
});

test('une conversation, un mot voisin ou un silence ne font rien', () => {
    for (const t of ['', '   ', '…', 'une suite', 'avancement', 'fermeture', 'tu as vu la page suivante du livre bleu']) assert.equal(comprendre(t, 'fr'), null, t);
    assert.equal(comprendre('uptown', 'en'), null);
});

test('chaque commande existe dans les deux langues, et les lecteurs savent la faire', () => {
    assert.deepEqual(Object.keys(PHRASES.en), Object.keys(PHRASES.fr));
    const js = (f) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', f), 'utf8');
    for (const f of ['lecteur-clavier.js', 'lecture.js']) for (const a of ['avancer', 'reculer', 'chapSuiv', 'chapPrec', 'haut', 'bas', 'reglages', 'retour']) assert.match(js(f), new RegExp(`\\b${a}: `), `${f} : ${a}`);
});

test('la voix ne part jamais vers un service en ligne', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'commandes-vocales.js'), 'utf8');
    assert.match(src, /reco\.processLocally = true/);
    assert.doesNotMatch(src, /webkitSpeechRecognition|processLocally[:=]\s*false/);
});
