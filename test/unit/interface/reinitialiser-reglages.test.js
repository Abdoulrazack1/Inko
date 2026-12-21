// HUB-10 — ce qui change quand on rend des réglages à leur valeur d'origine.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { extraire } = require('../../helpers/extraire');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'parametres.js'), 'utf8');
const ecartsRaz = new Function(extraire(SRC, '    function ecartsRaz(prefs, cles, defaut) {') + 'return ecartsRaz;')();
const DEF = { theme: 'dark', echelle: '100', zoom: 100 };
const defaut = (k) => DEF[k];

test('seuls les réglages qui diffèrent de l’origine sont listés', () => {
    const prefs = { theme: 'light', echelle: 100, zoom: 100, readMode: undefined };
    assert.deepStrictEqual(ecartsRaz(prefs, ['theme', 'echelle', 'zoom', 'readMode'], defaut),
        [{ cle: 'theme', avant: 'light', apres: 'dark' }]);
});

test('une clé sans défaut connu est retirée', () => {
    assert.deepStrictEqual(ecartsRaz({ tts_vitesse: 1.4 }, ['tts_vitesse', 'absente'], defaut),
        [{ cle: 'tts_vitesse', avant: 1.4, apres: undefined }]);
});

test('le stockage sait retirer un réglage, et le hub reçoit null', () => {
    const st = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'storage.js'), 'utf8');
    assert.match(st, /removePref\(k\)/);
    assert.match(SRC, /saveSettings\(Object\.fromEntries\(cles\.map\(k => \[k, null\]\)\)\)/);
});
