#!/usr/bin/env node
// ============================================================
// vieillir-worker.js — un service worker d'avant, pour essayer une mise à jour (SRC-13)
// ------------------------------------------------------------
//   node scripts/mobile/vieillir-worker.js <service-worker.js du paquet Android>
//
// Il recopie tout le paquet et ne connaît pas les images d'extensions, comme
// avant. Après la mise à jour de l'app, le nouveau doit prendre sa place.
// ============================================================
'use strict';

const fs = require('fs');

const [fichier] = process.argv.slice(2);
let texte = fs.readFileSync(fichier, 'utf8');
for (const [avant, apres] of [
    [/^const CACHE_VERSION = '[^']+';$/m, "const CACHE_VERSION = 'inko-0.0.1-ancien';"],
    [/^const DANS_APP = true;$/m, 'const DANS_APP = false;'],
    ["url.pathname.startsWith('/_inko_mihon_/') ?", 'false ?'],
]) {
    const suite = texte.replace(avant, apres);
    if (suite === texte) throw new Error(`${fichier} : ${avant} introuvable`);
    texte = suite;
}
fs.writeFileSync(fichier, texte);
