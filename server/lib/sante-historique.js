// ============================================================
// lib/sante-historique.js — L'historique de santé des sources (SRC-06)
// ------------------------------------------------------------
// `source-health.js` dit l'état de MAINTENANT, en mémoire, remis à zéro au
// redémarrage. Il ne répond pas à « cette source tombe-t-elle souvent ? »,
// ni à « quand a-t-elle lâché la dernière fois, et pourquoi ? ».
//
// On compte donc, par source et par heure, les appels réussis, échoués et
// vides, avec le dernier message d'erreur de l'heure. Les compteurs
// s'accumulent en mémoire et partent en base toutes les cinq minutes (une
// écriture par source active, pas une par appel). Trente jours gardés.
//
// L'heure est un entier : `floor(ms / 3 600 000)`. Pas de DATETIME, donc pas
// de fuseau entre Node et la base pour décaler une panne d'une heure.
// ============================================================
'use strict';

const HEURE = 3600000;
const JOUR = 24 * HEURE;
const RETENTION_JOURS = 30;
const FLUSH_MS = 5 * 60 * 1000;

const enAttente = new Map();   // `${id}|${heure}` → { id, heure, oks, fails, vides, erreur }

const heureDe = (ms) => Math.floor(ms / HEURE);

function noter(id, type, erreur, maintenant = Date.now()) {
    if (!id) return;
    const heure = heureDe(maintenant);
    const k = `${id}|${heure}`;
    const b = enAttente.get(k) || { id, heure, oks: 0, fails: 0, vides: 0, erreur: null };
    if (type === 'ok') b.oks++;
    else if (type === 'vide') b.vides++;
    else { b.fails++; b.erreur = String(erreur || 'erreur inconnue').slice(0, 200); }
    enAttente.set(k, b);
}

/**
 * La cause d'une panne, en français, à partir du message de l'erreur.
 * Pure, testée. Rend une phrase courte, sans jargon.
 */
function cause(message, { vide = false } = {}) {
    const m = String(message || '').toLowerCase();
    if (vide && !m) return 'Le site répond, mais sans résultat : sa structure a sans doute changé.';
    if (/cloudflare|challenge|captcha|just a moment|attention required/.test(m)) return 'Le site demande une vérification (protection anti-robots).';
    if (/\b403\b|forbidden|interdit/.test(m)) return 'Le site refuse l’accès (403).';
    if (/\b429\b|trop de requ|rate.?limit|too many/.test(m)) return 'Le site limite le nombre de requêtes.';
    if (/cert|ssl|tls|self.signed|unable to verify/.test(m)) return 'Le certificat du site n’est plus valide.';
    if (/enotfound|getaddrinfo|eai_again|dns/.test(m)) return 'Le nom de domaine ne répond plus : le site a peut-être déménagé.';
    if (/timeout|timed out|délai|delai|etimedout|esockettimedout/.test(m)) return 'Le site ne répond pas à temps.';
    if (/econnrefused|econnreset|socket hang up|network|réseau/.test(m)) return 'La connexion au site a été coupée.';
    if (/\b5\d\d\b|indisponible|unavailable|bad gateway/.test(m)) return 'Le site est en panne de son côté.';
    if (/\b404\b|not found|introuvable/.test(m)) return 'La page demandée n’existe plus sur le site.';
    if (/pars|unexpected token|cannot read prop|undefined|selector/.test(m)) return 'Le site a changé : l’extension ne le lit plus.';
    return 'Erreur de la source : ' + String(message || 'inconnue').slice(0, 120);
}

async function vider() {
    if (!enAttente.size) return 0;
    const lots = [...enAttente.values()];
    enAttente.clear();
    const { pool } = require('../config/db');
    let n = 0;
    for (const b of lots) {
        try {
            await pool.query(
                `INSERT INTO source_sante_heures (source, heure, oks, fails, vides, erreur) VALUES (?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE oks = oks + VALUES(oks), fails = fails + VALUES(fails), vides = vides + VALUES(vides),
                                         erreur = COALESCE(VALUES(erreur), erreur)`,
                [b.id.slice(0, 64), b.heure, b.oks, b.fails, b.vides, b.erreur]);
            n++;
        } catch (e) {
            // Base indisponible : on remet le lot, il repartira au prochain tour.
            const k = `${b.id}|${b.heure}`;
            const d = enAttente.get(k);
            if (d) { d.oks += b.oks; d.fails += b.fails; d.vides += b.vides; d.erreur = d.erreur || b.erreur; }
            else enAttente.set(k, b);
        }
    }
    try { await pool.query('DELETE FROM source_sante_heures WHERE heure < ?', [heureDe(Date.now()) - RETENTION_JOURS * 24]); } catch (e) { /* réessaiera */ }
    return n;
}

/**
 * Résume des heures en sept jours glissants (le plus ancien d'abord), une
 * disponibilité, et la dernière panne. Pure, testée.
 * Une heure « en panne » : au moins un échec, et aucun succès.
 */
function resumer(heures, maintenant = Date.now(), nJours = 7) {
    const fin = heureDe(maintenant) + 1;
    const jours = Array.from({ length: nJours }, () => ({ oks: 0, fails: 0, vides: 0 }));
    let derniere = null;
    for (const h of heures) {
        const age = fin - 1 - h.heure;               // 0 = l'heure en cours
        const i = nJours - 1 - Math.floor(age / 24);
        if (i < 0 || i >= nJours) continue;
        jours[i].oks += h.oks; jours[i].fails += h.fails; jours[i].vides += h.vides;
        if ((h.fails > 0 || (h.vides > 0 && !h.oks)) && (!derniere || h.heure > derniere.heure)) derniere = h;
    }
    const total = jours.reduce((s, j) => s + j.oks + j.fails, 0);
    const oks = jours.reduce((s, j) => s + j.oks, 0);
    return {
        jours: jours.map((j) => ({ ...j, dispo: j.oks + j.fails ? Math.round((j.oks / (j.oks + j.fails)) * 100) : null })),
        dispo: total ? Math.round((oks / total) * 1000) / 10 : null,
        dernierePanne: derniere ? {
            at: derniere.heure * HEURE,
            cause: cause(derniere.erreur, { vide: !derniere.fails }),
        } : null,
    };
}

/** Les sept derniers jours de chaque source : base + ce qui n'est pas encore parti. */
async function lire(nJours = 7, maintenant = Date.now()) {
    const depuis = heureDe(maintenant) - nJours * 24;
    const parSource = new Map();
    const ajouter = (r) => {
        const l = parSource.get(r.source || r.id) || [];
        l.push({ heure: Number(r.heure), oks: Number(r.oks), fails: Number(r.fails), vides: Number(r.vides), erreur: r.erreur || null });
        parSource.set(r.source || r.id, l);
    };
    try {
        const { pool } = require('../config/db');
        const [rows] = await pool.query(
            'SELECT source, heure, oks, fails, vides, erreur FROM source_sante_heures WHERE heure >= ?', [depuis]);
        rows.forEach(ajouter);
    } catch (e) { /* sans base : la mémoire seule */ }
    for (const b of enAttente.values()) if (b.heure >= depuis) ajouter(b);
    const out = {};
    for (const [id, heures] of parSource) out[id] = resumer(heures, maintenant, nJours);
    return out;
}

let minuteur = null;
function demarrer() {
    if (minuteur) return;
    minuteur = setInterval(() => { vider().catch(() => {}); }, FLUSH_MS);
    minuteur.unref?.();
}

module.exports = { noter, vider, lire, resumer, cause, demarrer, heureDe, _enAttente: enAttente, JOUR };
