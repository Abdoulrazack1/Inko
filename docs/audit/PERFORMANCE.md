# Ce que chaque page fait télécharger

> Fait par `node scripts/qualite/performance.js --ecrire`. Ne pas modifier à la main.

En Ko, une fois le code minifié et compressé : le HTML, les feuilles de style et les scripts appelés d'office.
Ni les couvertures, ni les polices, ni ce qui se charge à la demande.

## Version après version

| Version | Accueil | Catalogue | Fiche | Lecteur de mangas | Lecteur de romans | Bibliothèque | Recherche | Paramètres |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| v2.0.0 (2026-07-10) | 193 | 40 | 45 | 52 | 41 | 45 | 36 | 36 |
| v2.3.0 (2026-07-17) | 196 | 44 | 50 | 56 | 44 | 49 | 39 | 40 |
| v2.5.0 (2026-08-09) | 58 | 55 | 67 | 69 | 56 | 61 | 50 | 55 |
| v2.6.0 (2026-08-18) | 76 | 75 | 86 | 83 | 65 | 80 | 59 | 68 |
| v2.7.0 (2026-09-10) | 79 | 77 | 89 | 86 | 69 | 82 | 61 | 71 |
| v2.8.0 (2026-09-24) | 73 | 78 | 93 | 89 | 71 | 89 | 62 | 72 |
| v2.9.0 (2026-11-09) | 83 | 86 | 100 | 103 | 79 | 101 | 67 | 85 |
| En cours (2026-12-23) | 127 | 122 | 151 | 153 | 141 | 150 | 106 | 136 |

## Aujourd'hui, page par page

Plafond : 165 Ko. Une page qui grossit de plus de 3 % arrête la CI.

| Page | HTML | Styles | Scripts | Fichiers | Total |
|---|--:|--:|--:|--:|--:|
| chapitre | 1,2 | 31,4 | 120,4 | 47 | 153,1 |
| serie | 1,3 | 30,4 | 118,8 | 33 | 150,5 |
| bibliotheque | 4,2 | 29,2 | 116,5 | 36 | 149,9 |
| import | 1,1 | 24,1 | 115,8 | 24 | 141 |
| lecture | 0,9 | 29,1 | 110,7 | 31 | 140,7 |
| parametres | 17,6 | 26,6 | 91,2 | 26 | 135,5 |
| downloads | 2,4 | 23,6 | 107,3 | 24 | 133,3 |
| accueil | 2,4 | 25,1 | 99,2 | 33 | 126,7 |
| catalogue | 2,9 | 24,6 | 94,1 | 28 | 121,6 |
| stats | 1,1 | 23,2 | 85,1 | 26 | 109,4 |
| localreader | 1,7 | 27,1 | 79,9 | 21 | 108,8 |
| sources | 2,4 | 24,3 | 79,9 | 22 | 106,6 |
| recherche | 1,6 | 24 | 80,3 | 24 | 105,9 |
| notes | 2,4 | 28,2 | 72,6 | 22 | 103,3 |
| profil | 4,9 | 24,2 | 70,6 | 17 | 99,7 |
| ecouter | 0,9 | 20,9 | 76,2 | 19 | 98 |
| systeme | 1,4 | 22 | 72,4 | 18 | 95,7 |
| bienvenue | 3,2 | 22 | 70,4 | 20 | 95,6 |
| auteur | 1,1 | 25,3 | 68,9 | 23 | 95,3 |
| notifications | 2,2 | 21,7 | 66,9 | 18 | 90,7 |
| collection-detail | 0,7 | 23,5 | 66,4 | 18 | 90,6 |
| liste | 1,1 | 22,7 | 66,7 | 20 | 90,5 |
| profils | 1 | 25 | 62,9 | 16 | 89 |
| genre | 1 | 24,3 | 63,4 | 18 | 88,7 |
| tomes | 0,9 | 22,5 | 65,3 | 17 | 88,7 |
| collections | 2,5 | 23,7 | 61,6 | 17 | 87,7 |
| clubs | 0,8 | 21,5 | 64,8 | 16 | 87,1 |
| historique | 1,1 | 22 | 63,9 | 18 | 87 |
| confidentialite | 5,1 | 21,3 | 60,4 | 14 | 86,7 |
| tendances | 1,4 | 21,8 | 62,7 | 15 | 85,9 |
| aide | 1,4 | 21,6 | 62,7 | 15 | 85,8 |
| connexion | 2 | 20,6 | 62,7 | 14 | 85,3 |
| suivi | 1,5 | 22,7 | 61 | 15 | 85,3 |
| demenager | 2,4 | 22 | 60,6 | 14 | 85 |
| u | 1 | 22,5 | 61,1 | 17 | 84,7 |
| parcours | 0,8 | 21,1 | 62,1 | 17 | 84 |
| calendrier | 1,2 | 21,1 | 61,4 | 14 | 83,7 |
| reference-api | 1,9 | 21,3 | 60,2 | 13 | 83,4 |
| doublons | 1 | 20,5 | 61 | 16 | 82,5 |
| comparer | 1,1 | 21,3 | 60 | 13 | 82,4 |
| versions | 0,8 | 20,7 | 59,2 | 14 | 80,7 |
| suivi-retour | 0,8 | 20,1 | 55,5 | 11 | 76,4 |
| 404 | 1 | 20,1 | 9,5 | 9 | 30,7 |
| anilist | 0,9 | 16,2 | 11,6 | 9 | 28,7 |
| offline | 4,4 | 0 | 4,1 | 2 | 8,5 |
| index | 0,9 | 0 | 0,1 | 1 | 1 |
