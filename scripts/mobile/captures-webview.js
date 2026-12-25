#!/usr/bin/env node
// ============================================================
// captures-webview.js — traverser l'app sur l'émulateur, pour de vrai (MOB-07)
// ------------------------------------------------------------
//   node scripts/mobile/captures-webview.js --port 9333 --dossier /tmp [--sans-adb]
//
// La traversée d'avant appuyait à l'écran puis appelait `am start -d URL`.
// L'appui tombait sur « Connecter un ordinateur » et la WebView ne changeait
// jamais de page : toutes les captures montraient le même écran, et le contrôle
// était vert. On pilote donc la WebView par son protocole de débogage, et
// CHAQUE page doit montrer ce pour quoi on l'ouvre.
//
// La traversée se fait en sombre PUIS en clair : le clair, édition par défaut,
// n'était jamais regardé sur Android. Pas d'image de référence : couvertures et
// heure changent à chaque passage. On mesure ce que l'image devait prouver —
// le thème posé, le contraste de chaque texte, et la couleur des barres du
// système au pixel, avec des icônes qui s'y lisent.
//
// Quatre choses sont exigées : la bonne page, son contenu, aucun débordement
// en largeur, et un contenu qui ne passe pas sous les barres du système
// (Android 15 dessine les applications dessous sans leur demander).
// ============================================================
'use strict';

const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { connecter, codeDEchec, refuserLArretMuet } = require('./mesure-webview');

// `attendu` ne dépend d'aucun site tiers : un catalogue vide parce que le
// réseau de la CI a flanché n'est pas un défaut de l'application.
const PAGES = [
    { page: 'accueil.html', attendu: 'main, .page-body' },
    { page: 'catalogue.html', attendu: '#resultsGrid' },
    { page: 'bibliotheque.html', attendu: '.lib2-card[data-manga-id]' },
    { page: 'stats.html', attendu: 'main, .page-body' },
    { page: 'sources.html', attendu: '#sourcesGrid > *' },
    // Au téléphone, la page s'ouvre sur ses rubriques ; les réglages sont derrière.
    { page: 'parametres.html', attendu: '.set-som-groupe' },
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
        message: Array.from(document.querySelectorAll('.mh-etat-vide')).filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).join(' | ').slice(0, 300),
    };
}

/** Choisit le thème comme le ferait l'utilisateur ; lu au chargement suivant. */
function choisirTheme(theme) {
    const p = JSON.parse(localStorage.getItem('mh_prefs') || '{}');
    p.theme = theme;
    localStorage.setItem('mh_prefs', JSON.stringify(p));
}

