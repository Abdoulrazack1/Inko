// BIB-09 : une série, plusieurs sources — la liste réunie, l'identifiant qui dit d'où vient un chapitre.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');
const serveur = require('../../../server/lib/sources-liees');
const ici = (x) => JSON.parse(JSON.stringify(x));
const L = () => loadScripts(['sources-liees.js']).MH.sourcesLiees;

test('les chapitres manquants s’ajoutent, les autres deviennent des versions', () => {
    const r = ici(L().unir([{ id: 's3', chapter: 3 }, { id: 's1', chapter: 1 }], [{ source: 'x', chapitres: [{ id: 'x4', chapter: 4 }, { id: 'x3', chapter: '3', lang: 'en' }, { id: 'x2', chapter: 2 }, { id: 'nul', chapter: null }] }]));
    assert.deepStrictEqual(r.map((c) => c.id), ['@x~x4', 's3', '@x~x2', 's1']);
    assert.deepStrictEqual(r[1].versions.map((v) => v.id), ['s3', '@x~x3']);
    assert.strictEqual(r[0].source, 'x');
    // Sa source muette : la première qui a quelque chose tient lieu de liste.
    assert.deepStrictEqual(ici(L().unir(null, [{ source: 'x', chapitres: [{ id: 'a', chapter: 1 }] }, { source: 'y', chapitres: [{ id: 'b', chapter: 1 }] }])).map((c) => [c.id, c.versions.length]), [['@x~a', 2]]);
});

test('rien à ajouter : l’ordre de la source ne bouge pas', () => {
    const r = ici(L().unir([{ id: 'p2', chapter: 1 }, { id: 'p1', chapter: 5 }], [{ source: 'x', chapitres: [{ id: 'x1', chapter: 1 }] }]));
    assert.deepStrictEqual(r.map((c) => c.id), ['p2', 'p1']);
});

test('le même identifiant ici et sur le hub', () => {
    const id = serveur.idLie('weebcentral', '01J:a~b/c');
    assert.deepStrictEqual(ici(L().decoder(id)), ['weebcentral', '01J:a~b/c']);
    assert.strictEqual(L().decoder('01J:a~b/c'), null);
});
