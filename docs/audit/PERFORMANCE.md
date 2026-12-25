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
| En cours (2026-12-24) | 128 | 126 | 151 | 157 | 150 | 149 | 108 | 138 |

## Aujourd'hui, page par page

Plafond : 165 Ko. Une page qui grossit de plus de 3 % arrête la CI.

| Page | HTML | Styles | Scripts | Fichiers | Total |
|---|--:|--:|--:|--:|--:|
| chapitre | 1,2 | 32,7 | 123,2 | 48 | 157,2 |
| serie | 1,3 | 31,3 | 118,7 | 34 | 151,3 |
| lecture | 0,9 | 31,4 | 117,6 | 33 | 150 |
| bibliotheque | 4,2 | 29,9 | 114,8 | 36 | 148,9 |
| import | 1,1 | 24,8 | 116,5 | 24 | 142,4 |
| parametres | 17,8 | 27,4 | 92,2 | 26 | 137,5 |
| downloads | 2,4 | 24,3 | 108 | 24 | 134,7 |
| accueil | 2,4 | 25,9 | 100 | 33 | 128,2 |
| catalogue | 2,9 | 25,3 | 97,3 | 29 | 125,6 |
| localreader | 1,7 | 29,5 | 84,5 | 22 | 115,7 |
| sources | 2,7 | 25,8 | 84,2 | 24 | 112,8 |
| stats | 1,1 | 24 | 86,4 | 26 | 111,4 |
| recherche | 1,6 | 24,8 | 81,6 | 24 | 108 |
| notes | 2,4 | 29 | 73,3 | 22 | 104,7 |
| profil | 4,9 | 24,9 | 71,3 | 17 | 101,1 |
| ecouter | 0,9 | 21,6 | 76,8 | 19 | 99,4 |
| systeme | 1,4 | 22,7 | 73,6 | 18 | 97,7 |
| bienvenue | 3,2 | 22,7 | 71,1 | 20 | 97,1 |
| auteur | 1,1 | 26 | 69,6 | 23 | 96,8 |
| notifications | 2,2 | 22,4 | 67,6 | 18 | 92,1 |
| collection-detail | 0,7 | 24,2 | 67,1 | 18 | 92 |
| liste | 1,1 | 23,4 | 67,5 | 20 | 91,9 |
| profils | 1 | 26,3 | 63,6 | 16 | 91 |
| genre | 1 | 25,1 | 64,6 | 18 | 90,6 |
| tomes | 0,9 | 23,2 | 66 | 17 | 90,1 |
| tendances | 1,4 | 22,5 | 65,7 | 16 | 89,6 |
| collections | 2,5 | 24,4 | 62,2 | 17 | 89,1 |
| clubs | 0,8 | 22,2 | 65,5 | 16 | 88,5 |
| historique | 1,1 | 22,8 | 64,6 | 18 | 88,4 |
| confidentialite | 5,1 | 22 | 61,1 | 14 | 88,2 |
| aide | 1,4 | 22,3 | 63,4 | 15 | 87,2 |
| suivi | 1,5 | 23,4 | 61,7 | 15 | 86,7 |
| connexion | 2 | 21,2 | 63,4 | 14 | 86,6 |
| demenager | 2,4 | 22,8 | 61,3 | 14 | 86,5 |
| u | 1 | 23,2 | 61,8 | 17 | 86,1 |
| parcours | 0,8 | 21,8 | 62,8 | 17 | 85,4 |
| calendrier | 1,2 | 21,8 | 62,1 | 14 | 85,1 |
| reference-api | 1,9 | 22 | 61 | 13 | 84,9 |
| doublons | 1 | 21,2 | 61,7 | 16 | 83,9 |
| comparer | 1,1 | 22 | 60,7 | 13 | 83,8 |
| versions | 0,8 | 21,4 | 59,9 | 14 | 82,1 |
| suivi-retour | 0,8 | 20,8 | 56,1 | 11 | 77,8 |
| 404 | 1 | 20,8 | 9,5 | 9 | 31,4 |
| anilist | 0,9 | 16,3 | 11,6 | 9 | 28,9 |
| offline | 4,4 | 0 | 4,1 | 2 | 8,5 |
| index | 0,9 | 0 | 0,1 | 1 | 1 |
