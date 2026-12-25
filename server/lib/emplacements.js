// ============================================================
// lib/emplacements.js — « où sont mes données » (HUB-07)
// ------------------------------------------------------------
// Les chemins viennent d'ici, jamais du navigateur : « ouvrir » reçoit un NOM
// de dossier et le cherche dans cette liste.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const dossiers = require('./dossiers');

function lister() {
    const base = require('./embedded-db').dossierActif();
    const journal = require('./journal').dossierJournal();
    return [
        base ? { cle: 'base', chemin: base }
            : { cle: 'base', serveur: `${process.env.DB_HOST || '127.0.0.1'}:${process.env.DB_PORT || 3306}`, nom: process.env.DB_NAME || 'inko' },
        { cle: 'sauvegardes', chemin: dossiers.dossierSauvegardes() },
        { cle: 'imports', chemin: dossiers.dossierImports() },
        journal && { cle: 'journal', chemin: journal },
    ].filter(Boolean).map((e) => (e.chemin ? { ...e, chemin: path.resolve(e.chemin), existe: fs.existsSync(e.chemin) } : e));
}

/** Seule l'application installée sur Windows a un bureau où montrer un dossier. */
const ouvrable = () => process.platform === 'win32' && !!process.env.APP_VERSION;

/** @returns {boolean} faux si ce nom ne désigne aucun dossier présent */
function ouvrir(cle, lancer = spawn) {
    // CNF-09 : le réglage de Windows qui chiffre le disque s'ouvre pareil.
    const e = cle === 'chiffrement' ? { chemin: 'ms-settings:deviceencryption', existe: true } : lister().find((x) => x.cle === cle);
    if (!e || !e.chemin || !e.existe) return false;
    // Pas de shell : le chemin est un argument, jamais une commande.
    const p = lancer(path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe'), [e.chemin], { detached: true, stdio: 'ignore' });
    p.on?.('error', (err) => console.warn('[donnees] ouverture du dossier impossible :', err.code || err.message));
    p.unref?.();
    return true;
}

module.exports = { lister, ouvrable, ouvrir };
