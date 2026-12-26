// ============================================================
// security.js — Durcissement HTTP (helmet, CORS, rate limiting)
// ------------------------------------------------------------
// Regroupe les protections transverses pour garder server.js lisible.
// Choix volontaires pour ne PAS casser le frontend vanilla d'Inko :
//   - CSP : appliquée en production et dans l'app de bureau ; en
//     développement, la MÊME politique en « Report-Only » (SEC-03) — ce qui
//     est testé est ce qui sera livré, et une violation se voit dans la
//     console au lieu de n'apparaître qu'une fois installé. HSTS : production
//     seulement. Échappatoires : DISABLE_CSP=1 / DISABLE_HSTS=1.
//   - Plus AUCUN script en ligne ni gestionnaire en attribut (SEC-03) : la
//     CSP n'autorise que les fichiers servis. Seuls les STYLES gardent
//     'unsafe-inline' (les attributs style= sont encore nombreux).
//   - crossOriginResourcePolicy = cross-origin : le proxy d'images sert des
//     couvertures consommées par des <img> (parfois cross-origin en mobile).
// ============================================================
const helmet    = require('helmet');
const rateLimit = require('express-rate-limit');
const BoundedCache = require('../lib/bounded-cache');

const IS_PROD = process.env.NODE_ENV === 'production';
// Mode desktop (app Tauri installée) : le sidecar Node tourne en http local
// sans NODE_ENV=production, mais le compte propriétaire y a de facto les droits
// admin — la CSP doit donc s'y appliquer aussi (audit S-6). On la déclenche
// dès que l'app tourne en desktop (APP_VERSION posé par le lanceur Tauri) OU
// en production.
const IS_DESKTOP = !!process.env.APP_VERSION;
const CSP_ON = (IS_PROD || IS_DESKTOP) && process.env.DISABLE_CSP !== '1';

// Audit S-1 : en production exposée, un CORS permissif combiné à
// credentials:true laisse n'importe quel site lire les données de la victime.
// On refuse donc le mode permissif par défaut en prod, sauf opt-in explicite.
const CORS_ALLOW_ANY = process.env.CORS_ALLOW_ANY === '1';
if (IS_PROD && !CORS_ALLOW_ANY && !(process.env.CORS_ORIGINS || '').trim()) {
    console.warn('[cors] ⚠ NODE_ENV=production sans CORS_ORIGINS : mode permissif REFUSÉ.');
    console.warn('       Définis CORS_ORIGINS="https://ton-domaine" (liste blanche recommandée),');
    console.warn('       ou CORS_ALLOW_ANY=1 pour autoriser explicitement toutes les origines (déconseillé).');
}

