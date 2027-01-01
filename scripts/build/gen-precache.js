#!/usr/bin/env node
// ============================================================
// gen-precache.js — Génère la liste STATIC_ASSETS du service worker
// ------------------------------------------------------------
// Audit BUG-11 : la liste était maintenue à la main et avait dérivé —
// 10 JS, 4 CSS et 1 HTML réellement utilisés n'y figuraient pas. Le cas le
// plus visible : bibliotheque.html était précaché mais NI bibliotheque.js NI
// bibliotheque.css, donc la page s'ouvrait hors-ligne en coquille vide.
//
// On lit les <script src> et <link rel=stylesheet> de chaque page pour
// construire la liste réelle. Plus de dérive possible.
//
//   node scripts/build/gen-precache.js           → réécrit service-worker.js
//   node scripts/build/gen-precache.js --check   → échoue si la liste a dérivé (CI)
// ============================================================
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const WEB = path.join(ROOT, 'web');
const SW = path.join(ROOT, 'web', 'service-worker.js');
const CHECK = process.argv.includes('--check');

// Toujours précachés, même s'ils ne sont référencés par aucune page.
// Deux catégories : les ressources hors HTML (manifeste, icônes, i18n) et les
// fichiers INJECTÉS À L'EXÉCUTION par le JS — invisibles pour un scan du HTML,
// et c'est précisément pour ça qu'ils manquaient à la liste manuelle.
const ALWAYS = [
    '/',
    '/manifest.webmanifest',
    // Audit BUG-19 : fr.json a été supprimé — i18n.js ne le chargeait JAMAIS
    // (loadI18n ne fetch que si lang !== 'fr', le français étant la langue
    // source du HTML), et il utilisait un schéma incompatible avec en.json
    // (0 clé en commun). Il était livré et précaché pour rien.
    '/assets/i18n/en.json',
    '/assets/i18n/langues.json',   // les langues au choix ; les autres dictionnaires se gardent à l'usage
    '/assets/versions.json',   // demandé par versions.js (HUB-03)
    '/assets/aide.json',       // demandé par aide.js (HUB-02)
    '/assets/parcours.json',   // demandé par parcours-suivi.js, seul sur un téléphone (DEC-13)
    '/assets/img/icon.svg',
    // UXD-131 : les œuvres des attentes et des affiches (blocs.css), visibles hors ligne aussi.
    // `pont` ne sert qu'à la première ouverture : il se garde à l'usage.
    '/assets/img/scenes/planche-guerrier.webp', '/assets/img/scenes/planche-lecteurs.webp',
    '/assets/img/scenes/oies.webp', '/assets/img/scenes/vague.webp', '/assets/img/scenes/prunier.webp',
    '/assets/img/icon-192.png',
    '/assets/img/icon-512.png',
    '/assets/js/essai-personne.js',   // par parametres.js, au clic
    '/assets/js/iphone.js',    // par pwa.js, sur un iPhone ou un iPad
    // ARC-01 : demandés par `MH.charger` (global.js).
    '/assets/js/connexions.js',
    '/assets/js/palette.js',
    '/assets/js/recherche-rapide.js',
    '/assets/js/menu-reprise.js',
    '/assets/js/ajout-liste.js',
    '/assets/js/cloche.js',
    '/assets/js/notifs-systeme.js',
    '/assets/js/mise-a-jour.js',
    '/assets/js/onboarding.js',   // chargé dynamiquement par global.js
    '/assets/js/vitrine.js',   // par u.js, sur son propre profil
    '/assets/js/premier-lancement.js',   // idem, par eula.js et onboarding.js
    '/assets/js/verrou.js',       // CPT-09 : injecté par theme.js quand un verrou est posé
    '/assets/js/dictionnaires.js', // ROM-03 : « Définir » hors ligne, chargé par lecture.js
    // Même cas : chargés par `global.js` seulement sous `(hover: none)`,
    // parce qu'ils ne servent qu'au doigt et rendaient la main aussitôt
    // sur un bureau — 24 Ko inutiles sur vingt pages. Un scan du HTML ne
    // les voit plus. Ce qui est conditionnel est le CHARGEMENT, pas la
    // disponibilité hors ligne : un téléphone en a besoin, et il ne doit
    // pas dépendre du réseau pour l'obtenir.
    '/assets/js/une-main.js',
    '/assets/js/vibrations.js',
    '/assets/js/tirer-rafraichir.js',
    // PERF-03 : la feuille était précachée et son script non — une asymétrie
    // qui ne produit pas « pas de musique » mais un état INTERMÉDIAIRE : les
    // styles du lecteur audio présents, le lecteur absent.
    '/assets/js/music.js',
    '/assets/css/music.css',      // injecté par music.js (injectCSS)
    // Importé par @import DANS global.css : invisible pour un scan du HTML.
    // Les .woff2 eux-mêmes ne sont pas précachés (634 Ko pour 27 coupes
    // alourdiraient l'installation) — le service worker les met en cache au
    // premier usage via staleWhileRevalidate, ce qui suffit pour le hors-ligne.
    '/assets/css/fonts.css',
    // LEC-19 : injectée par theme.js en mode liseuse seulement.
    '/assets/css/encre.css',
    '/assets/css/listes.css',   // chargée par global.js (UXD-12)
];

