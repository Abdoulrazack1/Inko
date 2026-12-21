// CNF-11 — « Effacer mes traces » ne prend que des traces : jamais la
// bibliothèque, les téléchargements ou les réglages.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { extraire } = require('../../helpers/extraire');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'parametres.js'), 'utf8');
const consts = SRC.slice(SRC.indexOf('    const TRACES_CLES'), SRC.indexOf('    /** Les clés de l'));
const { clesTraces, cachesTraces } = new Function(consts + extraire(SRC, '    function clesTraces(cles) {') + extraire(SRC, '    function cachesTraces(noms) {') + 'return { clesTraces, cachesTraces };')();

test('seules les traces de lecture sont prises sur l’appareil', () => {
    const cles = ['mh_prefs', 'inko_lib_mirror', 'inko_userdata_v1', 'inko_dl_file_v1', 'inko_moi_local', 'inko_verrou',
        'inko_pos_fine', 'inko_tts_reprise', 'inko_verif:mangadex:42', 'inko_sync_journal', 'inko_notified'];
    assert.deepStrictEqual(clesTraces(cles), ['inko_pos_fine', 'inko_tts_reprise', 'inko_verif:mangadex:42', 'inko_sync_journal', 'inko_notified']);
});

test('les chapitres téléchargés et l’application restent en cache', () => {
    const noms = ['inko-offline', 'inko-2.9.0-abc-static', 'inko-2.9.0-abc-covers', 'inko-2.9.0-abc-runtime', 'autre'];
    assert.deepStrictEqual(cachesTraces(noms), ['inko-2.9.0-abc-covers', 'inko-2.9.0-abc-runtime']);
});
