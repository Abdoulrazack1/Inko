// ============================================================
// lib/activite-foyer.js — ce que lit le foyer (SOC-06)
// ------------------------------------------------------------
// « Alex a terminé Berserk » : sur un hub de famille ou de colocation, ce
// que les autres lisent donne envie, et ça se disait de vive voix.
//
// Ce qui est montré : une série commencée ou terminée par un autre membre
// ces quatorze derniers jours (le statut de la bibliothèque, rien de plus :
// ni chapitre, ni heure de lecture, ni note).
//
// Ce qui ne l'est JAMAIS :
//   · l'activité d'un membre qui a dit non (`activite_foyer: 'non'`). Le
//     profil privé (réglage par défaut, `privacy.privateProfile`) n'y change
//     rien : il cache le profil aux INCONNUS ; le foyer, ce sont les comptes
//     de ce hub, et chacun a son propre interrupteur ;
//   · une série rangée dans une de ses catégories cachées (CPT-10), ou
//     archivée ;
//   · quoi que ce soit à un membre qui a dit non : c'est réciproque, on ne
//     regarde pas les autres sans se montrer ;
//   · quoi que ce soit à un compte sous contrôle parental : le hub ne
//     connaît pas la classification des séries, il ne peut pas trier.
// ============================================================
'use strict';

const JOURS = 14, MAX = 20;

function lireReglages(data) {
    try { return (typeof data === 'string' ? JSON.parse(data) : data) || {}; } catch (e) { return {}; }
}

/** Ce membre accepte-t-il de partager (et de voir) l'activité ? */
function partage(reglages) {
    return reglages.activite_foyer !== 'non';
}

/** Une ligne d'activité, sans rien de plus que ce qu'on affiche. */
function ligne(r) {
    return {
        membre: r.username,
        action: r.status === 'completed' ? 'termine' : 'commence',
        titre: r.title || r.manga_id,
        mangaId: r.manga_id,
        source: r.source || null,
        cover: r.cover && /^https?:\/\//.test(r.cover) ? r.cover : null,
        le: r.status_updated_at instanceof Date ? r.status_updated_at.toISOString() : r.status_updated_at,
    };
}

/** L'activité récente du foyer vue par `moi`, ou { actif:false } si `moi` ne partage pas. */
async function activite(pool, moi, { jours = JOURS, max = MAX } = {}) {
    const [[mien]] = await pool.query('SELECT data FROM user_settings WHERE user_id = ?', [moi]);
    if (!partage(lireReglages(mien?.data))) return { actif: false, raison: 'refus', lignes: [] };
    const [[enfant]] = await pool.query('SELECT 1 AS oui FROM controle_parental WHERE user_id = ?', [moi]);
    if (enfant) return { actif: false, raison: 'controle', lignes: [] };

    const [rows] = await pool.query(
        `SELECT u.id AS uid, u.username, s.data, f.manga_id, f.source, f.title, f.cover, f.category, f.status, f.status_updated_at
           FROM favorites f
           JOIN users u ON u.id = f.user_id
           LEFT JOIN user_settings s ON s.user_id = u.id
          WHERE u.id <> ? AND COALESCE(u.banned, 0) = 0
            AND f.status IN ('reading', 'completed')
            AND f.archived_at IS NULL
            AND f.status_updated_at > NOW() - INTERVAL ? DAY
          ORDER BY f.status_updated_at DESC
          LIMIT 400`,
        [moi, jours]);
    const lignes = [];
    const reglages = new Map();
    for (const r of rows) {
        if (!reglages.has(r.uid)) reglages.set(r.uid, lireReglages(r.data));
        const g = reglages.get(r.uid);
        if (!partage(g)) continue;
        const cachees = Array.isArray(g.libCatMasquees) ? g.libCatMasquees : [];
        if (r.category && cachees.includes(r.category)) continue;
        lignes.push(ligne(r));
        if (lignes.length >= max) break;
    }
    return { actif: true, lignes };
}

module.exports = { activite, partage, ligne, JOURS, MAX };
