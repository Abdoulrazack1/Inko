// lib/transaction.js — plusieurs écritures, ou aucune (audit DAT-09)
'use strict';
const { pool } = require('../config/db');

// La base a annulé TOUTE la transaction, pas seulement la requête : ligne
// changée entre-temps (1020), interblocage (1213), verrou attendu trop
// longtemps (1205). Continuer écrirait la fin sans le début.
const PERDUE = new Set([1020, 1205, 1213]);
const transactionPerdue = (e) => !!e && (PERDUE.has(e.errno) || e.fatal === true);

const ESSAIS = 5;

/**
 * Exécute `f(connexion)` dans une transaction ; tout ou rien. Quelqu'un d'autre
 * écrivait en même temps : on recommence depuis le début, donc `f` doit
 * pouvoir être rejouée (ne rien accumuler hors d'elle).
 */
async function enTransaction(f) {
    for (let essai = 1; ; essai++) {
        const cx = await pool.getConnection();
        try {
            await cx.beginTransaction();
            const r = await f(cx);
            await cx.commit();
            return r;
        } catch (e) {
            try { await cx.rollback(); } catch (x) { /* connexion déjà perdue */ }
            if (essai >= ESSAIS || !PERDUE.has(e?.errno)) throw e;
        } finally { cx.release(); }
        await new Promise((ok) => { setTimeout(ok, 40 * essai + Math.random() * 60); });
    }
}

module.exports = { enTransaction, transactionPerdue };