// CSP compatible avec le front vanilla (inline autorisé) mais restreignant les
// origines externes aux seuls tiers réellement utilisés par l'app.
const cspDirectives = {
    defaultSrc: ["'self'"],
    // FMT-01 : 'wasm-unsafe-eval' permet de compiler du WebAssembly (le
    // décodeur d'archives CBR, CB7 et CBT, chargé seulement à l'import). Il
    // n'autorise ni eval() ni new Function() : le JavaScript reste fermé.
    scriptSrc: ["'self'", "'wasm-unsafe-eval'",
        'https://accounts.google.com', 'https://apis.google.com', 'https://www.youtube.com', 'https://s.ytimg.com'],
    // Gestionnaires en ATTRIBUT (`onclick=`, `onerror=`…). Sans cette ligne,
    // helmet applique son défaut `script-src-attr 'none'` : la CSP autorisait
    // le script en ligne tout en interdisant, EN SILENCE, les gestionnaires
    // écrits en attribut — dont le code en pose une cinquantaine.
    //
    // La CSP n'étant active qu'en desktop et en production, la panne était
    // invisible en développement. Mesuré sur l'app installée 2.5.7, chapitre de
    // One Piece : planche téléchargée (`naturalWidth > 0`), classe `loaded`
    // jamais posée, opacité 0, violation « script-src-attr | inline ». Le
    // chapitre s'affichait entièrement blanc, et les zones de changement de
    // page ne répondaient pas.
    //
    // On aligne donc la directive sur `scriptSrc`, qui accepte déjà
    // `'unsafe-inline'` : aucune classe de risque nouvelle.
    //
    // SEC-03 : la mesure transitoire est levée. Les derniers gestionnaires
    // (repli de couverture `onerror`, cartes `onclick`) sont devenus des
    // attributs de DONNÉES (`data-repli`, `data-href`) lus par global.js,
    // et les scripts en ligne des pages sont des fichiers. Un attribut
    // `on…=` injecté — la porte des XSS SEC-15 et EPUB — ne s'exécute plus.
    scriptSrcAttr: ["'none'"],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],  // Google Fonts CSS
    // SEC-03 : les attributs style= restent permis (l'interface en pose des
    // centaines, calculés), mais plus aucune balise <style> — sauf celles des
    // deux pages autonomes, par leur empreinte. Un navigateur ancien ignore
    // ces deux lignes et garde styleSrc. Test : entetes-production.test.js.
    styleSrcElem: ["'self'", 'https://fonts.googleapis.com', 'https://accounts.google.com/gsi/style',
        "'sha256-UiVfx//DnITFOM/26dyDBPEHhqLDFbGbm14U2j4qUu4='",    // index.html
        "'sha256-6AE0bGBf2eoNOY+MFsyPleHCMY8TbZwEBzEDWpHYc3o='"],   // offline.html
    styleSrcAttr: ["'unsafe-inline'"],
    imgSrc: ["'self'", 'data:', 'blob:', 'https:'],   // couvertures proxifiées + externes
    // fetch API + AniList/Google. Dans l'app de bureau, le canal de Tauri aussi :
    // refusé, il passe par un repli qui rend un fichier en liste de nombres.
    connectSrc: ["'self'", 'https:', ...(IS_DESKTOP ? ['ipc:', 'http://ipc.localhost'] : [])],
    // ROM-12 : 'self' pour la pièce fermée des scripts personnels, et rien
    // d'autre : le cadre ne peut pas partir vers un autre site.
    frameSrc: ["'self'", 'https://www.youtube.com',
        'https://youtube.com', 'https://accounts.google.com'],
    fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],   // fichiers Google Fonts
    mediaSrc: ["'self'", 'data:', 'blob:', 'https:'],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    frameAncestors: ["'self'"],
    // OPS-06 : helmet ajoute par défaut `upgrade-insecure-requests`. Sur un
    // hub joint en http depuis le réseau (téléphone, autre PC), le navigateur
    // réclamait alors chaque fichier en https, que le hub ne sert pas :
    // aucune page ne fonctionnait, alors que tout marchait sur la machine
    // elle-même. Le passage en https est l'affaire du relais qui le fournit
    // (Caddyfile), pas de l'application.
    upgradeInsecureRequests: null,
};

// En-têtes de sécurité sûrs (noSniff, frameguard, referrerPolicy, etc.)
const casque = helmet({
    // DISABLE_CSP n'éteint que le blocage : les violations restent signalées.
    contentSecurityPolicy: { directives: cspDirectives, reportOnly: !CSP_ON },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    hsts: (IS_PROD && process.env.DISABLE_HSTS !== '1')
        ? { maxAge: 15552000, includeSubDomains: true }   // 180 jours
        : false,
});

// SEC-03 : ce que l'application n'utilise pas, elle le refuse d'avance — un
// script injecté ne pourra pas demander la position. La caméra reste à la page
// elle-même (scan du QR d'appairage, hub.js), comme l'écran de veille
// (lecteur) et le plein écran. Le micro est refusé partout, sauf dans les
// pages des commandes vocales (A11-09) — et le navigateur demande toujours.
const PAGES_MICRO = /^\/(accueil|chapitre|lecture|parametres)\.html$/;
const PERMISSIONS = 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), '
    + 'serial=(), hid=(), bluetooth=(), midi=(), display-capture=(), '
    + 'screen-wake-lock=(self), fullscreen=(self)';
