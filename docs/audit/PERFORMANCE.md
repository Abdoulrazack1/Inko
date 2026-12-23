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
| En cours (2026-12-23) | 127 | 122 | 162 | 160 | 144 | 163 | 106 | 178 |

## Aujourd'hui, page par page

Plafond : 180 Ko. Une page qui grossit de plus de 3 % arrête la CI.

| Page | HTML | Styles | Scripts | Fichiers | Total |
|---|--:|--:|--:|--:|--:|
| parametres | 17,8 | 26,6 | 133,9 | 50 | 178,3 |
| bibliotheque | 4,3 | 29,2 | 129,2 | 42 | 162,7 |
| serie | 1,3 | 30,4 | 130,4 | 38 | 162,1 |
| chapitre | 1,2 | 31,4 | 127,7 | 50 | 160,3 |
| lecture | 0,9 | 29,1 | 113,9 | 32 | 143,9 |
| import | 1,1 | 24,1 | 115,7 | 24 | 140,9 |
| downloads | 2,4 | 23,6 | 107,2 | 24 | 133,1 |
| accueil | 2,4 | 25,1 | 99 | 33 | 126,5 |
| catalogue | 2,9 | 24,6 | 94 | 28 | 121,5 |
| stats | 1,1 | 23,2 | 85 | 26 | 109,3 |
| localreader | 1,7 | 27,1 | 79,9 | 21 | 108,8 |
| sources | 2,4 | 24,3 | 79,8 | 22 | 106,5 |
| recherche | 1,6 | 24 | 80,2 | 24 | 105,8 |
| notes | 2,4 | 28,2 | 72,5 | 22 | 103,2 |
| profil | 4,9 | 24,2 | 70,5 | 17 | 99,5 |
| ecouter | 0,9 | 20,9 | 76 | 19 | 97,9 |
| systeme | 1,4 | 22 | 72,2 | 18 | 95,6 |
| bienvenue | 3,2 | 22 | 70,3 | 20 | 95,5 |
| auteur | 1,1 | 25,3 | 68,8 | 23 | 95,2 |
| notifications | 2,2 | 21,7 | 66,8 | 18 | 90,6 |
| collection-detail | 0,7 | 23,5 | 66,3 | 18 | 90,5 |
| liste | 1,1 | 22,7 | 66,6 | 20 | 90,4 |
| profils | 1 | 25 | 62,8 | 16 | 88,9 |
| genre | 1 | 24,3 | 63,2 | 18 | 88,6 |
| tomes | 0,9 | 22,5 | 65,2 | 17 | 88,6 |
| collections | 2,5 | 23,7 | 61,4 | 17 | 87,6 |
| clubs | 0,8 | 21,5 | 64,7 | 16 | 87 |
| historique | 1,1 | 22 | 63,8 | 18 | 86,9 |
| confidentialite | 5,1 | 21,3 | 60,3 | 14 | 86,6 |
| tendances | 1,4 | 21,8 | 62,6 | 15 | 85,8 |
| aide | 1,4 | 21,6 | 62,6 | 15 | 85,6 |
| connexion | 2 | 20,6 | 62,5 | 14 | 85,2 |
| suivi | 1,5 | 22,7 | 60,9 | 15 | 85,1 |
| demenager | 2,4 | 22 | 60,5 | 14 | 84,9 |
| u | 1 | 22,5 | 61 | 17 | 84,5 |
| parcours | 0,8 | 21,1 | 62 | 17 | 83,9 |
| calendrier | 1,2 | 21,1 | 61,2 | 14 | 83,6 |
| reference-api | 1,9 | 21,3 | 60,1 | 13 | 83,2 |
| doublons | 1 | 20,5 | 60,9 | 16 | 82,4 |
| comparer | 1,1 | 21,3 | 59,9 | 13 | 82,3 |
| versions | 0,8 | 20,7 | 59 | 14 | 80,6 |
| suivi-retour | 0,8 | 20,1 | 55,3 | 11 | 76,2 |
| 404 | 1 | 20,1 | 9,5 | 9 | 30,7 |
| anilist | 0,9 | 16,2 | 11,6 | 9 | 28,7 |
| offline | 4,4 | 0 | 4,1 | 2 | 8,5 |
| index | 0,9 | 0 | 0,1 | 1 | 1 |
