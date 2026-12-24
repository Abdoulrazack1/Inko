# Expérience d'Inko — rapport

Produit par `scripts/qualite/sondes/strategie-ux.js`. Relevés d'expérience : 2026-12-24 06:30 ; campagne générale : 2026-12-24 06:33 (UTC).

## Note d'ensemble : 85 / 100

Une note mesure ce que les sondes savent voir, pas la qualité ressentie : elle sert à comparer deux états et à ordonner le travail. Calcul : voir `STRATEGIE-UX.md`.

Cible : 85 pour chaque dimension. Au-dessous, à travailler d'abord : Réponse et états, Cohérence du design, Téléphone et tailles d’écran, Fluidité ressentie.

| Dimension | Note | Cible | Écart | Familles de défauts | Sondes manquantes |
|---|---:|---:|---:|---:|---|
| Réponse et états | 65 | encore 20 | · | 6 | · |
| Cohérence du design | 76 | encore 9 | · | 10 | · |
| Téléphone et tailles d’écran | 77 | encore 8 | · | 7 | · |
| Fluidité ressentie | 81 | encore 4 | · | 8 | · |
| Hiérarchie et lisibilité | 88 | atteinte | · | 5 | · |
| Mots et langue | 89 | atteinte | · | 5 | · |
| Efficacité des gestes | 90 | atteinte | · | 3 | · |
| Accessibilité | 94 | atteinte | · | 4 | · |
| Rendu et images | 97 | atteinte | · | 1 | · |
| Se repérer et revenir | 98 | atteinte | · | 2 | · |

## Pages, de la plus abîmée à la mieux tenue

| Page | Note | Familles | dont graves |
|---|---:|---:|---:|
| systeme.html | 65 | 9 | 1 |
| recherche.html | 76 | 7 | 0 |
| reference-api.html | 80 | 4 | 1 |
| bienvenue.html | 84 | 5 | 0 |
| sources.html | 86 | 6 | 0 |
| import.html | 88 | 4 | 0 |
| u.html | 88 | 4 | 0 |
| versions.html | 88 | 4 | 0 |
| catalogue.html | 89 | 3 | 0 |
| tendances.html | 89 | 3 | 0 |
| serie.html | 90 | 5 | 0 |
| accueil.html | 93 | 3 | 0 |
| notifications.html | 93 | 3 | 0 |
| aide.html | 94 | 2 | 0 |
| collections.html | 94 | 2 | 0 |
| comparer.html | 94 | 2 | 0 |
| connexion.html | 94 | 2 | 0 |
| demenager.html | 94 | 2 | 0 |
| downloads.html | 94 | 2 | 0 |
| index.html | 94 | 2 | 0 |
| notes.html | 94 | 2 | 0 |
| parametres.html | 94 | 2 | 0 |
| suivi.html | 94 | 2 | 0 |
| localreader.html | 94 | 2 | 0 |
| suivi-retour.html | 94 | 2 | 0 |
| chapitre.html | 94 | 2 | 0 |
| lecture.html | 95 | 1 | 0 |
| anilist.html | 95 | 1 | 0 |
| confidentialite.html | 96 | 3 | 0 |
| stats.html | 96 | 3 | 0 |
| ecouter.html | 98 | 2 | 0 |
| profil.html | 98 | 2 | 0 |
| profils.html | 98 | 2 | 0 |
| auteur.html | 99 | 1 | 0 |
| bibliotheque.html | 99 | 1 | 0 |
| calendrier.html | 99 | 1 | 0 |
| clubs.html | 99 | 1 | 0 |
| collection-detail.html | 99 | 1 | 0 |
| doublons.html | 99 | 1 | 0 |
| genre.html | 99 | 1 | 0 |
| historique.html | 99 | 1 | 0 |
| liste.html | 99 | 1 | 0 |
| parcours.html | 99 | 1 | 0 |
| tomes.html | 99 | 1 | 0 |