// ROM-12 : la page où tournent les scripts personnels du lecteur de romans. La
// seule où le texte reçu s'exécute — et la seule sans origine ni réseau, même
// ouverte à la main. Toujours appliquée, DISABLE_CSP compris.
const BAC_A_SABLE = "default-src 'none'; script-src 'self' 'unsafe-eval'; worker-src blob:; frame-ancestors 'self'; sandbox allow-scripts";
function securityHeaders(req, res, next) {
    res.setHeader('Permissions-Policy', PAGES_MICRO.test(req.path || '') ? PERMISSIONS.replace('microphone=()', 'microphone=(self)') : PERMISSIONS);
    return casque(req, res, (err) => {
        // CNF-10 : le HTTPS de la maison a son propre certificat. Le rendre
        // obligatoire pendant 180 jours fermerait l'adresse en http.
        if (/** @type {any} */ (req.socket)?.encrypted) res.removeHeader('Strict-Transport-Security');
        if (/^\/assets\/bac-a-sable(\.html)?$/i.test(req.path)) {
            res.removeHeader('Content-Security-Policy-Report-Only');
            res.setHeader('Content-Security-Policy', BAC_A_SABLE);
        }
        next(err);
    });
}

// CORS : par défaut on reflète l'origine (compat desktop/PWA/mobile Capacitor,
// dont les origines varient : capacitor://, http://localhost, file://…).
// En PRODUCTION, définir CORS_ORIGINS="https://app.exemple.com,https://…"
// pour passer en liste blanche stricte (recommandé dès qu'on expose Inko en ligne).
// Origines de la webview Tauri, selon la plateforme et la version de WebView2.
// Ce ne sont pas des origines « externes » : c'est l'app qui parle a son propre
// serveur embarque.
const ORIGINES_WEBVIEW = new Set([
    'tauri://localhost',        // macOS, iOS
    'http://tauri.localhost',   // Windows (WebView2)
    'https://tauri.localhost',  // Windows (WebView2 recent)
]);

// ── P2.1 : les origines de l'application Android ────────────
// Le commentaire ci-dessus annonçait « compat desktop/PWA/mobile Capacitor,
// dont les origines varient : capacitor://, http://localhost, file:// » — mais
// la liste ne contenait QUE Tauri. L'APK aurait été bloqué par le CORS sur
// chaque appel : c'est exactement le défaut SEC-09, qui avait rendu l'app
// desktop inutilisable en 2.5.4 pendant que le serveur répondait 200.
//
// Ces origines ne sont PAS gardées derrière `IS_DESKTOP`, contrairement à
// celles de Tauri : le téléphone parle à un hub qui peut être l'app desktop
// comme un NAS ou un VPS. Les gater sur le desktop casserait le cas NAS, qui
// est le plus durable des deux.
//
// Ce que ça ouvre, précisément : une page servie depuis `localhost` sur la
// machine de l'utilisateur, ou une app native locale, peut appeler le hub.
// Pas un site web distant — un serveur tiers ne peut pas se donner l'origine
// `capacitor://localhost` ni `http://localhost`. L'authentification reste
// exigée par ailleurs.
const ORIGINES_MOBILE = new Set([
    'capacitor://localhost',    // schéma par défaut de Capacitor (iOS, et Android si androidScheme=capacitor)
    'http://localhost',         // androidScheme: 'http' — celui qu'utilise cet APK
    'https://localhost',        // androidScheme: 'https' (défaut Capacitor Android)
]);

