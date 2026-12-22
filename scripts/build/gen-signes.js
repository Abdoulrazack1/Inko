#!/usr/bin/env node
// ============================================================
// gen-signes.js — la police des signes de genre (UXD-85)
// ------------------------------------------------------------
// Yuji Boku entière pèse 3,5 Mo ; Inko n'en trace qu'une soixantaine de
// caractères. On n'embarque que ceux de web/assets/js/genres.js.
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

/** Les caractères dont l'interface a besoin, lus dans genres.js lui-même. */
function signes() {
    const fenetre = {};
    new Function('window', fs.readFileSync(path.join(RACINE, 'web', 'assets', 'js', 'genres.js'), 'utf8'))(fenetre);
    return fenetre.MHGenres.SIGNES;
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
