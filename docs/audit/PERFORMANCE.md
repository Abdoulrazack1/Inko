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
| En cours (2026-12-31) | 131 | 129 | 157 | 162 | 153 | 154 | 110 | 143 |

## Aujourd'hui, page par page

Plafond : 165 Ko. Une page qui grossit de plus de 3 % arrête la CI.

| Page | HTML | Styles | Scripts | Fichiers | Total |
|---|--:|--:|--:|--:|--:|
| chapitre | 1,3 | 34,3 | 126,6 | 51 | 162,2 |
| serie | 1,3 | 32,1 | 123,1 | 37 | 156,6 |
| bibliotheque | 4,3 | 30,8 | 119 | 42 | 154 |
| lecture | 1 | 32,2 | 119,3 | 35 | 152,5 |
| import | 1,1 | 25,6 | 117,5 | 24 | 144,2 |
| parametres | 18,3 | 28,4 | 96,5 | 30 | 143,2 |
| downloads | 2,4 | 25,1 | 108,4 | 24 | 135,9 |
| accueil | 2,4 | 27,4 | 101,2 | 34 | 131 |
| catalogue | 2,9 | 26,4 | 99,5 | 30 | 128,9 |
| localreader | 1,7 | 30,5 | 86,8 | 22 | 119 |
| sources | 3 | 26,2 | 84,9 | 25 | 114 |
| stats | 1,1 | 24,8 | 87,1 | 26 | 113 |
| recherche | 1,6 | 25,6 | 82,7 | 24 | 110 |
| notes | 2,4 | 29,8 | 73,6 | 22 | 105,8 |
| profil | 4,9 | 25,7 | 73,2 | 18 | 103,7 |
| ecouter | 1 | 22,8 | 77,9 | 19 | 101,6 |
| systeme | 1,4 | 23,6 | 74,6 | 18 | 99,5 |
| auteur | 1,1 | 27 | 70,8 | 23 | 98,8 |
| bienvenue | 3,1 | 23,8 | 71,6 | 20 | 98,5 |
| liste | 1,1 | 24,3 | 68,7 | 20 | 94 |
| collection-detail | 0,7 | 25,1 | 68 | 18 | 93,8 |
| notifications | 2,2 | 23,2 | 68,2 | 18 | 93,5 |
| genre | 1 | 26 | 65,1 | 18 | 92,1 |
| tomes | 0,9 | 24,1 | 66,5 | 17 | 91,4 |
| tendances | 1,5 | 23,3 | 66,5 | 16 | 91,3 |
| collections | 2,5 | 25,4 | 62,9 | 17 | 90,8 |
| profils | 1 | 27,7 | 62,1 | 15 | 90,8 |
| clubs | 0,8 | 23 | 66 | 16 | 89,8 |
| historique | 1,1 | 23,6 | 65,1 | 18 | 89,8 |
| confidentialite | 5,5 | 22,8 | 61,4 | 14 | 89,7 |
| aide | 1,4 | 23,2 | 64 | 15 | 88,6 |
| demenager | 2,4 | 23,7 | 61,6 | 14 | 87,8 |
| suivi | 1,5 | 24,2 | 62 | 15 | 87,8 |
| connexion | 2 | 22 | 63,6 | 14 | 87,6 |
| u | 1 | 24,1 | 62,3 | 17 | 87,4 |
| parcours | 0,8 | 22,6 | 63,3 | 17 | 86,7 |
| calendrier | 1,2 | 22,6 | 62,5 | 14 | 86,4 |
| reference-api | 1,9 | 22,8 | 61,3 | 13 | 86 |
| doublons | 1 | 22 | 62,2 | 16 | 85,2 |
| comparer | 1,1 | 22,8 | 61 | 13 | 84,9 |
| versions | 0,8 | 22,3 | 60,4 | 14 | 83,4 |
| suivi-retour | 0,8 | 21,7 | 56,6 | 11 | 79 |
| 404 | 1 | 21,7 | 9,9 | 9 | 32,5 |
| anilist | 0,9 | 16,6 | 12,4 | 9 | 29,9 |
| offline | 1,9 | 0 | 4,4 | 2 | 6,4 |
| index | 0,9 | 0 | 0,1 | 1 | 1 |
