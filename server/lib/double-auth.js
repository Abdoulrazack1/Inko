// ============================================================
// lib/double-auth.js — la double authentification d'un compte (CPT-12)
// ------------------------------------------------------------
// Ce que les routes de connexion et de réglage partagent : lire l'état,
// contrôler un code (de l'application ou de secours) et le consommer.
// ============================================================
'use strict';
const T = require('./totp');
const C = require('./crypto');

function secoursDe(u) {
    try { const l = JSON.parse(u.totp_secours || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; }
}

/** L'état visible du compte. */
function etat(u) {
    return { actif: !!u.totp_actif, codesRestants: u.totp_actif ? secoursDe(u).length : 0 };
}

/**
 * Contrôle `saisi` pour le compte `u` (ligne complète de `users`) et le
 * consomme. Rend 'totp', 'secours' ou null.
 */
async function controler(pool, u, saisi) {
    const secret = C.decrypt(u.totp_secret);
    if (!secret) return null;
    const pas = T.verifier(secret, saisi, { dernier: u.totp_pas });
    if (pas != null) {
        // Conditionnel : deux requêtes simultanées avec le même code, une seule passe.
        const [r] = await pool.query('UPDATE users SET totp_pas = ? WHERE id = ? AND (totp_pas IS NULL OR totp_pas < ?)', [pas, u.id, pas]);
        return r.affectedRows ? 'totp' : null;
    }
    const reste = T.utiliserSecours(secoursDe(u), saisi);
    if (reste) {
        const [r] = await pool.query('UPDATE users SET totp_secours = ? WHERE id = ? AND totp_secours = ?', [JSON.stringify(reste), u.id, u.totp_secours]);
        return r.affectedRows ? 'secours' : null;
    }
    return null;
}

/**
 * À la connexion, après le mot de passe (ou Google). Rend null si la porte
 * s'ouvre, sinon { statut, corps } à renvoyer tel quel.
 */
async function aLaConnexion(pool, u, saisi) {
    if (!u.totp_actif) return null;
    if (!saisi) return { statut: 401, corps: { error: 'Entre le code de ton application d’authentification.', code: 'TOTP_REQUIS' } };
    const ok = await controler(pool, u, saisi);
    if (!ok) return { statut: 401, corps: { error: 'Ce code ne convient pas. Vérifie l’heure du téléphone, ou utilise un code de secours.', code: 'TOTP_INVALIDE' } };
    return null;
}

module.exports = { etat, controler, aLaConnexion, secoursDe };
