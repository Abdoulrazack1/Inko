// lib/notif-horaires.js — MAJ-02, MAJ-03 : quand une notification a le droit d'arriver
// ------------------------------------------------------------
// On diffère l'ARRIVÉE, pas seulement le son. L'application Windows et le
// téléphone découvrent les nouveautés en lisant la cloche : y poser une ligne à
// trois heures du matin, c'est les faire sonner à trois heures du matin. Une
// notification différée (`differee_au`) reste donc hors de la cloche jusqu'à
// son heure, puis y entre comme si elle venait d'arriver.
'use strict';
const { pool } = require('../config/db');

const HEURE_GROUPEE = 19;   // série « groupée » d'un compte sans résumé quotidien
const PAS = 15 * 60000;     // certains fuseaux sont décalés d'un quart d'heure

const plageValide = (p) => (/^([01]?\d|2[0-3])-([01]?\d|2[0-3])$/.test(p || '') ? p : null);
function fuseauValide(f) {
    try { new Intl.DateTimeFormat('fr', { timeZone: f }); return typeof f === 'string' && f.length <= 64 ? f : null; } catch (e) { return null; }
}
function heureLocale(date, fuseau) {
    return Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', ...(fuseauValide(fuseau) ? { timeZone: fuseau } : {}) }).format(date));
}
function calme(plage, heure) {
    if (!plageValide(plage)) return false;
    const [d, f] = plage.split('-').map(Number);
    return d === f ? false : (d < f ? heure >= d && heure < f : heure >= d || heure < f);
}

/**
 * L'heure d'arrivée, ou null pour « tout de suite ».
 * @param {{ notif_calme?: string, notif_resume?: number, notif_fuseau?: string }} r
 * @param {any} maintenant
 * @param {{ groupable?: boolean, groupee?: boolean }} [choix] `groupable` : vrai pour un nouveau chapitre, lui seul attend le résumé
 */
function arrivee(r, maintenant, { groupable = false, groupee = false } = {}) {
    const resume = groupable ? (r.notif_resume ?? (groupee ? HEURE_GROUPEE : null)) : null;
    const libre = (t) => {
        const h = heureLocale(t, r.notif_fuseau);
        return resume != null ? h === resume : !calme(r.notif_calme, h);
    };
    // L'heure du résumé est choisie : elle l'emporte sur les heures calmes.
    if (libre(maintenant)) return null;
    let t = Math.ceil((maintenant.getTime() + 1) / PAS) * PAS;
    for (let i = 0; i < 100; i++, t += PAS) if (libre(new Date(t))) return new Date(t);
    return null;
}

async function reglages(userId) {
    try {
        const [[u]] = await pool.query('SELECT notif_calme, notif_resume, notif_fuseau FROM users WHERE id = ?', [userId]);
        return u || {};
    } catch (e) { return {}; }   // migration 33 pas encore passée
}

/** Fait entrer dans la cloche ce dont l'heure est venue, avec UNE annonce par compte. */
async function livrer(maintenant = new Date(), envoyer = require('./push').sendPush) {
    let lignes;
    try { [lignes] = await pool.query('SELECT * FROM notifications WHERE differee_au <= ? ORDER BY id', [maintenant]); }
    catch (e) { return 0; }
    const comptes = new Map();
    for (const l of lignes) comptes.set(l.user_id, [...(comptes.get(l.user_id) || []), l]);
    let livrees = 0;
    for (const [uid, l] of comptes) {
        const cx = await pool.getConnection();
        try {
            await cx.beginTransaction();
            // Un nouvel identifiant : les appareils repèrent les nouveautés à lui.
            const ids = l.map((n) => n.id), cles = l.map((n) => n.group_key).filter(Boolean);
            const [supprimees] = await cx.query('DELETE FROM notifications WHERE id IN (?) AND differee_au IS NOT NULL', [ids]);
            if (supprimees.affectedRows !== ids.length) { await cx.rollback(); continue; }   // déjà prises par un autre passage
            // L'annonce d'avant, restée non lue, dit la même chose en moins à jour.
            if (cles.length) await cx.query("DELETE FROM notifications WHERE user_id = ? AND is_read = 0 AND differee_au IS NULL AND type = 'new_chapter' AND group_key IN (?)", [uid, cles]);
            await cx.query('INSERT INTO notifications (user_id, type, title, body, link, actor, image, group_key, group_count) VALUES ?',
                [l.map((n) => [uid, n.type, n.title, n.body, n.link, n.actor, n.image, n.group_key, n.group_count || 1])]);
            await cx.commit();
            livrees += l.length;
        } catch (e) { await cx.rollback().catch(() => {}); console.warn('[notif] livraison différée :', e.code || e.message); continue; }
        finally { cx.release(); }
        const une = l.length === 1 ? l[0] : null;
        Promise.resolve(envoyer(uid, une
            ? { title: une.title || 'Inko', body: une.body || '', link: une.link || '/', type: une.type, groupKey: une.group_key }
            : { title: `${l.length} nouveautés`, body: l.map((n) => (n.body || n.title || '').split(' · ')[0]).filter(Boolean).slice(0, 5).join(', ') + (l.length > 5 ? '…' : ''), link: '/notifications.html', type: 'resume' },
        )).catch(() => {});
    }
    return livrees;
}

module.exports = { arrivee, calme, plageValide, fuseauValide, heureLocale, reglages, livrer, HEURE_GROUPEE };
