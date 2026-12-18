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

// HUB-03 : une capture s'écrit comme une image Markdown, seule sur sa ligne :
//   ![Ce qu'on voit](web/assets/nouveautes/fichier.jpg)
// Le fichier doit exister, rester léger (il part dans l'application) et
// donner ses dimensions, pour que la page ne saute pas à son arrivée.
const CAPTURES = 'web/assets/nouveautes/';
const POIDS_MAX = 150 * 1024;

/** Largeur et hauteur d'un PNG ou d'un JPEG, lues dans l'en-tête ; null sinon. */
function dimensions(o) {
    if (o.length > 24 && o.readUInt32BE(0) === 0x89504e47) return [o.readUInt32BE(16), o.readUInt32BE(20)];
    if (o[0] === 0xff && o[1] === 0xd8) {
        for (let i = 2; i + 9 < o.length;) {
            if (o[i] !== 0xff) return null;
            const m = o[i + 1], n = o.readUInt16BE(i + 2);
            if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [o.readUInt16BE(i + 7), o.readUInt16BE(i + 5)];
            i += 2 + n;
        }
    }
    return null;
}

function capture(legende, chemin, racine) {
    if (!chemin.startsWith(CAPTURES) || chemin.includes('..')) throw new Error(`Capture hors de ${CAPTURES} : ${chemin}`);
    const fichier = path.join(racine, chemin);
    if (!fs.existsSync(fichier)) throw new Error(`Capture introuvable : ${chemin}`);
    const o = fs.readFileSync(fichier);
    if (o.length > POIDS_MAX) throw new Error(`Capture trop lourde (${Math.round(o.length / 1024)} Ko, ${POIDS_MAX / 1024} au plus) : ${chemin}`);
    const d = dimensions(o);
    if (!d) throw new Error(`Capture illisible (PNG ou JPEG attendu) : ${chemin}`);
    if (!legende.trim()) throw new Error(`Capture sans légende : ${chemin}`);
    return ['img', chemin.slice('web/'.length), legende.trim(), d[0], d[1]];
}

/** [{ v, titre, blocs: [['h'|'p'|'li'|'code', texte] | ['img', src, légende, l, h]] }], la plus récente d'abord. */
function lire(md, racine = RACINE) {
    const versions = [];
    let v = null, bloc = null;
    for (const ligne of String(md).replace(/\r\n/g, '\n').split('\n')) {
        const tete = /^## (\d+\.\d+(?:\.\d+)?)(?:\s+—\s+(.*))?$/.exec(ligne);
        if (tete) { v = { v: tete[1], titre: (tete[2] || '').trim(), blocs: [] }; versions.push(v); bloc = null; continue; }
        if (/^## /.test(ligne)) { v = null; continue; }
        if (!v) continue;
        if (!ligne.trim()) { bloc = null; continue; }
        const img = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.exec(ligne);
        if (img) { v.blocs.push(capture(img[1], img[2], racine)); bloc = null; continue; }
        const h = /^###+ (.*)$/.exec(ligne), li = /^\s{0,3}[-*] (.*)$/.exec(ligne);
        if (h) { v.blocs.push(['h', h[1].trim()]); bloc = null; } else if (li) { bloc = ['li', li[1].trim()]; v.blocs.push(bloc); } else if (/^ {4}/.test(ligne) && (!bloc || bloc[0] === 'code')) {
            if (bloc) bloc[1] += '\n' + ligne.slice(4); else { bloc = ['code', ligne.slice(4)]; v.blocs.push(bloc); }
        } else if (bloc) bloc[1] += ' ' + ligne.trim();
        else { bloc = ['p', ligne.trim()]; v.blocs.push(bloc); }
    }
    for (const x of versions) for (const b of x.blocs) if (b[0] !== 'code' && b[0] !== 'img') b[1] = b[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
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
module.exports = { lire, dimensions };
