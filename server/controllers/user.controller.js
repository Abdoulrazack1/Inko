// controllers/user.controller.js — données du compte : favoris, bibliothèque,
// progression, listes, commentaires, activité, réglages, export/import, nouveautés.
//
// ARC-03 : ce fichier faisait 2 063 lignes. Chaque domaine vit désormais dans
// controllers/compte/<domaine>.js ; celui-ci ne fait que les rassembler, sous
// les mêmes noms qu'avant — les routes et les tests qui l'importent ne
// changent pas.
'use strict';
module.exports = {
    ...require('./compte/favoris'),
    ...require('./compte/progression'),
    ...require('./compte/listes'),
    ...require('./compte/commentaires'),
    ...require('./compte/activite'),
    ...require('./compte/reglages'),
    ...require('./compte/donnees'),
    ...require('./compte/historique'),
    ...require('./compte/nouveautes'),
    ...require('./compte/dates-lecture'),   // FIC-14
    ...require('./compte/sagas'),           // BIB-15
    ...require('./compte/tomes'),           // BIB-17
    ...require('./compte/listes-suivies'),  // PAGE-18
};
