// lib/photo-profil.js — photo de profil importée (CPT-14)
// ------------------------------------------------------------
// Jusqu'ici, un profil n'avait qu'une lettre ou un emoji. La photo est
// recadrée et réduite par le navigateur (256 × 256), puis gardée en base,
// avec son type lu dans ses octets : jamais de SVG, qui peut porter du
// script, et rien qui ne soit pas vraiment une image.
//
// Elle est servie par `/api/users/:id/photo?v=…` : `v` change à chaque
// nouvelle photo, ce qui permet de la garder en cache longtemps. Les mêmes
// règles que le profil public : la photo d'un profil privé ne se montre
// qu'à son propriétaire.
'use strict';
const crypto = require('crypto');
const { typeImage } = require('./type-image');

const OCTETS_MAX = 150 * 1024;
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Le chemin de la photo (sans `/api`), ou null. */
function chemin(u) {
    return u && u.photo_v ? `/users/${encodeURIComponent(u.id)}/photo?v=${encodeURIComponent(u.photo_v)}` : null;
}

/**
 * Une adresse `data:` envoyée par le navigateur → { octets, type, v }, ou
 * { erreur } avec un message à montrer.
 */
function lire(adresse) {
    const m = /^data:image\/(jpeg|png|webp);base64,([a-z0-9+/=]+)$/i.exec(String(adresse || '').trim());
    if (!m) return { erreur: 'Envoie une image JPEG, PNG ou WebP.' };
    const octets = Buffer.from(m[2], 'base64');
    if (octets.length > OCTETS_MAX) return { erreur: 'Image trop lourde (150 Ko au plus après recadrage).' };
    const type = typeImage(octets);
    if (!TYPES.has(type)) return { erreur: 'Ce fichier n’est pas une image lisible.' };
    const v = crypto.createHash('sha256').update(octets).digest('hex').slice(0, 12);
    return { octets, type, v };
}

module.exports = { chemin, lire, OCTETS_MAX };
