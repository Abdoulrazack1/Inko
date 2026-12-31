// C51 : un .gz s'ouvre aussi sans DecompressionStream (le moteur livré avec Android 8).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { JSDOM } = require('jsdom');

const WEB = path.join(__dirname, '..', '..', '..', 'web', 'assets');
const lire = (...p) => fs.readFileSync(path.join(WEB, ...p), 'utf8');

function ancien() {
    const w = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only' }).window;
    assert.equal(w.DecompressionStream, undefined);
    w.setImmediate = setImmediate;   // ce dont JSZip se sert pour rendre la main
    w.MH = { charger: async (f) => { w.eval(lire(...f.replace('assets/', '').split('/'))); } };
    w.eval(lire('js', 'gz.js'));
    return w;
}
const TEXTE = 'id,titre\n11,Alice’s Adventures in Wonderland\n'.repeat(5000);

test('un .gz se lit sans DecompressionStream, avec ou sans nom de fichier dans l’en-tête', async () => {
    const w = ancien(), gz = zlib.gzipSync(Buffer.from(TEXTE));
    const nomme = Buffer.concat([gz.subarray(0, 3), Buffer.from([8]), gz.subarray(4, 10), Buffer.from('pg_catalog.csv\0'), gz.subarray(10)]);
    for (const o of [gz, nomme]) assert.equal(Buffer.from(await w.MHGz.ouvrir(new w.Uint8Array(o))).toString('utf8'), TEXTE);
});

test('un .gz coupé est refusé, il ne rend pas un contenu faux', async () => {
    const w = ancien(), gz = zlib.gzipSync(Buffer.from(TEXTE));
    await assert.rejects(w.MHGz.ouvrir(new w.Uint8Array(gz.subarray(0, 12))));
    await assert.rejects(w.MHGz.ouvrir(new w.Uint8Array(gz.subarray(0, gz.length - 60))));
});
