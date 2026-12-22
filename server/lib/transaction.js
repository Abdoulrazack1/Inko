// lib/transaction.js — plusieurs écritures, ou aucune (audit DAT-09)
'use strict';
const { pool } = require('../config/db');

/** Exécute `f(connexion)` dans une transaction ; tout ou rien. */
async function enTransaction(f) {
    const cx = await pool.getConnection();
    try {
        await cx.beginTransaction();
        const r = await f(cx);
        await cx.commit();
        return r;
    } catch (e) {
        try { await cx.rollback(); } catch (x) { /* connexion déjà perdue */ }
        throw e;
    } finally { cx.release(); }
}

module.exports = { enTransaction };
