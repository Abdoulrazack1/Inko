#!/usr/bin/env node
// ============================================================
// gen-openapi.js — Documentation d'API générée depuis le routeur (audit AMEL-119)
// ------------------------------------------------------------
// 96 routes, aucune référence : le README en décrivait une poignée. Une
// documentation écrite à la main diverge du code au premier ajout de route —
// c'est déjà ce qui était arrivé ici. Elle est donc DÉRIVÉE de
// `server/routes/index.js`, et la CI échoue si le fichier publié est périmé
// (même mécanique que gen-precache et gen-ext-hashes).
//
// On ne charge pas Express pour introspecter la pile : le routeur exige une
// base de données au require. On lit le SOURCE, qui est la seule chose dont on
// ait besoin — la liste des routes, leur méthode et leur middleware d'auth.
//
// Usage :
//   node scripts/build/gen-openapi.js            # écrit server/openapi.json
//   node scripts/build/gen-openapi.js --check    # échoue si le fichier a dérivé
// ============================================================
'use strict';

const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const SOURCE = path.join(RACINE, 'server', 'routes', 'index.js');
const SORTIE = path.join(RACINE, 'server', 'openapi.json');
const CHECK = process.argv.includes('--check');

const RESUMES = path.join(__dirname, 'openapi-resumes.txt');
const { T } = require(path.join(RACINE, 'server', 'lib', 'schema.js'));

const pkg = JSON.parse(fs.readFileSync(path.join(RACINE, 'package.json'), 'utf8'));

// `router.get   ('/chemin', middleware..., Controleur.methode);`
// `reste` court jusqu'à la fin de la ligne : un schéma (ING-06) contient des parenthèses.
const RE_ROUTE = /router\.(get|post|put|delete|patch)\s*\(\s*'([^']+)'\s*,?\s*([^\n]*)\)/g;

// Commentaires de bloc qui precedent une route : ils portent le POURQUOI, qui
// est justement ce qu'une reference d'API ne sait jamais dire.
function commentaireAvant(src, index) {
    const avant = src.slice(0, index);
    const lignes = avant.split('\n');
    const bloc = [];
    for (let i = lignes.length - 2; i >= 0; i--) {
        const l = lignes[i].trim();
        if (l.startsWith('//')) bloc.unshift(l.replace(/^\/\/\s?/, ''));
        else break;
    }
    // Les separateurs decoratifs (── ══) ne documentent rien, et un titre de
    // section (`── Auth ────`) nomme un GROUPE de routes, pas celle-ci : il
    // se retrouvait en tête du résumé de la première route du groupe (DOC-09).
    return bloc.filter(l => !/^[─═\-= ]*$/.test(l) && !/^[─═]{2,}.*[─═]{2,}$/.test(l)).join(' ').trim() || null;
}

// Une phrase par route, rangée par sujet : openapi-resumes.txt. Les
// commentaires du routeur disent POURQUOI une route est écrite ainsi ; à qui
// lit la référence, il faut d'abord dire ce qu'elle fait.
function lireResumes() {
    const sujets = [], phrases = new Map();
    for (const l of fs.readFileSync(RESUMES, 'utf8').split(/\r?\n/)) {
        const sujet = /^== (.+?) : (.+?) {2}\| (.+?) : (.+)$/.exec(l);
        if (sujet) { sujets.push({ name: sujet[1], description: sujet[2], 'x-en': { name: sujet[3], description: sujet[4] } }); continue; }
        const route = /^(GET|POST|PUT|PATCH|DELETE) (\/\S*) {2}(.+?) {2}\| (.+)$/.exec(l);
        if (route) phrases.set(`${route[1]} ${route[2]}`, { sujet: sujets[sujets.length - 1].name, phrase: route[3], anglais: route[4], rang: phrases.size });
        else if (l && !l.startsWith('#')) throw new Error(`openapi-resumes.txt : ligne illisible « ${l} »`);
    }
    return { sujets, phrases };
}

/** Le texte entre une parenthèse ouvrante et la sienne. */
function entreParentheses(s, debut) {
    let n = 0;
    for (let i = debut; i < s.length; i++) {
        if (s[i] === '(') n++;
        else if (s[i] === ')' && !--n) return s.slice(debut + 1, i);
    }
    return '';
}