// ── PERF-03 : ce qui reste HORS précache, et pourquoi ───────
//
// Le précache est payé à l'INSTALLATION, par tout le monde — y compris par un
// téléphone qui n'ouvrira jamais un PDF et ne verra jamais le hero 3D. Tout
// précacher n'est donc pas la bonne réponse ; le service worker met déjà ces
// fichiers en cache au premier usage (`network-first` sur les `.js`), ce qui
// couvre le cas courant : on s'en sert une fois connecté, ils restent ensuite
// disponibles hors ligne.
//
// Ce qui reste dehors, fichier par fichier :
//
//   pdf.worker.min.js  1 062 Ko   pdf.js ne fonctionne pas sans lui, mais
//   pdf.min.js           313 Ko   précacher l'un sans l'autre garantit
//                                 l'échec : c'est les deux ou aucun, et
//                                 1,4 Mo à l'installation pour une page que
//                                 la plupart n'ouvrent jamais est trop cher.
//                                 → l'échec doit être EXPLICITE (localreader).
//   three.min.js         594 Ko   ornement, et jamais chargé au doigt (IX.14).
//
// La règle qui en sort : on précache ce dont l'ABSENCE casse une fonction ; on
// laisse dehors ce dont l'absence enlève un ornement — à condition que le
// premier cas le DISE au lieu d'échouer en silence.
const VENDOR_SKIP = new Set([
    '/assets/vendor/pdf.worker.min.js',
    '/assets/vendor/pdf.min.js',
    '/assets/vendor/three.min.js',
]);

const pages = fs.readdirSync(WEB).filter(f => f.endsWith('.html')).sort();

const assets = new Set(ALWAYS);
for (const page of pages) {
    assets.add('/' + page);
    const html = fs.readFileSync(path.join(WEB, page), 'utf8');
    const refs = [
        ...html.matchAll(/<script[^>]+src="([^"]+)"/g),
        ...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g),
    ].map(m => m[1]);
    for (let r of refs) {
        if (/^https?:/i.test(r)) continue;             // CDN : jamais précaché
        r = '/' + r.replace(/^\.?\//, '');
        if (VENDOR_SKIP.has(r)) continue;
        if (!fs.existsSync(path.join(WEB, r.slice(1)))) {
            console.warn(`  ⚠ référencé mais absent du disque : ${r} (dans ${page})`);
            continue;
        }
        assets.add(r);
    }
}

