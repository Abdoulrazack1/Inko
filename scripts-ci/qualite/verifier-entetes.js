#!/usr/bin/env node
// ============================================================
// scripts-ci/qualite/verifier-entetes.js — les en-têtes de sécurité d'une instance
// DÉPLOYÉE (OPS-05)
// ------------------------------------------------------------
// L'application ne pose sa CSP qu'en production (NODE_ENV=production) ou
// dans l'app de bureau, et Caddy ajoute HSTS et compagnie. Les tests le
// vérifient sur le code ; rien ne vérifiait ce qu'émet RÉELLEMENT une
// instance une fois derrière son relais — un `NODE_ENV` oublié dans le
// .env, un proxy qui retire un en-tête, et la page partait sans CSP.
//
//   node scripts-ci/qualite/verifier-entetes.js https://inko.exemple.fr
//
// Lit la page d'accueil et /api/health, sans compte et sans rien écrire.
// Sort en code 1 si un en-tête attendu manque.
// ============================================================
'use strict';

/** Ce qu'une instance publique doit émettre, et pourquoi. */
const ATTENDUS = [
    { nom: 'content-security-policy', pourquoi: 'CSP — posée par l’app en production (NODE_ENV=production)',
        valide: (v) => /default-src 'self'/.test(v) && /object-src 'none'/.test(v) },
    { nom: 'strict-transport-security', pourquoi: 'HSTS — posé par Caddy (ou par l’app en production)', https: true,
        valide: (v) => /max-age=\d{6,}/.test(v) },
    { nom: 'x-content-type-options', pourquoi: 'nosniff', valide: (v) => /nosniff/i.test(v) },
    { nom: 'referrer-policy', pourquoi: 'aucune adresse de page envoyée aux sites tiers', valide: (v) => /no-referrer|same-origin|strict-origin/.test(v) },
];
const INTERDITS = [
    { nom: 'x-powered-by', pourquoi: 'révèle Express' },
    { nom: 'server', pourquoi: 'révèle le serveur et sa version', tolere: (v) => !/\d/.test(v) },
];

/**
 * Juge un jeu d'en-têtes (noms en minuscules). Rend la liste des problèmes,
 * vide si tout va bien.
 */
function juger(entetes, { https = true } = {}) {
    const problemes = [];
    for (const a of ATTENDUS) {
        if (a.https && !https) continue;
        const v = entetes[a.nom];
        if (!v) problemes.push(`${a.nom} absent — ${a.pourquoi}`);
        else if (a.valide && !a.valide(v)) problemes.push(`${a.nom} présent mais insuffisant : « ${String(v).slice(0, 120)} »`);
    }
    // Anti-clickjacking : X-Frame-Options, ou frame-ancestors dans la CSP.
    if (!entetes['x-frame-options'] && !/frame-ancestors/.test(entetes['content-security-policy'] || '')) {
        problemes.push('ni x-frame-options ni frame-ancestors — la page peut être encadrée par un autre site');
    }
    for (const i of INTERDITS) {
        const v = entetes[i.nom];
        if (v && !(i.tolere && i.tolere(v))) problemes.push(`${i.nom} présent (« ${v} ») — ${i.pourquoi}`);
    }
    return problemes;
}

async function entetesDe(url) {
    const r = await fetch(url, { redirect: 'manual', headers: { 'user-agent': 'Inko-verifier-entetes' } });
    const h = {};
    r.headers.forEach((v, k) => { h[k.toLowerCase()] = v; });
    return { statut: r.status, entetes: h };
}

async function principal(base) {
    if (!base) {
        console.error('Usage : node scripts-ci/qualite/verifier-entetes.js https://ton-instance');
        process.exit(2);
    }
    const racine = base.replace(/\/+$/, '');
    const https = racine.startsWith('https://');
    let echec = false;
    for (const chemin of ['/', '/api/health']) {
        let rep;
        try { rep = await entetesDe(racine + chemin); }
        catch (e) { console.error(`✖ ${chemin} : injoignable (${e.cause?.code || e.message})`); echec = true; continue; }
        // L'API répond en JSON : la CSP d'une page ne la concerne pas, mais
        // les autres en-têtes, si.
        const problemes = juger(rep.entetes, { https }).filter(p => chemin === '/' || !p.startsWith('content-security-policy'));
        if (problemes.length) { echec = true; console.log(`✖ ${chemin} (${rep.statut})\n  · ${problemes.join('\n  · ')}`); }
        else console.log(`✔ ${chemin} (${rep.statut}) : en-têtes de sécurité en place`);
    }
    if (!https) console.log('ℹ adresse en http : HSTS non vérifié (il n’a de sens qu’en https).');
    process.exit(echec ? 1 : 0);
}

if (require.main === module) principal(process.argv[2]);
module.exports = { juger, ATTENDUS };
