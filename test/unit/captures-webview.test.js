'use strict';
// MOB-07 : la traversée a longtemps photographié six fois le même écran en
// annonçant un succès. Ce qui la fait échouer est donc vérifié ici.
const test = require('node:test');
const assert = require('node:assert/strict');
const { defauts } = require('../../scripts-ci/mobile/captures-webview');
const bon = { page: '/stats.html', contenu: 1, largeur: 411, fenetre: 411, hauteur: 683, ecran: 731 };

test('une page à sa place ne dit rien', () => assert.deepEqual(defauts('stats.html', bon), []));

test('mauvaise page, page vide, débordement, barres du système : chacun est dit', () => {
    const un = (p, re) => { const d = defauts('stats.html', { ...bon, ...p }); assert.equal(d.length, 1); assert.match(d[0], re); };
    un({ page: '/accueil.html' }, /arrivé sur \/accueil/);
    un({ contenu: 0 }, /n'est pas affiché/);
    un({ largeur: 440 }, /déborde de 29 px/);
    un({ hauteur: 731 }, /sous les barres/);
});
