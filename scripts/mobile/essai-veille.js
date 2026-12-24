#!/usr/bin/env node
// ============================================================
// essai-veille.js — application fermée et sans PC, le téléphone cherche-t-il ? (MOB-29)
// ------------------------------------------------------------
//   node scripts/mobile/essai-veille.js [dossier]  (émulateur démarré, APK de debug)
//
// Les règles et la page de fond s'essaient sans téléphone (test/unit/mobile/
// veille-fond). Ce qui ne s'essaie que là : qu'Android réveille le travail après
// avoir perdu le processus, qu'une WebView sans écran charge les sources et
// partage le stockage de l'application, et que la notification s'affiche.
//
// Un faux MangaDex tourne ici (10.0.2.2 pour l'émulateur). Une série en est au
// chapitre 5 ; il annonce le 6. On règle la veille, on quitte, on tue le
// processus, et l'annonce doit arriver. Rouverte, la bibliothèque la connaît.
// ============================================================
'use strict';

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { PAQUET, essayer, dormir, pid, jusqua, ouvrir, capturerDans } = require('./emulateur-gestes');

const SERIE = 'essai-veille', TITRE = 'Essai de veille';
const capturer = capturerDans(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'inko-veille-')));

// ── Dans la page. Syntaxe de 2017. ──────────────────────────
function pret() { return !!(window.INKO_MOI_LOCAL && window.Capacitor && window.Capacitor.Plugins.InkoVeille); }
function preparer(base, serie, titre) {
    const M = window.INKO_MOI_LOCAL;
    M._etat().favorites.push({ mangaId: serie, title: titre, source: 'mangadex', lastChapter: 5, checkedAt: null });
    M._ecrire();
    window.__veille = null;
    window.Capacitor.Plugins.InkoVeille.configurerSeule({ wifi: false, essai: base }).then((r) => { window.__veille = r; }, (e) => { window.__veille = { erreur: e.message }; });
    return true;
}
function relever(serie) {
    const s = window.INKO_MOI_LOCAL._etat(), f = s.favorites.filter((x) => x.mangaId === serie)[0];
    return { dernier: f && f.lastChapter, aLire: f && f.unreadCount, annonces: s.notifications.filter((n) => n.mangaId === serie).length };
}
function nettoyer(serie) {
    const M = window.INKO_MOI_LOCAL, s = M._etat();
    s.favorites = s.favorites.filter((x) => x.mangaId !== serie);
    s.notifications = s.notifications.filter((n) => n.mangaId !== serie);
    M._ecrire();
    window.__fin = false;
    window.Capacitor.Plugins.InkoVeille.arreter().then(() => { window.__fin = true; });
    return true;
}
const notifications = () => essayer('shell', 'dumpsys', 'notification', '--noredact') || essayer('shell', 'dumpsys', 'notification');

async function essai() {
    const demandes = [];
    const chapitre = (n) => ({ id: 'essai-c' + n, type: 'chapter', attributes: { chapter: String(n), title: null, translatedLanguage: 'fr', pages: 10, publishAt: new Date(Date.now() - (6 - n) * 7 * 86400e3).toISOString() }, relationships: [] });
    const serveur = http.createServer((req, res) => {
        demandes.push(req.url);
        const connu = req.url.startsWith('/manga/' + SERIE + '/feed');
        res.writeHead(connu ? 200 : 404, { 'content-type': 'application/json' });
        res.end(JSON.stringify(connu ? { result: 'ok', data: [chapitre(5), chapitre(6)], limit: 100, offset: 0, total: 2 } : { result: 'error' }));
    });
    await new Promise((ok) => serveur.listen(0, '0.0.0.0', ok));
    try {
        essayer('shell', 'pm', 'grant', PAQUET, 'android.permission.POST_NOTIFICATIONS');
        let c = await ouvrir('/aide.html', pret);
        await c.evaluer(preparer, `http://10.0.2.2:${serveur.address().port}`, SERIE, TITRE);
        const r = await jusqua(() => c.evaluer(() => window.__veille), 'la veille réglée', 20000);
        if (!r.actif) throw new Error('veille refusée : ' + JSON.stringify(r));
        c.fermer();
        essayer('shell', 'input', 'keyevent', 'KEYCODE_HOME');
        await dormir(1500);
        const p = pid();
        essayer('shell', 'run-as', PAQUET, 'kill', '-9', p);
        await dormir(500);
        if (p && pid() === p) throw new Error('le processus n’a pas été tué : l’essai ne prouverait rien');
        const t0 = Date.now();
        await jusqua(() => demandes.some((u) => u.includes('/feed')), 'une demande à la source, application fermée', 240000);
        console.log(`✔ application fermée : la source est interrogée ${Math.round((Date.now() - t0) / 1000)} s plus tard`);
        await jusqua(() => notifications().includes(TITRE), 'la notification du nouveau chapitre', 60000);
        essayer('shell', 'cmd', 'statusbar', 'expand-notifications');
        await dormir(1500);
        capturer('veille-volet');
        essayer('shell', 'cmd', 'statusbar', 'collapse');
        console.log('✔ le nouveau chapitre est annoncé');

        c = await ouvrir('/aide.html', pret);
        const v = await c.evaluer(relever, SERIE);
        if (v.dernier !== 6 || v.aLire !== 2 || v.annonces !== 1) throw new Error('la bibliothèque ne sait pas ce qui a été trouvé : ' + JSON.stringify(v));
        console.log('✔ rouverte : la bibliothèque et la cloche le savent');
        await c.evaluer(nettoyer, SERIE);
        await jusqua(() => c.evaluer(() => window.__fin), 'la veille coupée', 20000);
        c.fermer();
    } finally { serveur.close(); serveur.closeAllConnections(); }
}

if (require.main === module) {
    essai().then(() => process.exit(0)).catch((e) => {
        console.error('::error::Veille sans PC : ' + e.message);
        capturer('veille-echec');
        console.error(essayer('shell', 'dumpsys', 'jobscheduler', PAQUET).slice(0, 4000));
        console.error(essayer('logcat', '-d', '-t', '600').split('\n').filter((l) => /Inko|WM-|AndroidRuntime|chromium|cr_/.test(l)).slice(-60).join('\n'));
        process.exit(1);
    });
}