## Vague 1 — grave et rapide : à faire d'abord (2)

| Famille | Gravité | Effort | Occurrences | Pages | Exemple et geste |
|---|---|:---:|---:|---|---|
| `BTN-ERREUR-CLIC` | haute | S | 1 | reference-api | reference-api.html : clic sur « openapi.jsonPour Postman, Insomnia ou un générateur de clien » → erreur JavaScript |
| `MOB-BARRE-MASQUE` | haute | S | 1 | systeme | systeme.html : en bas de page, des contrôles restent sous la barre fixe — *padding-bottom égal à la hauteur de la barre et à env(safe-area-inset-bottom).* |

## Vague 2 — le reste du grave et les gains faciles (17)

| Famille | Gravité | Effort | Occurrences | Pages | Exemple et geste |
|---|---|:---:|---:|---|---|
| `BTN-MORT` | moyenne | S | 60 | 22 pages | accueil.html : « Réessayer » ne produit aucun effet visible au clic — *Vérifier le gestionnaire : écouteur absent ou jeté par une erreur au chargement ; ou contrôle décoratif à retirer/griser.* |
| `LIEN-ANCRE-MORTE` | moyenne | S | 21 | versions | versions.html : l'ancre #v2.8.2 (« 2.8.2Inko se tient comme une app sur téléphone ») n'existe pas |
| `ANGLAIS-RESTE-FRANCAIS` | moyenne | S | 5 | 5 pages | bienvenue.html en anglais : 1 texte(s) encore en français — *Ajouter les entrées à assets/i18n/en.json ; traduire aussi title, aria-label et placeholder.* |
| `MOB-BOUTON-INERTE` | moyenne | S | 3 | import, localreader, systeme | import.html : 1 bouton(s) sans aucun effet visible au toucher — *Retour immédiat (état, message) sur chaque appui ; retirer les boutons morts.* |
| `LECTEUR-ADRESSE` | moyenne | S | 2 | · | Adresse « chapitre inconnu » : pas de message clair |
| `MOB-PAYSAGE-BARRES` | moyenne | S | 2 | bienvenue, systeme | bienvenue.html en paysage : les barres fixes prennent 222 px sur 390 — *Réduire ou escamoter les barres quand la hauteur manque.* |
| `REF-FONCTION-SANS-ECRAN` | moyenne | S | 1 | · | 7 fonction(s) de l’API cliente qu’aucun écran n’appelle — *Brancher chaque fonction à un écran, ou la retirer.* |
| `ECOUTEURS-APRES-ATTENTE` | moyenne | S | 1 | · | lecture.js : 2 branchement(s) de contrôles APRÈS `const dl = window.Downloads ? await window.Downloads.get(chapterId) : null;` — les boutons sont iner — *Brancher les écouteurs (ils ne dépendent que du DOM statique) AVANT l'attente, ou déléguer l'événement sur le conteneur ; lancer l* |
| `CSS-SELECTEURS-RECENTS` | moyenne | S | 1 | · | 142 sélecteur(s) :is()/:where()/:has() : ignorés par le WebView Android 8 (Chrome 61) — *La règle entière est jetée par un navigateur qui ne connaît pas un sélecteur de la liste ; dupliquer sans :is().* |
| `LARGEUR-CHEVAUCHEMENT` | moyenne | S | 1 | recherche | recherche.html à 360 px : des contrôles se chevauchent |
| `CLAVIER-INATTEIGNABLE` | moyenne | S | 1 | chapitre | chapitre.html : 8 élément(s) cliquable(s) impossibles à atteindre au clavier |
| `FENETRE-ECHAP` | moyenne | S | 1 | lecture | lecture.html : Échap ne ferme pas « Mes notes de lecture » |
| `LECTEUR-TOUCHE-INERTE` | moyenne | S | 1 | · | Mode « double » : la touche PageDown ne fait rien |
| `MOB-CIBLE-40` | moyenne | S | 1 | u | u.html : 4 cible(s) entre 24 et 40 px — *Viser 44 × 44.* |
| `UX-COH-TITRES` | moyenne | S | 1 | · | Le titre principal change de taille ou de graisse selon la page (11 formes) — *Un seul style de titre de page.* |
| `UX-ECR-SANS-TITRE` | moyenne | S | 1 | recherche | recherche.html (bureau) : aucun titre de page visible à l'arrivée — *Un h1 visible qui dit où l'on est.* |
| `UX-COH-BOUTONS` | haute | L | 1 | · | Les boutons prennent 82 formes différentes — *Trois tailles et quatre variantes, un seul composant.* |

