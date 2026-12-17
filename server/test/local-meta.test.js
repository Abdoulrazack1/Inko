// FMT-03 : les métadonnées envoyées avec un import sont bornées et triées.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { _validerMeta: valider } = require('../controllers/local.controller');

test('les champs connus passent, nettoyés ; les autres sont jetés', () => {
    const r = valider(JSON.stringify({
        serie: '  Berserk ', numero: 3, auteurs: ['Miura', 'Miura', '', 42], genres: 'pas une liste',
        annee: 1992, script: '<script>', resume: 'a\u0000b', inconnu: { x: 1 },
    }));
    assert.deepStrictEqual(r, { serie: 'Berserk', numero: '3', resume: 'a b', auteurs: ['Miura', '42'], annee: 1992 });
});

test('bornes : longueur des textes, taille des listes, année plausible', () => {
    const r = valider(JSON.stringify({ titre: 'x'.repeat(1000), genres: Array.from({ length: 50 }, (_, i) => 'g' + i), annee: 3000 }));
    assert.strictEqual(r.titre.length, 300);
    assert.strictEqual(r.genres.length, 30);
    assert.strictEqual(r.annee, undefined);
});

test('rien d’exploitable : null, sans erreur', () => {
    for (const v of [undefined, '', 'pas du json', '[1,2]', 'null', '{}', 'x'.repeat(20001)]) assert.strictEqual(valider(v), null, String(v).slice(0, 20));
});

test('FMT-04 : nom et taille d’origine gardés pour reconnaître un fichier déjà importé', () => {
    assert.deepStrictEqual(valider(JSON.stringify({ fichier: 'Tome 1.cbr', octets: 1234 })), { fichier: 'Tome 1.cbr', octets: 1234 });
    assert.strictEqual(valider(JSON.stringify({ octets: -1 })), null);
    assert.strictEqual(valider(JSON.stringify({ octets: '12' })), null);
});
