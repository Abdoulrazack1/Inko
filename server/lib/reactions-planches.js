// ============================================================
// lib/reactions-planches.js — réagir à une planche ou à un chapitre (SOC-07)
// ------------------------------------------------------------
// Un mot est de trop pour dire « j'ai ri là ». Une réaction se pose sur une
// planche, ou sur le chapitre entier (page 0), et le foyer la voit.
//
// Jamais avant d'avoir lu : une réaction « larmes » page 14 raconte déjà la
// page 14. On ne rend que celles des planches déjà passées, et celles du
// chapitre entier une fois qu'il est lu.
//
// Le partage suit les règles de l'activité du foyer (SOC-06) : qui a dit non
// ne montre rien et ne voit rien ; une série d'une catégorie cachée ou
// archivée ne se montre pas ; un compte sous contrôle parental ne voit que
// les siennes.
//
// Seul sur le hub, il n'y a personne à qui le dire : `foyer` est faux et le
// lecteur ne propose rien.
// ============================================================
'use strict';

const { partage } = require('./activite-foyer');

const REACTIONS = ['rire', 'surprise', 'larmes', 'coeur', 'frisson', 'feu'];
const CHAPITRE = 0;   // la « page » d'une réaction sur le chapitre entier

const reglages = (data) => { try { return (typeof data === 'string' ? JSON.parse(data) : data) || {}; } catch (e) { return {}; } };

/** Pose, change ou retire (`reaction` vide) la réaction de `moi`. */
async function poser(pool, moi, { mangaId, source, chapitre, numero, page, reaction }) {
    const cle = [moi, source || '', chapitre, page || CHAPITRE];
    if (!reaction) {
        await pool.query('DELETE FROM reactions_planches WHERE user_id = ? AND source = ? AND chapter_id = ? AND page = ?', cle);
        return { ok: true };
    }
    if (!REACTIONS.includes(reaction)) return { ok: false, erreur: 'Réaction inconnue.' };
    await pool.query(
        `INSERT INTO reactions_planches (user_id, source, chapter_id, page, manga_id, chapter_number, reaction) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE reaction = VALUES(reaction), cree_le = CURRENT_TIMESTAMP`,
        [...cle, mangaId, Number.isFinite(numero) ? numero : null, reaction]);
    return { ok: true };
}

/** Une ligne par planche et par réaction, membres réunis, dans l'ordre des planches. */
function regrouper(lignes) {
    const par = new Map();
    for (const l of lignes) {
        const k = l.page + ':' + l.reaction;
        if (!par.has(k)) par.set(k, { page: l.page, reaction: l.reaction, membres: [] });
        par.get(k).membres.push(l.username);
    }
    return [...par.values()].sort((a, b) => a.page - b.page || b.membres.length - a.membres.length);
}

/**
 * Les réactions d'un chapitre : les miennes, et celles du foyer sur ce que
 * j'ai déjà lu. `vue` est la planche où en est le lecteur, que la progression
 * enregistrée ne connaît pas encore ; `fini` dit qu'il est au bout.
 * `visibles` : le foyer voit-il les miennes ?
 */
async function lire(pool, moi, { mangaId, source, chapitre, vue = 0, fini = false }) {
    const [miennesL] = await pool.query('SELECT page, reaction FROM reactions_planches WHERE user_id = ? AND source = ? AND chapter_id = ?', [moi, source || '', chapitre]);
    const miennes = Object.fromEntries(miennesL.map((l) => [l.page, l.reaction]));
    const [[compte]] = await pool.query(
        `SELECT s.data, EXISTS(SELECT 1 FROM controle_parental c WHERE c.user_id = u.id) AS enfant,
                EXISTS(SELECT 1 FROM users a WHERE a.id <> u.id AND COALESCE(a.banned, 0) = 0) AS foyer,
                EXISTS(SELECT 1 FROM read_chapters r WHERE r.user_id = u.id AND r.chapter_id = ?) AS lu,
                (SELECT p.page FROM progress p WHERE p.user_id = u.id AND p.manga_id = ? AND p.chapter_id = ?) AS page
           FROM users u LEFT JOIN user_settings s ON s.user_id = u.id WHERE u.id = ?`, [chapitre, mangaId, chapitre, moi]);
    const reponse = { foyer: !!compte?.foyer, visibles: !!compte && partage(reglages(compte.data)), miennes, autres: [] };
    if (!reponse.foyer || !reponse.visibles || compte.enfant) return reponse;

    const lu = !!compte.lu || fini;
    const jusque = lu ? Infinity : Math.max(vue, compte.page || 0);
    const [lignes] = await pool.query(
        `SELECT r.page, r.reaction, u.username, s.data, f.category, f.archived_at
           FROM reactions_planches r
           JOIN users u ON u.id = r.user_id
           LEFT JOIN user_settings s ON s.user_id = u.id
           LEFT JOIN favorites f ON f.user_id = r.user_id AND f.manga_id = r.manga_id
          WHERE r.source = ? AND r.chapter_id = ? AND r.user_id <> ? AND COALESCE(u.banned, 0) = 0
          ORDER BY r.cree_le LIMIT 500`, [source || '', chapitre, moi]);
    const montrees = lignes.filter((l) => {
        if (l.page === CHAPITRE ? !lu : l.page > jusque) return false;
        const g = reglages(l.data);
        return partage(g) && !l.archived_at && !(l.category && Array.isArray(g.libCatMasquees) && g.libCatMasquees.includes(l.category));
    });
    return { ...reponse, autres: regrouper(montrees) };
}

module.exports = { poser, lire, regrouper, REACTIONS, CHAPITRE };
