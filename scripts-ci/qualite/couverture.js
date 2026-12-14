#!/usr/bin/env node
// ============================================================
// scripts-ci/qualite/couverture.js — combien du serveur les tests exercent-ils ? (TST-06)
// ------------------------------------------------------------
// On ne savait pas quelle part de `user.controller.js` (1 800 lignes, des
// dizaines d'écritures SQL) les tests touchaient. La couverture native de Node
// (`--experimental-test-coverage`, rapport lcov) le dit — à une réserve près,
// qui fausserait tout : un fichier qu'AUCUN test ne charge n'apparaît pas dans
// le rapport. Il est compté ici à 0 %, avec ses lignes de code non vides.
//
//   node scripts-ci/qualite/couverture.js <lcov.info>              rapport par dossier
//   node scripts-ci/qualite/couverture.js <lcov.info> --cliquet    échoue si le taux
//        baisse de plus de 0,5 point sous docs/audit/couverture.json
//   node scripts-ci/qualite/couverture.js <lcov.info> --ecrire     relève le plancher
//
// Le cliquet ne monte jamais tout seul : relever le plancher est un geste
// volontaire (--ecrire), fait quand la couverture a vraiment progressé.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const SERVEUR = path.join(RACINE, 'server');
const PLANCHER = path.join(RACINE, 'docs', 'audit', 'couverture.json');
const TOLERANCE = 0.5;
const EXCLUS = /^(test|node_modules|extensions|backups|uploads|db[\\/]seeds?)([\\/]|$)/;

function lireLcov(fichier) {
    const parFichier = {};
    let courant = null;
    for (const l of fs.readFileSync(fichier, 'utf8').split(/\r?\n/)) {
        if (l.startsWith('SF:')) courant = path.relative(SERVEUR, path.resolve(SERVEUR, l.slice(3))).replace(/\\/g, '/');
        else if (l.startsWith('LF:') && courant) (parFichier[courant] = parFichier[courant] || {}).total = Number(l.slice(3));
        else if (l.startsWith('LH:') && courant) (parFichier[courant] = parFichier[courant] || {}).couvertes = Number(l.slice(3));
    }
    return parFichier;
}

function sourcesServeur(dossier = SERVEUR, rel = '') {
    const out = [];
    for (const e of fs.readdirSync(dossier, { withFileTypes: true })) {
        const r = rel ? rel + '/' + e.name : e.name;
        if (EXCLUS.test(r)) continue;
        if (e.isDirectory()) out.push(...sourcesServeur(path.join(dossier, e.name), r));
        else if (e.name.endsWith('.js')) out.push(r);
    }
    return out;
}

/** Lignes de code d'un fichier jamais chargé : non vides, hors commentaires. */
function lignesDeCode(rel) {
    const src = fs.readFileSync(path.join(SERVEUR, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    return src.split(/\r?\n/).filter(l => l.trim() && !/^\s*\/\//.test(l)).length;
}

function mesurer(lcov) {
    const mesure = lireLcov(lcov);
    const fichiers = {};
    for (const rel of sourcesServeur()) {
        const m = mesure[rel];
        fichiers[rel] = m && m.total ? { total: m.total, couvertes: m.couvertes || 0 } : { total: lignesDeCode(rel), couvertes: 0, jamaisCharge: !m };
    }
    const somme = (l) => l.reduce((a, f) => ({ total: a.total + f.total, couvertes: a.couvertes + f.couvertes }), { total: 0, couvertes: 0 });
    const pct = (s) => (s.total ? Math.round(1000 * s.couvertes / s.total) / 10 : 0);
    const parDossier = {};
    for (const [rel, f] of Object.entries(fichiers)) {
        const d = rel.includes('/') ? rel.split('/')[0] : '(racine)';
        (parDossier[d] = parDossier[d] || []).push(f);
    }
    return {
        global: pct(somme(Object.values(fichiers))),
        dossiers: Object.fromEntries(Object.entries(parDossier).sort().map(([d, l]) => [d, pct(somme(l))])),
        jamaisCharges: Object.entries(fichiers).filter(([, f]) => f.jamaisCharge).map(([r]) => r).sort(),
        moinsCouverts: Object.entries(fichiers).filter(([, f]) => f.total >= 80)
            .map(([r, f]) => [r, pct(f)]).sort((a, b) => a[1] - b[1]).slice(0, 8),
    };
}

if (require.main === module) {
    const [lcov, option] = process.argv.slice(2);
    if (!lcov || !fs.existsSync(lcov)) { console.error('Usage : couverture.js <lcov.info> [--cliquet|--ecrire]'); process.exit(2); }
    const m = mesurer(lcov);
    console.log(`Couverture du serveur (lignes) : ${m.global} %`);
    for (const [d, p] of Object.entries(m.dossiers)) console.log(`  ${d.padEnd(14)} ${String(p).padStart(5)} %`);
    console.log(`Jamais chargés par un test (${m.jamaisCharges.length}) : ${m.jamaisCharges.join(', ') || 'aucun'}`);
    console.log('Les moins couverts (≥ 80 lignes) : ' + m.moinsCouverts.map(([r, p]) => `${r} ${p} %`).join(' · '));
    if (option === '--ecrire') {
        fs.mkdirSync(path.dirname(PLANCHER), { recursive: true });
        fs.writeFileSync(PLANCHER, JSON.stringify({ global: m.global, dossiers: m.dossiers, le: new Date().toISOString().slice(0, 10) }, null, 2) + '\n');
        console.log(`Plancher écrit : ${m.global} %`);
    } else if (option === '--cliquet') {
        const p = JSON.parse(fs.readFileSync(PLANCHER, 'utf8'));
        if (m.global < p.global - TOLERANCE) {
            console.error(`✖ La couverture baisse : ${m.global} % contre un plancher de ${p.global} % (tolérance ${TOLERANCE} point).`);
            console.error('  Ajoute les tests du code nouveau, ou explique la baisse dans la PR et relève le plancher (--ecrire).');
            process.exit(1);
        }
        console.log(`✔ Cliquet tenu : ${m.global} % (plancher ${p.global} %).`);
    }
}

module.exports = { mesurer, lireLcov };
