#!/usr/bin/env node
// ============================================================
// build-mobile-www.js — prépare ce que l'APK embarque
// ------------------------------------------------------------
// Capacitor veut un dossier `webDir` autonome. Le frontend d'Inko vit à la
// RACINE du dépôt, mêlé au serveur, aux tests et à `node_modules` : pointer
// Capacitor dessus embarquerait tout ça dans l'APK — le code serveur, les
// extensions de scraping, les sauvegardes. On copie donc explicitement ce qui
// doit partir, et rien d'autre.
//
// ── Pourquoi embarquer le front plutôt que charger l'URL du hub ──
// Capacitor sait pointer sa WebView sur une URL distante (`server.url`), ce
// qui aurait été plus court. Mais l'app ne servirait alors à RIEN sans hub
// joignable : pas d'écran, pas même un message. En embarquant l'interface,
// l'app s'ouvre toujours, peut dire « hub introuvable », proposer d'en changer
// l'adresse, et — plus tard (P2.3) — afficher ce qui est déjà téléchargé.
// C'est l'option C de l'audit (VIII.2), livrée en commençant par B.
//
// L'interface embarquée appelle l'API du hub en CROSS-ORIGIN. `security.js`
// l'anticipe déjà : « compat desktop/PWA/mobile Capacitor, dont les origines
// varient : capacitor://, http://localhost, file:// ».
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RACINE = path.join(__dirname, '..', '..');
const WEB = path.join(RACINE, 'web');
// Le site de présentation (gen-site.js) se construit ailleurs, sans toucher au paquet.
const SORTIE = process.env.INKO_WWW_SORTIE || path.join(RACINE, 'mobile', 'www');

// Ce qui part dans l'APK. Liste EXPLICITE : un glob attraperait un jour un
// fichier qu'on ne voulait pas distribuer.
const DOSSIERS = ['assets/css', 'assets/js', 'assets/font', 'assets/img', 'assets/i18n', 'assets/vendor', 'assets/nouveautes'];
// Les textes que des pages chargent d'elles-memes : l'aide, les parcours et
// l'historique des versions. Oublies, ces trois ecrans s'ouvraient vides.
const DONNEES = ['assets/aide.json', 'assets/aide.en.json', 'assets/parcours.json', 'assets/versions.json'];
const FICHIERS_RACINE = ['manifest.webmanifest', 'service-worker.js', 'favicon.ico', 'robots.txt'];

// Les extensions embarquees. Les MEMES fichiers que le hub execute : c'est le
// point de tout l'adaptateur (`extensions-navigateur.js`). En copier une
// version modifiee pour le mobile reintroduirait la divergence qu'on evite.
//
// `hashes.json` part avec elles : le telephone verifie l'empreinte avant
// d'executer, comme le fait le serveur (audit S-2). Sans ca, on executerait
// du code non verifie — et c'est du code qui parle au reseau.
const EXTENSIONS_SRC = path.join(RACINE, 'extensions-community');

// Pages exclues : elles n'ont pas de sens dans l'app, ou exposent des écrans
// d'administration qui ne doivent pas voyager.
//
// `offline.html` en faisait partie, et c'etait une erreur. Le service worker
// part AVEC le paquet, il precache `/offline.html` (liste generee depuis la
// RACINE, ou la page existe) et s'en sert comme repli de navigation. Dans
// l'APK, ce repli manquait : hors ligne, une page non mise en cache tombait
// sur le dernier recours du worker et l'utilisateur voyait
// `{"error":"Hors ligne"}` en clair, a la place de la page prevue pour
// exactement ce moment. Releve par l'audit des controles, en 404 interne.
//
// Une page reste exclue si aucune liste du service worker ne la reclame :
// `verifier-repli-hors-ligne` (test/unit/hors-ligne/hors-ligne.test.js) tient ce lien.
const PAGES_EXCLUES = new Set([]);

// ── Le WebView d'Android 8 ne lit pas l'ES2020 ──────────────
// Constaté sur émulateur API 26, après que l'app se soit installée, lancée et
// que le WebView se soit construit : CHAQUE fichier JavaScript échouait sur
// « Uncaught SyntaxError: Unexpected token . ». C'est l'opérateur `?.`, utilisé
// 1 035 fois dans ce code. L'application se serait ouverte sur un écran mort,
// sans rien pour l'expliquer.
//
// Le WebView d'Android est mis à jour par le Play Store indépendamment du
// système, donc un téléphone entretenu n'aurait sans doute rien vu. Mais faire
// dépendre le démarrage de l'app d'une mise à jour que l'utilisateur ne
// contrôle pas, c'est choisir de ne pas savoir qui échoue.
//
// On transpile donc le bundle MOBILE, et lui seul : le web et le desktop
// tournent sur des moteurs récents et n'ont aucune raison de payer ça.
const CIBLE = 'chrome61';   // le WebView livré avec Android 8.0

