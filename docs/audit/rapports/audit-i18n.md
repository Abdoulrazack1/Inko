# Audit i18n — ce qui reste en français en mode anglais

Relevé du 2026-12-22, sur le paquet `mobile/www`,
interface forcée en anglais (`inko_lang = "en"`), sans hub.

Le dictionnaire `assets/i18n/en.json` compte **2549 entrées** pour
**2904 traductions distinctes**.

> ⚠ **Heuristique, pas verdict.** Une chaîne est signalée si elle porte un
> mot-outil français ou une lettre accentuée. Un titre d’œuvre en français
> serait signalé à tort — les zones qui affichent du contenu de source
> (titres, auteurs, chapitres) sont écartées, mais pas toutes. À trancher
> à l’œil, comme le verdict `INERTE` de l’audit des contrôles.

## Vue d’ensemble

| Page | Chaînes visibles | **Encore en français** |
|---|---|---|
| accueil | 11 | **3** |
| catalogue | 9 | **2** |
| recherche | 6 | **1** |
| bibliotheque | 6 | **1** |
| serie | 8 | **1** |
| chapitre | 7 | **1** |
| lecture | 6 | **0** |
| collections | 8 | **3** |
| collection-detail | 9 | **2** |
| notes | 12 | **4** |
| notifications | 7 | **1** |
| downloads | 10 | **4** |
| import | 18 | **6** |
| localreader | 0 | **0** |
| parametres | 91 | **46** |
| profil | 386 | **7** |
| u | 8 | **1** |
| stats | 414 | **12** |
| sources | 11 | **4** |
| liste | 7 | **2** |
| anilist | 0 | **0** |
| confidentialite | 59 | **22** |
| offline | 1 | **1** |

**102 chaîne(s) distinctes** à traduire.

## Par fréquence — la plus rentable en premier

