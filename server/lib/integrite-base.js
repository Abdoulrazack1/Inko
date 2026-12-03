// ============================================================
// lib/integrite-base.js — la base embarquée est-elle saine ? (DSK-06)
// ------------------------------------------------------------
// Sur l'application de bureau, la base vit sur le disque de l'utilisateur :
// un arrêt brutal (coupure, mise à jour interrompue) peut abîmer une table
// sans que rien ne le dise avant la première lecture ratée. Au démarrage,
// et seulement dans l'app installée, on vérifie les tables qui portent les
// données de lecture. Différé et non bloquant : l'app s'ouvre d'abord.
//
// Une table signalée est écrite dans le journal et exposée par
// `dernierEtat()` (lue par l'état de l'instance), avec la marche à suivre :
// restaurer une sauvegarde depuis Paramètres › Données.
// ============================================================
'use strict';
const { pool } = require('../config/db');

const TABLES = ['users', 'favorites', 'progress', 'read_chapters', 'reading_notes', 'bookmarks', 'lists', 'list_items'];
let etat = { verifieLe: null, abimees: [] };

async function verifier() {
    const abimees = [];
    for (const t of TABLES) {
        try {
            // QUICK : ne parcourt pas chaque ligne — quelques millisecondes
            // par table, ce qui convient à un démarrage.
            const [rows] = await pool.query(`CHECK TABLE \`${t}\` QUICK`);
            // Une table absente répond par une LIGNE « doesn't exist », pas par
            // une exception : ce n'est pas une corruption.
            if (rows.some(r => /doesn't exist/i.test(r.Msg_text || ''))) continue;
            const type = (r) => String(r.Msg_type || '').toLowerCase();
            const mauvais = rows.filter(r => type(r) === 'error' || (type(r) === 'status' && !/^OK$|up to date/i.test(r.Msg_text)));
            if (mauvais.length) abimees.push({ table: t, message: mauvais.map(r => r.Msg_text).join(' · ') });
        } catch (e) {
            if (e.code === 'ER_NO_SUCH_TABLE') continue;     // table d'une version future/passée : pas une corruption
            abimees.push({ table: t, message: e.code || e.message });
        }
    }
    etat = { verifieLe: new Date().toISOString(), abimees };
    if (abimees.length) {
        console.error('════════════════════════════════════════════════════');
        console.error('[base] ✖ tables abîmées :', abimees.map(a => `${a.table} (${a.message})`).join(', '));
        console.error('       Restaure une sauvegarde depuis Paramètres › Données.');
        console.error('════════════════════════════════════════════════════');
    }
    return etat;
}

/** Lance la vérification après le démarrage, dans l'application installée seulement. */
function planifier(delaiMs = 20000) {
    if (!process.env.APP_VERSION) return;
    const t = setTimeout(() => { verifier().catch(e => console.warn('[base] vérification impossible :', e.message)); }, delaiMs);
    if (t.unref) t.unref();
}

module.exports = { verifier, planifier, dernierEtat: () => etat, TABLES };
