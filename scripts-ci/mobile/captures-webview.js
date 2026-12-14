#!/usr/bin/env node
// ============================================================
// captures-webview.js — traverser l'app sur l'émulateur, pour de vrai (MOB-07)
// ------------------------------------------------------------
//   node scripts-ci/mobile/captures-webview.js --port 9333 --dossier /tmp [--sans-adb]
//
// La traversée d'avant appuyait à l'écran puis appelait `am start -d URL`.
// L'appui tombait sur « Connecter un ordinateur » et la WebView ne changeait
// jamais de page : toutes les captures montraient le même écran, et le contrôle
// était vert. On pilote donc la WebView par son protocole de débogage, et
// CHAQUE page doit montrer ce pour quoi on l'ouvre.
//
// Quatre choses sont exigées : la bonne page, son contenu, aucun débordement
// en largeur, et un contenu qui ne passe pas sous les barres du système
// (Android 15 dessine les applications dessous sans leur demander).
// ============================================================
'use strict';

const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { connecter } = require('./mesure-webview');

// `attendu` ne dépend d'aucun site tiers : un catalogue vide parce que le
// réseau de la CI a flanché n'est pas un défaut de l'application.
const PAGES = [
    { page: 'accueil.html', attendu: 'main, .page-body' },
    { page: 'catalogue.html', attendu: '#resultsGrid' },
    { page: 'bibliotheque.html', attendu: '.lib2-card[data-manga-id]' },
    { page: 'stats.html', attendu: 'main, .page-body' },
    { page: 'sources.html', attendu: '#sourcesGrid > *' },
    { page: 'parametres.html', attendu: '.set-row' },
];

/** Une petite bibliothèque, et les écrans de premier lancement déjà passés. */
function preparer() {
    const favorites = [];
    for (let i = 0; i < 12; i++) favorites.push({ mangaId: 'capture-' + i, title: 'Série ' + (i + 1), cover: location.origin + '/assets/img/icon-192.png', source: 'mangadex', category: 'reading', addedAt: new Date(1.7e12 + i * 1e6).toISOString() });
    localStorage.setItem('inko_moi_local', JSON.stringify({ version: 1, favorites }));
    ['inko_autonome_vu', 'mh_eula_v2', 'inko_tour_done', 'inko_consent'].forEach((k) => localStorage.setItem(k, '1'));
}

/** S'exécute dans la page. Syntaxe de 2017. */
function relever(attendu) {
    const vus = Array.from(document.querySelectorAll(attendu)).filter((e) => e.getBoundingClientRect().height > 0);
    return {
        page: location.pathname, contenu: vus.length,
        largeur: document.documentElement.scrollWidth, fenetre: window.innerWidth,
        hauteur: window.innerHeight, ecran: screen.height,
        // Couvertures venues d'une source, réellement décodées.
        couvertures: Array.from(document.images).filter((i) => i.naturalWidth > 1 && /^https?:/.test(i.currentSrc) && i.currentSrc.indexOf(location.origin) !== 0).length,
        // Un message d'erreur affiché : dit dans le journal, sans faire échouer
        // (il peut venir d'un site tiers injoignable depuis la CI).
        message: Array.from(document.querySelectorAll('.mh-etat-vide')).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).join(' | ').slice(0, 300),
    };
}

/** Ce qui cloche sur une page, en clair ; vide si tout va bien. */
function defauts(page, r) {
    const out = [];
    if (r.page !== '/' + page) out.push(`${page} : on est arrivé sur ${r.page}`);
    if (!r.contenu) out.push(`${page} : le contenu attendu n'est pas affiché`);
    if (r.largeur > r.fenetre + 1) out.push(`${page} : déborde de ${r.largeur - r.fenetre} px en largeur`);
    if (r.hauteur >= r.ecran) out.push(`${page} : dessinée sous les barres du système (${r.hauteur} px pour un écran de ${r.ecran})`);
    return out;
}

async function traverser({ port, dossier, adb }) {
    const c = await connecter(port);
    const tous = [];
    try {
        await c.appeler('Page.enable');
        const origine = new URL(c.url).origin;
        await c.evaluer(preparer);
        for (const { page, attendu } of PAGES) {
            await c.appeler('Page.navigate', { url: `${origine}/${page}` });
            // Une machine lente n'est pas un défaut : on laisse 20 s au contenu.
            let r, avant = 0;
            for (let i = 0; i < 20; i++) {
                await new Promise((ok) => setTimeout(ok, 1000));
                try { r = await c.evaluer(relever, attendu); } catch (e) { continue; }   // page en cours de changement
                // Le catalogue vient d'une source : on laisse ses couvertures arriver.
                const attendreImages = page === 'catalogue.html' && i < 15 && (!r.couvertures || r.couvertures > avant);
                avant = r.couvertures;
                if (i >= 3 && r.page === '/' + page && r.contenu && !attendreImages) break;
            }
            const d = r ? defauts(page, r) : [`${page} : la page ne répond pas`];
            tous.push(...d);
            console.log(`  ${d.length ? '✖' : '✔'} ${page} ${r ? `(${r.fenetre}×${r.hauteur}, écran ${r.ecran}, couvertures ${r.couvertures})` : ''}${r && r.message ? ' — « ' + r.message + ' »' : ''}`);
            if (adb) fs.writeFileSync(path.join(dossier, `page-${page.replace('.html', '')}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 }));
        }
    } finally { c.fermer(); }
    return tous;
}

if (require.main === module) {
    const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
    traverser({ port: arg('port', '9333'), dossier: arg('dossier', '/tmp'), adb: !process.argv.includes('--sans-adb') }).then((d) => {
        for (const l of d) console.log('::error::' + l);
        if (!d.length) console.log('✔ traversée complète');
        process.exit(d.length ? 1 : 0);
    }).catch((e) => { console.error('::error::Traversée impossible : ' + e.message); process.exit(1); });
}

module.exports = { defauts, PAGES };