// La forme du corps est déjà déclarée à côté de chaque route d'écriture
// (`schema({ title: T.texte(2000) })`, ING-06) : la référence la reprend.
// Lue dans le source entier : certaines tiennent sur plusieurs lignes, ou
// reprennent une forme nommée (`{ ...NOTE, page: T.entier() }`).
function forme(texte, src) {
    const noms = [...new Set([...texte.matchAll(/(?:^|\.\.\.)\s*([A-Za-z_]\w*)/g)].map((x) => x[1]))];
    const valeurs = noms.map((nom) => {
        const def = new RegExp(`\\nconst ${nom}\\s*=\\s*(\\{[\\s\\S]*?\\n?\\});`).exec(src);
        if (!def) throw new Error(`la forme ${nom} est introuvable`);
        return forme(def[1], src);
    });
    // eslint-disable-next-line no-new-func -- notre propre routeur, lu par notre propre générateur
    return new Function('T', ...noms, `return (${texte});`)(T, ...valeurs);
}
function corpsDe(route, src) {
    const fin = src.indexOf('\nrouter.', route.index + 1);
    const texte = src.slice(route.index, fin < 0 ? undefined : fin);
    const i = texte.search(/\bschema\(/);
    if (i < 0) return null;
    try {
        const def = forme(entreParentheses(texte, i + 6).trim(), src);
        return Object.keys(def).length ? def : null;
    } catch (e) { throw new Error(`gen-openapi : forme illisible pour ${route[1].toUpperCase()} ${route[2]} (${e.message})`); }
}

/** Un type d'ING-06, dans le vocabulaire d'OpenAPI. */
function versJson(t) {
    const nom = t.nom;
    if (t.types) return { oneOf: t.types.map(versJson) };
    if (t.element) return { type: 'array', maxItems: t.max, items: versJson(t.element) };
    if (t.valeurs) return { enum: t.valeurs };
    if (nom === 'booléen') return { type: 'boolean' };
    if (nom === 'objet') return { type: 'object' };
    if (nom.startsWith('entier')) return { type: 'integer', minimum: t.min, ...(t.max < Number.MAX_SAFE_INTEGER ? { maximum: t.max } : {}) };
    if (nom === 'nombre') return { type: 'number' };
    if (nom === 'numéro') return { oneOf: [{ type: 'number' }, { type: 'string', maxLength: 32 }] };
    return { type: 'string', maxLength: t.max };
}
function requestBody(def) {
    const requis = Object.keys(def).filter((c) => def[c].estRequis);
    return {
        required: requis.length > 0,
        content: { 'application/json': { schema: {
            type: 'object',
            properties: Object.fromEntries(Object.entries(def).map(([c, t]) => [c, versJson(t)])),
            ...(requis.length ? { required: requis } : {}),
        } } },
    };
}

function analyser() {
    const src = fs.readFileSync(SOURCE, 'utf8');
    const routes = [];
    let m;
    while ((m = RE_ROUTE.exec(src))) {
        const [, methode, chemin, ligne] = m;
        const reste = ligne.replace(/\)\s*;?\s*(\/\/.*)?$/, '');   // sans la parenthèse finale ni le commentaire de fin de ligne
        const auth = /adminRequired/.test(reste) ? 'admin'
            : /authRequired/.test(reste) ? 'session'
                : /authOptional/.test(reste) ? 'optionnelle' : 'aucune';
        const limite = (reste.match(/(\w*Limiter)/) || [])[1] || null;
        // SEC-01 : `localOnly` restreint la route a la boucle locale. Sans
        // cette marque, la reference decrit `/auth/local` comme ouverte a
        // tous (`security: []`) — ce qui etait vrai, et ne l'est plus.
        const localeSeule = /localOnly/.test(reste);
        // Le contrôleur est le DERNIER `Module.methode` de la ligne : un schéma
        // (`schema({ id: T.id() })`, ING-06) en contient d'autres avant lui.
        const handler = ([...reste.matchAll(/([A-Z]\w*)\.(\w+)/g)].pop() || []).slice(1).join('.') || null;
        routes.push({ methode, chemin, auth, limite, localeSeule, handler, pourquoi: commentaireAvant(src, m.index), corps: corpsDe(m, src) });
    }
    return routes;
}

// Les segments `:param` deviennent des parametres de chemin OpenAPI.
function parametres(chemin) {
    return (chemin.match(/:(\w+)/g) || []).map(p => ({
        name: p.slice(1), in: 'path', required: true, schema: { type: 'string' },
    }));
}
const versOpenApiPath = (c) => c.replace(/:(\w+)/g, '{$1}');

// Collections qui acceptent limit/offset (audit AMEL-121). Liste explicite
// plutot que devinee : marquer une route comme paginable alors qu'elle ne
// l'est pas ferait mentir la reference, ce qui est pire que de l'omettre.
const PAGINABLES = new Set(['/me/favorites', '/me/library', '/me/notifications', '/comments/:mangaId',
    '/me/progress', '/me/read-chapters', '/me/events']);   // ING-07
// /me/events : `limit` seul garde le tableau (API-14) ; seul `offset` donne la tranche.
const PAR_OFFSET = new Set(['/me/events']);
const paginables = (r) => r.methode === 'get' && PAGINABLES.has(r.chemin);

