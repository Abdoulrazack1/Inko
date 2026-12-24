// ============================================================
// lib/journal-connexions.js — journal des connexions d'un compte (CPT-16)
// ------------------------------------------------------------
// « Sessions actives » montre ce qui est ouvert maintenant ; une session
// fermée, ou un mot de passe essayé sans succès, n'y laissait aucune trace.
// Le journal garde les 100 dernières tentatives de chaque compte : quand, par
// quel moyen, depuis quel appareil et quelle adresse, réussie ou non.
// Rien n'en sort du hub : ni l'export du compte, ni la sauvegarde.
// ============================================================
'use strict';
const { pool } = require('../config/db');

const GARDEES = 100;
const METHODES = ['mot-de-passe', 'inscription', 'google', 'appairage', 'local', 'cle-acces', 'oidc', 'code-2fa'];   // code-2fa : CPT-12, un code de double authentification refusé

/** Note une tentative. Ne lève jamais : un journal ne doit pas empêcher d'entrer. */
async function noter(userId, req, /** @type {any} */ { methode, reussie = true } = {}) {
    if (!userId || !METHODES.includes(methode)) return;
    try {
        await pool.query(
            'INSERT INTO connexions_journal (user_id, methode, reussie, user_agent, ip) VALUES (?, ?, ?, ?, ?)',
            [userId, methode, reussie ? 1 : 0,
                String(req?.headers?.['user-agent'] || '').slice(0, 255) || null,
                String(req?.ip || req?.socket?.remoteAddress || '').slice(0, 45) || null]);
        // Borner : au-delà des 100 dernières, les plus anciennes partent.
        await pool.query(
            `DELETE FROM connexions_journal WHERE user_id = ? AND id < (
                SELECT m FROM (SELECT id AS m FROM connexions_journal WHERE user_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?) AS seuil)`,
            [userId, userId, GARDEES - 1]);
    } catch (e) { /* table absente (migration pas encore passée) : rien */ }
}

async function lister(userId, limite = GARDEES) {
    const [rows] = await pool.query(
        'SELECT methode, reussie, user_agent, ip, created_at FROM connexions_journal WHERE user_id = ? ORDER BY id DESC LIMIT ?',
        [userId, Math.min(Math.max(1, limite | 0), GARDEES)]);
    return rows;
}

module.exports = { noter, lister, GARDEES, METHODES };
