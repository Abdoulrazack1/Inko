// HUB-05 — ce qui sort du journal ne désigne personne.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');
const J = loadScripts(['journal-serveur.js']).MH.journalServeur;

test('compte, e-mail, adresse IP, nom dans les chemins et paramètres disparaissent', () => {
    const l = J.anonymiser({ t: '2026-12-14T10:00:00Z', niveau: 'erreur', rid: 'ab12', statut: 500, user: 26, secretAjouteDemain: 'x',
        message: 'ENOENT C:\\Users\\Ines Martin\\AppData\\x.json pour ines.m+lu@exemple.fr depuis 192.168.1.20 via https://moi:passe@nuage.fr/dav?jeton=abc&x=1',
        pile: 'Error\n    at f (/home/ines/inko/server/a.js:3:4)\n    at g (C:/Users/ines/b.js:1:1)' });
    assert.doesNotMatch(JSON.stringify(l), /ines|martin|192\.168|jeton|abc&|passe|secretAjoute|"user"/i);
    assert.match(l.message, /AppData\\x\.json/, 'ce qui aide au diagnostic reste');
    assert.match(l.message, /https:\/\/nuage\.fr\/dav\?…/);
    assert.match(l.pile, /inko\/server\/a\.js:3:4/);
    assert.equal(l.rid, 'ab12');
});

test('la recherche trouve un message, une route, une référence ou un statut', () => {
    const l = [{ message: 'Base injoignable' }, { route: '/api/me/favorites', statut: 404, rid: 'ff01' }];
    for (const q of ['favorites', 'FF01', '404']) assert.equal(J.filtrer(l, q).length, 1, q);
    assert.equal(J.filtrer(l, '  ').length, 2);
    assert.equal(J.filtrer(l, 'rien').length, 0);
});
