#!/usr/bin/env node
// ============================================================
// faire-portable.js — Inko-Portable.zip, tiré de l'installeur (PLT-09)
// ------------------------------------------------------------
// On ne refait pas une liste de fichiers : la version portable est le contenu
// exact de l'installeur, plus `portable.txt` qui range les données à côté de
// l'application (desktop-tauri/src-tauri/src/portable.rs).
//
// Usage (Windows, 7-Zip) : node scripts/release/faire-portable.js <setup.exe> <sortie.zip>
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const [setup, sortie] = process.argv.slice(2);
if (!setup || !fs.existsSync(setup) || !sortie) {
    console.error('::error::Usage : faire-portable.js <setup.exe> <sortie.zip>');
    process.exit(1);
}
const zip7 = ['C:\\Program Files\\7-Zip\\7z.exe', 'C:\\Program Files (x86)\\7-Zip\\7z.exe'].find((p) => fs.existsSync(p)) || '7z';
const travail = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-portable-')), dossier = path.join(travail, 'Inko');
const LISEZ = `Inko, version portable

1. Copie le dossier « Inko » où tu veux : une clé USB, un disque externe.
2. Ouvre inko.exe. Ta bibliothèque, tes fichiers et tes réglages vont dans le
   dossier « Donnees », à côté. Rien ne reste sur l'ordinateur.
3. Avant de retirer la clé, ferme la fenêtre d'Inko et attends quelques secondes.

Mettre à jour : télécharge la nouvelle version portable et remplace tout, sauf
le dossier « Donnees ».

Il faut Windows 10 ou 11, et WebView2, présent d'office sur Windows 11.
Un Inko installé et ouvert sur le même ordinateur doit d'abord être quitté.
`;

try {
    execFileSync(zip7, ['x', path.resolve(setup), `-o${dossier}`, '-y'], { stdio: ['ignore', 'ignore', 'inherit'] });
    // Ce qui ne sert qu'à l'installation.
    for (const f of fs.readdirSync(dossier)) if (/^\$|^uninstall\.exe$|\.nsi$/i.test(f)) fs.rmSync(path.join(dossier, f), { recursive: true, force: true });
    const manquants = ['inko.exe', 'node.exe', 'resources/server/server.js', 'resources/frontend/index.html', 'resources/mariadb/bin/mariadbd.exe', 'resources/extensions-community/hashes.json']
        .filter((f) => !fs.existsSync(path.join(dossier, f)));
    if (manquants.length) throw new Error(`absents de l'installeur : ${manquants.join(', ')} (présents : ${fs.readdirSync(dossier).join(', ')})`);
    fs.writeFileSync(path.join(dossier, 'portable.txt'), 'Ce fichier rend Inko portable : ses données restent dans « Donnees ».\r\n');
    fs.writeFileSync(path.join(dossier, 'LISEZ-MOI.txt'), '\ufeff' + LISEZ.replace(/\n/g, '\r\n'));
    fs.rmSync(sortie, { force: true });
    execFileSync(zip7, ['a', '-tzip', '-mx=7', path.resolve(sortie), 'Inko'], { cwd: travail, stdio: ['ignore', 'ignore', 'inherit'] });
    console.log(`✔ ${path.basename(sortie)} : ${Math.round(fs.statSync(sortie).size / 1048576)} Mo`);
} catch (e) {
    console.error('::error::' + e.message);
    process.exitCode = 1;
} finally { fs.rmSync(travail, { recursive: true, force: true }); }
