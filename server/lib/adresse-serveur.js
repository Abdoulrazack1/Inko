// ============================================================
// lib/adresse-serveur.js — l'adresse d'un serveur que l'administrateur donne
// ------------------------------------------------------------
// Partagé par « Mes serveurs » (SRC-12) et les moteurs du hub (ROM-16) : lire
// une adresse, dire ce qui cloche, et savoir si elle est de la maison.
// ============================================================
'use strict';
const net = require('net');

const erreur = (message, status = 400) => Object.assign(new Error(message), { status, lisible: true });

/** Un nom sans point est celui d'un conteneur ou d'une machine du réseau. */
function hoteLocal(hote) {
    const h = hote.replace(/^\[|\]$/g, '').toLowerCase();
    if (net.isIPv4(h)) return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(h);
    if (net.isIPv6(h)) return h === '::1' || /^f[cd]/.test(h);
    return !h.includes('.') || /\.(local|lan|home|internal|localhost|home\.arpa)$/.test(h);
}

/** L'adresse du serveur, sans « / » final, ou une erreur qui dit quoi corriger. `entiere` : celle d'un flux, gardée telle quelle. */
function normaliser(brut, entiere = false, exemple = 'http://192.168.1.20:25600') {
    const texte = String(brut || '').trim();
    let u;
    try { u = new URL(/^[a-z]+:\/\//i.test(texte) ? texte : 'http://' + texte); } catch (e) { throw erreur('Adresse invalide. Exemple : ' + exemple); }
    if (!/^https?:$/.test(u.protocol) || !u.hostname) throw erreur('Adresse invalide. Exemple : ' + exemple);
    if (u.username || u.password) throw erreur('Mets l’identifiant et le mot de passe dans leurs champs, pas dans l’adresse.');
    // Les services internes des hébergeurs (169.254…) ne sont jamais un serveur de mangas.
    if (/^169\.254\./.test(u.hostname) || /^\[?fe80/i.test(u.hostname)) throw erreur('Cette adresse n’est pas celle d’un serveur.');
    if (u.protocol === 'http:' && !hoteLocal(u.hostname)) throw erreur('Adresse en https:// requise hors de ton réseau : ta clé voyagerait en clair.');
    return entiere ? u.origin + u.pathname + u.search : u.origin + u.pathname.replace(/\/+$/, '');
}

module.exports = { hoteLocal, normaliser };
