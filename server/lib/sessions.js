// ============================================================
// lib/sessions.js — durée de vie des sessions (audit DB-01)
// ------------------------------------------------------------
// `sessions` était la plus grosse table de la base : 1 820 lignes au moment de
// l'audit, 4 578 deux jours plus tard, pour UN seul compte. Aucune n'avait
// jamais expiré, parce qu'aucune colonne ne disait quand elle devait.
//
// La cause n'est pas un pic d'activité : `/api/auth/local` est appelé à CHAQUE
// chargement de page, et signer un jeton insère une ligne. Le volume suivait
// donc le nombre de pages affichées, pas le nombre de connexions.
//
// Trois pièces referment la fuite, et il faut les trois :
//   1. `expires_at` / `revoked_at` sur la table          (migration 18)
//   2. la réutilisation de session dans `localAuth`      (auth.controller.js)
//   3. cette purge, au démarrage puis chaque jour        (ici)
//
// Sans la 2, la table regrossit ; sans la 3, l'existant ne part jamais.
'use strict';

const { pool } = require('../config/db');

// Une seule planification par processus, même si le module est requis
// plusieurs fois — `require` met en cache, mais un rechargement en test ou un
// double appel depuis `server.js` ne doit pas empiler deux minuteurs.
let planifiee = false;

const JOUR_MS = 24 * 3600 * 1000;

/**
 * Convertit la durée de vie des jetons (`JWT_EXPIRES`, ex. `30d`, `12h`) en
 * millisecondes. La session doit expirer AVEC son jeton : plus tôt et
 * l'utilisateur est déconnecté alors que son jeton est encore valide, plus
 * tard et une ligne survit à ce qu'elle décrit.
 */
function dureeJeton() {
    const brut = String(process.env.JWT_EXPIRES || '30d').trim();
    const m = /^(\d+)\s*([smhd])?$/i.exec(brut);
    if (!m) return 30 * JOUR_MS;              // valeur inattendue : on garde le défaut documenté
    const n = Number(m[1]);
    const unite = (m[2] || 's').toLowerCase();
    const facteur = { s: 1000, m: 60_000, h: 3_600_000, d: JOUR_MS }[unite];
    return n * facteur;
}

/** Échéance à poser sur une session créée maintenant. */
function echeance() {
    return new Date(Date.now() + dureeJeton());
}

/**
 * Supprime les sessions périmées ou révoquées.
 * Ne jette jamais : une purge qui échoue ne doit pas empêcher le serveur de
 * démarrer ni de servir. Elle se represente le lendemain.
 * @returns {Promise<number>} lignes supprimées
 */
async function purger() {
    try {
        const [r] = await pool.query(
            'DELETE FROM sessions WHERE expires_at < NOW() OR revoked_at IS NOT NULL');
        return r.affectedRows || 0;
    } catch (e) {
        console.warn('[sessions] purge impossible :', e.message);
        return 0;
    }
}

// DAT-10 : la purge ne regardait que l'âge ; un compte actif gardait 92
// sessions vivantes (navigateurs, onglets privés, essais). On n'en garde
// que les MAX_PAR_COMPTE plus récentes. Les sessions d'un APPAREIL APPAIRÉ
// (device_id) ne sont jamais coupées ici : cela déconnecterait le téléphone.
const MAX_PAR_COMPTE = parseInt(process.env.SESSIONS_MAX_PAR_COMPTE || '10', 10);

/** Garde les `max` sessions de navigateur les plus récentes d'un compte. */
async function borner(userId, max = MAX_PAR_COMPTE) {
    try {
        const [r] = await pool.query(
            `DELETE s FROM sessions s
             JOIN (SELECT id FROM sessions
                   WHERE user_id = ? AND device_id IS NULL
                   ORDER BY last_seen_at DESC, created_at DESC
                   LIMIT 18446744073709551615 OFFSET ?) vieilles ON vieilles.id = s.id`,
            [userId, max]);
        return r.affectedRows || 0;
    } catch (e) {
        console.warn('[sessions] plafond par compte impossible :', e.message);
        return 0;
    }
}

/** Même plafond, pour tous les comptes (passage quotidien). */
async function bornerTous(max = MAX_PAR_COMPTE) {
    try {
        const [r] = await pool.query(
            `DELETE s FROM sessions s
             JOIN (SELECT id FROM (
                     SELECT id, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY last_seen_at DESC, created_at DESC) AS rang
                     FROM sessions WHERE device_id IS NULL) t
                   WHERE t.rang > ?) vieilles ON vieilles.id = s.id`,
            [max]);
        return r.affectedRows || 0;
    } catch (e) {
        console.warn('[sessions] plafond général impossible :', e.message);
        return 0;
    }
}

/** Purge au démarrage, puis toutes les 24 h. */
function planifier() {
    if (planifiee || process.env.DISABLE_SESSION_PURGE === '1') return;
    planifiee = true;
    const tour = () => {
        purger().then(n => {
            if (n > 0) console.log(`[sessions] ${n} session(s) expirée(s) purgée(s).`);
            return bornerTous();
        }).then(n => {
            if (n > 0) console.log(`[sessions] ${n} session(s) au-delà de ${MAX_PAR_COMPTE} par compte retirée(s).`);
        });
        // Même passage pour les photographies de migration (audit XIII.1) :
        // `etat_avant` contient la bibliothèque d'une série entière. Les garder
        // indéfiniment ferait de cette table le prochain DB-01.
        require('./migration-sources').purger().then(n => {
            if (n > 0) console.log(`[migration] ${n} sauvegarde(s) de migration purgée(s).`);
        });
    };
    // Décalé de 30 s : le démarrage a déjà les migrations et le chargement des
    // extensions à faire ; une suppression de plusieurs milliers de lignes n'a
    // aucune raison de leur disputer la connexion.
    setTimeout(tour, 30_000).unref?.();
    setInterval(tour, JOUR_MS).unref?.();
}

module.exports = { purger, planifier, echeance, dureeJeton, borner, bornerTous, MAX_PAR_COMPTE };
