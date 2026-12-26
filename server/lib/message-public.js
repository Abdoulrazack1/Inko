// ============================================================
// lib/message-public.js — ce qu'une erreur dit au client (SEC-05)
// ------------------------------------------------------------
// Une source qui échoue via curl remontait au client la ligne de commande
// entière : « Command failed: curl -s -f -L --compressed -m 30 -A … https://… ».
// Pas de secret, mais la mécanique interne et l'adresse complète, et un
// message illisible pour qui le lit.
//
// Le client reçoit désormais un message court et un code stable ; le détail
// part au journal avec une référence (« réf. 7F3A ») que l'interface peut
// afficher, pour retrouver la ligne exacte sans l'exposer.
// ============================================================
'use strict';
const crypto = require('crypto');

const TECHNIQUE = /Command failed|curl\s+-|https?:\/\/|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket hang up|\bat\s+\S+\s+\(/i;

function classer(brut) {
    if (/HTTP 40[13]|\brefus|vérification|anti-?robot|captcha/i.test(brut)) return ['SOURCE_REFUSE', 'La source refuse l’accès pour le moment.'];
    if (/HTTP 429|limit|trop de requ/i.test(brut)) return ['SOURCE_LIMITEE', 'La source est momentanément limitée — réessaie dans un instant.'];
    if (/timed? ?out|délai|ETIMEDOUT|-m \d+|code 28\b/i.test(brut)) return ['SOURCE_LENTE', 'La source met trop de temps à répondre.'];
    if (/HTTP 404|introuvable|not found/i.test(brut)) return ['INTROUVABLE', 'Contenu introuvable chez la source.'];
    if (/JSON|Unexpected token|parse/i.test(brut)) return ['REPONSE_INVALIDE', 'La source a renvoyé une réponse illisible.'];
    return ['SOURCE_INDISPONIBLE', 'La source ne répond pas pour le moment.'];
}

/**
 * @param {any} e
 * @param {string} [contexte] préfixe du journal
 * @returns {{ message: string, code?: string, reference?: string }}
 *   Un message déjà lisible (sans détail technique) est rendu tel quel.
 */
function messagePublic(e, contexte = 'erreur') {
    const brut = String((e && e.message) || e || '');
    // `lisible` : écrit pour être lu, même s'il cite une adresse en exemple.
    if ((e && e.lisible) || !TECHNIQUE.test(brut)) return { message: brut.slice(0, 300) };
    const [code, message] = classer(brut);
    const reference = crypto.randomBytes(2).toString('hex').toUpperCase();
    console.warn(`[${contexte}] réf. ${reference} · ${code} · ${brut.replace(/\s+/g, ' ').slice(0, 400)}`);
    return { message: `${message} (réf. ${reference})`, code, reference };
}

module.exports = { messagePublic, _internes: { classer, TECHNIQUE } };
