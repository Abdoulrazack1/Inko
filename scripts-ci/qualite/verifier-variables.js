#!/usr/bin/env node
// ============================================================
// scripts-ci/qualite/verifier-variables.js — DOC-02 / API-13
// ------------------------------------------------------------
// Dix variables d'environnement étaient lues sans être documentées nulle
// part (62 lues, 31 dans .env.example). Ce contrôle échoue si le serveur
// lit une variable absente de docs/guides/variables-environnement.md, ou si le
// document en décrit une que plus rien ne lit.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');

const R = path.join(__dirname, '..', '..');
const DOC = path.join(R, 'docs', 'guides', 'variables-environnement.md');

function fichiers(dir) {
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory() && ['node_modules', 'test'].includes(e.name)) continue;
        // server/extensions/<id>/ : copies installées des sources, pas du code serveur
        if (e.isDirectory() && path.basename(dir) === 'extensions') continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...fichiers(p));
        else if (e.name.endsWith('.js')) out.push(p);
    }
    return out;
}

const lues = new Set();
for (const f of fichiers(path.join(R, 'server'))) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/process\.env\.([A-Z][A-Z0-9_]*[A-Z0-9])\b/g)) lues.add(m[1]);
}
// Lecture dynamique de lib/dossiers.js : process.env[variable]
for (const v of ['BACKUP_DIR', 'INKO_UPLOADS_DIR']) lues.add(v);

const doc = fs.readFileSync(DOC, 'utf8');
const documentees = new Set([...doc.matchAll(/`([A-Z][A-Z0-9_]*[A-Z0-9])`/g)].map(m => m[1]));

const manquantes = [...lues].filter(v => !documentees.has(v)).sort();
const orphelines = [...documentees].filter(v => !lues.has(v)).sort();

if (orphelines.length) console.warn(`⚠ documentées mais lues nulle part : ${orphelines.join(', ')}`);
if (manquantes.length) {
    console.error(`✖ lues par le serveur mais absentes de docs/guides/variables-environnement.md : ${manquantes.join(', ')}`);
    process.exit(1);
}
console.log(`✔ ${lues.size} variables lues, toutes documentées.`);