function corsOptions() {
    const allow = (process.env.CORS_ORIGINS || '')
        .split(',').map(s => s.trim()).filter(Boolean);
    // Fermé par défaut, PARTOUT (audit SEC-01, 24 novembre).
    //
    // SEC-09 avait fermé le mode permissif en production et en desktop ; il
    // restait ouvert « en développement », c'est-à-dire sur tout serveur lancé
    // à la main. Il réfléchissait alors n'importe quelle origine AVEC les
    // identifiants — et `/auth/local` rend le jeton du propriétaire à qui
    // appelle depuis la machine : une page web quelconque, ouverte pendant que
    // le serveur tournait, pouvait le lire. Démontré.
    //
    // Hors production et desktop, seule la boucle locale reste admise (un front
    // servi par un autre serveur de la machine). `CORS_ALLOW_ANY=1` est
    // l'unique échappatoire, et elle est explicite.
    const boucleAdmise = !(IS_PROD || IS_DESKTOP);
    return {
        credentials: true,
        exposedHeaders: ['X-Nom-Fichier'],   // lu par l'app du téléphone (PAGE-13)
        origin(origin, cb) {
            if (!origin) return cb(null, true);          // apps natives / curl / same-origin
            // L'APPLICATION ELLE-MEME. Son écran de démarrage est servi par la
            // webview, donc depuis `tauri://localhost` : vis-à-vis du serveur
            // c'est une origine tierce. En fermant le permissif côté desktop,
            // SEC-09 a ferme cette porte-la aussi — et l'app affichait
            // « Impossible de démarrer / Serveur interne ne répond pas » après
            // 150 s d'attente pendant que le serveur répondait 200. Les 303
            // sondes étaient dans le journal du serveur : la requête arrivait,
            // c'est la REPONSE que la webview jetait, faute d'en-tête
            // Access-Control-Allow-Origin.
            //
            // La liste est fermée et connue : elle n'ouvre rien à un site web,
            // qui ne peut pas se donner une de ces origines. La protection de
            // SEC-09 reste donc entière.
            if (IS_DESKTOP && ORIGINES_WEBVIEW.has(origin)) return cb(null, true);
            if (ORIGINES_MOBILE.has(origin)) return cb(null, true);   // P2.1 : l'app Android
            if (allow.length) return cb(null, allow.includes(origin));   // liste blanche stricte
            if (CORS_ALLOW_ANY) return cb(null, true);                   // opt-in explicite
            return cb(null, boucleAdmise && ORIGINE_BOUCLE.test(origin));
        },
    };
}

/** `http://localhost`, `127.0.0.1` ou `[::1]`, avec ou sans port. */
const ORIGINE_BOUCLE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;

/**
 * Qui peut demander la connexion automatique (`/auth/local`) ? Une page de la
 * machine, l'application (webview de bureau, Android) ou une origine déclarée.
 * Un appel sans en-tête `Origin` vient d'un client natif ou d'un outil local.
 * Volontairement PAS « même hôte » : une page tierce dont le nom de domaine
 * pointe vers 127.0.0.1 (DNS rebinding) aurait le même hôte que le serveur.
 */
function origineAdmiseEnLocal(origin) {
    if (!origin) return true;
    const declarees = (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    return ORIGINE_BOUCLE.test(origin) || ORIGINES_WEBVIEW.has(origin) || ORIGINES_MOBILE.has(origin) || declarees.includes(origin);
}

/**
 * SEC-32 — une écriture authentifiée par COOKIE doit venir de l'application.
 *
 * Le cookie est « SameSite=Lax », et les ports ne comptent pas pour « même
 * site » : une page servie par un autre programme local (http://127.0.0.1:8162)
 * envoyait un formulaire à /api/me/clear-history, le cookie partait avec, et
 * tout l'historique de lecture était effacé. Rejoué.
 *
 * Volontairement plus strict qu'`origineAdmiseEnLocal` : la boucle locale à
 * N'IMPORTE QUEL port n'est pas une garantie ici. Sont admis : la même origine
 * que le serveur, la webview et l'application mobile, les origines déclarées.
 * Sans en-tête Origin (client natif, outil), seul un corps JSON passe : un
 * formulaire HTML ne peut pas en envoyer d'un autre site.
 */
function ecritureDeLApplication(req) {
    const origine = req.headers && req.headers.origin;
    if (!origine) return /application\/json/i.test((req.headers && req.headers['content-type']) || '');
    try { if (new URL(origine).host === String(req.headers.host || '').toLowerCase()) return true; } catch (e) { return false; }
    const declarees = (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    return ORIGINES_WEBVIEW.has(origine) || ORIGINES_MOBILE.has(origine) || declarees.includes(origine);
}

/**
 * Protection CSRF de TOUTE l'API, posée juste après la lecture des cookies.
 * `authRequired` fait déjà ce contrôle ; mais une route ajoutée demain qui
 * lirait le cookie sans passer par lui en serait privée. Ne concerne que les
 * écritures qui portent le cookie de session et pas d'en-tête Authorization
 * (une autre page ne peut pas poser cet en-tête sans l'accord du CORS).
 */
function protectionCsrf(req, res, next) {
    const lecture = /^(GET|HEAD|OPTIONS)$/.test(req.method || 'GET');
    const parCookie = !!(req.cookies && (req.cookies.inko_token || req.cookies.token));
    const bearer = String(req.headers.authorization || '').startsWith('Bearer ');
    req.csrfVerifie = lecture || !parCookie || bearer || ecritureDeLApplication(req);
    if (req.csrfVerifie) return next();
    res.status(403).json({ error: 'Requête refusée : elle ne vient pas de l’application.', code: 'ORIGINE_REFUSEE' });
}

// Anti brute-force sur l'authentification (login/register/reset).
// Plus strict par défaut (audit S3) ; ajustable via AUTH_RATE_MAX.
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: parseInt(process.env.AUTH_RATE_MAX || '12', 10),   // 12 tentatives / 15 min / IP
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,            // ne compte que les échecs (login raté)
    message: { error: 'Trop de tentatives. Réessaie dans quelques minutes.' },
});

