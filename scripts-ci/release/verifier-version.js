#!/usr/bin/env node
// ============================================================
// verifier-version.js — une version est-elle prête à être publiée ?
// ------------------------------------------------------------
// Le numéro de version est écrit à la main dans SEPT endroits. Un seul
// oublié, et l'installeur porte un autre numéro que le tag : l'app compare
// alors sa version à celle de la release, et se propose sa propre mise à
// jour en boucle — ou n'en voit jamais.
//
// Vérifie aussi que le CHANGELOG a une section pour cette version :
// notes-release.js en tire les notes, et publie sinon une release vide.
//
// Les fichiers GÉNÉRÉS depuis package.json (service-worker.js,
// server/openapi.json) ne sont pas listés ici : la CI vérifie déjà qu'ils
// sont à jour.
//
// Usage : node scripts-ci/release/verifier-version.js 2.9.1
// Utilisé par le workflow « Publier une version » (publier-version.yml).
// ============================================================
'use strict';

const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const version = (process.argv[2] || '').replace(/^v/, '');

if (!/^\d+\.\d+\.\d+$/.test(version)) {
    console.error(`::error::Version invalide « ${process.argv[2] || ''} » : attendu X.Y.Z, par exemple 2.9.1.`);
    process.exit(1);
}

const lire = rel => fs.readFileSync(path.join(RACINE, rel), 'utf8');
const json = rel => JSON.parse(lire(rel));

// [fichier, comment y lire la version]
const SOURCES = [
    ['package.json',                             () => json('package.json').version],
    ['package-lock.json (racine)',               () => json('package-lock.json').version],
    ['package-lock.json (packages[""])',         () => json('package-lock.json').packages[''].version],
    ['desktop-tauri/package.json',               () => json('desktop-tauri/package.json').version],
    ['desktop-tauri/src-tauri/tauri.conf.json',  () => json('desktop-tauri/src-tauri/tauri.conf.json').version],
    ['desktop-tauri/src-tauri/Cargo.toml',       () => (/^\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m.exec(lire('desktop-tauri/src-tauri/Cargo.toml')) || [])[1]],
    ['desktop-tauri/src-tauri/Cargo.lock',       () => (/^name = "inko"\r?\nversion = "([^"]+)"/m.exec(lire('desktop-tauri/src-tauri/Cargo.lock')) || [])[1]],
];

const problemes = [];

for (const [nom, lireVersion] of SOURCES) {
    let v;
    try { v = lireVersion(); } catch (e) { v = undefined; }
    if (v === version) console.log(`✔ ${nom} : ${v}`);
    else problemes.push(`${nom} porte « ${v ?? 'introuvable'} », attendu « ${version} »`);
}

// Comparaison de texte, pas d'expression régulière construite depuis la
// saisie : rien à échapper, donc rien à oublier d'échapper.
const titre = `## ${version}`;
const sectionPresente = lire('CHANGELOG.md').split(/\r?\n/)
    .some(l => l === titre || l.startsWith(titre + ' '));
if (sectionPresente) {
    console.log(`✔ CHANGELOG.md : section « ## ${version} » présente`);
} else {
    problemes.push(`CHANGELOG.md n'a pas de section « ## ${version} — … » : la release partirait sans notes`);
}

if (problemes.length) {
    for (const p of problemes) console.error(`::error::${p}`);
    console.error(`\n${problemes.length} problème(s). Corriger dans une PR, la fusionner, puis relancer.`);
    process.exit(1);
}
console.log(`\nVersion ${version} prête à être publiée.`);
