# Audit de l’application mobile

Relevé du 2026-12-24, sur le paquet `mobile/www` tel qu’il part dans l’APK,
dans un Chromium piloté à **375×812**, tactile, EULA écartée.

> ⚠ Les appels aux sources échouent dans ce contexte : sans `CapacitorHttp`,
> CORS les bloque. **Un conteneur vide ici ne prouve pas qu’il l’est sur
> l’appareil.** Les constats de mise en page, eux, valent partout.

## Vue d’ensemble

| Page | Débordements | Cibles < 44 px | Chevauchements | Conteneurs vides | Images cassées |
|---|---|---|---|---|---|
| Accueil | 5 | 1 | 10 | 0 | 0 |
| Catalogue | 10 | 1 | 10 | 0 | 0 |
| Recherche | 0 | 1 | 10 | 0 | 0 |
| Bibliothèque | 1 | 1 | 9 | 0 | 0 |
| Fiche de série | 0 | 1 | 9 | 0 | 0 |
| Lecteur | 0 | 1 | 0 | 0 | 0 |
| Lecteur de roman | 0 | 1 | 0 | 0 | 0 |
| Collections | 0 | 1 | 9 | 0 | 0 |
| Détail d’une collection | 0 | 1 | 9 | 0 | 0 |
| Journal de lecture | 0 | 1 | 9 | 0 | 0 |
| Notifications | 3 | 1 | 9 | 0 | 0 |
| Téléchargements | 0 | 1 | 9 | 0 | 0 |
| Fichiers importés | 0 | 1 | 10 | 0 | 0 |
| Lecteur de fichier | 0 | 1 | 10 | 0 | 0 |
| Paramètres | 0 | 1 | 10 | 0 | 0 |
| Profil | 11 | 1 | 9 | 0 | 0 |
| Statistiques | 0 | 1 | 9 | 0 | 0 |
| Sources | 3 | 1 | 10 | 0 | 0 |
| Liste | 0 | 1 | 10 | 0 | 0 |
| Profil public | 0 | 1 | 10 | 0 | 0 |
| Retour AniList | 0 | 0 | 0 | 0 | 0 |
| Confidentialité | 3 | 1 | 9 | 0 | 0 |
| Hors ligne | 1 | 0 | 0 | 0 | 0 |

**Totaux** — débordements : 37 · cibles trop petites : 21 · chevauchements : 180 · conteneurs vides : 0

---

## Le détail, page par page

### Accueil — `accueil.html`

`Inko — Accueil` · 70 contrôles · 1 `h1` · 1 `main`

**Débordements horizontaux (5)** — la page mesure 375 px pour 375 disponibles :

- `img.img-arrivee` dépasse de **11 px** (largeur 398 px)
- `span.ev-carte` dépasse de **4 px** à gauche
- `img.img-arrivee` dépasse de **4 px** à gauche
- `span.ev-carte` dépasse de **4 px** (largeur 187 px)
- `img.img-arrivee` dépasse de **4 px** (largeur 187 px)

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (10)** — l’un des deux est inatteignable :

- `a.chemin` × `a` sur 87×18 px
- `a.chemin` × `button#inkoConsentOk` sur 295×31 px
- `a.chemin` × `a.mnav-item` sur 47×50 px
- `a.chemin` × `a.mnav-item` sur 63×50 px
- `a.chemin` × `a.mnav-item` sur 63×50 px
- `a.chemin` × `a.mnav-item` sur 63×50 px
- `a.chemin` × `a.mnav-item` sur 63×50 px
- `a.chemin` × `button#mnavMore` sur 47×50 px
- `a.chemin` × `button#inkoConsentOk` sur 295×5 px
- `a.chemin` × `button.itr-dot` sur 31×44 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Catalogue — `catalogue.html`

`Inko — Catalogue` · 100 contrôles · 1 `h1` · 1 `main`

**Débordements horizontaux (10)** — la page mesure 375 px pour 375 disponibles :

- `button.quick-filter-btn` dépasse de **135 px** (largeur 142 px)
- `button.quick-filter-btn` dépasse de **280 px** (largeur 137 px)
- `button.quick-filter-btn` dépasse de **418 px** (largeur 130 px)
- `button.quick-filter-btn` dépasse de **511 px** (largeur 85 px)
- `button.quick-filter-btn` dépasse de **606 px** (largeur 87 px)
- `button.quick-filter-btn` dépasse de **712 px** (largeur 98 px)
- `button.quick-filter-btn` dépasse de **813 px** (largeur 93 px)
- `button.quick-filter-btn` dépasse de **933 px** (largeur 113 px)
- `button.quick-filter-btn` dépasse de **1039 px** (largeur 97 px)
- `button.quick-filter-btn` dépasse de **1201 px** (largeur 154 px)

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (10)** — l’un des deux est inatteignable :

