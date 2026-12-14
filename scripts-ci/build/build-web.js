#!/usr/bin/env node
// ============================================================
// build-web.js — le front tel qu'on le LIVRE (PER-01, ARC-09)
// ------------------------------------------------------------
// Le web et le bureau servaient les sources telles quelles : 1,8 Mo de JS,
// dont une bonne part de commentaires. Ces récits ont leur place dans le
// dépôt, pas dans ce que chaque navigateur télécharge et analyse.
//
//   node scripts-ci/build/build-web.js                   → dist/web (copie minifiée)
//   node scripts-ci/build/build-web.js --sortie <dir>    → ailleurs
//   node scripts-ci/build/build-web.js --sur-place <dir> → minifie un front DÉJÀ copié
//
// Mêmes noms, mêmes fichiers, même ordre de chargement : les pages, la liste
// du service worker et la CSP restent valables sans réécriture. Le
// développement continue de servir les sources ; on essaie le résultat avec
// FRONTEND_DIR=<dépôt>/dist/web.
//
// Les noms de premier niveau sont conservés (esbuild ne les renomme pas sans
// `format`) : ces fichiers sont des scripts classiques, qui se voient entre
// eux par la portée globale.
// ============================================================
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RACINE = path.join(__dirname, '..', '..');

function fichiers(dir, ext) {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        return e.isDirectory() ? fichiers(p, ext) : (p.endsWith(ext) ? [p] : []);
    });
}

/** Le code minifié ; lève si le résultat n'est pas du JavaScript valide. */
function minifierJs(code, nom = 'script.js') {
    const r = require('esbuild').transformSync(code, { loader: 'js', minify: true, charset: 'utf8', legalComments: 'inline', sourcefile: nom });
    new vm.Script(r.code, { filename: nom });
    return r.code;
}

function minifierCss(code, nom = 'feuille.css') {
    return require('esbuild').transformSync(code, { loader: 'css', minify: true, charset: 'utf8', legalComments: 'inline', sourcefile: nom }).code;
}

/** Minifie, sur place, le JS et le CSS applicatifs d'un dossier de front. `vendor/` l'est déjà. */
function minifierDossier(dir) {
    const bilan = { js: [0, 0], css: [0, 0], fichiers: 0 };
    const traiter = (liste, genre, f) => {
        for (const p of liste) {
            const avant = fs.readFileSync(p, 'utf8');
            const apres = f(avant, path.relative(dir, p));
            fs.writeFileSync(p, apres);
            bilan[genre][0] += Buffer.byteLength(avant);
            bilan[genre][1] += Buffer.byteLength(apres);
            bilan.fichiers++;
        }
    };
    const js = fichiers(path.join(dir, 'assets', 'js'), '.js');
    const css = fichiers(path.join(dir, 'assets', 'css'), '.css');
    // Un chemin faux minifierait zéro fichier sans le dire, et l'on
    // livrerait les sources en croyant avoir livré le build.
    if (!js.length || !css.length) throw new Error(`build-web : aucun front dans ${dir}`);
    const sw = path.join(dir, 'service-worker.js');
    traiter([...js, ...(fs.existsSync(sw) ? [sw] : [])], 'js', minifierJs);
    traiter(css, 'css', minifierCss);
    return bilan;
}

/** Copie le front servi (pages, assets, PWA) vers `sortie`. */
function copier(sortie) {
    const racine = path.resolve(RACINE);
    const cible = path.resolve(sortie);
    if (racine === cible || racine.startsWith(cible + path.sep)) throw new Error('build-web : refus d’écrire par-dessus les sources');
    fs.mkdirSync(cible, { recursive: true });
    fs.rmSync(path.join(cible, 'assets'), { recursive: true, force: true });
    for (const f of fs.readdirSync(cible)) if (f.endsWith('.html')) fs.rmSync(path.join(cible, f));
    for (const f of fs.readdirSync(racine)) {
        if (f.endsWith('.html') || f === 'manifest.webmanifest' || f === 'service-worker.js') fs.copyFileSync(path.join(racine, f), path.join(cible, f));
    }
    fs.cpSync(path.join(racine, 'assets'), path.join(cible, 'assets'), {
        recursive: true, filter: (p) => path.relative(racine, p) !== path.join('assets', 'screenshots'),
    });
    // DOC-05 : les licences accompagnent ce qu'on redistribue.
    fs.writeFileSync(path.join(cible, 'assets', 'licences.txt'), require('./gen-licences').generer('web'));
}

function dire(b) {
    const ko = (n) => Math.round(n / 1024) + ' Ko';
    const ligne = ([a, z]) => `${ko(a)} → ${ko(z)} (−${Math.round(100 - 100 * z / a)} %)`;
    console.log(`✔ front minifié : ${b.fichiers} fichiers · JS ${ligne(b.js)} · CSS ${ligne(b.css)}`);
}

if (require.main === module) {
    const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
    const surPlace = arg('--sur-place');
    if (process.argv.includes('--sur-place')) {
        if (!surPlace || path.resolve(surPlace) === path.resolve(RACINE)) { console.error('✖ --sur-place <dossier copié>, jamais les sources'); process.exit(2); }
        dire(minifierDossier(surPlace));
    } else {
        const sortie = arg('--sortie') || path.join(RACINE, 'dist', 'web');
        copier(sortie);
        dire(minifierDossier(sortie));
    }
}

module.exports = { minifierJs, minifierCss, minifierDossier, copier };
