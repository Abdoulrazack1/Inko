// ============================================================
// lib/recherches-relances.js — les recherches enregistrées, relancées par le hub (DEC-08)
// ------------------------------------------------------------
// « Préviens-moi quand il y a du nouveau » ne marchait qu'en ouvrant Inko :
// le navigateur faisait la relance. Le hub, lui, est allumé. Il passe toutes
// les heures, relance ce qui n'a pas été vérifié depuis un jour, et envoie
// la même notification (cloche, téléphone, autres canaux, heures calmes).
//
// Les critères viennent du même fichier que la page Recherche
// (web/assets/js/recherches-criteres.js) : le hub et l'écran ne peuvent pas
// répondre différemment.
//
// Ce que le hub a déjà vu vit dans sa table, pas dans les réglages : une page
// ouverte ailleurs renvoie toute sa copie des réglages à chaque changement,
// et effacerait ce qu'il vient de noter.
// ============================================================
'use strict';

const duSite = require('./du-site');
const C = duSite('assets/js/recherches-criteres.js');
const F = duSite('assets/js/recherche-filtres.js');
const A = duSite('assets/js/noms-auteurs.js');

const UNE_HEURE = 60 * 60 * 1000;
const PAR_RECHERCHE = 36;     // œuvres par source, comme la page Recherche
const VUS_MAX = 3000;         // œuvres retenues par recherche

function lire(v, defaut) {
    try { return (typeof v === 'string' ? JSON.parse(v) : v) || defaut; } catch (e) { return defaut; }
}
const listeDe = (reglages) => {
    const l = reglages && reglages.userdata && reglages.userdata.recherches;
    return Array.isArray(l) ? l.filter((r) => r && typeof r === 'object' && r.id && r.q) : [];
};
const union = (a, b) => [...new Set([...(a || []), ...(b || [])])];

/** La recherche, avec ce que le hub en sait déjà. */
function fusionner(r, etat) {
    if (!etat) return r;
    const f = {
        ...r,
        vus: union(etat.vus, r.vus).slice(0, VUS_MAX),
        verifie: Math.max(Number(r.verifie) || 0, etat.verifie || 0),
    };
    if (etat.sources || r.sources) f.sources = union(etat.sources, r.sources);
    return f;
}

async function etats(pool, userId) {
    const [rows] = await pool.query('SELECT recherche_id, vus, sources, verifie_ms FROM recherches_relances WHERE user_id = ?', [userId]);
    return new Map(rows.map((x) => [x.recherche_id, { vus: lire(x.vus, []), sources: lire(x.sources, null), verifie: Number(x.verifie_ms) || 0 }]));
}

/** Ce que ce compte a le droit de voir (profils enfants, CPT-11). */
function permis(groupes, c, sourceDe) {
    if (!c) return groupes;
    const controle = require('./controle-parental');
    return groupes.filter((g) => controle.sourcePermise(c, sourceDe(g.source)))
        .map((g) => ({ ...g, items: (g.items || []).filter((m) => controle.oeuvrePermise(c, m)) }));
}

/** Relance ce qui doit l'être, pour tous les comptes ou pour un seul (`userId`). */
async function passer({
    userId = null,
    pool = require('../config/db').pool,
    chercher = (q) => require('../controllers/manga.controller').chercherPartout({ q, limit: PAR_RECHERCHE, prio: 'basse' }),
    notifier = require('./notify').createNotification,
    controleDe = require('./controle-parental').de,
    sourceDe = (id) => require('../extensions/loader').get(id),
    maintenant = Date.now(),
} = {}) {
    // Le tri se fait en base : la plupart des comptes n'ont pas de recherche enregistrée.
    const [rows] = await pool.query(
        `SELECT s.user_id, s.data FROM user_settings s JOIN users u ON u.id = s.user_id
         WHERE COALESCE(u.banned, 0) = 0 AND COALESCE(JSON_LENGTH(s.data, '$.userdata.recherches'), 0) > 0
         ${userId ? 'AND s.user_id = ?' : ''}`, userId ? [userId] : []);
    const { alerteRecherche } = require('./recommandations');
    const estRoman = (id) => { const s = sourceDe(id); return !!s && (s.type === 'novel' || s.type === 'book'); };
    let relancees = 0, envoyees = 0;
    for (const row of rows) {
        const liste = listeDe(lire(row.data, {}));
        const parId = await etats(pool, row.user_id);
        // Une recherche retirée par le lecteur n'a plus rien à retenir.
        const parties = [...parId.keys()].filter((id) => !liste.some((r) => String(r.id) === id));
        if (parties.length) await pool.query('DELETE FROM recherches_relances WHERE user_id = ? AND recherche_id IN (?)', [row.user_id, parties]);
        const dues = liste.map((r) => fusionner(r, parId.get(String(r.id)))).filter((r) => C.due(r, maintenant));
        if (!dues.length) continue;
        const c = await controleDe(row.user_id);
        for (const r of dues) {
            const groupes = permis(await chercher(r.q), c, sourceDe);
            // Aucune source n'a répondu : le hub est sans réseau. On réessaie dans une heure.
            if (!C.repondantes(groupes).length) continue;
            const { nouvelles, vus, sources } = C.comparer(r, C.filtrer(C.aplatir(groupes, estRoman), r, { F, A }), groupes, VUS_MAX);
            // Noté AVANT d'envoyer : une panne après coup coûte une alerte, pas une alerte par heure.
            await pool.query(
                `INSERT INTO recherches_relances (user_id, recherche_id, vus, sources, verifie_ms) VALUES (?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE vus = VALUES(vus), sources = VALUES(sources), verifie_ms = VALUES(verifie_ms)`,
                [row.user_id, String(r.id).slice(0, 40), JSON.stringify(vus), JSON.stringify(sources), maintenant]);
            relancees++;
            const message = nouvelles.length ? alerteRecherche(C.alerte(r, nouvelles)) : null;
            if (message) { await notifier(row.user_id, message); envoyees++; }
        }
    }
    return { relancees, envoyees };
}

// Un passage à la fois : deux qui se croisent annonceraient deux fois.
let file = Promise.resolve();
function lancer(options) {
    file = file.then(() => passer(options)).catch((e) => console.warn('[recherches] relance impossible :', e.message));
    return file;
}

/**
 * Un passage deux minutes après le démarrage (l'application de bureau ne vit
 * souvent que le temps d'une lecture), puis toutes les heures.
 */
function demarrer() {
    setTimeout(lancer, 2 * 60 * 1000).unref();
    setInterval(lancer, UNE_HEURE).unref();
}

module.exports = { fusionner, passer, lancer, demarrer };
