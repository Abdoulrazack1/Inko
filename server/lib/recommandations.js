// ============================================================
// lib/recommandations.js — recommander une série à un membre du foyer (SOC-04)
// ------------------------------------------------------------
// « Lis ça, tu vas adorer » se disait de vive voix et s'oubliait. Une
// recommandation arrive dans les notifications du destinataire, avec le
// mot de celui qui l'envoie et un lien vers la fiche.
//
// Le foyer, ce sont les comptes de ce hub. Un compte banni n'en fait plus
// partie ; on ne peut pas se recommander à soi-même.
// ============================================================
'use strict';

const MOT_MAX = 280;
// Garde-fou contre l'envoi en rafale : au plus 30 recommandations par
// jour et par compte, tous destinataires confondus.
const PAR_JOUR = 30;

/** Le texte de la notification. */
function message({ de, titre, mangaId, source, cover, mot }) {
    const t = String(titre || '').trim() || 'une série';
    const m = String(mot || '').trim().slice(0, MOT_MAX);
    return {
        type: 'recommandation',
        title: `${de} te recommande « ${t} »`,
        body: m || 'Sans un mot : juste la série.',
        link: `/serie.html?id=${encodeURIComponent(mangaId)}&source=${encodeURIComponent(source || 'mangadex')}`,
        actor: de,
        image: cover || null,
    };
}

/** Les autres membres du foyer, par ordre alphabétique. */
async function membres(pool, moi) {
    const [rows] = await pool.query(
        'SELECT id, username FROM users WHERE id <> ? AND COALESCE(banned, 0) = 0 ORDER BY username',
        [moi]);
    return rows.map((r) => ({ id: r.id, nom: r.username }));
}

/**
 * Envoie une recommandation. Rend { ok } ou { statut, erreur }.
 * `notifier` est injecté pour les tests.
 */
async function recommander(pool, expediteur, corps, notifier = require('./notify').createNotification) {
    const dest = Number(corps.destinataire);
    if (dest === expediteur.id) return { statut: 400, erreur: 'On ne se recommande pas une série à soi-même.' };
    const [[cible]] = await pool.query('SELECT id FROM users WHERE id = ? AND COALESCE(banned, 0) = 0', [dest]);
    if (!cible) return { statut: 404, erreur: 'Ce membre n’existe pas sur ce hub.' };
    const [[envoyees]] = await pool.query(
        `SELECT COUNT(*) AS n FROM notifications
         WHERE type = 'recommandation' AND actor = ? AND created_at > NOW() - INTERVAL 1 DAY`,
        [expediteur.username]);
    if (Number(envoyees.n) >= PAR_JOUR) return { statut: 429, erreur: `Déjà ${PAR_JOUR} recommandations aujourd’hui : reprends demain.` };
    await notifier(dest, message({ de: expediteur.username, ...corps }));
    return { ok: true };
}

module.exports = { message, membres, recommander, MOT_MAX, PAR_JOUR };

// ── DEC-08 : alerte d'une recherche enregistrée ──
/** La notification d'une recherche ou d'un auteur suivi (DEC-14) qui a des nouveautés, ou null si le lien mène ailleurs. */
function alerteRecherche({ nom, nombre, lien, exemples }) {
    if (!/^\/(recherche|auteur)\.html\?[^\s<>"]*$/.test(String(lien || ''))) return null;
    const auteur = lien.startsWith('/auteur.html');
    const n = Number(nombre);
    const ex = (Array.isArray(exemples) ? exemples : []).map((t) => String(t).trim()).filter(Boolean).slice(0, 3);
    return {
        type: 'recherche_alerte', groupKey: 'recherche:' + String(nom).slice(0, 80),
        title: auteur ? `${nom} : ${n} nouvelle${n > 1 ? 's' : ''} œuvre${n > 1 ? 's' : ''}` : `« ${nom} » : ${n} nouveauté${n > 1 ? 's' : ''}`,
        body: ex.length ? ex.join(', ') + (n > ex.length ? '…' : '') : auteur ? 'À lire dans tes sources.' : 'De nouvelles œuvres répondent à ta recherche.',
        link: lien,
    };
}
module.exports.alerteRecherche = alerteRecherche;
