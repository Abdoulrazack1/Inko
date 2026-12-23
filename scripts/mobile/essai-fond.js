#!/usr/bin/env node
// ============================================================
// essai-fond.js — le téléchargement survit-il vraiment à l'application ? (DL-07)
// ------------------------------------------------------------
//   node scripts/mobile/essai-fond.js [dossier]  (émulateur démarré, APK de debug)
//   [dossier] : où vont les captures ; à défaut, un dossier temporaire neuf.
//
// Tout le reste s'essaie sans téléphone (test/unit/mobile/telechargement-fond
// et dl-fond). Ce qui ne s'essaie que là : qu'Android laisse travailler, montre
// la notification, et rappelle le travail quand il a tué le processus.
//
// Un serveur lent tourne ici ; pour l'émulateur, c'est 10.0.2.2. On lance trois
// chapitres depuis la page, on quitte l'application, on tue son processus, on
// attend, on la rouvre — et les trois chapitres doivent y être, lisibles.
// ============================================================
'use strict';

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { connecter } = require('./mesure-webview');

const PAQUET = 'app.inko.mobile', PORT = 9335, CHAPITRES = 3, PAGES = 14, LENTEUR = 700;
const CAPTURES = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'inko-fond-'));
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64e6 });
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const pid = () => { try { return adb('shell', 'pidof', PAQUET).trim().split(/\s+/)[0] || ''; } catch (e) { return ''; } };
const capturer = (nom) => fs.writeFileSync(path.join(CAPTURES, nom + '.png'), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 }));
/** Les commandes des téléphones changent d'une version à l'autre : une absence n'arrête pas l'essai. */
const essayer = (...a) => { try { return adb(...a); } catch (e) { return ''; } };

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

// ── Dans la page. Syntaxe de 2017. ──────────────────────────
function pret() { return !!(window.INKO_FOND && window.DlFile && window.Downloads && window.API && window.API.mangas); }
function lancer(base, chapitres, pages) {
    const items = [];
    for (let n = 1; n <= chapitres; n++) items.push({ chapterId: 'essai-fond/' + n, mangaId: 'essai-fond', chapterNum: n, mangaTitle: 'Essai en tâche de fond', source: 'essai' });
    window.API.mangas.pagesFor = (s, id) => {
        const l = [];
        for (let i = 0; i < pages; i++) l.push({ url: base + '/' + id.split('/')[1] + '/' + i + '.png' });
        return Promise.resolve({ pages: l });
    };
    return window.DlFile.ajouter(items);
}
function relever() {
    window.Downloads.list().then((l) => {
        const mes = l.filter((c) => c.mangaId === 'essai-fond');
        window.__fond = { rendu: null, liste: mes.map((c) => ({ id: c.chapterId, pages: c.count, absentes: c.failed, octets: c.octets })), file: window.DlFile.liste().length };
        if (!mes.length) return;
        const img = new Image();
        img.onload = () => { window.__fond.rendu = img.naturalWidth; };
        img.onerror = () => { window.__fond.rendu = -1; };
        img.src = window.Downloads.srcPage(mes[0], mes[0].count - 1);
    });
    return true;
}
function nettoyer() { window.__net = false; window.Downloads.removeManga('essai-fond').then(() => { window.__net = true; }); return true; }

async function ouvrir() {
    essayer('shell', 'am', 'start', '-n', PAQUET + '/.MainActivity');
    const p = await jusqua(pid, 'l’application démarre', 60000);
    adb('forward', 'tcp:' + PORT, 'localabstract:webview_devtools_remote_' + p);
    const c = await jusqua(() => connecter(PORT), 'la page répond', 60000);
    await c.appeler('Page.enable');
    await c.appeler('Page.navigate', { url: new URL(c.url).origin + '/downloads.html' });
    await dormir(1500);
    await jusqua(() => c.evaluer(pret), 'le lien avec le téléphone', 40000);
    return c;
}

