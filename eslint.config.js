// eslint.config.js — Lint du frontend vanilla (audit B-3, durci audit QUAL-04)
// Objectif d'origine : empêcher que de nouveaux catch muets réapparaissent
// (no-empty avec allowEmptyCatch:false attrape les `catch (e) {}`).
//
// Audit QUAL-04 : `no-undef` et `no-unused-vars` étaient désactivés — « trop de
// faux positifs sur le style IIFE/globals ». C'était vrai tant qu'aucune globale
// n'était déclarée, mais c'est précisément `no-undef` qui attrape la faute de
// frappe sur `MH`/`API` — l'erreur la plus fréquente dans ce style. Le code en
// portait d'ailleurs la trace : `reads7` au lieu de `reads7ev` (profil.js),
// ReferenceError avalée par un catch silencieux, panneau « Top séries » qui ne
// s'affichait jamais. Un `no-undef` actif l'aurait signalée à l'écriture.
//
// On déclare donc explicitement les globales du projet et on réactive la règle.
'use strict';

// Globales navigateur réellement utilisées. Liste explicite plutôt qu'un
// préréglage : elle documente ce sur quoi le front s'appuie.
const browser = {
    window: 'readonly', document: 'readonly', navigator: 'readonly', location: 'readonly',
    localStorage: 'readonly', sessionStorage: 'readonly', console: 'readonly',
    fetch: 'readonly', Request: 'readonly', Response: 'readonly', Headers: 'readonly',
    EventSource: 'readonly',   // flux SSE de la telecommande (P3.1)
    // Verification d'empreinte des extensions embarquees : le telephone
    // controle le SHA-256 avant d'executer, comme le fait le hub (audit S-2).
    TextEncoder: 'readonly', TextDecoder: 'readonly', crypto: 'readonly',
    DOMParser: 'readonly', XMLSerializer: 'readonly', indexedDB: 'readonly',
    URL: 'readonly', URLSearchParams: 'readonly', Blob: 'readonly', File: 'readonly',
    FileReader: 'readonly', FormData: 'readonly', AbortController: 'readonly',
    setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
    requestAnimationFrame: 'readonly', cancelAnimationFrame: 'readonly',
    IntersectionObserver: 'readonly', MutationObserver: 'readonly', ResizeObserver: 'readonly',
    CustomEvent: 'readonly', Event: 'readonly', KeyboardEvent: 'readonly', MouseEvent: 'readonly',
    Image: 'readonly', Audio: 'readonly', DOMParser: 'readonly', NodeFilter: 'readonly',
    Node: 'readonly', Element: 'readonly', HTMLElement: 'readonly',
    getComputedStyle: 'readonly', matchMedia: 'readonly', alert: 'readonly',
    confirm: 'readonly', prompt: 'readonly', caches: 'readonly', performance: 'readonly',
    speechSynthesis: 'readonly', SpeechSynthesisUtterance: 'readonly',
    history: 'readonly', screen: 'readonly', atob: 'readonly', btoa: 'readonly',
    structuredClone: 'readonly', queueMicrotask: 'readonly', Notification: 'readonly',
    getSelection: 'readonly', scrollTo: 'readonly', open: 'readonly',
    XMLHttpRequest: 'readonly', indexedDB: 'readonly', IDBKeyRange: 'readonly',
};

// Globales posées par l'app elle-même, dans l'ordre de chargement des <script>.
const inko = {
    MH: 'writable',        // global.js (fusionné par i18n.js)
    API: 'writable',       // api.js
    Storage: 'writable',   // storage.js
    UserData: 'writable',  // userdata.js
    Theme: 'writable',     // theme.js
    Downloads: 'writable', // downloads.js
    InkoTour: 'writable',  // onboarding.js
    AniList: 'writable',   // anilist.js
    CSS: 'readonly',       // CSS.escape()
    // Bibliothèques vendorisées, chargées par <script> sur certaines pages
    THREE: 'readonly',
    JSZip: 'readonly', pdfjsLib: 'readonly', YT: 'readonly',
};

// SEC-11 : règle maison — un innerHTML nourri d'une interpolation non
// échappée. En avertissement : le cliquet de test/unit/sec11-cliquet.test.js
// empêche leur nombre de remonter, et chaque passage à MH.html le fait baisser.
const inkoRegles = { rules: {
    'innerhtml-echappe': require('./scripts/qualite/regles-eslint/innerhtml-echappe'),
    'sql-parametre': require('./scripts/qualite/regles-eslint/sql-parametre'),
} };