## Vague 3 — chantiers moyens (9)

| Famille | Gravité | Effort | Occurrences | Pages | Exemple et geste |
|---|---|:---:|---:|---|---|
| `PAGE-CLS` | moyenne | M | 3 | catalogue, tendances | catalogue.html (bureau) : décalage de mise en page CLS = 0.11 — *Réserver la place (aspect-ratio / min-height) des cartes et images avant leur arrivée.* |
| `CSS-IMPORTANT` | moyenne | M | 2 | · | 26 !important dans web/assets/css/chapitre.css — *Réduire la spécificité en amont ; chaque !important impose le suivant.* |
| `UX-ECR-CONTENU-BAS` | moyenne | M | 2 | anilist, suivi-retour | anilist.html (bureau) : le contenu commence à 445 px, soit 56 % de l'écran — *Réduire les en-têtes, regrouper les filtres, faire remonter le contenu.* |
| `VOL-API-LOURDE` | moyenne | M | 1 | · | GET /api/me/export : 347 Ko compressés avec 10000 favoris — *Pagination ; ne renvoyer que les champs affichés.* |
| `NET-POIDS` | moyenne | M | 1 | systeme | systeme.html : 4076 Ko à analyser au chargement — *Charger à la demande les modules secondaires.* |
| `CSS-LOURDE` | moyenne | M | 1 | · | web/assets/css/global.css pèse 128 Ko (feuille bloquante au rendu) — *Scinder : critique en tête, reste en chargement différé ; retirer les règles mortes.* |
| `UX-COH-CHAMPS` | moyenne | M | 1 | · | Les champs de saisie prennent 26 formes différentes — *Deux tailles de champ.* |
| `UX-ECR-DENSITE` | moyenne | M | 1 | recherche | recherche.html : 46 éléments touchables sur un seul écran de téléphone — *Regrouper dans des menus, agrandir les cibles.* |
| `UX-COH-ESPACEMENT` | moyenne | L | 1 | · | 15 valeurs d'espacement hors de l'échelle — *Ramener chaque valeur au jeton --sp-* le plus proche.* |

## Vague 4 — finitions (23)

