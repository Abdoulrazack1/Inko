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
| En cours (2026-12-26) | 133 | 129 | 154 | 162 | 153 | 153 | 111 | 142 |

## Aujourd'hui, page par page

Plafond : 165 Ko. Une page qui grossit de plus de 3 % arrête la CI.

| Page | HTML | Styles | Scripts | Fichiers | Total |
|---|--:|--:|--:|--:|--:|
| chapitre | 1,2 | 34,4 | 126,7 | 49 | 162,3 |
| serie | 1,3 | 32,1 | 121 | 34 | 154,4 |
| lecture | 1 | 32,3 | 119,7 | 33 | 152,9 |
| bibliotheque | 4,2 | 30,8 | 117,4 | 36 | 152,5 |
| import | 1,1 | 25,6 | 119,1 | 24 | 145,8 |
| parametres | 18,3 | 28,4 | 95,3 | 26 | 141,9 |
| downloads | 2,4 | 25,2 | 110 | 24 | 137,5 |
| accueil | 2,4 | 27,5 | 102,8 | 34 | 132,6 |
| catalogue | 2,9 | 26,5 | 99,7 | 29 | 129,1 |
| localreader | 1,7 | 30,3 | 85,9 | 22 | 117,9 |
| stats | 1,1 | 24,8 | 88,7 | 26 | 114,6 |
| recherche | 1,6 | 25,6 | 84 | 24 | 111,2 |
| sources | 2,4 | 25,8 | 82,6 | 22 | 110,8 |
| notes | 2,4 | 29,8 | 75,3 | 22 | 107,5 |
| profil | 4,9 | 25,7 | 73,6 | 17 | 104,2 |
| ecouter | 0,9 | 22,5 | 79 | 19 | 102,4 |
| systeme | 1,4 | 23,6 | 76,2 | 18 | 101,2 |
| auteur | 1,1 | 27 | 72,4 | 23 | 100,4 |
| bienvenue | 3,1 | 23,6 | 73,2 | 20 | 100 |
| liste | 1,1 | 24,3 | 70,3 | 20 | 95,6 |
| collection-detail | 0,7 | 25,1 | 69,6 | 18 | 95,5 |
| notifications | 2,2 | 23,2 | 69,8 | 18 | 95,2 |
| genre | 1 | 25,9 | 66,7 | 18 | 93,7 |
| tomes | 0,9 | 24,1 | 68,1 | 17 | 93,1 |
| tendances | 1,4 | 23,3 | 67,7 | 16 | 92,5 |
| profils | 1 | 27,7 | 63,7 | 15 | 92,4 |
| collections | 2,5 | 25,4 | 64,3 | 17 | 92,1 |
| clubs | 0,8 | 23 | 67,6 | 16 | 91,4 |
| historique | 1,1 | 23,6 | 66,7 | 18 | 91,4 |
| confidentialite | 5,3 | 22,8 | 63,1 | 14 | 91,2 |
| aide | 1,4 | 23,2 | 65,5 | 15 | 90,1 |
| suivi | 1,5 | 24,3 | 63,6 | 15 | 89,4 |
| connexion | 2 | 22 | 65,3 | 14 | 89,3 |
| demenager | 2,4 | 23,6 | 63,2 | 14 | 89,3 |
| u | 1 | 24,1 | 63,9 | 17 | 89 |
| parcours | 0,8 | 22,6 | 65 | 17 | 88,4 |
| calendrier | 1,2 | 22,7 | 64,2 | 14 | 88,1 |
| reference-api | 1,9 | 22,8 | 62,9 | 13 | 87,6 |
| doublons | 1 | 22 | 63,8 | 16 | 86,9 |
| comparer | 1,1 | 22,9 | 62,6 | 13 | 86,6 |
| versions | 0,8 | 22,3 | 62 | 14 | 85,1 |
| suivi-retour | 0,8 | 21,7 | 58,2 | 11 | 80,7 |
| 404 | 1 | 21,7 | 9,9 | 9 | 32,6 |
| anilist | 0,9 | 16,6 | 12 | 9 | 29,5 |
| offline | 1,9 | 0 | 4,4 | 2 | 6,4 |
| index | 0,9 | 0 | 0,1 | 1 | 1 |
