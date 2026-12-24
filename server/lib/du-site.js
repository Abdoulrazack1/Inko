// ============================================================
// lib/du-site.js — les fichiers du site dont le hub se sert aussi
// ------------------------------------------------------------
// Quelques règles servent des deux côtés (les critères d'une recherche, les
// noms d'auteurs, les genres d'un livre audio) et n'ont qu'un exemplaire, dans
// web/. Mais web/ n'existe que dans le dépôt : l'image Docker range le site
// dans /app/frontend, l'app du PC dans resources/frontend, et les deux le
// disent par FRONTEND_DIR. Demander `../../web/…` empêchait donc le hub
// livré de démarrer, alors que tout marchait en développement.
// ============================================================
'use strict';
const path = require('path');

const SITE = process.env.FRONTEND_DIR || path.join(__dirname, '..', '..', 'web');

/** @param {string} chemin depuis la racine du site, « assets/js/… » */
module.exports = (chemin) => require(path.join(SITE, chemin));
