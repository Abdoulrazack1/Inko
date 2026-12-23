#!/usr/bin/env node
// ============================================================
// gen-signes.js — la police des signes au pinceau (UXD-85, UXD-92)
// ------------------------------------------------------------
// Yuji Boku entière pèse 3,5 Mo ; Inko n'en trace qu'une soixantaine de
// caractères : ceux des genres (web/assets/js/genres.js), ceux des pages
// encore vides (`signe: ['蔵', 205]`, partout dans web/assets/js), ceux
// écrits dans une page (`data-signe="愛"`, web/*.html) et ceux des parcours
// de lecture (web/assets/parcours.json).
//
// À relancer après avoir ajouté un signe. Il faut Python avec fonttools et
// brotli, et la police d'origine (paquet npm @fontsource/yuji-boku, OFL-1.1) :
//   node scripts/build/gen-signes.js chemin/yuji-boku-japanese-400-normal.woff2
// ============================================================
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const SORTIE = path.join(RACINE, 'web', 'assets', 'font', 'yuji-boku-400-genres.woff2');

/** Les caractères dont l'interface a besoin, lus dans le code qui les pose. */
function signes() {
    const js = path.join(RACINE, 'web', 'assets', 'js');
    const fenetre = {};
    new Function('window', fs.readFileSync(path.join(js, 'genres.js'), 'utf8'))(fenetre);
    const vides = fs.readdirSync(js).filter((f) => f.endsWith('.js'))
        .flatMap((f) => [...fs.readFileSync(path.join(js, f), 'utf8').matchAll(/signe: [^\n]*?\[[^\n]*?\]|data-signe="[^"$]+"/g)].join('').match(/\p{Script=Han}/gu) || []);
    const web = path.join(RACINE, 'web');
    const pages = fs.readdirSync(web).filter((f) => f.endsWith('.html'))
        .flatMap((f) => [...fs.readFileSync(path.join(web, f), 'utf8').matchAll(/data-signe="([^"]+)"/g)].flatMap((m) => [...m[1]]));
    const parcours = JSON.parse(fs.readFileSync(path.join(web, 'assets', 'parcours.json'), 'utf8')).map((p) => p.signe[0]);
    return [...new Set([...fenetre.MHGenres.SIGNES, ...vides, ...pages, ...parcours])].join('');
}

if (require.main === module) {
    const source = process.argv[2];
    if (!source || !fs.existsSync(source)) {
        console.error('Donne le chemin de yuji-boku-japanese-400-normal.woff2 (paquet npm @fontsource/yuji-boku).');
        process.exit(1);
    }
    execFileSync(process.env.PYTHON || 'python3', ['-I', '-m', 'fontTools.subset', path.resolve(source), '--text=' + signes(), '--flavor=woff2',
        '--layout-features=', '--no-hinting', '--desubroutinize', '--output-file=' + SORTIE], { stdio: 'inherit' });
    console.log(`${signes().length} signes, ${Math.round(fs.statSync(SORTIE).size / 1024)} Ko : ${path.relative(RACINE, SORTIE)}`);
}

module.exports = { signes, SORTIE };
