#!/usr/bin/env node
// ============================================================
// essai-casque.js — « suivant » d'un casque tourne-t-il la page ? (PLT-15)
// ------------------------------------------------------------
//   node scripts/mobile/essai-casque.js [dossier]   (émulateur démarré, APK de debug)
//
// Ce que le poste ne peut pas dire : qu'Android donne ces boutons à Inko, et
// qu'il ne les garde plus dès que l'application passe derrière.
// ============================================================
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { adb, essayer, dormir, jusqua, ouvrir, lireEcran, capturerDans } = require('./emulateur-gestes');

const capturer = capturerDans(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'inko-casque-')));
const casque = (touche) => essayer('shell', `media dispatch ${touche} 2>/dev/null || cmd media_session dispatch ${touche}`);
const sessions = () => essayer('shell', 'dumpsys', 'media_session');

// ── Dans la page. Syntaxe de 2017. ──────────────────────────
function pret() { return !!(window.INKO_NATIF && window.INKO_NATIF.casquePossible && window.INKO_NATIF.casquePossible()); }
function propose() { const l = document.getElementById('rowCasque'); return !!l && !l.hidden; }
function armer() {
    window.Storage.setPref('casque', 'on');
    window.__recu = [];
    window.INKO_toucheVolume = (s) => { window.__recu.push(s); };
    return window.INKO_NATIF.boutonsCasque(true, 'Chapitre 12', 'Essai du casque');
}
function recu() { return window.__recu; }
function ranger() { window.Storage.setPref('casque', 'off'); return window.INKO_NATIF.boutonsCasque(false); }

(async () => {
    const c = await ouvrir('/parametres.html#appareils', pret);
    try {
        // La rubrique ne charge son code qu'à l'ouverture.
        await jusqua(() => c.evaluer(propose), 'le réglage dans « Ce téléphone »', 20000);
        // Android 15 ne compte pas un son dont le volume est à zéro.
        essayer('shell', 'cmd', 'media_session', 'volume', '--stream', '3', '--set', '6');
        await c.evaluer(armer);
        await jusqua(() => /InkoCasque/.test(sessions()), 'la session d’Inko', 10000);
        await dormir(1500);

        casque('next');
        await jusqua(async () => (await c.evaluer(recu)).join() === 'suivant', '« suivant » tourne la page', 10000);
        casque('previous');
        await jusqua(async () => (await c.evaluer(recu)).join() === 'suivant,precedent', '« précédent » revient', 10000);
        console.log('✔ les boutons du casque tournent les pages');

        essayer('shell', 'cmd', 'statusbar', 'expand-notifications');
        await dormir(1500);
        const montre = lireEcran();
        capturer('casque-notification');
        essayer('shell', 'cmd', 'statusbar', 'collapse');
        if (!/Chapitre 12/.test(montre)) throw new Error('rien pour la montre dans les notifications : ' + montre);
        console.log('✔ la commande que suit la montre est là');

        adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
        await jusqua(() => !/InkoCasque/.test(sessions()), 'les boutons rendus quand Inko passe derrière', 10000);
        console.log('✔ Inko derrière : les boutons sont rendus');
    } finally {
        await c.evaluer(ranger).catch(() => {});
        c.fermer();
    }
})().then(() => process.exit(0)).catch((e) => {
    console.error('::error::Casque : ' + e.message);
    const tout = sessions();
    console.error(tout.split('\n').filter((l) => /button session|InkoCasque|state=|active=|package=/i.test(l)).slice(0, 40).join('\n'));
    console.error(essayer('shell', 'dumpsys', 'audio').split('\n').filter((l) => /AudioPlaybackConfiguration|STREAM_MUSIC|u\/pid/.test(l)).slice(0, 25).join('\n'));
    process.exit(1);
});
