#!/usr/bin/env node
/**
 * couleurs-en-dur.js — une couleur a un nom (UXD-04)
 *
 *     node scripts/qualite/couleurs-en-dur.js        la liste, code 1 s'il y en a
 *
 * Une couleur écrite dans une règle ne suit ni le thème, ni le contraste élevé,
 * ni le mode liseuse. Elle se déclare donc une fois, dans une propriété
 * personnalisée (`--passage: #e8b52f`), et les règles l'appellent. Les couleurs
 * communes viennent de design/jetons.json.
 *
 * Restent permis, parce qu'aucun thème ne les change :
 *   · un noir ou un blanc translucide : une ombre ou un reflet sur une image ;
 *   · un masque, où la couleur n'est qu'une opacité ;
 *   · `::backdrop` et `::highlight()`, qui n'héritent pas des propriétés
 *     personnalisées dans les navigateurs d'avant 2024.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const CSS = path.join('web', 'assets', 'css');
const JS = path.join('web', 'assets', 'js');

const COULEUR = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\([^()]*\)/gi;
const NEUTRE = /^(?:rgba?\(\s*(?:0\s*,\s*0\s*,\s*0|255\s*,\s*255\s*,\s*255)\s*,|hsla?\(\s*0\s*,\s*0%\s*,\s*(?:0|100)%\s*,)/i;
const SANS_HERITAGE = /::(?:backdrop|highlight\()/;

/** Les scripts qui dessinent sans global.css, ou que rien n'appelle. */
const SANS_FEUILLE = new Set(['barre-fenetre.js', 'hero3d.js', 'three.min.js']);

/** Le logo d'un service garde la couleur de sa marque. */
const LOGOS = new Set(['connexions.js']);

const blanchir = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
const ligne = (s, i) => s.slice(0, i).split('\n').length;

/** Les couleurs écrites dans les déclarations d'un texte CSS : [{ ligne, propriete, couleur }]. */
function dansCss(source) {
    const css = blanchir(source), trouve = [];
    // Une déclaration : `propriété: valeur`, jusqu'au `;` ou à l'accolade.
    for (const m of css.matchAll(/(?<=[{;]\s*)(-?-?[a-z][\w-]*)\s*:\s*([^;{}]+)(?=[;}])/gi)) {
        const propriete = m[1].toLowerCase();
        if (propriete.startsWith('--') || /mask/.test(propriete)) continue;
        const ouverture = css.lastIndexOf('{', m.index), debut = Math.max(css.lastIndexOf('}', ouverture), css.lastIndexOf(';', ouverture), css.lastIndexOf('{', ouverture - 1));
        if (SANS_HERITAGE.test(css.slice(debut + 1, ouverture))) continue;
        for (const c of m[2].replace(/url\([^)]*\)/g, '').matchAll(COULEUR)) {
            if (!NEUTRE.test(c[0])) trouve.push({ ligne: ligne(css, m.index), propriete, couleur: c[0] });
        }
    }
    return trouve;
}

/** Le CSS qu'un script pose lui-même : le texte donné à poserStyle et à replaceSync. */
function dansScript(source) {
    const trouve = [];
    for (const m of source.matchAll(/(?:poserStyle\([^,]+,|replaceSync\()\s*(`(?:[^`\\]|\\.)*`)/g)) {
        const avant = ligne(source, m.index + m[0].length - m[1].length) - 1;
        const texte = m[1].slice(1, -1).replace(/\$\{[^}]*\}/g, 'x');
        for (const t of dansCss(texte)) trouve.push({ ...t, ligne: t.ligne + avant });
    }
    // Une icône dessinée dans une couleur au lieu de `currentColor`.
    for (const m of source.matchAll(/\b(?:fill|stroke)="(#[0-9a-f]{3,8})"/gi)) trouve.push({ ligne: ligne(source, m.index), propriete: 'svg', couleur: m[1] });
    return trouve.sort((a, b) => a.ligne - b.ligne);
}

function tout() {
    const liste = [];
    for (const f of fs.readdirSync(path.join(RACINE, CSS)).filter((n) => n.endsWith('.css')).sort()) {
        for (const t of dansCss(fs.readFileSync(path.join(RACINE, CSS, f), 'utf8'))) liste.push({ fichier: `${CSS}/${f}`, ...t });
    }
    for (const f of fs.readdirSync(path.join(RACINE, JS)).filter((n) => n.endsWith('.js') && !SANS_FEUILLE.has(n)).sort()) {
        for (const t of dansScript(fs.readFileSync(path.join(RACINE, JS, f), 'utf8')).filter((x) => x.propriete !== 'svg' || !LOGOS.has(f))) liste.push({ fichier: `${JS}/${f}`, ...t });
    }
    return liste;
}

module.exports = { dansCss, dansScript, tout };

if (require.main === module) {
    const liste = tout();
    for (const t of liste) console.log(`${t.fichier}:${t.ligne}  ${t.propriete} : ${t.couleur}`);
    console.log(liste.length ? `${liste.length} couleur(s) écrite(s) dans une règle : leur donner un nom.` : 'Aucune couleur écrite dans une règle.');
    process.exitCode = liste.length ? 1 : 0;
}
