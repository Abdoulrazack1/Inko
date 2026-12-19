// CPT-05 : le lien d'invitation et la ligne de la liste.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'invitations.js'), 'utf8');
const window = { MH: {} };
vm.runInNewContext(SRC, { window, URL, location: { href: 'http://hub.local:8088/parametres.html' } });
const I = window.MH.invitations;
const date = (d) => d;

test('lien : la page de connexion, sur la création de compte, code encodé', () => {
    assert.strictEqual(I.lien('abc_DEF-12', 'https://hub.exemple/inko/parametres.html'), 'https://hub.exemple/inko/connexion.html?invitation=abc_DEF-12#inscription');
    assert.strictEqual(I.lien('a+b'), 'http://hub.local:8088/connexion.html?invitation=a%2Bb#inscription');
});

test('ligne : la note, l’état, qui et quand', () => {
    assert.strictEqual(I.ligne({ note: 'Pour Sam', etat: 'valide', expireLe: 'le 25' }, date), 'Pour Sam · en attente, jusqu’au le 25');
    assert.strictEqual(I.ligne({ note: null, etat: 'utilisee', utiliseePar: 'Sam', utiliseeLe: 'hier' }, date), 'Sans note · utilisée par Sam le hier');
    assert.strictEqual(I.ligne({ note: 'X', etat: 'utilisee', utiliseePar: null }, date), 'X · utilisée par un compte supprimé');
    assert.strictEqual(I.ligne({ note: 'X', etat: 'expiree' }, date), 'X · expirée');
});

test('le serveur ne garde que l’empreinte du code', () => {
    const lib = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'server', 'lib', 'inscriptions.js'), 'utf8');
    assert.match(lib, /createHash\('sha256'\)/);
    assert.doesNotMatch(lib, /INSERT INTO invitations \([^)]*\bcode\b/);
});
