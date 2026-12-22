// ============================================================
// lib/contrat-api.js — quelle version du contrat ce hub parle-t-il ? (API-10)
// ------------------------------------------------------------
// L'app Android embarque ses pages ; le hub (le PC) a les siennes. Les deux
// ne sont pas mis à jour le même jour : une app 1.4 peut parler à un hub 2.9,
// et l'inverse. Sans contrat annoncé, un champ renommé faisait planter l'app
// sur un `undefined`, sans rien dire de la vraie cause.
//
// `/api/health` annonce donc deux nombres, que l'app lit AVANT tout :
//
//   api     la version du contrat que ce hub sert ;
//   apiMin  la plus ancienne version de contrat qu'il sert encore.
//
// L'app connaît la version qu'elle parle (`API_CLIENT` dans web/assets/js/hub.js)
// et celle dont elle a besoin au minimum. Un écart se dit en clair : « mets
// l'app à jour » ou « mets Inko à jour sur le PC ».
//
// Politique de dépréciation :
//   · un changement qui CASSE un client (champ retiré ou renommé, route
//     supprimée) incrémente `API` ; l'ancien comportement reste servi tant
//     que `API_MIN` ne l'a pas dépassé ;
//   · on ne relève `API_MIN` qu'une version majeure plus tard, et la note de
//     version le dit ;
//   · un AJOUT (champ, route) ne change rien : un client ignore ce qu'il ne
//     connaît pas.
// `/api/v1` et `/api` désignent le même contrat 1 ; un contrat 2 aurait son
// propre préfixe.
//
// Dépréciations en cours, à retirer au contrat 2 (en-tête `Deprecation`) :
//   · GET /me/updates SANS `manga` — balayage synchrone de toute la
//     bibliothèque ; remplacé par POST/GET /me/updates/scan (API-04). Encore
//     appelé par l'app Android 1.4.1.
// ============================================================
'use strict';

const API = 1;
const API_MIN = 1;

module.exports = { API, API_MIN };