// Une application qui lit (liseuse, Mihon) demande vingt couvertures d'un coup,
// en abandonne la moitié et tombe sur des 404 : `authLimiter`, qui compte tout
// ce qui n'a pas réussi, la bloquait un quart d'heure. Seul un jeton refusé
// (401) compte ici, une fois la réponse partie. Une demande SANS identifiants
// n'essaie rien : beaucoup d'applications commencent par là.
const refus = new BoundedCache({ max: 5000, ttl: 15 * 60 * 1000 });
function refusLimiter(req, res, next) {
    const ip = String(req.ip || ''), cle = ip.includes(':') && !ip.includes('.') ? ip.split(':').slice(0, 4).join(':') : ip;
    if ((refus.get(cle) || 0) >= parseInt(process.env.AUTH_RATE_MAX || '12', 10)) return res.status(429).set('Retry-After', '900').json({ error: 'Trop de tentatives. Réessaie dans quelques minutes.' });
    res.on('finish', () => { if (res.statusCode === 401 && req.headers.authorization) refus.set(cle, (refus.get(cle) || 0) + 1); });
    next();
}

// La connexion automatique du mode local n'a aucun secret à deviner : elle
// n'existe que depuis cet ordinateur (`auth.localOnly`). Chaque page l'appelle,
// et une page quittée avant la réponse n'envoie jamais de « succès » : avec
// `authLimiter`, elle comptait comme un échec. Douze pages feuilletées vite,
// et l'application se croyait déconnectée pendant un quart d'heure. Il reste un
// plafond contre une boucle folle, qui se vide à la minute.
const authLocaleLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Trop de connexions à la suite. Réessaie dans une minute.' },
});

// Anti-spam sur les écritures publiques (commentaires).
const writeLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 20,                                 // 20 écritures / min / IP
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Trop de requêtes. Ralentis un peu.' },
});

// ── BUG-13 : le limiteur ne doit pas brider l'app elle-même ──
// Relevé pendant l'audit : `429` sur 12 pages sur 20 en navigation NORMALE —
// un lien cliqué, un bouton « Actualiser ». Ce n'était donc pas un pic
// accidentel dû aux sondes, c'était le chemin ordinaire.
//
// Ces limiteurs protègent un vrai risque : une instance exposée sur Internet
// devient un amplificateur de déni de service PAR RICOCHET vers les sites
// scrapés. Mais ce risque suppose un client DISTANT. Les requêtes de la boucle
// locale, elles, viennent de l'application installée sur la machine — le seul
// « abus » possible y est une boucle du logiciel, pas une attaque.
//
// On ne SUPPRIME donc pas le plafond en local : on le relève. Un plafond
// supprimé laisserait une boucle folle marteler un site tiers sans rien pour
// l'arrêter ; un plafond dix fois plus haut ne gêne aucune navigation humaine
// et coupe quand même l'emballement.
//
// Même raisonnement que SEC-01 (`middleware/auth.js`), et même définition de
// « local » : les DEUX adresses doivent l'être, sinon `X-Forwarded-For`
// suffirait à s'octroyer le plafond haut.
const { estLocale } = require('../lib/reseau');
const FACTEUR_LOCAL = parseInt(process.env.LOCAL_RATE_FACTOR || '10', 10);

// Rend un `max` qui s'adapte à l'appelant. `express-rate-limit` accepte une
// fonction : elle est évaluée à chaque requête, donc le facteur suit l'origine.
function plafond(base) {
    return (req) => (estLocale(req) ? base * FACTEUR_LOCAL : base);
}

