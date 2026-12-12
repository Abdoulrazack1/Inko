// ============================================================
// lib/metriques.js — ce que fait le hub, en chiffres (OPS-04 / API-09)
// ------------------------------------------------------------
// Rien ne disait combien de temps prennent les routes, ni quelle part des
// appels aux sources échoue — sauf à lire le journal ligne à ligne. Ce module
// compte, sans dépendance, et expose au format texte de Prometheus :
//
//   inko_http_requetes_total{methode,route,statut}   par MOTIF de route
//     (`/me/favorites/:mangaId`, jamais l'adresse réelle : le nombre de
//     séries reste borné et aucun identifiant n'y apparaît) ;
//   inko_http_duree_secondes (histogramme)            par motif ;
//   inko_source_appels_total{source,resultat}          depuis source-health ;
//   inko_source_latence_ms{source}, inko_source_en_pause{source} ;
//   inko_memoire_octets, inko_depuis_secondes.
//
// GET /api/instance/metrics : administrateur, ou `Authorization: Bearer
// <METRICS_TOKEN>` pour un collecteur qui ne peut pas ouvrir de session.
// ============================================================
'use strict';
const crypto = require('crypto');

const PALIERS = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const requetes = new Map();   // "methode|route|statut" -> n
const durees = new Map();     // route -> { paliers: [], somme, n }
const DEBUT = Date.now();

function noter(methode, route, statut, secondes) {
    const cle = `${methode}|${route}|${statut}`;
    requetes.set(cle, (requetes.get(cle) || 0) + 1);
    let d = durees.get(route);
    if (!d) { d = { paliers: PALIERS.map(() => 0), somme: 0, n: 0 }; durees.set(route, d); }
    PALIERS.forEach((p, i) => { if (secondes <= p) d.paliers[i]++; });
    d.somme += secondes; d.n++;
}

/** Middleware : à monter EN TÊTE du routeur /api. */
function mesurer(req, res, next) {
    const t0 = process.hrtime.bigint();
    res.on('finish', () => {
        const route = req.route && req.route.path ? String(req.route.path) : 'hors_route';
        const statut = `${Math.floor(res.statusCode / 100)}xx`;
        noter(req.method, route, statut, Number(process.hrtime.bigint() - t0) / 1e9);
    });
    next();
}

const echapper = (v) => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
const etiquettes = (o) => '{' + Object.entries(o).map(([k, v]) => `${k}="${echapper(v)}"`).join(',') + '}';

function exposition() {
    const l = [];
    l.push('# HELP inko_http_requetes_total Requêtes servies, par motif de route.', '# TYPE inko_http_requetes_total counter');
    for (const [cle, n] of [...requetes].sort()) {
        const [methode, route, statut] = cle.split('|');
        l.push(`inko_http_requetes_total${etiquettes({ methode, route, statut })} ${n}`);
    }
    l.push('# HELP inko_http_duree_secondes Durée des requêtes, par motif de route.', '# TYPE inko_http_duree_secondes histogram');
    for (const [route, d] of [...durees].sort()) {
        PALIERS.forEach((p, i) => l.push(`inko_http_duree_secondes_bucket${etiquettes({ route, le: p })} ${d.paliers[i]}`));
        l.push(`inko_http_duree_secondes_bucket${etiquettes({ route, le: '+Inf' })} ${d.n}`);
        l.push(`inko_http_duree_secondes_sum${etiquettes({ route })} ${d.somme.toFixed(6)}`);
        l.push(`inko_http_duree_secondes_count${etiquettes({ route })} ${d.n}`);
    }
    const sante = require('./source-health').snapshot();
    l.push('# HELP inko_source_appels_total Appels aux sources depuis le démarrage.', '# TYPE inko_source_appels_total counter');
    for (const s of sante) {
        l.push(`inko_source_appels_total${etiquettes({ source: s.id, resultat: 'ok' })} ${s.oks || 0}`);
        l.push(`inko_source_appels_total${etiquettes({ source: s.id, resultat: 'echec' })} ${s.fails || 0}`);
    }
    l.push('# HELP inko_source_latence_ms Latence médiane des derniers appels.', '# TYPE inko_source_latence_ms gauge');
    for (const s of sante) if (s.latenceMs != null) l.push(`inko_source_latence_ms${etiquettes({ source: s.id })} ${s.latenceMs}`);
    l.push('# HELP inko_source_en_pause 1 si la source est mise de côté après des échecs répétés.', '# TYPE inko_source_en_pause gauge');
    for (const s of sante) l.push(`inko_source_en_pause${etiquettes({ source: s.id })} ${s.pauseMs > 0 ? 1 : 0}`);
    l.push('# TYPE inko_memoire_octets gauge', `inko_memoire_octets ${process.memoryUsage().rss}`);
    l.push('# TYPE inko_depuis_secondes gauge', `inko_depuis_secondes ${Math.round((Date.now() - DEBUT) / 1000)}`);
    return l.join('\n') + '\n';
}

function memeSecret(a, b) {
    const A = Buffer.from(String(a)), B = Buffer.from(String(b));
    return A.length === B.length && crypto.timingSafeEqual(A, B);
}

/** Jeton de collecteur : vrai si METRICS_TOKEN est posé et présenté tel quel. */
function jetonCollecteur(req) {
    const attendu = process.env.METRICS_TOKEN;
    if (!attendu || attendu.length < 16) return false;
    const brut = String(req.get('authorization') || '');
    return brut.startsWith('Bearer ') && memeSecret(brut.slice(7).trim(), attendu);
}

/** GET /api/instance/metrics */
function servir(req, res) {
    res.set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.set('Cache-Control', 'no-store');
    res.send(exposition());
}

module.exports = { mesurer, exposition, servir, jetonCollecteur, _vider: () => { requetes.clear(); durees.clear(); } };
