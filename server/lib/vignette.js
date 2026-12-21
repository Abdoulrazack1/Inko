// ============================================================
// lib/vignette.js — une petite image envoyée par le client (AMEL-25, STA-08)
// ------------------------------------------------------------
// Couverture d'un fichier importé, image jointe à une note : le client réduit
// l'image et l'envoie en data-URI. Seules les images matricielles passent
// (jamais une adresse, qui ferait un traceur ; jamais du SVG, qui porte du
// script), et leur taille est bornée : elles vivent dans la base.
// ============================================================
'use strict';
const MAX = 256 * 1024;   // en base64, soit environ 190 Ko d'image
const RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/** La data-URI si elle convient, sinon null. */
function valider(v) {
    return typeof v === 'string' && v.length <= MAX && RE.test(v) ? v : null;
}

module.exports = { MAX, valider };