async function essai() {
    const image = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'assets', 'img', 'icon-192.png'));
    const prises = new Map();
    const serveur = http.createServer((req, res) => {
        setTimeout(() => {
            prises.set(req.url, (prises.get(req.url) || 0) + 1);
            res.writeHead(200, { 'content-type': 'image/png', 'content-length': image.length });
            res.end(image);
        }, LENTEUR);
    });
    await new Promise((ok) => serveur.listen(0, '0.0.0.0', ok));
    const total = CHAPITRES * PAGES;
    try {
        // Android 13 et plus : accordée ici, demandée par l'application au premier téléchargement.
        essayer('shell', 'pm', 'grant', PAQUET, 'android.permission.POST_NOTIFICATIONS');
        let c = await ouvrir();
        const n = await c.evaluer(lancer, `http://10.0.2.2:${serveur.address().port}`, CHAPITRES, PAGES);
        if (n !== CHAPITRES) throw new Error(`${n} chapitre(s) mis en file sur ${CHAPITRES}`);
        await jusqua(() => prises.size >= 3, 'les premières pages', 60000);
        c.fermer();

        essayer('shell', 'input', 'keyevent', 'KEYCODE_HOME');
        await dormir(2500);
        const avant = prises.size;
        const notif = /telechargements/.test(essayer('shell', 'dumpsys', 'notification', '--noredact') || essayer('shell', 'dumpsys', 'notification'));
        capturer('fond-notification');
        essayer('shell', 'cmd', 'statusbar', 'expand-notifications');
        await dormir(1500);
        capturer('fond-volet');
        essayer('shell', 'cmd', 'statusbar', 'collapse');
        await jusqua(() => prises.size > avant, 'une page de plus, application quittée', 30000);
        console.log(`✔ application quittée : ${prises.size} pages sur ${total}, notification ${notif ? 'présente' : 'ABSENTE'}`);
        if (!notif) throw new Error('aucune notification de téléchargement');

        const p = pid(), alors = prises.size;
        essayer('shell', 'run-as', PAQUET, 'kill', '-9', p);
        await dormir(1000);
        if (pid() === p) throw new Error('le processus n’a pas été tué : l’essai ne prouverait rien');
        const t0 = Date.now();
        await jusqua(() => prises.size > alors + 1, 'Android reprend le travail après avoir perdu le processus', 240000);
        console.log(`✔ processus tué à ${alors} pages : reprise ${Math.round((Date.now() - t0) / 1000)} s plus tard`);
        await jusqua(() => prises.size === total, 'toutes les pages', 180000);
        const doubles = [...prises.values()].filter((v) => v > 1).length;
        console.log(`✔ ${total} pages reçues, ${doubles} demandée(s) deux fois`);
        // Une seule était en route au moment de la coupure.
        if (doubles > 2) throw new Error(`${doubles} pages redemandées : la reprise repart de trop loin`);

        c = await ouvrir();
        const r = await jusqua(async () => {
            await c.evaluer(relever);
            await dormir(700);
            const v = await c.evaluer(() => window.__fond);
            return v && v.liste.length === CHAPITRES && v.rendu !== null && !v.file ? v : null;
        }, 'les trois chapitres rangés dans l’application', 60000);
        console.log('  ' + JSON.stringify(r));
        for (const x of r.liste) if (x.pages !== PAGES || x.absentes || x.octets !== PAGES * image.length) throw new Error('chapitre incomplet : ' + JSON.stringify(x));
        if (r.rendu !== 192) throw new Error('la page téléchargée ne s’affiche pas');
        console.log('✔ rouverte : trois chapitres complets, et leurs pages s’affichent');

        await c.evaluer(nettoyer);
        await jusqua(() => c.evaluer(() => window.__net), 'la suppression', 20000);
        const reste = essayer('shell', 'run-as', PAQUET, 'ls', 'files/chapitres').trim();
        if (/essai-fond/.test(reste)) throw new Error('des images restent après suppression : ' + reste);
        console.log('✔ supprimés, images comprises');
        c.fermer();
    } finally { serveur.close(); serveur.closeAllConnections(); }
}

if (require.main === module) {
    essai().then(() => process.exit(0)).catch((e) => {
        console.error('::error::Téléchargement en tâche de fond : ' + e.message);
        console.error(essayer('shell', 'dumpsys', 'jobscheduler', PAQUET).slice(0, 6000));
        console.error(essayer('logcat', '-d', '-t', '400').split('\n').filter((l) => /Inko|WM-|AndroidRuntime|InkoFond|ForegroundService/.test(l)).slice(-60).join('\n'));
        process.exit(1);
    });
}