/** Dans la page : le thème, son fond, et les textes trop pâles. Syntaxe de 2017. */
function releverTheme() {
    const lire = (t) => { const m = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(t); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null; };
    const poser = (h, b) => [0, 1, 2].map((i) => h[i] * h[3] + b[i] * (1 - h[3])).concat(1);
    const lum = (k) => { const v = k.slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const rapport = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    // Le fond réel sous un élément ; null dès qu'une image s'en mêle.
    const fondDe = (el) => {
        const couches = [];
        for (let e = el; e; e = e.parentElement) {
            const st = getComputedStyle(e);
            if (st.backgroundImage !== 'none' || +st.opacity < 1) return null;
            const k = lire(st.backgroundColor);
            if (!k) return null;
            if (k[3] > 0) couches.push(k);
            if (k[3] === 1) break;
        }
        if (!couches.length || couches[couches.length - 1][3] < 1) return null;
        return couches.reverse().reduce((b, h) => poser(h, b));
    };
    const pales = {};
    let lus = 0;
    const marche = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (marche.nextNode()) {
        const texte = marche.currentNode.nodeValue.trim(), el = marche.currentNode.parentElement;
        if (texte.length < 2 || !el || el.closest('script,style,noscript,[disabled],[aria-disabled="true"],[aria-hidden="true"]')) continue;
        const b = el.getBoundingClientRect(), st = getComputedStyle(el);
        if (b.width < 2 || b.height < 2 || st.visibility !== 'visible') continue;
        const encre = lire(st.color), fond = fondDe(el);
        if (!encre || !fond) continue;
        lus++;
        const taille = parseFloat(st.fontSize), grand = taille >= 24 || (taille >= 18.66 && +st.fontWeight >= 700);
        const r = rapport(poser(encre, fond), fond);
        if (r < (grand ? 3 : 4.5) - 0.05) pales[(el.className && typeof el.className === 'string' ? '.' + el.className.split(/\s+/)[0] : el.tagName.toLowerCase()) + ' « ' + texte.slice(0, 30) + ' »'] = +r.toFixed(2);
    }
    return { theme: document.documentElement.getAttribute('data-theme'), fond: fondDe(document.body), lus, pales: Object.keys(pales).slice(0, 6).map((k) => k + ' à ' + pales[k] + ':1') };
}

/**
 * La barre d'état d'une capture BRUTE (adb screencap sans -p : largeur,
 * hauteur, format, espace de couleur depuis Android 9, puis RGBA).
 * Rend sa couleur dominante et le plus grand écart de luminosité des icônes.
 */
function barreDetat(brut, lignes = 20) {
    const l = brut.readUInt32LE(0), h = brut.readUInt32LE(4);
    const tete = brut.length - l * h * 4;
    if (tete !== 12 && tete !== 16) throw new Error('capture illisible');
    const px = (x, y) => { const o = tete + (y * l + x) * 4; return [brut[o], brut[o + 1], brut[o + 2]]; };
    const compte = new Map();
    for (let y = 2; y < lignes; y++) for (let x = 0; x < l; x += 3) { const k = px(x, y).join(); compte.set(k, (compte.get(k) || 0) + 1); }
    const fond = [...compte].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
    const clarte = (k) => (k[0] * 299 + k[1] * 587 + k[2] * 114) / 1000;
    let ecart = 0;
    for (const k of compte.keys()) ecart = Math.max(ecart, Math.abs(clarte(k.split(',').map(Number)) - clarte(fond)));
    return { fond, ecart: Math.round(ecart) };
}

/** Ce qui cloche dans un thème, en clair. */
function defautsTheme(page, theme, t, barre) {
    const out = [], ou = `${page} en ${theme === 'light' ? 'clair' : 'sombre'}`;
    if (t.theme !== theme) out.push(`${ou} : le thème posé est « ${t.theme} »`);
    if (!t.lus) out.push(`${ou} : aucun texte mesuré`);
    for (const p of t.pales) out.push(`${ou} : texte trop pâle, ${p}`);
    if (barre) {
        const clair = (barre.fond[0] + barre.fond[1] + barre.fond[2]) / 3 > 128;
        if (clair !== (theme === 'light')) out.push(`${ou} : barre d'état rgb(${barre.fond}) à contre-thème`);
        if (barre.ecart < 60) out.push(`${ou} : icônes de la barre d'état illisibles (écart ${barre.ecart})`);
    }
    return out;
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
        for (const theme of ['dark', 'light']) for (const { page, attendu } of PAGES) {
            await c.evaluer(choisirTheme, theme);
            await c.appeler('Page.navigate', { url: `${origine}/${page}` });
            // Une machine lente n'est pas un défaut : on laisse 20 s au contenu.
            let r, avant = 0;
            for (let i = 0; i < 20; i++) {
                await new Promise((ok) => setTimeout(ok, 1000));
                try { r = await c.evaluer(relever, attendu); } catch (e) { continue; }   // page en cours de changement
                // Le catalogue vient d'une source : on laisse ses couvertures arriver.
                const attendreImages = theme === 'dark' && page === 'catalogue.html' && i < 15 && (!r.couvertures || r.couvertures > avant);
                avant = r.couvertures;
                if (i >= 3 && r.page === '/' + page && r.contenu && !attendreImages) break;
            }
            const d = r ? defauts(page, r) : [`${page} : la page ne répond pas`];
            if (r && r.page === '/' + page) {
                const brut = adb ? execFileSync('adb', ['exec-out', 'screencap'], { maxBuffer: 64e6 }) : null;
                d.push(...defautsTheme(page, theme, await c.evaluer(releverTheme), brut && barreDetat(brut)));
            }
            tous.push(...d);
            console.log(`  ${d.length ? '✖' : '✔'} ${page} [${theme === 'light' ? 'clair' : 'sombre'}] ${r ? `(${r.fenetre}×${r.hauteur}, écran ${r.ecran}, couvertures ${r.couvertures})` : ''}${r && r.message ? ' — « ' + r.message + ' »' : ''}`);
            if (adb) fs.writeFileSync(path.join(dossier, `page-${page.replace('.html', '')}${theme === 'light' ? '-clair' : ''}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 }));
        }
    } finally { c.fermer(); }
    return tous;
}

if (require.main === module) {
    refuserLArretMuet();
    const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
    traverser({ port: arg('port', '9333'), dossier: arg('dossier', '/tmp'), adb: !process.argv.includes('--sans-adb') }).then((d) => {
        for (const l of d) console.log('::error::' + l);
        if (!d.length) console.log('✔ traversée complète');
        process.exit(d.length ? 1 : 0);
    }).catch((e) => { console.error((codeDEchec(e) === 75 ? '' : '::error::') + 'Traversée impossible : ' + e.message); process.exit(codeDEchec(e)); });
}

module.exports = { defauts, defautsTheme, barreDetat, releverTheme, PAGES };
