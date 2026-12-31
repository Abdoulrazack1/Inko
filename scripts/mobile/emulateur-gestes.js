// ============================================================
// emulateur-gestes.js — piloter l'émulateur comme avec le doigt
// ------------------------------------------------------------
// Partagé par essai-fond.js (DL-07, DL-06) et essai-widgets.js (PLT-12) :
// ouvrir l'application et parler à sa page, lire ce qu'Android affiche hors de
// l'application (explorateur, dialogues, écran d'accueil), et y toucher.
// ============================================================
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { connecter, refuserLArretMuet } = require('./mesure-webview');

refuserLArretMuet();

const PAQUET = 'app.inko.mobile', PORT = 9335;
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64e6 });
/** Les commandes des téléphones changent d'une version à l'autre : une absence n'arrête pas l'essai. */
const essayer = (...a) => { try { return adb(...a); } catch (e) { return ''; } };
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const pid = () => essayer('shell', 'pidof', PAQUET).trim().split(/\s+/)[0] || '';
const capturerDans = (dossier) => (nom) => fs.writeFileSync(path.join(dossier, nom + '.png'), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 }));

async function jusqua(vrai, quoi, ms) {
    const fin = Date.now() + ms;
    for (;;) {
        let r = null;
        try { r = await vrai(); } catch (e) { r = null; }   // page en cours de changement
        if (r) return r;
        if (Date.now() > fin) throw new Error('jamais arrivé en ' + ms / 1000 + ' s : ' + quoi);
        await dormir(500);
    }
}

/** Démarre l'application au besoin. `page` nulle : on garde celle où elle est. */
async function ouvrir(page, pret) {
    if (page) essayer('shell', 'am', 'start', '-n', PAQUET + '/.MainActivity');
    let demande = Date.now();
    const p = await jusqua(() => {
        const n = pid();
        // Juste après une mise à jour, Android peut perdre l'ouverture : on la redemande, sauf si l'app est tombée.
        if (!n && page && Date.now() - demande > 15000 && !essayer('logcat', '-d', '-b', 'crash').includes(PAQUET)) {
            console.log('ouverture perdue après la mise à jour, redemandée');
            essayer('shell', 'am', 'start', '-n', PAQUET + '/.MainActivity');
            demande = Date.now();
        }
        return n;
    }, 'l’application démarre', 60000);
    adb('forward', 'tcp:' + PORT, 'localabstract:webview_devtools_remote_' + p);
    const c = await jusqua(() => connecter(PORT), 'la page répond', 60000);
    await c.appeler('Page.enable');
    if (page) {
        await c.appeler('Page.navigate', { url: new URL(c.url).origin + page });
        await dormir(1500);
    }
    await jusqua(() => c.evaluer(pret), 'le lien avec le téléphone', 40000);
    return c;
}

// ── Ce qu'Android affiche ───────────────────────────────────
function noeuds() {
    essayer('shell', 'uiautomator', 'dump', '/sdcard/ecran.xml');
    return [...essayer('shell', 'cat', '/sdcard/ecran.xml').matchAll(/<node [^>]*>/g)].map(([n]) => {
        const lu = (cle) => (n.match(new RegExp(' ' + cle + '="([^"]*)"')) || [])[1] || '';
        return { texte: lu('text'), aide: lu('content-desc'), actif: lu('enabled') !== 'false', b: lu('bounds').match(/\d+/g) };
    });
}
/** Le premier élément à l'écran dont le texte convient, et son milieu. */
function trouver(motif) {
    const n = noeuds().find((x) => x.b && x.actif && (motif.test(x.texte) || motif.test(x.aide)));
    return n ? { x: (+n.b[0] + +n.b[2]) >> 1, y: (+n.b[1] + +n.b[3]) >> 1 } : null;
}
const lireEcran = () => noeuds().flatMap((n) => [n.texte, n.aide]).filter(Boolean).join(' | ');
async function toucher(motif, quoi) {
    const p = await jusqua(() => trouver(motif), quoi, 40000);
    adb('shell', 'input', 'tap', String(p.x), String(p.y));
    await dormir(1200);
}

module.exports = { PAQUET, adb, essayer, dormir, pid, jusqua, ouvrir, trouver, toucher, lireEcran, capturerDans };
