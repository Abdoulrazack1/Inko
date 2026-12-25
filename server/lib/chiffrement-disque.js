// ============================================================
// lib/chiffrement-disque.js — un disque volé se lirait-il ? (CNF-09)
// ------------------------------------------------------------
// Chiffrer la base et les imports nous-mêmes mettrait la clé sur le même
// disque, ou la lierait à la session Windows : un mot de passe réinitialisé, et
// toute la bibliothèque serait perdue, sauvegardes locales comprises. Windows
// et Linux savent chiffrer le disque entier, avec une vraie clé de secours. Inko
// regarde donc si c'est fait, et mène au bon réglage si ça ne l'est pas.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

/** Ce que l'Explorateur sait d'un lecteur, sans droits d'administrateur. */
const WINDOWS = { 1: 'oui', 3: 'encours', 5: 'suspendu', 6: 'oui' };   // 2, 4, 8 et vide : non

function windows(lecteurs, lancer = execFile) {
    // Les lecteurs sont des arguments du script, jamais du texte exécuté.
    const script = '$s = New-Object -ComObject Shell.Application; foreach ($l in $args) { "$l=" + $s.NameSpace($l + "\\").Self.ExtendedProperty("System.Volume.BitLockerProtection") }';
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return new Promise((ok) => {
        lancer(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `& { ${script} } ${lecteurs.join(' ')}`],
            { windowsHide: true, timeout: 15000 }, (e, sortie) => {
                const vu = {};
                for (const [, l, n] of String(e ? '' : sortie).matchAll(/^([A-Z]:)=(\d*)\s*$/gm)) vu[l] = WINDOWS[n] || 'non';
                ok(vu);
            });
    });
}

/** Le disque sous ce dossier passe-t-il par dm-crypt (LUKS) ? null : on ne sait pas. */
function linux(chemin, { montages = '/proc/self/mountinfo', blocs = '/sys/class/block', reel = fs.realpathSync } = {}) {
    try {
        // Le montage le plus proche : « 36 35 253:0 / /home rw … - ext4 /dev/mapper/home rw »
        let source = '', long = -1;
        for (const l of fs.readFileSync(montages, 'utf8').split('\n')) {
            const [avant, apres] = l.split(' - ');
            if (!apres) continue;
            const point = avant.split(' ')[4].replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
            if (point.length >= long && (chemin === point || chemin.startsWith(point.replace(/\/$/, '') + '/'))) { long = point.length; source = apres.split(' ')[1]; }
        }
        if (!source.startsWith('/dev/')) return null;        // réseau, Docker, ZFS
        const chiffre = (nom, profondeur = 0) => {
            const d = path.join(blocs, nom);
            if (profondeur > 6 || !fs.existsSync(d)) return false;
            try { if (fs.readFileSync(path.join(d, 'dm', 'uuid'), 'utf8').startsWith('CRYPT-')) return true; } catch (e) { /* un disque ordinaire */ }
            // Un volume est protégé si TOUT ce qui le porte l'est.
            const dessous = fs.existsSync(path.join(d, 'slaves')) ? fs.readdirSync(path.join(d, 'slaves')) : [];
            return dessous.length > 0 && dessous.every((x) => chiffre(x, profondeur + 1));
        };
        const nom = path.basename(reel(source));
        return fs.existsSync(path.join(blocs, nom)) ? (chiffre(nom) ? 'oui' : 'non') : null;
    } catch (e) { return null; }
}

const PIRE = ['non', 'suspendu', 'encours', 'oui'];

/**
 * L'état du moins protégé des disques qui portent les données.
 * @param {string[]} chemins
 * @returns {Promise<{etat: string|null, ou: string[]}>} etat null : on ne sait pas, et on n'en dit rien
 */
async function regarder(chemins, { plateforme = process.platform, windows: w = windows, linux: l = linux } = {}) {
    /** @type {Record<string, string|null>} */
    let vus = {};
    if (plateforme === 'win32') {
        const lecteurs = [...new Set(chemins.map((c) => (/^([a-z]):[\\/]/i.exec(c) || [])[1]).filter(Boolean).map((x) => x.toUpperCase() + ':'))];
        vus = lecteurs.length ? await w(lecteurs) : {};
    } else if (plateforme === 'linux') {
        for (const c of chemins) vus[c] = l(c);
    }
    const etat = PIRE.find((e) => Object.values(vus).includes(e)) || null;
    return { etat, ou: etat ? Object.keys(vus).filter((k) => vus[k] === etat) : [] };
}

let garde = null;
/** Gardé dix minutes : PowerShell met une seconde à répondre. */
function etat() {
    if (!garde || Date.now() - garde.le > 600000) {
        const chemins = require('./emplacements').lister().map((e) => e.chemin).filter(Boolean);
        garde = { le: Date.now(), vu: regarder(chemins) };
    }
    return garde.vu;
}

module.exports = { etat, regarder, windows, linux };