module.exports = [
    {
        files: ['web/assets/js/**/*.js'],
        plugins: { inko: inkoRegles },
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: { ...browser, ...inko },
        },
        rules: {
            // Garde-fou d'origine : plus jamais de catch muet.
            'no-empty': ['error', { allowEmptyCatch: false }],

            // Audit QUAL-04 : réactivé maintenant que les globales sont déclarées.
            'no-undef': 'error',

            // Les variables inutilisées sont signalées, mais pas les arguments :
            // le style du projet garde souvent `(e)` dans un catch ou un
            // paramètre de callback pour la lisibilité de la signature.
            'no-unused-vars': ['warn', {
                args: 'none',
                caughtErrors: 'none',
                varsIgnorePattern: '^_',
            }],

            // Pièges classiques, sans bruit
            'no-dupe-keys': 'error',
            'no-dupe-else-if': 'error',
            'no-duplicate-case': 'error',
            'no-unreachable': 'error',
            'no-self-assign': 'error',
            'no-constant-condition': ['error', { checkLoops: false }],
            'valid-typeof': 'error',
            'no-fallthrough': 'error',

            'inko/innerhtml-echappe': 'warn',
        },
    },
    {
        // Le service worker a ses propres globales (ni window ni document).
        files: ['web/service-worker.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                self: 'readonly', caches: 'readonly', fetch: 'readonly', clients: 'readonly',
                Response: 'readonly', Request: 'readonly', URL: 'readonly', console: 'readonly',
                setTimeout: 'readonly',
            },
        },
        rules: {
            'no-empty': ['error', { allowEmptyCatch: false }],
            'no-undef': 'error',
        },
    },
    {
        // CI-06 : les ≈ 10 000 lignes du serveur, les scripts de CI et les
        // extensions n'étaient jamais lintés. On commence en AVERTISSEMENTS
        // (`npm run lint:serveur`, non bloquant), pour mesurer avant de durcir
        // répertoire par répertoire — comme le front l'a été (QUAL-04).
        files: ['server/**/*.js', 'scripts/**/*.js', 'extensions-community/**/*.js'],
        ignores: ['server/node_modules/**', 'server/extensions/*/**'],
        languageOptions: {
            ecmaVersion: 2023,
            sourceType: 'commonjs',
            globals: {
                require: 'readonly', module: 'writable', exports: 'writable', process: 'readonly',
                __dirname: 'readonly', __filename: 'readonly', Buffer: 'readonly', console: 'readonly',
                setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
                setImmediate: 'readonly', clearImmediate: 'readonly', URL: 'readonly', URLSearchParams: 'readonly',
                fetch: 'readonly', AbortController: 'readonly', AbortSignal: 'readonly', TextEncoder: 'readonly',
                TextDecoder: 'readonly', structuredClone: 'readonly', queueMicrotask: 'readonly',
                performance: 'readonly', Headers: 'readonly', Response: 'readonly', Request: 'readonly',
                FormData: 'readonly', Blob: 'readonly', crypto: 'readonly', globalThis: 'readonly',
                // Code évalué dans une page par les sondes (Playwright) et les tests.
                window: 'readonly', document: 'readonly', navigator: 'readonly', location: 'readonly',
                localStorage: 'readonly', getComputedStyle: 'readonly', innerWidth: 'readonly', innerHeight: 'readonly',
            },
        },
        rules: {
            'no-empty': ['warn', { allowEmptyCatch: true }],
            'no-undef': 'warn',
            'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
            'no-dupe-keys': 'warn',
            'no-unreachable': 'warn',
            'no-self-assign': 'warn',
            'valid-typeof': 'warn',
            'no-fallthrough': 'warn',
        },
    },
    {
        // ING-01 : une valeur dans le texte d'une requête SQL arrête la CI. Le
        // serveur seulement : les tests et les scripts visent des bases jetables.
        files: ['server/**/*.js'],
        ignores: ['server/node_modules/**', 'server/extensions/*/**', 'server/test/**'],
        plugins: { inko: inkoRegles },
        rules: { 'inko/sql-parametre': 'error' },
    },
    {
        // Petit paquet local, au format des modules qu'il complète.
        files: ['server/compat/**/*.js'],
        languageOptions: { sourceType: 'module' },
    },
    {
        // Les sondes et la capture du README passent des fonctions à
        // `page.evaluate` : ce code s'exécute DANS la page. Globales du
        // navigateur et de l'app, pour ces fichiers seulement — le serveur ne
        // doit pas pouvoir écrire `document` sans avertissement.
        files: ['scripts/**/*.js'],
        languageOptions: {
            globals: {
                ...browser, ...inko, scrollY: 'readonly', DOMException: 'readonly',
                PerformanceObserver: 'readonly', OffscreenCanvas: 'readonly',
            },
        },
    },
];