let esbuild = null;
try { esbuild = require('esbuild'); } catch (e) { /* absent : on copiera tel quel */ }

// Ce qu'esbuild n'abaisse pas (gap en flexbox, color-mix, min/max/clamp) : voir
// `repli-chrome61.js`. Les feuilles partagent ce qu'on sait de chaque conteneur.
const { replier, replierDansJs, jetonsDe } = require('../build/repli-chrome61');
const abaisserJs = require('./abaisser-js');
const lireSource = (...p) => fs.readFileSync(path.join(WEB, ...p), 'utf8');
const CTX = {
    jetons: jetonsDe(lireSource('assets', 'css', 'global.css')),
    etats: new Map(),
};
replier(lireSource('assets', 'css', 'global.css'), CTX);   // les conteneurs communs d'abord : les pages les modifient
// Les `style="…gap…"` des pages et des scripts, pour la feuille commune.
const AVEC_STYLES = [
    ...fs.readdirSync(WEB).filter((f) => f.endsWith('.html')).map((f) => lireSource(f)),
    ...fs.readdirSync(path.join(RACINE, 'web', 'assets', 'js')).filter((f) => f.endsWith('.js')).map((f) => lireSource('assets', 'js', f)),
];

function transpiler(src, dst) {
    if (!esbuild) { fs.copyFileSync(src, dst); return false; }
    const code = replierDansJs(fs.readFileSync(src, 'utf8'), CTX);
    let sortie;
    try { sortie = abaisserJs(esbuild, code, CIBLE); } catch (e) {
        console.error(`::error::${path.basename(src)} : ${e.message}`);
        process.exit(1);
    }
    fs.writeFileSync(dst, sortie);
    return true;
}

// ── Le CSS aussi : `inset` est une propriété de Chrome 87 ───
// 38 usages dans ces feuilles, dont `position: fixed; inset: 0` sur le lecteur
// plein écran et sur toutes les modales. Sur le WebView d'Android 8, la
// déclaration est ignorée SANS ERREUR : l'élément garde des décalages `auto`,
// se pose n'importe où et ne couvre rien. Repéré sur l'écran de configuration
// du hub, qui apparaissait dans le DOM sans jamais se voir.
//
// esbuild abaisse `inset` en `top/right/bottom/left`, comme il abaisse `?.`.
function transpilerCss(src, dst) {
    if (!esbuild) { fs.copyFileSync(src, dst); return false; }
    const r = esbuild.transformSync(fs.readFileSync(src, 'utf8'), {
        target: CIBLE,
        loader: 'css',
        legalComments: 'inline',
    });
    const css = replier(r.code, path.basename(src) === 'global.css' ? { ...CTX, sources: AVEC_STYLES } : CTX);
    // Une accolade ou un guillemet de travers ferait jeter la feuille entière,
    // sans une erreur : on relit ce qu'on vient d'écrire.
    const relu = esbuild.transformSync(css, { loader: 'css' }).warnings;
    if (relu.length) {
        console.error(`::error::${path.basename(src)} : repli illisible — ${relu[0].text} (ligne ${relu[0].location.line})`);
        process.exit(1);
    }
    fs.writeFileSync(dst, css);
    return true;
}

// ── Les blocs ECRITS DANS LA PAGE ───────────────────────────
// Les deux fonctions ci-dessus ne voient que des FICHIERS. Les pages sont
// copiees telles quelles, donc tout ce qu'elles portent en ligne echappait
// a la transpilation.
//
// Mesure : `offline.html` porte un script en ligne avec un `?.`. C'est la
// page montree quand tout le reste a deja echoue, et sur le WebView
// d'Android 8 son script entier mourait sur « Unexpected token . » — donc
// le bouton « Reessayer » ne faisait rien, et la page ne se rechargeait
// pas au retour du reseau. Le commentaire DESK-02 juste au-dessus explique
// que le gestionnaire est POSE en JavaScript parce que la CSP interdit
// `onclick` : il n'y avait aucun recours.
function transpilerEnLigne(html, nom) {
    if (!esbuild) return html;
    const abaisser = (code, loader) => {
        try {
            return esbuild.transformSync(code, { target: CIBLE, loader }).code;
        } catch (e) {
            console.error(`::error::${nom} : bloc <${loader}> illisible — ${e.message}`);
            process.exit(1);
        }
    };
    return html
        .replace(/(<script(?![^>]*\ssrc=)[^>]*>)([\s\S]*?)(<\/script>)/gi,
            (tout, ouv, code, fer) => (code.trim() ? ouv + abaisser(code, 'js') + fer : tout))
        .replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/gi,
            (tout, ouv, code, fer) => (code.trim() ? ouv + replier(abaisser(code, 'css'), CTX) + fer : tout));
}

