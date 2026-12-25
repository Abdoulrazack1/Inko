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
| En cours (2026-12-25) | 131 | 128 | 154 | 162 | 152 | 152 | 111 | 141 |

## Aujourd'hui, page par page

Plafond : 165 Ko. Une page qui grossit de plus de 3 % arrête la CI.

| Page | HTML | Styles | Scripts | Fichiers | Total |
|---|--:|--:|--:|--:|--:|
| chapitre | 1,2 | 34,2 | 126 | 49 | 161,5 |
| serie | 1,3 | 32 | 120,4 | 34 | 153,7 |
| lecture | 1 | 32,1 | 119,3 | 33 | 152,4 |
| bibliotheque | 4,2 | 30,6 | 116,8 | 36 | 151,7 |
| import | 1,1 | 25,5 | 118,3 | 24 | 144,9 |
| parametres | 18,3 | 28,3 | 94,5 | 26 | 141 |
| downloads | 2,4 | 25,1 | 109,6 | 24 | 137 |
| accueil | 2,4 | 26,6 | 101,6 | 33 | 130,5 |
| catalogue | 2,9 | 26,1 | 98,9 | 29 | 128 |
| localreader | 1,7 | 30,2 | 85,6 | 22 | 117,5 |
| stats | 1,1 | 24,7 | 88,1 | 26 | 113,9 |
| recherche | 1,6 | 25,5 | 83,4 | 24 | 110,5 |
| sources | 2,4 | 25,7 | 82,1 | 22 | 110,3 |
| notes | 2,4 | 29,7 | 74,8 | 22 | 107 |
| profil | 4,9 | 25,6 | 72,9 | 17 | 103,4 |
| ecouter | 0,9 | 22,4 | 78,3 | 19 | 101,7 |
| systeme | 1,4 | 23,4 | 75,1 | 18 | 100 |
| bienvenue | 3 | 23,5 | 72,6 | 20 | 99,1 |
| auteur | 1,1 | 26,7 | 71,2 | 23 | 99 |
| notifications | 2,2 | 23,1 | 69,2 | 18 | 94,5 |
| collection-detail | 0,7 | 24,9 | 68,6 | 18 | 94,3 |
| liste | 1,1 | 24,1 | 69,1 | 20 | 94,2 |
| genre | 1 | 25,8 | 66,1 | 18 | 92,9 |
| tomes | 0,9 | 24 | 67,5 | 17 | 92,4 |
| profils | 1 | 27,6 | 63,3 | 15 | 91,9 |
| tendances | 1,4 | 23,2 | 67,1 | 16 | 91,8 |
| collections | 2,5 | 25,2 | 63,9 | 17 | 91,5 |
| clubs | 0,8 | 22,9 | 67 | 16 | 90,7 |
| confidentialite | 5,3 | 22,7 | 62,6 | 14 | 90,7 |
| historique | 1,1 | 23,5 | 66,1 | 18 | 90,7 |
| aide | 1,4 | 23,1 | 64,9 | 15 | 89,4 |
| suivi | 1,5 | 24,2 | 63,2 | 15 | 88,9 |
| connexion | 2 | 21,9 | 64,8 | 14 | 88,8 |
| demenager | 2,4 | 23,5 | 62,8 | 14 | 88,8 |
| u | 1 | 23,9 | 63,3 | 17 | 88,2 |
| parcours | 0,8 | 22,5 | 64,3 | 17 | 87,6 |
| calendrier | 1,2 | 22,6 | 63,6 | 14 | 87,4 |
| reference-api | 1,9 | 22,7 | 62,5 | 13 | 87,1 |
| doublons | 1 | 21,9 | 63,2 | 16 | 86,2 |
| comparer | 1,1 | 22,8 | 62,2 | 13 | 86,1 |
| versions | 0,8 | 22,1 | 61,4 | 14 | 84,3 |
| suivi-retour | 0,8 | 21,6 | 57,8 | 11 | 80,2 |
| 404 | 1 | 21,6 | 9,6 | 9 | 32,2 |
| anilist | 0,9 | 16,5 | 11,7 | 9 | 29,1 |
| offline | 1,9 | 0 | 4,1 | 2 | 6,1 |
| index | 0,9 | 0 | 0,1 | 1 | 1 |