// Audit S14 : /api/search-all et /api/img n'avaient aucun rate-limit —
// surface d'abus (déni de service par ricochet vers les sites scrapés,
// vol de bande passante via le proxy d'images). Fenêtres larges pour ne
// pas gêner l'usage normal (une page catalogue charge ~24 couvertures).
const searchLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: plafond(parseInt(process.env.SEARCH_RATE_MAX || '30', 10)),   // 30/min à distance, 300 en local
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Trop de recherches. Patiente quelques secondes.' },
});
const imgLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: plafond(parseInt(process.env.IMG_RATE_MAX || '300', 10)),     // 300/min à distance, 3000 en local
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Trop de requêtes images.' },
});

// Audit SEC-10 : /search-all et /img étaient limités, mais PAS les 18 autres
// routes de relais (mangas/search, popular, latest, tags, :id, chapters, pages,
// text, artwork, anilist/similar + leurs équivalents scopés /sources/:id/...).
// Chacune déclenche pourtant un appel sortant vers un site tiers : sur une
// instance exposée, c'était un amplificateur de déni de service PAR RICOCHET
// vers les sites scrapés — exactement le risque que searchLimiter couvrait
// déjà pour la recherche multi-sources. Fenêtre large : une page catalogue
// légitime enchaîne facilement 30 appels.
const relayLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: plafond(parseInt(process.env.RELAY_RATE_MAX || '180', 10)),   // 180/min à distance, 1800 en local
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Trop de requêtes vers les sources. Patiente quelques secondes.' },
});

// SEC-06 : 56 routes d'écriture n'avaient aucun plafond propre (300 DELETE
// acceptés en 0,7 s). Un plafond PAR COMPTE sur toutes les écritures de
// /me/* : la clé est le jeton de session (empreinte), pas l'adresse — en
// local, tout le monde est 127.0.0.1. Sans jeton, l'adresse. L'import, qui
// écrit beaucoup d'un coup mais en UNE requête, n'est pas gêné ; les routes
// sensibles gardent leur limiteur strict en plus.
const crypto = require('crypto');
const { ipKeyGenerator } = require('express-rate-limit');
const compteLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: plafond(parseInt(process.env.ACCOUNT_WRITE_RATE_MAX || '300', 10)),   // 300/min à distance (un statut en lot = une requête par série), 3000 en local
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS',
    keyGenerator: (req) => {
        const h = req.headers.authorization;
        const jeton = req.cookies?.inko_token || req.cookies?.token || (h && h.startsWith('Bearer ') ? h.slice(7) : null);
        return jeton ? 'compte:' + crypto.createHash('sha256').update(jeton).digest('hex').slice(0, 32) : ipKeyGenerator(req.ip || '');
    },
    message: { error: 'Trop de modifications d’affilée. Patiente une minute.', code: 'ECRITURES_EN_RAFALE' },
});

// SEC-07 : les réponses du compte (bibliothèque, export, sessions…) ne
// portaient aucun Cache-Control : un proxy ou un poste partagé pouvait les
// garder. Rien de ce qui est propre à un compte n'est mis en cache.
function sansCache(req, res, next) {
    res.set('Cache-Control', 'no-store');
    next();
}

// Plafond GLOBAL de l'API, posé avant toutes les routes (alertes CodeQL
// « Missing rate limiting » : ~200 routes authentifiées, base de données ou
// disque, n'avaient aucun plafond propre). Ce n'est pas un plafond métier :
// les limiteurs ci-dessus restent plus stricts là où il le faut. Celui-ci ne
// sert qu'à couper une boucle folle ou un client qui martèle l'API. Il est
// large à dessein : un lecteur qui charge 300 planches par minute passe déjà
// par `imgLimiter`, et reste sous ce plafond-ci.
const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: plafond(parseInt(process.env.API_RATE_MAX || '1200', 10)),   // 1200/min à distance, 12000 en local
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Trop de requêtes. Patiente quelques secondes.' },
});

module.exports = { securityHeaders, corsOptions, origineAdmiseEnLocal, ecritureDeLApplication, protectionCsrf, apiLimiter, authLimiter, refusLimiter, authLocaleLimiter, writeLimiter, searchLimiter, imgLimiter, relayLimiter, compteLimiter, sansCache, plafond };