function copierDossier(src, dst) {
    if (!fs.existsSync(src)) return 0;
    fs.mkdirSync(dst, { recursive: true });
    let n = 0;
    for (const e of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, e.name), d = path.join(dst, e.name);
        if (e.isDirectory()) { n += copierDossier(s, d); continue; }
        // Les vendors sont déjà distribués en ES5 : les retoucher n'apporte
        // rien et risquerait de casser un minifieur tiers.
        if (e.name.endsWith('.js') && !s.includes('vendor')) { transpiler(s, d); transpiles++; }
        else if (e.name.endsWith('.css')) { transpilerCss(s, d); transpilesCss++; }
        else fs.copyFileSync(s, d);
        n++;
    }
    return n;
}

let transpiles = 0;
let transpilesCss = 0;

// ── Ce qu'aucune page ne reclame ne part pas ───────────
// Les dossiers sont copies en entier, donc le paquet emportait ce qui
// avait cesse d'etre utilise. Mesure du 9 novembre, sur 5,3 Mo :
// `hero3d.js` (10 Ko) n'est appele par aucune page depuis la refonte de
// l'accueil, et il est le SEUL a charger `three.min.js` (594 Ko). Soit
// 604 Ko — 11 % du paquet — pour un ornement qui n'existe plus.
//
// On ne SUPPRIME rien du depot : la question de savoir si le hero 3D
// revient un jour n'est pas une question de build. On cesse seulement de
// l'embarquer, et on le DIT — un build qui jette en silence est pire que
// le poids qu'il economise.
//
// L'accessibilite se calcule depuis les pages, APRES l'injection des
// modules du mode autonome (sinon on jetterait `hub.js` et ses voisins),
// et de proche en proche : une page cite `hero3d.js`, qui cite
// `three.min.js`. Le service worker compte comme une racine : il precache
// par chemin, sans balise pour le dire.
function ecarterLesOrphelins(dir) {
    const RACINES = fs.readdirSync(dir).filter((f) => f.endsWith('.html'));
    const sw = path.join(dir, 'service-worker.js');
    const vus = new Set();
    const aVoir = [];

    const citer = (texte) => {
        for (const m of texte.matchAll(/assets\/(?:js|vendor)\/[\w.-]+\.js/g)) {
            if (!vus.has(m[0])) { vus.add(m[0]); aVoir.push(m[0]); }
        }
    };
    for (const f of RACINES) citer(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (fs.existsSync(sw)) citer(fs.readFileSync(sw, 'utf8'));
    // La page invisible d'Android (MOB-29) n'est citée par aucune autre.
    citer(fs.readFileSync(path.join(dir, 'fond', 'veille.html'), 'utf8'));
    while (aVoir.length) {
        const rel = aVoir.pop();
        const f = path.join(dir, rel);
        if (fs.existsSync(f)) citer(fs.readFileSync(f, 'utf8'));
    }

    const ecartes = [];
    for (const d of ['assets/js', 'assets/vendor']) {
        const abs = path.join(dir, d);
        if (!fs.existsSync(abs)) continue;
        for (const f of fs.readdirSync(abs)) {
            if (!f.endsWith('.js')) continue;
            const rel = `${d}/${f}`;
            if (vus.has(rel)) continue;
            const poids = fs.statSync(path.join(abs, f)).size;
            fs.unlinkSync(path.join(abs, f));
            ecartes.push({ rel, poids });
        }
    }
    // Le filet. `caches.addAll` rejette EN BLOC si un seul chemin rend 404 :
    // ecarter par erreur un fichier precache ne couterait pas un module, ca
    // couterait tout le mode hors ligne, a l'installation du worker, sans
    // rien dans l'interface pour le dire. On refuse donc de finir le build.
    if (fs.existsSync(sw)) {
        const texte = fs.readFileSync(sw, 'utf8');
        // Pas seulement ce qu'on vient d'ecarter : tout ce que la liste reclame.
        const voulus = new Set([...texte.matchAll(/'(\/[\w./-]+\.\w+)'/g)].map((m) => m[1]));
        const manquants = [...voulus].filter((v) => !fs.existsSync(path.join(dir, v)));
        if (manquants.length) {
            console.error('::error::le service worker precache des fichiers absents du paquet :');
            for (const m of manquants) console.error('         ' + m);
            console.error('         addAll rejette en bloc : ce serait tout le hors-ligne perdu.');
            process.exit(1);
        }
    }

    if (ecartes.length) {
        const total = ecartes.reduce((n, e) => n + e.poids, 0);
        console.log(`  ${ecartes.length} module(s) hors du paquet, ${Math.round(total / 1024)} Ko — aucune page ne les reclame :`);
        for (const e of ecartes.sort((x, y) => y.poids - x.poids)) {
            console.log(`      ${String(Math.round(e.poids / 1024)).padStart(5)} Ko  ${e.rel}`);
        }
    }
    return ecartes;
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// ── Les extensions embarquees ───────────────────────────────
// Elles etaient copiees telles quelles, et `hashes.json` avec. Mesure :
// trois d'entre elles portent de la syntaxe posterieure a Chrome 61 —
// mangadex (15 constructions), novelbin (2), novelfull (1). Sur le WebView
// d'Android 8, leur fichier ne se parse pas : en mode autonome, ces trois
// sources n'existaient tout simplement pas, sans rien pour le dire.
//
// Les transpiler change leur contenu, donc leur empreinte — et c'est bien
// une empreinte qui est verifiee AVANT execution, cote telephone comme
// cote serveur (audit S-2). D'ou la chaine, en trois temps, qui garde la
// propriete au lieu de la contourner :
//
//   1. la SOURCE est verifiee contre `extensions-community/hashes.json`,
//      la reference publiee. Une source qui ne correspond pas arrete le
//      build — c'est le controle d'integrite d'origine, et il n'existait
//      pas ici ;
//   2. seulement ensuite, elle est abaissee vers chrome61 ;
//   3. le `hashes.json` du paquet porte l'empreinte du fichier ABAISSE,
//      c'est-a-dire de celui qui sera reellement execute.
//
// Ce que le telephone verifie a donc toujours un sens : il execute
// exactement ce que le build a produit, et le build n'a produit que ce
// qui correspondait a la reference publiee. Recopier la reference sans
// transpiler, comme avant, aurait l'air plus sur et laisserait trois
// sources mortes.
function embarquerExtensions(src, dest) {
    const refChemin = path.join(src, 'hashes.json');
    const reference = fs.existsSync(refChemin)
        ? JSON.parse(fs.readFileSync(refChemin, 'utf8')) : null;
    if (!reference) {
        console.error('::error::extensions-community/hashes.json manquant — rien a verifier.');
        process.exit(1);
    }

    const empreintes = {};
    let n = 0, abaissees = 0;
    for (const nom of fs.readdirSync(src)) {
        const idx = path.join(src, nom, 'index.js');
        if (!fs.existsSync(idx)) continue;
        const brut = fs.readFileSync(idx);

        // 1. La source correspond-elle a la reference publiee ?
        const attendu = reference[nom];
        if (!attendu) {
            console.error(`::error::${nom} : aucune empreinte publiee — lancer npm run gen-ext-hashes.`);
            process.exit(1);
        }
        const vu = sha256(brut);
        if (vu !== attendu) {
            console.error(`::error::${nom} : la source ne correspond pas a hashes.json.`);
            console.error(`         attendu ${attendu}`);
            console.error(`         vu      ${vu}`);
            console.error('         Si le changement est voulu : npm run gen-ext-hashes.');
            process.exit(1);
        }

        // 2. Puis on abaisse, comme pour le reste du paquet.
        let sortie = brut;
        if (esbuild) {
            try {
                sortie = Buffer.from(esbuild.transformSync(brut.toString('utf8'), {
                    target: CIBLE, loader: 'js', legalComments: 'inline',
                }).code, 'utf8');
                abaissees++;
            } catch (e) {
                console.error(`::error::${nom} : transpilation impossible — ${e.message}`);
                process.exit(1);
            }
        }

        // 3. Et l'empreinte du paquet porte sur ce qui sera execute.
        fs.mkdirSync(path.join(dest, nom), { recursive: true });
        fs.writeFileSync(path.join(dest, nom, 'index.js'), sortie);
        empreintes[nom] = sha256(sortie);
        n++;
    }
    fs.writeFileSync(path.join(dest, 'hashes.json'), JSON.stringify(empreintes, null, 2) + '\n');
    console.log(`  ${n} extension(s) embarquee(s), ${abaissees} abaissee(s), empreintes recalculees`);
    return n;
}

function construire() {
    fs.rmSync(SORTIE, { recursive: true, force: true });
    fs.mkdirSync(SORTIE, { recursive: true });

    let pages = 0;
    for (const f of fs.readdirSync(WEB)) {
        if (!f.endsWith('.html') || PAGES_EXCLUES.has(f)) continue;
        const html = fs.readFileSync(path.join(WEB, f), 'utf8');
        fs.writeFileSync(path.join(SORTIE, f), transpilerEnLigne(html, f));
        pages++;
    }
    if (!fs.existsSync(path.join(SORTIE, 'index.html'))) {
        console.error('::error::index.html manquant — Capacitor n’a pas de point d’entrée.');
        process.exit(1);
    }

    let actifs = 0;
    for (const d of DOSSIERS) actifs += copierDossier(path.join(WEB, d), path.join(SORTIE, d));
    // ── Extensions ──────────────────────────────────────────
    let nbExt = 0;
    if (fs.existsSync(EXTENSIONS_SRC)) {
        const dest = path.join(SORTIE, 'extensions');
        fs.mkdirSync(dest, { recursive: true });
        nbExt = embarquerExtensions(EXTENSIONS_SRC, dest);
    }

    // M46 : ce qui fait tourner les extensions de romans. Déjà abaissé, donc écrit tel quel.
    if (esbuild) fs.writeFileSync(path.join(SORTIE, 'assets', 'js', 'romans-moteur.js'), require('./romans-moteur/construire').construire(esbuild, CIBLE));

    for (const f of [...DONNEES, ...FICHIERS_RACINE]) {
        const s = path.join(WEB, f);
        if (fs.existsSync(s)) { fs.copyFileSync(s, path.join(SORTIE, f)); actifs++; }
    }

    // DOC-05 : les licences des composants, lisibles dans Paramètres.
    fs.writeFileSync(path.join(SORTIE, 'assets', 'licences.txt'), require('../build/gen-licences').generer('android'));

    // Le script de configuration du hub doit être chargé AVANT `api.js` sur
    // chaque page : c'est lui qui décide vers quel serveur les appels partent.
    injecterHub(SORTIE);
    const ecartes = ecarterLesOrphelins(SORTIE);
    // L'app a déjà tous ses fichiers : son worker ne les recopie pas.
    const sw = path.join(SORTIE, 'service-worker.js'), texte = fs.readFileSync(sw, 'utf8');
    if (!/^const DANS_APP = false;$/m.test(texte)) throw new Error('service-worker.js : `const DANS_APP = false;` introuvable');
    fs.writeFileSync(sw, texte.replace(/^const DANS_APP = false;$/m, 'const DANS_APP = true;'));

    console.log(`✔ mobile/www : ${pages} page(s), ${actifs - ecartes.length} fichier(s) d'actifs`);
    if (esbuild) console.log(`  ${transpiles} script(s) et ${transpilesCss} feuille(s) transpilé(s) vers ${CIBLE}`);
    else console.warn('  ⚠ esbuild absent : scripts copiés tels quels — l’app échouera sur un WebView ancien.');
}

// Insère `<script src="assets/js/hub.js">` juste avant `api.js` dans chaque
// page. On le fait ICI, sur la copie, plutôt que dans les 24 pages du dépôt :
// le hub n'existe que dans l'app, et le site web n'a rien à en savoir.
function injecterHub(dir) {
    const refs = path.join(dir, 'extensions', 'hashes.json');
    const embarquees = fs.existsSync(refs) ? Object.keys(JSON.parse(fs.readFileSync(refs, 'utf8'))) : [];
    // `natif.js` AVANT `hub.js` : l'écran d'appairage nomme l'appareil, et ce
    // nom vient du greffon Device. « Inko sur Linux armv8l » — ce que rend le
    // navigateur — ne désigne rien quand trois téléphones de la maison sont
    // appairés au même hub.
    //
    // `sources-embarquees.js` AVANT `api.js` aussi : c'est `api.js` qui
    // consulte `window.INKO_SOURCES_EMBARQUEES` pour savoir s'il peut
    // repondre sans hub. Charge apres, le moteur existerait — mais trop tard
    // pour le premier appel de la page, celui qui remplit l'accueil.
    //
    // ⚠ L'ORDRE COMPTE, et une erreur ici ne se voit nulle part ailleurs.
    // `sources-embarquees.js` teste `window.INKO_EXTENSIONS` en fin de fichier
    // pour charger les neuf extensions. Injecte AVANT l'adaptateur, ce test
    // etait toujours faux : AUCUNE extension n'a jamais ete chargee sur
    // l'appareil, et la page des sources restait vide.
    //
    // L'adaptateur (cheerio puis extensions) vient donc AVANT ceux qui s'en
    // servent, et `api.js` reste bon dernier.
    const balises = [
        // Compléments des fonctions absentes du WebView d'Android 8 : AVANT tout.
        '<script src="assets/js/compat.js"></script>',
        '<script src="assets/js/natif.js"></script>',
        // MOB-31 : enregistrer et partager, avant tout script qui crée un fichier.
        '<script src="assets/js/fichiers-app.js"></script>',
        '<script src="assets/js/hub.js"></script>',
        // DL-07 : après hub.js, dont il lit l'adresse ; avant dl-file.js et downloads.js.
        '<script src="assets/js/dl-fond.js"></script>',
        // PLT-12 : écoute l'accueil et les lecteurs, qui viennent après lui.
        '<script src="assets/js/widgets.js"></script>',
        '<script src="assets/js/cheerio-navigateur.js"></script>',
        '<script src="assets/js/extensions-navigateur.js"></script>',
        // SRC-13 : avant sources-embarquees.js, qui attend ses sources pour repondre.
        '<script src="assets/js/mihon-telephone.js"></script>',
        // M46 : les extensions de romans, avant sources-embarquees.js pour la même raison.
        '<script src="assets/js/romans-telephone.js"></script>',
        // Les sources du paquet, pour qu'il sache lesquelles attendre.
        `<script src="assets/js/sources-embarquees.js" data-extensions="${embarquees.join(',')}"></script>`,
        // MOB-29 : range ce qui a été vérifié application fermée, AVANT que moi-local ne lise.
        '<script src="assets/js/veille-retour.js"></script>',
        '<script src="assets/js/moi-local.js"></script>',
        // MOB-32 : après les sources, dont il filtre les réponses sur un profil enfant.
        '<script src="assets/js/parental-regles.js"></script>',
        '<script src="assets/js/lecteur-seul.js"></script>',
        // Après moi-local : la synchronisation enveloppe ses écritures.
        '<script src="assets/js/synchro.js"></script>',
        '<script src="assets/js/fichiers-locaux.js"></script>',
    ];
    let touchees = 0;
    for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.html')) continue;
        const p = path.join(dir, f);
        let html = fs.readFileSync(p, 'utf8');
        if (html.includes('assets/js/hub.js')) continue;
        const m = html.match(/\s*<script src="assets\/js\/api\.js"[^>]*><\/script>/);
        if (!m) continue;
        html = html.replace(m[0], `\n  ${balises.join('\n  ')}${m[0]}`);
        // Les écrans de hub.js ont leur feuille, après celles de la page.
        html = html.replace('</head>', '  <link rel="stylesheet" href="assets/css/hub.css">\n</head>');
        fs.writeFileSync(p, html);
        touchees++;
    }
    console.log(`  modules du mode autonome injectés dans ${touchees} page(s)`);

    // MOB-29 : la page invisible qu'Android ouvre application fermée. Les
    // sources, les règles, et rien de ce qui s'affiche.
    const fond = ['compat', 'storage', 'veille-retour', 'cheerio-navigateur', 'extensions-navigateur', 'sources-embarquees', 'nouveautes-regles', 'canaux-regles', 'canaux-seul', 'veille-seule', 'veille-fond'];
    fs.mkdirSync(path.join(dir, 'fond'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'fond', 'veille.html'), `<!doctype html>\n<html lang="fr"><head><meta charset="utf-8"><title>Inko</title>
<script>window.INKO_FOND_SEUL = true; window.onerror = function (m) { InkoPont.fini(JSON.stringify({ erreur: String(m), annonces: [] })); };</script>
${fond.map((n) => `<script src="assets/js/${n}.js"${n === 'sources-embarquees' ? ` data-extensions="${embarquees.join(',')}"` : ''}></script>`).join('\n')}
</head><body></body></html>\n`);
}

construire();