| Pages | Chaîne | Vue sur |
|---|---|---|
| 18 | Navigation du bas | accueil, catalogue, recherche, bibliotheque, serie, collections … |
| 3 | Retour (Bibliothèque) | collections, downloads, import |
| 2 | Autres services de suivi | parametres, confidentialite |
| 2 | Retour (Mes listes) | collection-detail, liste |
| 2 | Retour (Paramètres) | sources, confidentialite |
| 1 | , ou la langue du texte) ; « Traduire » ouvre le passage sur | confidentialite |
| 1 | , sauf si ton navigateur sait traduire sur l'appareil, auquel cas rien ne part. | confidentialite |
| 1 | : la note moyenne d'une série, ses séries proches et leurs couvertures sont demandées | confidentialite |
| 1 | : outre le site de chaque source, le serveur charge des images depuis leurs hôtes dédiés — pour Weeb Central : | confidentialite |
| 1 | : quand tu ouvres « Titres, auteurs et édition » sur une fiche, | confidentialite |
| 1 | . Active celle que tu veux parcourir : les autres pages s’y adaptent. | sources |
| 1 | . MangaUpdates voit l'adresse du serveur, jamais la tienne. | confidentialite |
| 1 | (dont | confidentialite |
| 1 | (mangas/BD, rangés en CBZ). Ils restent privés sur ton compte. | import |
| 1 | (MyAnimeList, MangaUpdates, Kitsu, Shikimori, Bangumi, MangaBaka) : seulement si tu y connectes ton compte. C'est | confidentialite |
| 1 | (seulement si tu le demandes, dans un roman) : « Définir » ouvre le mot sélectionné sur le Wiktionnaire ( | confidentialite |
| 1 | (si tu relies AniList, ou pour retrouver une couverture disparue : seul le titre ou l'identifiant de l'œuvre part), | confidentialite |
| 1 | /home/moi/BD ou D:\BD | parametres |
| 1 | + Créer une liste | collections |
| 1 | 1er chapitre lu · plus que 1 | stats |
| 1 | Action du balayage vers la droite | parametres |
| 1 | Action du balayage vers la gauche | parametres |
| 1 | Activité sur l’année : aucun chapitre lu pour l’instant. | stats |
| 1 | Afficher cette aide | parametres |
| 1 | Ajouter un objectif | stats |
| 1 | AniList sans compte lié | confidentialite |
| 1 | Autres actions pour MangaDex | sources |
| 1 | Balaie une carte de série vers la gauche ou la droite. L'appui long ouvre toujours le menu complet. | parametres |
| 1 | C'est parti ? | profil |
| 1 | Chapitres, heures ou séries terminées, par semaine, par mois ou par an : ajoute ce que tu veux suivre. | stats |
| 1 | Cherche une série que tu connais, parcours le catalogue de tes sources, ou ouvre tes propres fichiers EPUB, CBZ ou PDF. | accueil |
| 1 | Chercher un compte | parametres |
| 1 | Choisir un code | parametres |
| 1 | Default: Marquer la série comme lue | parametres |
| 1 | Default: Télécharger le prochain chapitre | parametres |
| 1 | Définir et traduire un passage | confidentialite |
| 1 | Disponible avec un PC connecté — Paramètres → Ton PC. | parametres |
| 1 | Écris une entrée ici, ou pendant ta lecture avec le bouton Notes (touche J). | notes |
| 1 | Edit the shortcut: Accélérer le défilement | parametres |
| 1 | Edit the shortcut: Afficher cette aide | parametres |
| 1 | Edit the shortcut: Agrandir la page | parametres |
| 1 | Edit the shortcut: Chapitre précédent | parametres |
| 1 | Edit the shortcut: Défilement automatique | parametres |
| 1 | Edit the shortcut: Lecture aléatoire | parametres |
| 1 | Edit the shortcut: Liste des chapitres | parametres |
| 1 | Edit the shortcut: Ma bibliothèque | parametres |
| 1 | Edit the shortcut: Mes notes de lecture | parametres |
| 1 | Edit the shortcut: Ouvrir ou fermer la musique | parametres |
| 1 | Edit the shortcut: Plein écran | parametres |
| 1 | Edit the shortcut: Poser un signet | parametres |
| 1 | Edit the shortcut: Ralentir le défilement | parametres |
| 1 | Edit the shortcut: Rechercher | parametres |
| 1 | Edit the shortcut: Rechercher dans le chapitre | parametres |
| 1 | Edit the shortcut: Réduire la page | parametres |
| 1 | Edit the shortcut: Réglages de lecture | parametres |
| 1 | Edit the shortcut: Reprendre la lecture | parametres |
| 1 | Edit the shortcut: Toutes les planches | parametres |
| 1 | Effacer mes traces | parametres |
| 1 | Emporter mon apparence | parametres |
| 1 | Emporter ta bibliothèque vers un autre PC ou un autre hub, pas à pas, avec une vérification à l’arrivée | parametres |
| 1 | En mode liseuse, un bref écran noir à chaque page efface les traces de la précédente. | parametres |
| 1 | envoie le titre de l'œuvre à | confidentialite |
| 1 | EPUB · PDF · CBZ · CBR · CB7 · CBT · TXT · Markdown · DOCX — jusqu'à 300 Mo | import |
| 1 | Filtres du catalogue | catalogue |
| 1 | Hôtes d'images des sources | confidentialite |
| 1 | Importer un dossier entier | import |
| 1 | Impossible de joindre Inko pour l'instant. Ce que tu as déjà téléchargé reste consultable : | offline |
| 1 | L'app fonctionne seule. Appairée à ton PC, elle échange bibliothèque, progression, chapitres lus et notes dès qu'il est joignable. | parametres |
| 1 | La répartition par source apparaîtra dès le premier chapitre lu. | stats |
| 1 | le serveur | confidentialite |
| 1 | Les fichiers déjà importés sont passés : relancer le même dossier reprend là où l’import s’était arrêté. | import |
| 1 | Lis ton premier chapitre pour débloquer un badge ! | profil |
| 1 | Liste des chapitres | parametres |
| 1 | MangaDex ne répond pas | accueil |
| 1 | MangaUpdates sans compte lié | confidentialite |
| 1 | Mes autres objectifs | stats |
| 1 | Mes notes de lecture | parametres |
| 1 | Mets une œuvre en favori depuis sa fiche pour la garder sous la main. | profil |
| 1 | Mode liseuse (encre électronique) | parametres |
| 1 | Noir sur blanc, sans animation ni ombre, boutons plus grands. Pour une liseuse Kobo, Boox ou PocketBook. | parametres |
| 1 | par le serveur | confidentialite |
| 1 | Pas encore assez de lectures mesurées pour connaître ton rythme. Il faut au moins 3 jours de lecture dans Inko sur les trois derniers mois. | stats |
| 1 | Pas encore de temps mesuré par série. Il se compte quand tu lis dans Inko. | stats |
| 1 | Plus que 15 chapitres | profil |
| 1 | Pour distinguer réussi, erreur et information si certaines couleurs se confondent pour toi. L'accent ne change pas. | parametres |
| 1 | Pseudo ou adresse e-mail… | parametres |
| 1 | qui leur parle ( | confidentialite |
| 1 | Sections du profil | profil |
| 1 | série annotée | notes |
| 1 | Stations de musique | confidentialite |
| 1 | Statistiques et badges | profil |
| 1 | Sur cet appareil | downloads |
| 1 | Sur le PC : Paramètres › Appareils › Afficher le code, puis scanne-le ici. | parametres |
| 1 | Temps par série, source, genre et auteur | stats |
| 1 | Ton journal est vide | notes |
| 1 | Touche à gauche ou à droite pour tourner les pages. | chapitre |
| 1 | Tu es à jour sur toutes tes séries en cours. | stats |
| 1 | Un bandeau reste affiché tant que le mode est actif, et il survit au redémarrage | parametres |
| 1 | Un code demandé à l’ouverture, sur cet appareil seulement. Il protège d’un regard, il ne chiffre pas la bibliothèque. | parametres |
| 1 | Valise de voyage | downloads |
| 1 | Verrou de l’application | parametres |
| 1 | Vitesse de lecture | stats |

---

## Le détail, page par page

### `accueil.html`

- Cherche une série que tu connais, parcours le catalogue de tes sources, ou ouvre tes propres fichiers EPUB, CBZ ou PDF.
- MangaDex ne répond pas
- Navigation du bas

### `catalogue.html`

- Filtres du catalogue
- Navigation du bas

### `recherche.html`

- Navigation du bas

### `bibliotheque.html`

- Navigation du bas

### `serie.html`

- Navigation du bas

### `chapitre.html`

- Touche à gauche ou à droite pour tourner les pages.

### `lecture.html`

_Rien à signaler._

### `collections.html`

- + Créer une liste
- Navigation du bas
- Retour (Bibliothèque)

### `collection-detail.html`

- Navigation du bas
- Retour (Mes listes)

### `notes.html`

- Navigation du bas
- Ton journal est vide
- série annotée
- Écris une entrée ici, ou pendant ta lecture avec le bouton Notes (touche J).

### `notifications.html`

- Navigation du bas

### `downloads.html`

- Navigation du bas
- Retour (Bibliothèque)
- Sur cet appareil
- Valise de voyage

### `import.html`

- (mangas/BD, rangés en CBZ). Ils restent privés sur ton compte.
- EPUB · PDF · CBZ · CBR · CB7 · CBT · TXT · Markdown · DOCX — jusqu'à 300 Mo
- Importer un dossier entier
- Les fichiers déjà importés sont passés : relancer le même dossier reprend là où l’import s’était arrêté.
- Navigation du bas
- Retour (Bibliothèque)

### `localreader.html`

_Rien à signaler._

### `parametres.html`

- /home/moi/BD ou D:\BD
- Action du balayage vers la droite
- Action du balayage vers la gauche
- Afficher cette aide
- Autres services de suivi
- Balaie une carte de série vers la gauche ou la droite. L'appui long ouvre toujours le menu complet.
- Chercher un compte
- Choisir un code
- Default: Marquer la série comme lue
- Default: Télécharger le prochain chapitre
- Disponible avec un PC connecté — Paramètres → Ton PC.
- Edit the shortcut: Accélérer le défilement
- Edit the shortcut: Afficher cette aide
- Edit the shortcut: Agrandir la page
- Edit the shortcut: Chapitre précédent
- Edit the shortcut: Défilement automatique
- Edit the shortcut: Lecture aléatoire
- Edit the shortcut: Liste des chapitres
- Edit the shortcut: Ma bibliothèque
- Edit the shortcut: Mes notes de lecture
- Edit the shortcut: Ouvrir ou fermer la musique
- Edit the shortcut: Plein écran
- Edit the shortcut: Poser un signet
- Edit the shortcut: Ralentir le défilement
- Edit the shortcut: Rechercher
- Edit the shortcut: Rechercher dans le chapitre
- Edit the shortcut: Reprendre la lecture
- Edit the shortcut: Réduire la page
- Edit the shortcut: Réglages de lecture
- Edit the shortcut: Toutes les planches
- Effacer mes traces
- Emporter mon apparence
- Emporter ta bibliothèque vers un autre PC ou un autre hub, pas à pas, avec une vérification à l’arrivée
- En mode liseuse, un bref écran noir à chaque page efface les traces de la précédente.
- L'app fonctionne seule. Appairée à ton PC, elle échange bibliothèque, progression, chapitres lus et notes dès qu'il est joignable.
- Liste des chapitres
- Mes notes de lecture
- Mode liseuse (encre électronique)
- Navigation du bas
- Noir sur blanc, sans animation ni ombre, boutons plus grands. Pour une liseuse Kobo, Boox ou PocketBook.
- Pour distinguer réussi, erreur et information si certaines couleurs se confondent pour toi. L'accent ne change pas.
- Pseudo ou adresse e-mail…
- Sur le PC : Paramètres › Appareils › Afficher le code, puis scanne-le ici.
- Un bandeau reste affiché tant que le mode est actif, et il survit au redémarrage
- Un code demandé à l’ouverture, sur cet appareil seulement. Il protège d’un regard, il ne chiffre pas la bibliothèque.
- Verrou de l’application

### `profil.html`

- C'est parti ?
- Lis ton premier chapitre pour débloquer un badge !
- Mets une œuvre en favori depuis sa fiche pour la garder sous la main.
- Navigation du bas
- Plus que 15 chapitres
- Sections du profil
- Statistiques et badges

### `u.html`

- Navigation du bas

### `stats.html`

- 1er chapitre lu · plus que 1
- Activité sur l’année : aucun chapitre lu pour l’instant.
- Ajouter un objectif
- Chapitres, heures ou séries terminées, par semaine, par mois ou par an : ajoute ce que tu veux suivre.
- La répartition par source apparaîtra dès le premier chapitre lu.
- Mes autres objectifs
- Navigation du bas
- Pas encore assez de lectures mesurées pour connaître ton rythme. Il faut au moins 3 jours de lecture dans Inko sur les trois derniers mois.
- Pas encore de temps mesuré par série. Il se compte quand tu lis dans Inko.
- Temps par série, source, genre et auteur
- Tu es à jour sur toutes tes séries en cours.
- Vitesse de lecture

### `sources.html`

- . Active celle que tu veux parcourir : les autres pages s’y adaptent.
- Autres actions pour MangaDex
- Navigation du bas
- Retour (Paramètres)

### `liste.html`

- Navigation du bas
- Retour (Mes listes)

### `anilist.html`

_Rien à signaler._

### `confidentialite.html`

- (MyAnimeList, MangaUpdates, Kitsu, Shikimori, Bangumi, MangaBaka) : seulement si tu y connectes ton compte. C'est
- (dont
- (seulement si tu le demandes, dans un roman) : « Définir » ouvre le mot sélectionné sur le Wiktionnaire (
- (si tu relies AniList, ou pour retrouver une couverture disparue : seul le titre ou l'identifiant de l'œuvre part),
- , ou la langue du texte) ; « Traduire » ouvre le passage sur
- , sauf si ton navigateur sait traduire sur l'appareil, auquel cas rien ne part.
- . MangaUpdates voit l'adresse du serveur, jamais la tienne.
- : la note moyenne d'une série, ses séries proches et leurs couvertures sont demandées
- : outre le site de chaque source, le serveur charge des images depuis leurs hôtes dédiés — pour Weeb Central :
- : quand tu ouvres « Titres, auteurs et édition » sur une fiche,
- AniList sans compte lié
- Autres services de suivi
- Définir et traduire un passage
- Hôtes d'images des sources
- MangaUpdates sans compte lié
- Navigation du bas
- Retour (Paramètres)
- Stations de musique
- envoie le titre de l'œuvre à
- le serveur
- par le serveur
- qui leur parle (

### `offline.html`

- Impossible de joindre Inko pour l'instant. Ce que tu as déjà téléchargé reste consultable :
