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
| En cours (2026-12-25) | 130 | 127 | 152 | 156 | 149 | 150 | 109 | 138 |

## Aujourd'hui, page par page

Plafond : 165 Ko. Une page qui grossit de plus de 3 % arrête la CI.

| Page | HTML | Styles | Scripts | Fichiers | Total |
|---|--:|--:|--:|--:|--:|
| chapitre | 1,2 | 32,8 | 121,9 | 47 | 156 |
| serie | 1,3 | 31,8 | 119 | 34 | 152,1 |
| bibliotheque | 4,2 | 30,4 | 115,1 | 36 | 149,7 |
| lecture | 0,9 | 31,5 | 116,1 | 32 | 148,5 |
| import | 1,1 | 25,3 | 116,8 | 24 | 143,2 |
| parametres | 17,8 | 27,9 | 92,5 | 26 | 138,2 |
| downloads | 2,4 | 24,8 | 108,3 | 24 | 135,4 |
| accueil | 2,4 | 27,1 | 100,7 | 34 | 130,2 |
| catalogue | 2,9 | 26 | 97,7 | 29 | 126,6 |
| localreader | 1,7 | 29,5 | 84,6 | 22 | 115,8 |
| stats | 1,1 | 24,4 | 86,7 | 26 | 112,2 |
| sources | 2,4 | 25,5 | 80,9 | 22 | 108,8 |
| recherche | 1,6 | 25,2 | 81,9 | 24 | 108,7 |
| notes | 2,4 | 29,5 | 73,6 | 22 | 105,5 |
| profil | 4,9 | 25,4 | 71,6 | 17 | 101,9 |
| ecouter | 0,9 | 22,1 | 77,1 | 19 | 100,2 |
| systeme | 1,4 | 23,3 | 74,4 | 18 | 99,1 |
| auteur | 1,1 | 26,6 | 70,5 | 23 | 98,1 |
| bienvenue | 3,2 | 23,2 | 71,4 | 20 | 97,8 |
| collection-detail | 0,7 | 24,8 | 67,9 | 18 | 93,4 |
| liste | 1,1 | 24 | 68,3 | 20 | 93,3 |
| notifications | 2,2 | 22,9 | 67,9 | 18 | 92,9 |
| profils | 1 | 27,3 | 63,9 | 16 | 92,3 |
| genre | 1 | 25,6 | 64,9 | 18 | 91,4 |
| tomes | 0,9 | 23,7 | 66,3 | 17 | 90,9 |
| tendances | 1,4 | 23 | 66 | 16 | 90,4 |
| collections | 2,5 | 25 | 62,5 | 17 | 90 |
| clubs | 0,8 | 22,7 | 65,8 | 16 | 89,3 |
| historique | 1,1 | 23,2 | 64,9 | 18 | 89,2 |
| confidentialite | 5,1 | 22,5 | 61,4 | 14 | 88,9 |
| aide | 1,4 | 22,8 | 63,7 | 15 | 87,9 |
| suivi | 1,5 | 23,9 | 62 | 15 | 87,4 |
| connexion | 2 | 21,7 | 63,6 | 14 | 87,3 |
| demenager | 2,4 | 23,3 | 61,6 | 14 | 87,3 |
| u | 1 | 23,8 | 62,1 | 17 | 86,9 |
| parcours | 0,8 | 22,3 | 63,1 | 17 | 86,2 |
| calendrier | 1,2 | 22,3 | 62,3 | 14 | 85,9 |
| reference-api | 1,9 | 22,5 | 61,3 | 13 | 85,6 |
| doublons | 1 | 21,7 | 62 | 16 | 84,7 |
| comparer | 1,1 | 22,5 | 61 | 13 | 84,6 |
| versions | 0,8 | 21,9 | 60,1 | 14 | 82,9 |
| suivi-retour | 0,8 | 21,3 | 56,4 | 11 | 78,6 |
| 404 | 1 | 21,3 | 9,5 | 9 | 31,9 |
| anilist | 0,9 | 16,3 | 11,6 | 9 | 28,8 |
| offline | 1,9 | 0 | 4,1 | 2 | 6 |
| index | 0,9 | 0 | 0,1 | 1 | 1 |
