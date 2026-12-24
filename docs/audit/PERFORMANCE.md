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
| En cours (2026-12-24) | 128 | 125 | 150 | 154 | 142 | 148 | 107 | 137 |

## Aujourd'hui, page par page

Plafond : 165 Ko. Une page qui grossit de plus de 3 % arrête la CI.

| Page | HTML | Styles | Scripts | Fichiers | Total |
|---|--:|--:|--:|--:|--:|
| chapitre | 1,2 | 31,5 | 121,3 | 47 | 154,1 |
| serie | 1,3 | 30,6 | 118,3 | 34 | 150,2 |
| bibliotheque | 4,2 | 29,3 | 114,8 | 36 | 148,3 |
| import | 1,1 | 24,1 | 116,5 | 24 | 141,8 |
| lecture | 0,9 | 29,2 | 111,7 | 31 | 141,8 |
| parametres | 17,7 | 26,7 | 92,2 | 26 | 136,7 |
| downloads | 2,4 | 23,7 | 108 | 24 | 134,1 |
| accueil | 2,4 | 25,2 | 100 | 33 | 127,5 |
| catalogue | 2,9 | 24,7 | 97,3 | 29 | 124,9 |
| stats | 1,1 | 23,3 | 86,4 | 26 | 110,8 |
| localreader | 1,7 | 27,2 | 80,5 | 21 | 109,4 |
| sources | 2,4 | 24,4 | 80,6 | 22 | 107,4 |
| recherche | 1,6 | 24,1 | 81,6 | 24 | 107,3 |
| notes | 2,4 | 28,3 | 73,4 | 22 | 104,1 |
| profil | 4,9 | 24,2 | 71,3 | 17 | 100,5 |
| ecouter | 0,9 | 21 | 76,9 | 19 | 98,8 |
| systeme | 1,4 | 22,1 | 73,6 | 18 | 97 |
| bienvenue | 3,2 | 22,1 | 71,2 | 20 | 96,5 |
| auteur | 1,1 | 25,4 | 69,7 | 23 | 96,2 |
| notifications | 2,2 | 21,7 | 67,6 | 18 | 91,5 |
| collection-detail | 0,7 | 23,5 | 67,1 | 18 | 91,4 |
| liste | 1,1 | 22,8 | 67,5 | 20 | 91,3 |
| genre | 1 | 24,4 | 64,6 | 18 | 90 |
| profils | 1 | 25,1 | 63,7 | 16 | 89,8 |
| tomes | 0,9 | 22,6 | 66 | 17 | 89,5 |
| tendances | 1,4 | 21,9 | 65,7 | 16 | 89 |
| collections | 2,5 | 23,8 | 62,3 | 17 | 88,5 |
| clubs | 0,8 | 21,6 | 65,5 | 16 | 87,9 |
| historique | 1,1 | 22,1 | 64,6 | 18 | 87,8 |
| confidentialite | 5,1 | 21,4 | 61,1 | 14 | 87,5 |
| aide | 1,4 | 21,7 | 63,4 | 15 | 86,6 |
| connexion | 2 | 20,7 | 63,4 | 14 | 86,1 |
| suivi | 1,5 | 22,8 | 61,7 | 15 | 86,1 |
| demenager | 2,4 | 22,1 | 61,3 | 14 | 85,9 |
| u | 1 | 22,6 | 61,8 | 17 | 85,5 |
| parcours | 0,8 | 21,1 | 62,9 | 17 | 84,8 |
| calendrier | 1,2 | 21,2 | 62,1 | 14 | 84,5 |
| reference-api | 1,9 | 21,4 | 60,9 | 13 | 84,2 |
| doublons | 1 | 20,6 | 61,7 | 16 | 83,3 |
| comparer | 1,1 | 21,4 | 60,7 | 13 | 83,2 |
| versions | 0,8 | 20,8 | 59,9 | 14 | 81,5 |
| suivi-retour | 0,8 | 20,2 | 56,2 | 11 | 77,2 |
| 404 | 1 | 20,2 | 9,5 | 9 | 30,8 |
| anilist | 0,9 | 16,3 | 11,6 | 9 | 28,9 |
| offline | 4,4 | 0 | 4,1 | 2 | 8,5 |
| index | 0,9 | 0 | 0,1 | 1 | 1 |
