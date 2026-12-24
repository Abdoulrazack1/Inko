#!/usr/bin/env node
// ============================================================
// essai-fichiers.js — un export arrive-t-il vraiment sur le téléphone ? (MOB-31)
// ------------------------------------------------------------
//   node scripts/mobile/essai-fichiers.js [dossier]  (émulateur démarré, APK de debug)
//
// Une WebView ignore les liens `download` et n'a pas de feuille de partage. Le
// pont est éprouvé à part (test/unit/mobile/fichiers-app) ; ici, on regarde le
// fichier dans la mémoire du téléphone, et la feuille de partage à l'écran.
// Avant Android 10, le système demande où ranger : on touche son bouton.
// ============================================================
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { essayer, dormir, jusqua, ouvrir, toucher, lireEcran, capturerDans } = require('./emulateur-gestes');

const NOM = 'essai-inko.json', CONTENU = '{"essai":"é"}';
const capturer = capturerDans(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'inko-fichiers-')));

// ── Dans la page. Syntaxe de 2017. ──────────────────────────
function pret() { return !!(window.INKO_NATIF && window.INKO_NATIF.dansApp && window.MH && navigator.share); }
function exporter(nom, contenu) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([contenu], { type: 'application/json' }));
    a.download = nom;
    a.click();
    URL.revokeObjectURL(a.href);
    return true;
}
function partager(nom, contenu) {
    navigator.share({ title: 'Essai', files: [new File([contenu], nom, { type: 'application/json' })] }).catch((e) => { window.__partage = e.message; });
    return true;
}

async function essai() {
    const api = +essayer('shell', 'getprop', 'ro.build.version.sdk').trim();
    const ranges = () => essayer('shell', 'find', '/sdcard/Download', '-name', NOM).trim();
    for (const f of ranges().split(/\s+/).filter(Boolean)) essayer('shell', 'rm', f);
    const c = await ouvrir('/aide.html', pret);
    await c.evaluer(exporter, NOM, CONTENU);
    if (api < 29) await toucher(/^(?:save|enregistrer)$/i, 'le bouton « Enregistrer » d’Android');
    const chemin = await jusqua(ranges, 'le fichier dans Téléchargements', 40000);
    const lu = essayer('shell', 'cat', chemin.split(/\s+/)[0]).trim();
    if (lu !== CONTENU) throw new Error('le fichier rangé n’est pas celui de la page : ' + lu.slice(0, 200));
    console.log('✔ un export est rangé : ' + chemin);
    essayer('shell', 'rm', chemin.split(/\s+/)[0]);

    await dormir(1000);
    await c.evaluer(partager, NOM, CONTENU);
    const devant = () => /ChooserActivity|ResolverActivity/.test(essayer('shell', 'dumpsys', 'activity', 'activities').split('\n').filter((l) => /mResumedActivity|topResumedActivity|mFocusedActivity/.test(l)).join('\n'));
    await jusqua(devant, 'la feuille de partage d’Android', 40000);
    await dormir(1500);
    capturer('partage');
    console.log('✔ la feuille de partage s’ouvre');
    essayer('shell', 'input', 'keyevent', 'KEYCODE_BACK');
    await dormir(1000);
    c.fermer();
}

essai().then(() => process.exit(0)).catch((e) => {
    console.error('::error::Fichiers : ' + e.message);
    capturer('fichiers-echec');
    console.error('à l’écran : ' + lireEcran().slice(0, 1500));
    console.error(essayer('logcat', '-d', '-t', '500').split('\n').filter((l) => /Inko|AndroidRuntime|Capacitor|System\.err/.test(l)).slice(-40).join('\n'));
    process.exit(1);
});
