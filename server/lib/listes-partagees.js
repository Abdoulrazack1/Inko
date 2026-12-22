// ============================================================
// lib/listes-partagees.js — une liste à plusieurs mains (SOC-05)
// ------------------------------------------------------------
// « Ce qu'on lit à deux », « les cadeaux pour Sam » : une liste n'avait qu'un
// auteur. Son propriétaire y invite des comptes du hub, en lecture ou en
// écriture.
//
//   proprietaire   tout, y compris la renommer, inviter et supprimer
//   ecrire         ajouter, retirer, ranger
//   lire           la voir, la copier
//
// Une liste intelligente se remplit avec les règles et la bibliothèque de son
// propriétaire : on ne peut que la lire.
//
// Ce n'est pas la liste PUBLIQUE : celle-ci s'ouvre par un lien, à tout le
// monde. Une liste privée reste privée, pour les seuls comptes invités ; le
// réglage « profil privé » n'y change rien, puisque l'invitation est nommée.
// ============================================================
'use strict';

const MAX = 50;

/**
 * Le droit d'un compte sur une liste, ou null s'il n'en a aucun. « Pas de
 * droit » et « n'existe pas » se répondent pareil : 404.
 * @returns {Promise<{ id: number, proprietaire: number, nom: string, role: 'proprietaire'|'ecrire'|'lire' }|null>}
 */
async function droit(pool, moi, liste) {
    const n = Number(liste);
    if (!Number.isSafeInteger(n) || n <= 0) return null;
    const [[l]] = await pool.query(
        `SELECT l.id, l.user_id, l.name, l.rules IS NOT NULL AS regles, m.ecrire FROM lists l
         LEFT JOIN liste_membres m ON m.list_id = l.id AND m.user_id = ? WHERE l.id = ?`, [moi, n]);
    if (!l || (l.user_id !== moi && l.ecrire == null)) return null;
    return { id: l.id, proprietaire: l.user_id, nom: l.name, role: l.user_id === moi ? 'proprietaire' : l.ecrire && !l.regles ? 'ecrire' : 'lire' };
}

/** Les membres de plusieurs listes : Map(liste → [{ id, nom, ecrire }]). */
async function membresDe(pool, ids) {
    const out = new Map();
    if (!ids.length) return out;
    const [rows] = await pool.query(
        `SELECT m.list_id, m.ecrire, u.id, u.username FROM liste_membres m JOIN users u ON u.id = m.user_id
         WHERE m.list_id IN (?) ORDER BY u.username`, [ids]);
    for (const r of rows) out.set(r.list_id, [...(out.get(r.list_id) || []), { id: r.id, nom: r.username, ecrire: !!r.ecrire }]);
    return out;
}

/**
 * Remplace les invités d'une liste. Rend { membres } ou { statut, erreur }.
 * Un nouvel invité est prévenu ; changer un droit ou retirer quelqu'un ne
 * prévient personne. `notifier` est injecté pour les tests.
 */
async function definir(pool, moi, liste, demandes, notifier = require('./notify').createNotification) {
    const d = await droit(pool, moi.id, liste);
    if (!d) return { statut: 404, erreur: 'Liste introuvable' };
    if (d.role !== 'proprietaire') return { statut: 403, erreur: 'Seule la personne qui a créé la liste peut inviter.' };
    const voulus = new Map();
    for (const m of demandes || []) {
        const id = Number(m && m.id);
        if (!Number.isSafeInteger(id) || id <= 0 || id === moi.id) return { statut: 400, erreur: 'Invitation invalide.' };
        voulus.set(id, m.ecrire === true);
    }
    if (voulus.size > MAX) return { statut: 400, erreur: `${MAX} personnes au plus.` };
    const ids = [...voulus.keys()];
    if (ids.length) {
        const [connus] = await pool.query('SELECT id FROM users WHERE id IN (?) AND COALESCE(banned, 0) = 0', [ids]);
        if (connus.length !== ids.length) return { statut: 404, erreur: 'Ce membre n’existe pas sur ce hub.' };
    }
    const avant = new Set(((await membresDe(pool, [d.id])).get(d.id) || []).map((m) => m.id));
    const cx = await pool.getConnection();
    try {
        await cx.beginTransaction();
        await cx.query(`DELETE FROM liste_membres WHERE list_id = ?${ids.length ? ' AND user_id NOT IN (?)' : ''}`, ids.length ? [d.id, ids] : [d.id]);
        if (ids.length) {
            await cx.query('INSERT INTO liste_membres (list_id, user_id, ecrire) VALUES ? ON DUPLICATE KEY UPDATE ecrire = VALUES(ecrire)',
                [ids.map((id) => [d.id, id, voulus.get(id) ? 1 : 0])]);
        }
        await cx.commit();
    } catch (e) { await cx.rollback(); throw e; } finally { cx.release(); }
    for (const id of ids) {
        if (avant.has(id)) continue;
        await notifier(id, {
            type: 'liste_partagee', groupKey: `liste:${d.id}`, actor: moi.username,
            title: `${moi.username} partage la liste « ${d.nom} » avec toi`,
            body: voulus.get(id) ? 'Tu peux y ajouter des séries.' : 'Tu peux la lire.',
            link: `/collection-detail.html?id=${d.id}`,
        });
    }
    return { membres: (await membresDe(pool, [d.id])).get(d.id) || [] };
}

/**
 * Une série vient d'être ajoutée : les autres l'apprennent, dans une seule
 * notification par liste tant qu'ils ne l'ont pas lue.
 */
async function annoncerAjout(pool, moi, d, titre, notifier = require('./notify').createNotification) {
    const membres = (await membresDe(pool, [d.id])).get(d.id) || [];
    if (!membres.length) return;
    const quoi = `${moi.username} a ajouté « ${String(titre || '').trim().slice(0, 160) || 'une série'} »`;
    for (const id of new Set([d.proprietaire, ...membres.map((m) => m.id)])) {
        if (id === moi.id) continue;
        // Remplir une liste d'un trait ne fait pas sonner dix fois : la
        // notification pas encore lue se met à jour, sans bruit.
        const [r] = await pool.query(
            `UPDATE notifications SET body = ?, group_count = group_count + 1
             WHERE user_id = ? AND type = 'liste_ajout' AND group_key = ? AND is_read = 0 AND created_at > NOW() - INTERVAL 30 MINUTE`,
            [`${quoi} et d’autres séries.`, id, `liste:${d.id}`]);
        if (r.affectedRows) continue;
        await notifier(id, {
            type: 'liste_ajout', groupKey: `liste:${d.id}`, actor: moi.username,
            title: `Du nouveau dans « ${d.nom} »`, body: `${quoi}.`, link: `/collection-detail.html?id=${d.id}`,
        });
    }
}

module.exports = { droit, membresDe, definir, annoncerAjout, MAX };
