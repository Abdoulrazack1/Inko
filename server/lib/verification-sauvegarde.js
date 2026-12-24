// ============================================================
// lib/verification-sauvegarde.js — chaque sauvegarde relue et restaurée à blanc (SAU-11)
// ------------------------------------------------------------
// Une sauvegarde non relue n'en est pas une. Un fichier peut être écrit
// sans erreur et pourtant ne rien rendre : phrase de chiffrement perdue,
// JSON tronqué par un disque plein, colonne renommée depuis, ligne que la
// base refuse. On ne l'apprend qu'au jour où l'on en a besoin.
//
// Après chaque sauvegarde de la nuit, le hub :
//   1. RELIT le fichier depuis le disque (et le déchiffre, s'il l'est) ;
//   2. RESTAURE chaque compte dans une transaction, sous un compte
//      temporaire créé pour l'occasion, avec le code même de la restauration ;
//   3. COMPARE, table par table, ce qui est entré à ce que le fichier contient ;
//   4. ANNULE tout (ROLLBACK). Rien n'est écrit dans la base.
//
// Le résultat est gardé à côté des sauvegardes (`verifications.json`),
// affiché dans Paramètres › Sauvegardes, et un échec prévient les
// administrateurs dans leurs notifications.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const GARDER = 60;

/** Les tables d'un compte, telles que l'export les a photographiées. */
function attendu(compte) {
    const out = {};
    for (const [t, l] of Object.entries(compte?.tables || {})) if (Array.isArray(l)) out[t] = l.length;
    return out;
}

/**
 * Compare ce que le fichier contient à ce que la restauration a fait entrer.
 * `rendu` est la réponse de compte-donnees.importer ; `autorisees` les tables
 * que la base actuelle connaît (une table disparue depuis n'est pas un écart).
 */
function ecarts(compte, rendu, autorisees) {
    const out = [];
    for (const [t, n] of Object.entries(attendu(compte))) {
        if (!autorisees.has(t) && t !== 'list_items') continue;
        const relu = Number(rendu[t] || 0);
        if (relu !== n) out.push({ table: t, attendu: n, relu, refusees: Number(rendu[t + '_ignorees'] || 0) });
    }
    return out;
}

/** Restaure chaque compte à blanc, puis annule. Ne lève pas : rend un bilan. */
async function restaurerABlanc(data, { pool }) {
    const CD = require('./compte-donnees');
    const bilan = { ok: true, comptes: 0, lignes: 0, problemes: [] };
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const autorisees = new Set(CD.tablesDuCompte(await CD.schema()));
        for (const compte of data.accounts || []) {
            const qui = String(compte?.user?.username || compte?.user?.id || '?').slice(0, 60);
            if (compte.error) { bilan.problemes.push({ compte: qui, erreur: 'compte absent du fichier : ' + String(compte.error).slice(0, 200) }); continue; }
            if (!compte.tables) { bilan.problemes.push({ compte: qui, erreur: 'format ancien, sans photographie complète' }); continue; }
            const jeton = crypto.randomBytes(8).toString('hex');
            const [r] = await conn.query(
                'INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)',
                [`verif-${jeton}`, `verif-${jeton}@verification.invalid`, '!']);
            const rendu = await CD.importer(r.insertId, compte, conn);
            const e = ecarts(compte, rendu, autorisees);
            bilan.comptes++;
            bilan.lignes += Object.values(attendu(compte)).reduce((a, b) => a + b, 0);
            if (e.length) bilan.problemes.push({ compte: qui, ecarts: e.slice(0, 20) });
        }
    } catch (e) {
        bilan.problemes.push({ erreur: 'restauration impossible : ' + String(e.message || e).slice(0, 300) });
    } finally {
        try { await conn.rollback(); } catch (e) { /* connexion déjà perdue : rien n'a été validé */ }
        conn.release();
    }
    bilan.ok = !bilan.problemes.length;
    return bilan;
}

/** Relit le fichier (déchiffrement compris), puis le restaure à blanc. */
async function verifier(nom, /** @type {any} */ { pool, sauvegardes = require('./backup') } = {}) {
    const debut = Date.now();
    let data;
    try { data = sauvegardes.lireSauvegarde(nom); }
    catch (e) { return { fichier: nom, le: new Date().toISOString(), ok: false, comptes: 0, lignes: 0, problemes: [{ erreur: 'relecture impossible : ' + e.message }] }; }
    const b = await restaurerABlanc(data, { pool });
    return { fichier: nom, le: new Date().toISOString(), duree: Date.now() - debut, ...b };
}

// ── Le registre des vérifications, à côté des sauvegardes ──
function fichierRegistre(dossier) { return path.join(dossier, 'verifications.json'); }
function lireRegistre(dossier) {
    try { const l = JSON.parse(fs.readFileSync(fichierRegistre(dossier), 'utf8')); return Array.isArray(l) ? l : []; }
    catch (e) { return []; }
}
function noter(dossier, resultat) {
    const l = lireRegistre(dossier).filter((x) => x.fichier !== resultat.fichier);
    l.unshift(resultat);
    try {
        fs.writeFileSync(fichierRegistre(dossier), JSON.stringify(l.slice(0, GARDER)));
        try { fs.chmodSync(fichierRegistre(dossier), 0o600); } catch (e) { /* système sans permissions */ }
    } catch (e) { /* dossier en lecture seule : le résultat reste dans le journal */ }
}
/** Le dernier résultat pour chaque fichier, en résumé (pour la liste). */
function resumes(dossier) {
    const m = new Map();
    for (const r of lireRegistre(dossier)) if (!m.has(r.fichier)) m.set(r.fichier, { ok: r.ok, le: r.le, comptes: r.comptes, problemes: (r.problemes || []).length });
    return m;
}

/** Prévient les administrateurs d'un échec. */
async function prevenir(resultat, /** @type {any} */ { pool, notifier = require('./notify').createNotification } = {}) {
    if (resultat.ok) return 0;
    const [admins] = await pool.query("SELECT id FROM users WHERE role = 'admin' AND COALESCE(banned, 0) = 0");
    for (const a of admins) {
        await notifier(a.id, {
            type: 'sauvegarde',
            title: 'Une sauvegarde ne se restaure pas entièrement',
            body: `La vérification de ${resultat.fichier} a trouvé ${resultat.problemes.length} problème(s). Ouvre Paramètres › Sauvegardes pour le détail.`,
            link: '/parametres.html#backupCard',
        }).catch(() => {});
    }
    return admins.length;
}

module.exports = { attendu, ecarts, restaurerABlanc, verifier, lireRegistre, noter, resumes, prevenir, GARDER };