- `button.view-btn` × `button.itr-later` sur 21×34 px
- `button.view-btn` × `button.itr-later` sur 44×34 px
- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Recherche — `recherche.html`

`Inko — Recherche` · 64 contrôles · 1 `h1` · 1 `main`

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (10)** — l’un des deux est inatteignable :

- `button` × `button.itr-later` sur 80×5 px
- `button` × `button.itr-skip` sur 40×5 px
- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Bibliothèque — `bibliotheque.html`

`Inko — Bibliothèque` · 86 contrôles · 1 `h1` · 1 `main`

**Débordements horizontaux (1)** — la page mesure 375 px pour 375 disponibles :

- `button.lib2-tab` dépasse de **147 px** (largeur 159 px)

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (9)** — l’un des deux est inatteignable :

- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `button#mnavMore` × `button.btn` sur 47×40 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Fiche de série — `serie.html`

`Inko — Série` · 49 contrôles · 0 `h1` · 1 `main`

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (9)** — l’un des deux est inatteignable :

- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `button#mnavMore` × `button.btn` sur 47×40 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Lecteur — `chapitre.html`

`Inko — Lecture` · 36 contrôles · 2 `h1` · 1 `main`

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Lecteur de roman — `lecture.html`

`Inko — Lecture` · 36 contrôles · 1 `h1` · 1 `main`

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Collections — `collections.html`

`Inko — Mes listes` · 52 contrôles · 1 `h1` · 1 `main`

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (9)** — l’un des deux est inatteignable :

- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `button#mnavMore` × `button.btn` sur 47×40 px

**Erreurs de console** :

- `Failed to load resource: the server responded with a status of 404 (Not Found)`
- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Détail d’une collection — `collection-detail.html`

`Inko — Liste` · 46 contrôles · 1 `h1` · 1 `main`

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (9)** — l’un des deux est inatteignable :

- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `button#mnavMore` × `button.btn` sur 47×40 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Journal de lecture — `notes.html`

`Inko — Journal de lecture` · 64 contrôles · 1 `h1` · 1 `main`

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (9)** — l’un des deux est inatteignable :

- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `button#mnavMore` × `button.btn` sur 47×40 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Notifications — `notifications.html`

`Inko — Notifications` · 65 contrôles · 1 `h1` · 1 `main`

**Débordements horizontaux (3)** — la page mesure 375 px pour 375 disponibles :

- `button.puce` dépasse de **6 px** (largeur 89 px)
- `button.puce` dépasse de **106 px** (largeur 92 px)
- `button.puce` dépasse de **207 px** (largeur 93 px)

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (9)** — l’un des deux est inatteignable :

- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `button#mnavMore` × `button.btn` sur 47×40 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Téléchargements — `downloads.html`

`Inko — Téléchargements` · 66 contrôles · 1 `h1` · 1 `main`

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (9)** — l’un des deux est inatteignable :

- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `button#mnavMore` × `button.btn` sur 47×40 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Fichiers importés — `import.html`

`Inko — Mes fichiers` · 57 contrôles · 1 `h1` · 1 `main`

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (10)** — l’un des deux est inatteignable :

- `button#imChoisirDossier` × `a` sur 87×10 px
- `button#imChoisirDossier` × `button#inkoConsentOk` sur 295×16 px
- `a.chemin` × `a.mnav-item` sur 47×56 px
- `a.chemin` × `a.mnav-item` sur 63×56 px
- `a.chemin` × `a.mnav-item` sur 63×56 px
- `a.chemin` × `a.mnav-item` sur 63×56 px
- `a.chemin` × `a.mnav-item` sur 63×56 px
- `a.chemin` × `button#mnavMore` sur 47×56 px
- `a.chemin` × `button.itr-dot` sur 31×44 px
- `a.chemin` × `button.itr-dot` sur 25×44 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Lecteur de fichier — `localreader.html`

`Inko — Mes fichiers` · 56 contrôles · 1 `h1` · 1 `main`

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (10)** — l’un des deux est inatteignable :

- `button#imChoisirDossier` × `a` sur 87×10 px
- `button#imChoisirDossier` × `button#inkoConsentOk` sur 295×16 px
- `a.chemin` × `a.mnav-item` sur 47×56 px
- `a.chemin` × `a.mnav-item` sur 63×56 px
- `a.chemin` × `a.mnav-item` sur 63×56 px
- `a.chemin` × `a.mnav-item` sur 63×56 px
- `a.chemin` × `a.mnav-item` sur 63×56 px
- `a.chemin` × `button#mnavMore` sur 47×56 px
- `a.chemin` × `button.itr-dot` sur 31×44 px
- `a.chemin` × `button.itr-dot` sur 25×44 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Paramètres — `parametres.html`

`Inko — Paramètres` · 249 contrôles · 1 `h1` · 1 `main`

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (10)** — l’un des deux est inatteignable :

