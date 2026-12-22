#!/usr/bin/env node
// gen-aide.js — le centre d'aide lu par l'application (HUB-02)
//
// docs/guides/aide.md reste le seul texte écrit à la main : ce script en tire
// web/assets/aide.json, que la page aide.html affiche, et cherche, hors ligne.
//
//   node scripts/build/gen-aide.js           → écrit le fichier
//   node scripts/build/gen-aide.js --check   → échoue s'il est périmé (CI)
'use strict';
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const SOURCE = path.join(RACINE, 'docs', 'guides', 'aide.md');
const SORTIE = path.join(RACINE, 'web', 'assets', 'aide.json');

/** « J'ai retiré des séries » → « jai-retire-des-series » : une ancre stable. */
function ancre(titre) {
    return String(titre).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** [{ id, titre, theme, blocs: [['h'|'p'|'li'|'ol'|'code', texte]] }], dans l'ordre du fichier. */
function lire(md) {
    const sujets = [];
    let s = null, bloc = null, clos = null;
    for (const ligne of String(md).replace(/\r\n/g, '\n').split('\n')) {
        if (clos !== null) {
            if (/^```/.test(ligne)) { clos = null; bloc = null; } else bloc[1] += (bloc[1] ? '\n' : '') + ligne;
            continue;
        }
        const tete = /^## (.+)$/.exec(ligne);
        if (tete) { s = { id: ancre(tete[1]), titre: tete[1].trim(), theme: '', blocs: [] }; sujets.push(s); bloc = null; continue; }
        if (!s) continue;
        const theme = /^<!-- thème : (.+) -->$/.exec(ligne);
        if (theme) { s.theme = theme[1].trim(); continue; }
        if (/^```/.test(ligne)) { clos = ''; bloc = ['code', '']; s.blocs.push(bloc); continue; }
        if (!ligne.trim()) { bloc = null; continue; }
        const h = /^###+ (.*)$/.exec(ligne), li = /^\s{0,3}[-*] (.*)$/.exec(ligne), ol = /^\s{0,3}\d+\. (.*)$/.exec(ligne);
        if (h) { s.blocs.push(['h', h[1].trim()]); bloc = null; }
        else if (li) { bloc = ['li', li[1].trim()]; s.blocs.push(bloc); }
        else if (ol) { bloc = ['ol', ol[1].trim()]; s.blocs.push(bloc); }
        else if (bloc) bloc[1] += ' ' + ligne.trim();
        else { bloc = ['p', ligne.trim()]; s.blocs.push(bloc); }
    }
    // Une espace insécable devant « ? », « : » et dans les guillemets : le signe
    // ne tombe plus seul au début d'une ligne.
    const insecable = (t) => t.replace(/ (?=[?!:;»])/g, '\u00a0').replace(/« /g, '«\u00a0');
    for (const x of sujets) {
        x.titre = insecable(x.titre);
        for (const b of x.blocs) if (b[0] !== 'code') b[1] = insecable(b[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'));
    }
    return sujets;
}

if (require.main === module) {
    const json = JSON.stringify(lire(fs.readFileSync(SOURCE, 'utf8'))) + '\n';
    if (process.argv.includes('--check')) {
        const actuel = fs.existsSync(SORTIE) ? fs.readFileSync(SORTIE, 'utf8').replace(/\r\n/g, '\n') : '';
        if (actuel !== json) { console.error('✖ web/assets/aide.json ne suit plus docs/guides/aide.md : node scripts/build/gen-aide.js'); process.exit(1); }
        console.log('✓ aide.json à jour');
    } else {
        fs.writeFileSync(SORTIE, json);
        console.log('✓ web/assets/aide.json');
    }
}
module.exports = { lire, ancre };