// ING-05 : ce qui se charge à la demande doit marcher aussi sans réseau. Ces
// scripts ne sont dans aucune page : on les lit là où `MH.charger` les nomme.
for (const f of fs.readdirSync(path.join(WEB, 'assets', 'js')).filter((n) => n.endsWith('.js'))) {
    const t = fs.readFileSync(path.join(WEB, 'assets', 'js', f), 'utf8');
    for (const [, r] of t.matchAll(/\bcharger\??\.?\(\s*['"]\/?(assets\/js\/[\w.-]+\.js)['"]/g)) {
        if (fs.existsSync(path.join(WEB, r))) assets.add('/' + r);
    }
}

const sorted = [...assets].sort();
const block = 'const STATIC_ASSETS = [\n' +
    sorted.map(a => `    '${a}',`).join('\n') +
    '\n];';

const sw = fs.readFileSync(SW, 'utf8');
const re = /const STATIC_ASSETS = \[[\s\S]*?\n\];/;
if (!re.test(sw)) {
    console.error('STATIC_ASSETS introuvable dans service-worker.js');
    process.exit(1);
}
let next = sw.replace(re, block);

// Audit QUAL-08 : CACHE_VERSION était un compteur incrémenté à la main, qui
// dérivait de la version applicative. Un oubli de bump sert du code périmé —
// exactement l'« écran noir après mise à jour » qui a motivé le bouton
// « Vider le cache » de la 2.3.4. On le dérive désormais de package.json, et
// on y ajoute une empreinte du contenu précaché : deux changements d'assets
// dans une même version invalident quand même le cache.
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
// L'empreinte porte sur le CONTENU, et elle ne le faisait pas.
//
// `sorted` est la liste des CHEMINS. La hacher ne changeait l'empreinte que
// si un fichier apparaissait ou disparaissait — modifier le contenu de dix
// scripts la laissait identique. Constaté en passant en 2.7.0 : `f7a697`
// était inchangé alors qu'une dizaine d'assets avaient bougé.
//
// La promesse écrite juste au-dessus — « deux changements d'assets dans une
// même version invalident quand même le cache » — était donc fausse, et
// c'était le seul filet sous un oubli de bump. Précisément l'« écran noir
// après mise à jour » que ce mécanisme existe pour empêcher.
//
// Fins de ligne normalisées : Git réécrit en CRLF au passage, et une
// empreinte qui changerait selon la machine ferait réinstaller le cache à
// tout le monde sans raison.
const hash = require('crypto').createHash('sha256');
for (const a of sorted) {
    hash.update(a + '\n');
    try { hash.update(fs.readFileSync(path.join(WEB, a.slice(1)), 'utf8').replace(/\r\n/g, '\n')); }
    catch (e) { hash.update('<illisible>'); }
}
const digest = hash.digest('hex').slice(0, 6);
const cacheVersion = `inko-${version}-${digest}`;
const reVer = /const CACHE_VERSION = '[^']*';/;
if (!reVer.test(next)) {
    console.error('CACHE_VERSION introuvable dans service-worker.js');
    process.exit(1);
}
next = next.replace(reVer, `const CACHE_VERSION = '${cacheVersion}';`);

if (CHECK) {
    // Fins de ligne normalisees avant comparaison : Git convertit en CRLF a la
    // sortie sur Windows, et ce controle echouait alors dans tout clone
    // Windows pour un contenu identique. Meme correctif que gen-openapi.
    const CR = String.fromCharCode(13), LF = String.fromCharCode(10);
    const nl = (v) => String(v).split(CR + LF).join(LF);
    if (nl(next) !== nl(sw)) {
        console.error('::error::La liste de précache du service worker a dérivé.');
        console.error("Lance 'npm run gen-precache' et committe le résultat.");
        process.exit(1);
    }
    console.log(`Précache à jour — ${sorted.length} entrées, cache ${cacheVersion}.`);
} else {
    fs.writeFileSync(SW, next);
    console.log(`✔ service-worker.js : ${sorted.length} entrées de précache`);
    console.log(`✔ CACHE_VERSION = ${cacheVersion} (dérivé de la version + empreinte des assets)`);
}
