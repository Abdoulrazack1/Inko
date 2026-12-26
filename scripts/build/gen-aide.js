#!/usr/bin/env node
// gen-aide.js — le centre d'aide lu par l'application (HUB-02)
//
// docs/guides/aide.md reste le seul texte écrit à la main : ce script en tire
// web/assets/aide.json, que la page aide.html affiche, et cherche, hors ligne.
//
// L'anglais (docs/guides/en/aide.md) devient aide.en.json, avec les ancres du
// français : un lien vers un sujet vaut dans les deux langues. Sous chaque titre
// anglais, « <!-- de : ancre empreinte --> » dit quel texte français il suit.
// Dès que ce texte change, l'empreinte ne va plus et le script nomme le sujet.
//
//   node scripts/build/gen-aide.js           → écrit les deux fichiers
//   node scripts/build/gen-aide.js --check   → échoue s'ils sont périmés (CI)
//   node scripts/build/gen-aide.js --relu    → l'anglais relu suit de nouveau le français
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const SOURCE = path.join(RACINE, 'docs', 'guides', 'aide.md');
const SORTIE = path.join(RACINE, 'web', 'assets', 'aide.json');
const SOURCE_EN = path.join(RACINE, 'docs', 'guides', 'en', 'aide.md');
const SORTIE_EN = path.join(RACINE, 'web', 'assets', 'aide.en.json');

/** « J'ai retiré des séries » → « jai-retire-des-series » : une ancre stable. */
function ancre(titre) {
    return String(titre).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** [{ id, titre, theme, blocs: [['h'|'p'|'li'|'ol'|'code', texte]] }], dans l'ordre du fichier. */
function lire(md, langue = 'fr') {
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
        const de = /^<!-- de : (\S+) (\S+) -->$/.exec(ligne);
        if (de) { s.de = de[1]; s.empreinte = de[2]; continue; }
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
    // ne tombe plus seul au début d'une ligne. L'anglais n'en met pas.
    const insecable = (t) => langue !== 'fr' ? t : t.replace(/ (?=[?!:;»])/g, '\u00a0').replace(/« /g, '«\u00a0');
    for (const x of sujets) {
        x.titre = insecable(x.titre);
        for (const b of x.blocs) if (b[0] !== 'code') b[1] = insecable(b[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'));
    }
    return sujets;
}

/** Ce qui change quand le texte français d'un sujet change. */
const empreinte = (sujet) => crypto.createHash('sha256').update(JSON.stringify([sujet.titre, sujet.blocs])).digest('hex').slice(0, 8);

/** Les sujets anglais sous l'ancre et le thème du français, et ce qui ne va pas. */
function relier(francais, anglais) {
    const soucis = [], parAncre = new Map(anglais.map((s) => [s.de, s]));
    const sujets = francais.flatMap((f) => {
        const a = parAncre.get(f.id);
        if (!a) { soucis.push(`« ${f.titre} » manque en anglais`); return []; }
        parAncre.delete(f.id);
        if (a.empreinte !== empreinte(f)) soucis.push(`« ${f.titre} » a changé : relis « ${a.titre} »`);
        return [{ id: f.id, titre: a.titre, theme: f.theme, blocs: a.blocs }];
    });
    for (const a of parAncre.values()) soucis.push(`« ${a.titre} » ne suit aucun sujet français (${a.de || 'sans ligne « de : »'})`);
    return { sujets, soucis };
}

if (require.main === module) {
    const texte = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n') : '');
    const francais = lire(texte(SOURCE));
    if (process.argv.includes('--relu')) {
        const par = new Map(francais.map((f) => [f.id, empreinte(f)]));
        fs.writeFileSync(SOURCE_EN, texte(SOURCE_EN).replace(/^<!-- de : (\S+) \S+ -->$/gm, (tout, id) => (par.has(id) ? `<!-- de : ${id} ${par.get(id)} -->` : tout)));
    }
    const { sujets, soucis } = relier(francais, lire(texte(SOURCE_EN), 'en'));
    if (soucis.length) {
        console.error(`✖ docs/guides/en/aide.md ne suit plus le français :\n  ${soucis.join('\n  ')}\n  Une fois l'anglais corrigé : node scripts/build/gen-aide.js --relu`);
        process.exit(1);
    }
    for (const [sortie, contenu] of [[SORTIE, francais], [SORTIE_EN, sujets]]) {
        const json = JSON.stringify(contenu) + '\n', nom = path.basename(sortie);
        if (!process.argv.includes('--check')) { fs.writeFileSync(sortie, json); console.log(`✓ web/assets/${nom}`); continue; }
        if (texte(sortie) !== json) { console.error(`✖ web/assets/${nom} ne suit plus son texte : node scripts/build/gen-aide.js`); process.exit(1); }
        console.log(`✓ ${nom} à jour`);
    }
}
module.exports = { lire, ancre, relier, empreinte };
