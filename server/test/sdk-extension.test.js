// FEA-32 — le squelette créé par ext:nouvelle passe ext:essayer tel quel,
// et l'essai nomme ce qui ne va pas.
'use strict';
process.env.NODE_ENV = 'test';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { creer } = require('../../scripts-ci/extensions/nouvelle-extension');
const { essayer, trouver } = require('../../scripts-ci/extensions/essayer-extension');

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-sdk-'));
test.after(() => fs.rmSync(dossier, { recursive: true, force: true }));

for (const type of ['manga', 'novel', 'book']) {
    test(`squelette ${type} : complet de bout en bout, sans réseau`, async () => {
        const f = creer({ id: 'essai-' + type, nom: 'L\'« essai » "cité"', lang: 'fr', type, dossier });
        const src = require(trouver(path.dirname(f)));
        assert.strictEqual(src.name, 'L\'« essai » "cité"');
        const r = await essayer(src, 'exemple');
        assert.strictEqual(r.ok, true, JSON.stringify(r));
        assert.strictEqual(r.etapes.length, 4);
        // Le chemin des types mène au vrai fichier, d'où que soit créé le dossier.
        const types = /import\('([^']+)'\)/.exec(fs.readFileSync(f, 'utf8'))[1];
        if (!path.isAbsolute(types)) assert.ok(fs.existsSync(path.resolve(path.dirname(f), types) + '.d.ts'), types);
    });
}

test('n’écrase jamais, et refuse un identifiant qui sortirait du dossier', () => {
    assert.throws(() => creer({ id: 'essai-manga', dossier }), /existe déjà/);
    for (const id of ['../x', 'A B', '', 'a/b', '-a']) assert.throws(() => creer({ id, dossier }), /identifiant/);
    assert.throws(() => creer({ id: 'x', type: 'film', dossier }), /type inconnu/);
    assert.throws(() => creer({ id: 'x', lang: "fr';", dossier }), /langue/);
});

test('une forme fausse est nommée, comme par le hub', async () => {
    const src = { ...require(path.join(dossier, 'essai-manga')) };
    src.popular = async () => [{ id: '1', title: 'nu' }];
    const r = await essayer(src);
    assert.strictEqual(r.ok, false);
    assert.match(r.etapes[0].erreur, /forme inattendue pour liste : un tableau/);
});

test('un contrat incomplet s’arrête avant tout appel', async () => {
    const r = await essayer({ id: 'x', name: 'X', version: '1' });
    assert.strictEqual(r.ok, false);
    assert.ok(r.erreurs.some(e => /popular\(\)/.test(e)));
    assert.strictEqual(r.etapes.length, 0);
});
