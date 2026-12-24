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
| En cours (2026-12-24) | 128 | 125 | 151 | 154 | 145 | 148 | 107 | 137 |

## Aujourd'hui, page par page

Plafond : 165 Ko. Une page qui grossit de plus de 3 % arrête la CI.

| Page | HTML | Styles | Scripts | Fichiers | Total |
|---|--:|--:|--:|--:|--:|
| chapitre | 1,2 | 31,5 | 121,4 | 47 | 154,1 |
| serie | 1,3 | 30,6 | 118,8 | 34 | 150,7 |
| bibliotheque | 4,2 | 29,3 | 114,9 | 36 | 148,4 |
| lecture | 0,9 | 29,8 | 113,8 | 32 | 144,6 |
| import | 1,1 | 24,1 | 116,6 | 24 | 141,9 |
| parametres | 17,8 | 26,8 | 92,3 | 26 | 136,9 |
| downloads | 2,4 | 23,7 | 108,1 | 24 | 134,1 |
| accueil | 2,4 | 25,2 | 100 | 33 | 127,6 |
| catalogue | 2,9 | 24,7 | 97,4 | 29 | 124,9 |
| localreader | 1,7 | 27,8 | 83,2 | 22 | 112,7 |
| stats | 1,1 | 23,3 | 86,4 | 26 | 110,8 |
| sources | 2,4 | 24,4 | 80,7 | 22 | 107,5 |
| recherche | 1,6 | 24,1 | 81,7 | 24 | 107,4 |
| notes | 2,4 | 28,3 | 73,4 | 22 | 104,2 |
| profil | 4,9 | 24,2 | 71,4 | 17 | 100,5 |
| ecouter | 0,9 | 21 | 76,9 | 19 | 98,9 |
| systeme | 1,4 | 22,1 | 73,7 | 18 | 97,1 |
| bienvenue | 3,2 | 22,1 | 71,2 | 20 | 96,5 |
| auteur | 1,1 | 25,4 | 69,7 | 23 | 96,2 |
| notifications | 2,2 | 21,7 | 67,7 | 18 | 91,6 |
| collection-detail | 0,7 | 23,5 | 67,2 | 18 | 91,5 |
| liste | 1,1 | 22,8 | 67,5 | 20 | 91,3 |
| genre | 1 | 24,4 | 64,7 | 18 | 90,1 |
| profils | 1 | 25,1 | 63,7 | 16 | 89,8 |
| tomes | 0,9 | 22,6 | 66,1 | 17 | 89,6 |
| tendances | 1,4 | 21,9 | 65,8 | 16 | 89,1 |
| collections | 2,5 | 23,8 | 62,3 | 17 | 88,6 |
| clubs | 0,8 | 21,6 | 65,6 | 16 | 88 |
| historique | 1,1 | 22,1 | 64,7 | 18 | 87,9 |
| confidentialite | 5,1 | 21,4 | 61,2 | 14 | 87,6 |
| aide | 1,4 | 21,7 | 63,5 | 15 | 86,6 |
| connexion | 2 | 20,7 | 63,4 | 14 | 86,1 |
| suivi | 1,5 | 22,8 | 61,8 | 15 | 86,1 |
| demenager | 2,4 | 22,1 | 61,4 | 14 | 85,9 |
| u | 1 | 22,6 | 61,9 | 17 | 85,5 |
| parcours | 0,8 | 21,1 | 62,9 | 17 | 84,9 |
| calendrier | 1,2 | 21,2 | 62,1 | 14 | 84,6 |
| reference-api | 1,9 | 21,4 | 61 | 13 | 84,2 |
| doublons | 1 | 20,6 | 61,8 | 16 | 83,4 |
| comparer | 1,1 | 21,4 | 60,8 | 13 | 83,3 |
| versions | 0,8 | 20,8 | 59,9 | 14 | 81,6 |
| suivi-retour | 0,8 | 20,2 | 56,2 | 11 | 77,2 |
| 404 | 1 | 20,2 | 9,5 | 9 | 30,8 |
| anilist | 0,9 | 16,3 | 11,6 | 9 | 28,9 |
| offline | 4,4 | 0 | 4,1 | 2 | 8,5 |
| index | 0,9 | 0 | 0,1 | 1 | 1 |