- `a.set-som-groupe` × `button.itr-later` sur 80×26 px
- `a.set-som-groupe` × `button.itr-skip` sur 93×26 px
- `a.set-som-groupe` × `button.itr-later` sur 80×10 px
- `a.set-som-groupe` × `button.itr-skip` sur 93×10 px
- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Profil — `profil.html`

`Inko — Profil` · 76 contrôles · 1 `h1` · 1 `main`

**Débordements horizontaux (11)** — la page mesure 375 px pour 375 disponibles :

- `a.sidebar-nav-item` dépasse de **15 px** (largeur 102 px)
- `a.sidebar-nav-item` dépasse de **112 px** (largeur 93 px)
- `span.sidebar-nav-icon` dépasse de **47 px** (largeur 16 px)
- `svg` dépasse de **47 px** (largeur 16 px)
- `circle` dépasse de **43 px** (largeur 8 px)
- `path` dépasse de **43 px** (largeur 7 px)
- `a.sidebar-nav-item` dépasse de **256 px** (largeur 140 px)
- `span.sidebar-nav-icon` dépasse de **144 px** (largeur 16 px)
- `svg` dépasse de **144 px** (largeur 16 px)
- `rect` dépasse de **141 px** (largeur 11 px)
- `path` dépasse de **138 px** (largeur 5 px)

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (9)** — l’un des deux est inatteignable :

- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `button#mnavMore` × `button.btn` sur 47×40 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Statistiques — `stats.html`

`Inko — Statistiques` · 67 contrôles · 1 `h1` · 1 `main`

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (9)** — l’un des deux est inatteignable :

- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `button#mnavMore` × `button.btn` sur 47×40 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Sources — `sources.html`

`Inko — Sources` · 86 contrôles · 1 `h1` · 1 `main`

**Débordements horizontaux (3)** — la page mesure 375 px pour 375 disponibles :

- `select#bfLangue` dépasse de **171 px** (largeur 177 px)
- `select#bfContenu` dépasse de **318 px** (largeur 138 px)
- `select#bfSante` dépasse de **468 px** (largeur 143 px)

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (10)** — l’un des deux est inatteignable :

- `button.source-ouvrir` × `button#inkoConsentOk` sur 87×7 px
- `button.source-ouvrir` × `a.mnav-item` sur 33×23 px
- `button.source-ouvrir` × `a.mnav-item` sur 25×23 px
- `button.source-ouvrir` × `button.itr-dot` sur 13×11 px
- `button.source-ouvrir` × `button.btn` sur 33×12 px
- `button.btn` × `a.mnav-item` sur 45×28 px
- `button.btn` × `button#mnavMore` sur 35×28 px
- `button.btn` × `button.btn` sur 79×12 px
- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Liste — `liste.html`

`Inko — Liste partagée` · 50 contrôles · 1 `h1` · 1 `main`

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (10)** — l’un des deux est inatteignable :

- `a.btn` × `button.itr-later` sur 13×7 px
- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `button#mnavMore` × `button.btn` sur 47×40 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Profil public — `u.html`

`Inko — Profil public` · 50 contrôles · 1 `h1` · 1 `main`

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (10)** — l’un des deux est inatteignable :

- `a.btn` × `button.itr-later` sur 80×25 px
- `a.btn` × `button.itr-skip` sur 15×25 px
- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Retour AniList — `anilist.html`

`Inko — Connexion AniList` · 3 contrôles · 1 `h1` · 1 `main`

Rien à signaler.


### Confidentialité — `confidentialite.html`

`Inko — Confidentialité` · 57 contrôles · 1 `h1` · 1 `main`

**Débordements horizontaux (3)** — la page mesure 375 px pour 375 disponibles :

- `a.puce` dépasse de **158 px** (largeur 151 px)
- `a.puce` dépasse de **305 px** (largeur 139 px)
- `a.puce` dépasse de **405 px** (largeur 92 px)

**Cibles tactiles sous 44 px (1)** :

- 87×18 — « En savoir plus » (`a`)

**Contrôles qui se recouvrent (9)** — l’un des deux est inatteignable :

- `a.mnav-item` × `button.itr-dot` sur 40×39 px
- `a.mnav-item` × `button.itr-dot` sur 12×39 px
- `a.mnav-item` × `button.itr-dot` sur 14×39 px
- `a.mnav-item` × `button.itr-dot` sur 25×39 px
- `a.mnav-item` × `button.btn` sur 8×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `a.mnav-item` × `button.btn` sur 63×40 px
- `button#mnavMore` × `button.btn` sur 47×40 px

**Erreurs de console** :

- `Failed to load resource: net::ERR_TUNNEL_CONNECTION_FAILED`


### Hors ligne — `offline.html`

`Inko — Hors ligne` · 4 contrôles · 1 `h1` · 1 `main`

**Débordements horizontaux (1)** — la page mesure 375 px pour 375 disponibles :

- `svg` dépasse de **4 px** (largeur 380 px)

