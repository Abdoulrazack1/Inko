// FIC-07 — « Vérifier les chapitres » laisse sa date et son résultat.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { extraire } = require('../../helpers/extraire');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'serie.js'), 'utf8');
const ligneVerif = new Function(extraire(SRC, '    function ligneVerif(checkedAt, local, relatif = (d) => MH.relTime(d)) {') + 'return ligneVerif;')();
const rel = (t) => '@' + t;

test('rien de connu : pas de ligne', () => {
    assert.strictEqual(ligneVerif(null, null, rel), null);
    assert.strictEqual(ligneVerif('pas une date', { at: 'x' }, rel), null);
});

test('seulement le hub : la date, sans résultat', () => {
    const t = Date.UTC(2026, 11, 1);
    assert.deepStrictEqual(ligneVerif(new Date(t).toISOString(), null, rel),
        { at: t, ko: false, texte: 'Dernière vérification @' + t });
});

test('le clic ici, plus récent ou du même moment que le hub, donne son résultat', () => {
    const t = Date.UTC(2026, 11, 1);
    const l = ligneVerif(new Date(t + 30000).toISOString(), { at: t, ko: true, texte: 'échec : HTTP 503' }, rel);
    assert.deepStrictEqual(l, { at: t, ko: true, texte: 'Dernière vérification @' + t + ' : échec : HTTP 503' });
});

test('une vérification de fond plus récente l’emporte sur un vieux clic', () => {
    const t = Date.UTC(2026, 11, 1);
    const l = ligneVerif(new Date(t + 864e5).toISOString(), { at: t, ko: false, texte: 'série à jour' }, rel);
    assert.strictEqual(l.texte, 'Dernière vérification @' + (t + 864e5));
});

test('le favori transmet sa date de vérification à la page', () => {
    assert.match(SRC, /favCheckedAt = myFav\?\.checkedAt \|\| null;/);
    assert.match(SRC, /id="chapVerif"/);
});
