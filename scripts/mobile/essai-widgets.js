#!/usr/bin/env node
// ============================================================
// essai-widgets.js — les widgets se posent-ils et se peignent-ils vraiment ? (PLT-12)
// ------------------------------------------------------------
//   node scripts/mobile/essai-widgets.js [dossier]   (émulateur démarré, APK de debug)
//   [dossier] : où vont les captures ; à défaut, un dossier temporaire neuf.
//
// Une RemoteViews trop lourde, une vue interdite ou un identifiant manquant ne
// donnent AUCUNE erreur : le lanceur affiche « Impossible de charger le widget ».
// Seul un vrai lanceur le dit. On pose donc chaque widget depuis la page, comme
// avec le doigt, puis on lit l'écran d'accueil.
// ============================================================
'use strict';

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { ouvrir, adb, essayer, jusqua, dormir, trouver, toucher, lireEcran, capturerDans } = require('./emulateur-gestes');

const CAPTURES = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'inko-widgets-'));
const capturer = capturerDans(CAPTURES);
const CASSE = /problem loading widget|can.t load widget|couldn.t add widget|impossible de charger/i;

// ── Dans la page. Syntaxe de 2017. ──────────────────────────
function pret() { return !!(window.INKO_NATIF && window.INKO_NATIF.widgets && window.MH && window.MH.proxify && window.API); }
function remplir(base) {
    const jour = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); };
    const dire = (nom, detail) => document.dispatchEvent(new CustomEvent(nom, { detail: detail }));
    const serie = (n) => ({ mangaId: 'k-on!_' + n, source: 'essai', title: 'Widget ' + n, unreadCount: n, latestAt: new Date(), cover: base + '/' + n + '.png' });
    dire('accueil:nouveautes', [serie(3), serie(1)]);
    const heatmap = {};
    heatmap[jour(0)] = 2; heatmap[jour(2)] = 5; heatmap[jour(9)] = 90;
    dire('accueil:stats', { heatmap: heatmap, streak: { current: 4 } });
    return window.INKO_NATIF.widgets.lecture({ manga: { id: 'k-on!_3', title: 'Lecture en cours', cover: base + '/9.png' }, source: 'essai', chapitre: { id: 'c1', chapter: 12 }, page: 4, pages: 20 }).then(() => true);
}
function poser(type) { window.INKO_NATIF.widgets.poser(type).then((ok) => { window.__pose = ok; }); return true; }
function lire() { return window.INKO_NATIF.widgets.etat(); }

async function essai() {
    const image = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'assets', 'img', 'icon-192.png'));
    const demandees = new Set();
    const serveur = http.createServer((req, res) => { demandees.add(req.url); res.writeHead(200, { 'content-type': 'image/png' }); res.end(image); });
    await new Promise((ok) => serveur.listen(0, '0.0.0.0', ok));
    let c = null;
    try {
        c = await ouvrir('/accueil.html', pret);
        await dormir(3000);   // l'accueil pousse d'abord les siennes, vides
        await c.evaluer(remplir, `http://10.0.2.2:${serveur.address().port}`);
        await jusqua(() => demandees.size === 3, 'les trois couvertures demandées', 30000);
        const avant = await c.evaluer(lire);
        if (!avant.surDemande) { console.log('::warning::ce lanceur ne pose pas de widget sur demande : essai sauté'); return; }

        const attendus = { reprise: /Lecture en cours/, nouveautes: /3 chapters to read/, objectif: /3 more for your weekly goal|8 more|more for your weekly goal/ };
        for (const type of ['reprise', 'nouveautes', 'objectif']) {
            await c.evaluer(poser, type);
            await toucher(/^(add automatically|add to home screen|add)$/i, `le bouton d’Android pour poser « ${type} »`);
            await jusqua(async () => (await c.evaluer(lire))[type] === 1, `« ${type} » posé`, 20000);
        }
        console.log('✔ trois widgets posés depuis la page, avec l’accord demandé par Android');

        essayer('shell', 'input', 'keyevent', 'KEYCODE_HOME');
        await dormir(2500);
        // Le lanceur remplit une page puis la suivante : on les parcourt.
        const vus = new Set();
        let textes = '';
        for (let ecran = 0; ecran < 4 && vus.size < 3; ecran++) {
            textes = lireEcran();
            capturer('widgets-' + ecran);
            if (CASSE.test(textes)) throw new Error('un widget ne se charge pas : ' + textes);
            for (const [type, motif] of Object.entries(attendus)) if (motif.test(textes)) vus.add(type);
            essayer('shell', 'input', 'swipe', '900', '900', '100', '900', '250');
            await dormir(1200);
        }
        if (vus.size < 3) throw new Error(`vus sur l’écran d’accueil : ${[...vus].join(', ') || 'aucun'}. Dernier écran : ${textes}`);
        console.log('✔ les trois se peignent sur l’écran d’accueil : ' + [...vus].join(', '));

        // Un appui sur la série ouvre la série, pas l'accueil.
        for (let i = 0; i < 4 && !trouver(/^Widget 3$/); i++) { essayer('shell', 'input', 'swipe', '100', '900', '900', '900', '250'); await dormir(1200); }
        c.fermer(); c = null;
        await toucher(/^Widget 3$/, 'la série dans « Nouveaux chapitres »');
        c = await ouvrir(null, pret);
        const adresse = await jusqua(() => c.evaluer(() => (/serie/.test(location.pathname) ? location.pathname + location.search : '')), 'la fiche de la série', 30000);
        if (new URLSearchParams(adresse.split('?')[1]).get('id') !== 'k-on!_3') throw new Error('mauvaise série ouverte : ' + adresse);
        console.log('✔ un appui ouvre la bonne série');

        await c.evaluer(() => window.INKO_NATIF.widgets.oublier().then(() => true));
        essayer('shell', 'input', 'keyevent', 'KEYCODE_HOME');
        await dormir(2000);
        if (/Widget [13]|Lecture en cours/.test(lireEcran())) throw new Error('un titre reste après la déconnexion');
        console.log('✔ la déconnexion vide l’écran d’accueil');
    } catch (e) {
        capturer('widgets-echec');
        throw e;
    } finally { if (c) c.fermer(); serveur.close(); serveur.closeAllConnections(); }
}

essai().then(() => process.exit(0)).catch((e) => {
    console.error('::error::Widgets : ' + e.message);
    console.error('  à l’écran : ' + lireEcran());
    console.error(adb('logcat', '-d', '-t', '600').split('\n').filter((l) => /Inko|AppWidget|RemoteViews|AndroidRuntime/.test(l)).slice(-40).join('\n'));
    process.exit(1);
});
