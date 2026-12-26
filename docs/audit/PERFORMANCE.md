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
| En cours (2026-12-26) | 133 | 131 | 159 | 164 | 154 | 156 | 112 | 145 |

## Aujourd'hui, page par page

Plafond : 165 Ko. Une page qui grossit de plus de 3 % arrête la CI.

| Page | HTML | Styles | Scripts | Fichiers | Total |
|---|--:|--:|--:|--:|--:|
| chapitre | 1,3 | 34,4 | 128,5 | 51 | 164,1 |
| serie | 1,3 | 32,1 | 125 | 37 | 158,5 |
| bibliotheque | 4,3 | 30,8 | 120,8 | 42 | 155,9 |
| lecture | 1 | 32,3 | 121,1 | 35 | 154,4 |
| import | 1,1 | 25,6 | 119,3 | 24 | 146,1 |
| parametres | 18,3 | 28,4 | 98,3 | 30 | 145 |
| downloads | 2,4 | 25,2 | 110,2 | 24 | 137,7 |
| accueil | 2,4 | 27,5 | 103 | 34 | 132,9 |
| catalogue | 2,9 | 26,5 | 101,4 | 30 | 130,8 |
| localreader | 1,7 | 30,3 | 86,2 | 22 | 118,2 |
| sources | 2,7 | 26,2 | 86,7 | 25 | 115,6 |
| stats | 1,1 | 24,8 | 89 | 26 | 114,8 |
| recherche | 1,6 | 25,6 | 84,6 | 24 | 111,8 |
| notes | 2,4 | 29,8 | 75,5 | 22 | 107,7 |
| profil | 4,9 | 25,7 | 75 | 18 | 105,6 |
| ecouter | 0,9 | 22,5 | 79,2 | 19 | 102,6 |
| systeme | 1,4 | 23,6 | 76,4 | 18 | 101,4 |
| auteur | 1,1 | 27 | 72,6 | 23 | 100,7 |
| bienvenue | 3,1 | 23,6 | 73,5 | 20 | 100,2 |
| liste | 1,1 | 24,3 | 70,5 | 20 | 95,9 |
| collection-detail | 0,7 | 25,1 | 69,9 | 18 | 95,7 |
| notifications | 2,2 | 23,2 | 70 | 18 | 95,4 |
| genre | 1 | 26 | 67 | 18 | 93,9 |
| tomes | 0,9 | 24,1 | 68,3 | 17 | 93,3 |
| tendances | 1,4 | 23,3 | 68,3 | 16 | 93,1 |
| profils | 1 | 27,7 | 63,9 | 15 | 92,7 |
| collections | 2,5 | 25,4 | 64,5 | 17 | 92,4 |
| clubs | 0,8 | 23 | 67,9 | 16 | 91,7 |
| historique | 1,1 | 23,6 | 66,9 | 18 | 91,6 |
| confidentialite | 5,4 | 22,8 | 63,3 | 14 | 91,5 |
| aide | 1,4 | 23,2 | 65,8 | 15 | 90,4 |
| suivi | 1,5 | 24,3 | 63,9 | 15 | 89,6 |
| connexion | 2 | 22 | 65,5 | 14 | 89,5 |
| demenager | 2,4 | 23,6 | 63,5 | 14 | 89,5 |
| u | 1 | 24,1 | 64,1 | 17 | 89,2 |
| parcours | 0,8 | 22,6 | 65,2 | 17 | 88,6 |
| calendrier | 1,2 | 22,7 | 64,4 | 14 | 88,3 |
| reference-api | 1,9 | 22,8 | 63,1 | 13 | 87,9 |
| doublons | 1 | 22 | 64,1 | 16 | 87,1 |
| comparer | 1,1 | 22,9 | 62,8 | 13 | 86,8 |
| versions | 0,8 | 22,3 | 62,2 | 14 | 85,3 |
| suivi-retour | 0,8 | 21,7 | 58,4 | 11 | 80,9 |
| 404 | 1 | 21,7 | 9,9 | 9 | 32,6 |
| anilist | 0,9 | 16,6 | 12 | 9 | 29,5 |
| offline | 1,9 | 0 | 4,4 | 2 | 6,4 |
| index | 0,9 | 0 | 0,1 | 1 | 1 |