| Famille | Gravité | Effort | Occurrences | Pages | Exemple et geste |
|---|---|:---:|---:|---|---|
| `NET-DOUBLON` | basse | S | 39 | 39 pages | accueil.html : 1 lecture(s) d'API demandée(s) plusieurs fois — *Mutualiser la requête (SHARED_GET).* |
| `UX-ECR-IMAGE-FLOUE` | basse | S | 16 | 8 pages | accueil.html (bureau) : image(s) affichée(s) plus grande(s) que leur définition — *Demander la bonne taille de couverture.* |
| `LARGEUR-TEXTE-COUPE` | basse | S | 5 | profils | profils.html à 320 px : texte coupé sans points de suspension |
| `UX-ECR-TAILLES` | basse | S | 5 | confidentialite, stats, systeme, versions | stats.html (bureau) : 8 tailles de texte sur un seul écran — *Quatre ou cinq niveaux suffisent.* |
| `UX-NAV-ORPHELINE` | basse | S | 3 | confidentialite, notifications, reference-api | confidentialite.html : accessible seulement par le pied de page — *Lui donner une place dans la navigation, ou la retirer.* |
| `UX-RED-JARGON` | basse | S | 2 | · | Jargon à l'écran : « API » (1) — *Dire ce que cela change pour le lecteur ; garder le terme technique pour la page Système.* |
| `NET-JS-INUTILE` | basse | M | 5 | 5 pages | ecouter.html : 74 % des 1174 Ko de JavaScript ne servent pas au chargement — *Découper global.js ; import à la demande.* |
| `A11Y-LIEN-EVITEMENT` | basse | S | 1 | · | Pas de lien d'évitement (« Aller au contenu ») — *Premier élément focusable : <a class="skip" href="#main">.* |
| `A11Y-H1` | basse | S | 1 | · | Aucun <h1> dans le HTML statique (peut être rendu en JS) — *Un h1 (même visuellement masqué) donne le repère de page aux lecteurs d'écran.* |
| `CSS-CLASSES-MORTES` | basse | S | 1 | · | 11 classe(s) de web/assets/css/parametres.css jamais référencée(s) (HTML/JS) — *Vérifier les classes composées dynamiquement (préfixe + variable) avant de supprimer.* |
| `I18N-IDENTIQUES` | basse | S | 1 | · | 72 entrée(s) dont la traduction est identique au français |
| `I18N-ORPHELINES` | basse | S | 1 | · | 711 clé(s) de traduction dont le texte français n'apparaît plus dans l'UI — *Reformulation côté FR sans mise à jour du dictionnaire : la traduction est morte en silence.* |
| `PERF-IMG-SANS-DIM` | basse | S | 1 | · | <img> sans width/height ni loading : décalage de mise en page |
| `PERF-POLICES` | basse | S | 1 | · | 28 fichiers de polices (3 familles × graisses × sous-ensembles) — *unicode-range déjà utile ; supprimer les graisses non utilisées (grep font-weight).* |
| `MOB-TEXTE-MINUSCULE` | basse | S | 1 | serie | serie.html : texte sous 11 px — *Plancher à 12 px.* |
| `UX-NAV-PROFONDE` | basse | S | 1 | · | 1 page(s) à plus de deux clics de l'accueil — *Raccourcir le chemin.* |
| `UX-ECR-LIGNE-LONGUE` | basse | S | 1 | sources | sources.html (bureau) : lignes de plus de 95 signes — *max-width: 70ch sur le texte courant.* |
| `PAGE-CIBLES-PETITES` | basse | M | 2 | recherche, sources | recherche.html : 13 cibles tactiles < 24 px — *Zone tactile minimale 44×44 (padding invisible).* |
| `NET-GROS-FICHIER` | basse | L | 6 | · | /assets/js/global.js : 230 Ko, 65 % exécutés au chargement (42 pages) — *Découper par fonction ; ce fichier pèse sur chaque page qui le charge.* |
| `CSS-ZINDEX` | basse | M | 1 | · | Échelle z-index sans règle : 48 valeurs distinctes, max 2147483000 — *Échelle de variables (--z-nav, --z-modale, --z-toast…) ; le violet « par-dessus le bouton » vient de ce genre d'empilement.* |
| `BTN-CIBLE-PETITE` | basse | M | 1 | bienvenue | bienvenue.html : 12 cibles tactiles trop petites (< 32 px) — *Zone tactile ≥ 44×44 (padding ou ::before invisible).* |
| `UX-RED-VOCABULAIRE` | basse | M | 1 | · | Plusieurs mots pour retirer une chose : supprimer (11), retirer (6), effacer (5) — *Fixer un mot par chose dans un lexique, et préciser la nuance quand deux mots sont nécessaires.* |
| `UX-COH-OMBRES` | basse | M | 1 | · | 15 ombres différentes (le projet en définit cinq) — *Utiliser les jetons --e-*.* |