function construire() {
    const { sujets, phrases } = lireResumes();
    const cle = (r) => `${r.methode.toUpperCase()} ${r.chemin}`;
    const routes = analyser();
    const muettes = routes.filter((r) => !phrases.has(cle(r))).map(cle);
    const connues = new Set(routes.map(cle));
    const perdues = [...phrases.keys()].filter((k) => !connues.has(k));
    if (muettes.length || perdues.length) {
        throw new Error('scripts/build/openapi-resumes.txt ne suit plus le routeur.'
            + (muettes.length ? `\n  Sans phrase : ${muettes.join(', ')}` : '')
            + (perdues.length ? `\n  Sans route : ${perdues.join(', ')}` : ''));
    }
    routes.sort((a, b) => phrases.get(cle(a)).rang - phrases.get(cle(b)).rang);
    const paths = {};
    for (const r of routes) {
        const { sujet, phrase, anglais } = phrases.get(cle(r));
        const p = versOpenApiPath(r.chemin);
        paths[p] = paths[p] || {};
        paths[p][r.methode] = {
            summary: phrase,
            'x-summary-en': anglais,
            description: r.pourquoi || undefined,
            operationId: r.handler ? r.handler.replace('.', '_') : undefined,
            tags: [sujet],
            security: r.auth === 'aucune' ? [] : [{ cookieAuth: [] }, { bearerAuth: [] }],
            // Ces deux-la ne sont pas dans le vocabulaire OpenAPI : ce sont des
            // faits du code qu'un client a besoin de connaitre, et les inventer
            // en description les rendrait illisibles a la machine.
            'x-auth': r.auth,
            'x-rate-limit': r.limite || undefined,
            // Joignable uniquement depuis la machine qui heberge le serveur.
            // Un client distant recoit 403 (code `LOCAL_ONLY`).
            'x-local-only': r.localeSeule || undefined,
            parameters: parametres(r.chemin).concat(paginables(r) ? [
                { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 500 },
                    description: PAR_OFFSET.has(r.chemin)
                        ? 'Taille de page (200 par défaut). Seul offset fait passer la réponse de tableau brut à { items, total, limit, offset } (ING-07).'
                        : 'Taille de page. Fournir limit ou offset fait passer la reponse de tableau brut a { items, total, limit, offset } (audit AMEL-121).' },
                { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0 } },
            ] : []),
            requestBody: r.corps ? requestBody(r.corps) : undefined,
            responses: {
                200: { description: 'Succès' },
                ...(r.corps ? { 400: { description: 'Un champ n’a pas la forme attendue : la réponse le nomme' } } : {}),
                ...(r.auth !== 'aucune' ? { 401: { description: 'Non authentifié' } } : {}),
                ...(r.auth === 'admin' ? { 403: { description: 'Réservé à l’administrateur' } } : {}),
                ...(r.limite ? { 429: { description: 'Trop de demandes : réessaie dans une minute' } } : {}),
            },
        };
    }
    return {
        openapi: '3.0.3',
        info: {
            title: 'API Inko',
            version: pkg.version || '0.0.0',
            description: 'Référence générée depuis server/routes/index.js. '
                + 'Ne pas éditer à la main : régénérer avec `npm run gen-openapi`.',
        },
        servers: [
            { url: '/api/v1', description: 'Version figée — à utiliser depuis un client tiers' },
            { url: '/api', description: 'Alias non versionné — suit toujours la dernière version' },
        ],
        components: {
            securitySchemes: {
                cookieAuth: { type: 'apiKey', in: 'cookie', name: 'inko_token' },
                bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
            },
        },
        tags: sujets,
        paths,
    };
}

let spec;
try { spec = construire(); }
catch (e) { console.error('::error::' + e.message); process.exit(1); }
const json = JSON.stringify(spec, null, 2) + '\n';
const nb = Object.values(spec.paths).reduce((n, o) => n + Object.keys(o).length, 0);

if (CHECK) {
    // Comparaison a fins de ligne NORMALISEES. Git convertit en CRLF a la
    // sortie sur Windows : compare octet a octet, ce controle echouait dans
    // tout clone Windows alors que le contenu etait identique — un controle
    // qui echoue sans raison est un controle qu'on desactive.
    const nl = (v) => String(v).split(String.fromCharCode(13) + String.fromCharCode(10)).join(String.fromCharCode(10));
    const actuel = fs.existsSync(SORTIE) ? fs.readFileSync(SORTIE, 'utf8') : '';
    if (nl(actuel) !== nl(json)) {
        console.error('::error::server/openapi.json a dérivé du routeur.');
        console.error("Lance 'npm run gen-openapi' et committe le résultat.");
        process.exit(1);
    }
    console.log(`Référence d'API à jour — ${nb} opération(s).`);
} else {
    fs.writeFileSync(SORTIE, json, 'utf8');
    console.log(`✔ server/openapi.json : ${nb} opération(s) sur ${Object.keys(spec.paths).length} chemin(s)`);
}
