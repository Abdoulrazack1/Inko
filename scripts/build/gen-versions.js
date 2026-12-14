#!/usr/bin/env node
// gen-versions.js — « Quoi de neuf » lu par l'application (HUB-03)
//
// CHANGELOG.md reste le seul texte écrit à la main : ce script en tire
// web/assets/versions.json, que la page versions.html affiche hors ligne.
//
//   node scripts/build/gen-versions.js           → écrit le fichier
//   node scripts/build/gen-versions.js --check   → échoue s'il est périmé (CI)
'use strict';
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const SORTIE = path.join(RACINE, 'web', 'assets', 'versions.json');

/** [{ v, titre, blocs: [['h'|'p'|'li'|'code', texte]] }], la plus récente d'abord. */
function lire(md) {
    const versions = [];
    let v = null, bloc = null;
    for (const ligne of String(md).replace(/\r\n/g, '\n').split('\n')) {
        const tete = /^## (\d+\.\d+(?:\.\d+)?)(?:\s+—\s+(.*))?$/.exec(ligne);
        if (tete) { v = { v: tete[1], titre: (tete[2] || '').trim(), blocs: [] }; versions.push(v); bloc = null; continue; }
        if (/^## /.test(ligne)) { v = null; continue; }
        if (!v) continue;
        if (!ligne.trim()) { bloc = null; continue; }
        const h = /^###+ (.*)$/.exec(ligne), li = /^\s{0,3}[-*] (.*)$/.exec(ligne);
        if (h) { v.blocs.push(['h', h[1].trim()]); bloc = null; } else if (li) { bloc = ['li', li[1].trim()]; v.blocs.push(bloc); } else if (/^ {4}/.test(ligne) && (!bloc || bloc[0] === 'code')) {
            if (bloc) bloc[1] += '\n' + ligne.slice(4); else { bloc = ['code', ligne.slice(4)]; v.blocs.push(bloc); }
        } else if (bloc) bloc[1] += ' ' + ligne.trim();
        else { bloc = ['p', ligne.trim()]; v.blocs.push(bloc); }
    }
    for (const x of versions) for (const b of x.blocs) if (b[0] !== 'code') b[1] = b[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
    return versions;
}

if (require.main === module) {
    const json = JSON.stringify(lire(fs.readFileSync(path.join(RACINE, 'CHANGELOG.md'), 'utf8'))) + '\n';
    if (process.argv.includes('--check')) {
        const actuel = fs.existsSync(SORTIE) ? fs.readFileSync(SORTIE, 'utf8').replace(/\r\n/g, '\n') : '';
        if (actuel !== json) { console.error('✖ web/assets/versions.json ne suit plus CHANGELOG.md : node scripts/build/gen-versions.js'); process.exit(1); }
        console.log('✔ versions.json à jour');
    } else { fs.writeFileSync(SORTIE, json); console.log(`✔ versions.json : ${JSON.parse(json).length} version(s)`); }
}
module.exports = { lire };
