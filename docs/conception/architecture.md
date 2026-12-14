# Architecture d'Inko

Ce document ramasse ce que les commentaires du code racontent, fichier par
fichier : qui parle à qui, les quatre parcours qui comptent, et les décisions
qui expliquent la forme du projet. Il décrit la version 2.9 et la pile de
corrections de décembre 2026 ; le détail de chaque choix reste dans le code,
à l'endroit cité.

## Vue d'ensemble

```mermaid
flowchart LR
    subgraph Clients
        W["Application Windows<br/>(Tauri, WebView2)"]
        N["Navigateur<br/>(hub auto-hébergé)"]
        A["Application Android<br/>(Capacitor)"]
    end

    subgraph Hub["Hub — server/ (Node 22, Express 5)"]
        R["routes/index.js<br/>/api et /api/v1"]
        AU["middleware/auth.js<br/>jeton + session en base"]
        C["controllers/*<br/>bibliothèque, lecture, sources"]
        X["extensions/loader.js<br/>sources (cheerio, axios, curl)"]
        P["image.controller.js<br/>proxy d'images + cache disque"]
        T["tâches de fond<br/>scan des nouveautés, sauvegardes,<br/>couvertures, purges"]
    end

    DB[("MySQL / MariaDB<br/>embarquée si aucune base")]
    S["Sites sources<br/>(WeebCentral, MangaDex, SushiScan…)"]

    W -- "sidecar local" --> R
    N --> R
    A -- "synchronisation quand le PC répond" --> R
    A -. "seul : stockage local + sources embarquées" .-> S
    R --> AU --> C
    C --> DB
    C --> X --> S
    P --> S
    T --> DB
    T --> X
```

| Pièce | Où | Ce qu'elle fait |
|---|---|---|
| Pages | `web/*.html`, `web/assets/js/`, `web/assets/css/` | JavaScript sans framework ni étape de build. `api.js` parle au hub, `global.js` porte les outils communs (`MH.*`), une page = un module. `service-worker.js` garde la coquille hors ligne. |
| Hub | `server/` | Express. `app.js` monte les en-têtes de sécurité, le CORS, les plafonds, puis `routes/index.js`. Il sert aussi les pages, sur **liste blanche** (`lib/fichiers-publics.js`). |
| Base | `server/db/` | `schema.sql` pour une base neuve, `migrate.js` pour la faire évoluer : migrations numérotées, rejouables, appliquées dans l'ordre des versions, sauvegarde avant toute migration non réversible. |
| Sources | `extensions-community/`, copiées dans `server/extensions/` | Un module par site : `popular`, `search`, `getManga`, `getChapters`, `getPages` ou `getText`. Empreintes (`hashes.json`), changelog, fixtures de contrat. |
| Application Windows | `desktop-tauri/` | Fenêtre WebView2, serveur Node en *sidecar*, MariaDB réduite embarquée. Installeur NSIS. |
| Application Android | `android/`, `mobile/`, `web/assets/js/hub.js`, `moi-local.js`, `synchro.js`, `sources-embarquees.js` | Autonome : stockage local et sources interrogées par le téléphone ; se synchronise avec le PC quand il est joignable. |
| Auto-hébergement | `Dockerfile`, `docker-compose.yml`, `deploy/` (Caddy) | Hub et base en conteneurs, Caddy en frontal TLS. |

## Les parcours qui comptent

### Lire un chapitre

```mermaid
sequenceDiagram
    participant P as chapitre.html
    participant H as Hub
    participant E as Extension
    participant I as Proxy d'images
    participant S as Site source
    P->>H: GET /api/sources/:id/chapters/:cid/pages
    H->>E: getPages(cid) — file d'attente par source (ordonnanceur.js)
    E->>S: page du chapitre (axios ou curl)
    E-->>H: adresses des planches
    H-->>P: liste des pages
    loop chaque planche
        P->>I: GET /api/img?url=…
        I->>I: hôte autorisé ? IP vérifiée (anti-SSRF)
        I->>S: curl, Referer et User-Agent de l'hôte
        I-->>P: octets contrôlés (vraie image), cache mémoire + disque
    end
    P->>H: PUT /api/me/progress/:mangaId (position, appareil)
```

Une source qui échoue plusieurs fois de suite est mise en pause
(`lib/source-health.js`), et l'interface propose de chercher l'œuvre ailleurs.
Les listes de l'accueil sont servies depuis la dernière réponse connue, puis
rafraîchies derrière (`lib/listes-cache.js`).

### Vérifier les nouveaux chapitres

`lib/updates.js`. Le scan de fond passe toutes les 4 h, pour chaque compte
dont l'intervalle est écoulé. Le scan lancé depuis la bibliothèque, lui, est
un travail suivi (`lancerScan`, `etatScan`, `annulerScan`). Il commence par les
séries en cours, reprend un scan interrompu sans tout refaire (marqueur dans
`app_settings`), et s'arrête sur demande. Les nouveautés deviennent des
notifications (cloche, Web Push, FCM pour Android). Après chaque scan, une
passe répare les couvertures absentes ou mortes
(`lib/reparation-couvertures.js`).

### Appairer un téléphone

1. Sur le PC, `POST /api/devices/pair-code` : un code à usage unique, valable
   2 minutes, affiché avec un QR.
2. Le téléphone envoie le code à `POST /api/devices/pair`. Il reçoit un jeton
   d'appareil, révocable dans les Paramètres.
3. Le hub s'annonce en mDNS (`_inko._tcp`, `lib/annonce-mdns.js`) avec son
   identité (`lib/identite-hub.js`). Un téléphone qui ne retrouve plus le PC
   à l'adresse mémorisée (nouveau bail DHCP) le retrouve ainsi. Il refuse un
   autre hub qui aurait repris l'adresse.
4. `/api/health` annonce aussi le contrat d'API (`lib/contrat-api.js`). Un
   écart affiche « mets l'app à jour » plutôt qu'une page cassée.

### Mettre à jour l'application de bureau

`controllers/update.controller.js` télécharge l'installeur (avec reprise) et
vérifie son empreinte. Il fait une **sauvegarde de la base** avant de lancer
l'installeur. Au démarrage suivant, les migrations s'appliquent et
`lib/integrite-base.js` vérifie les tables.

## Les décisions

**JavaScript sans framework ni build.** Les pages sont servies telles quelles,
par le hub, par Tauri et dans l'APK : un seul code, aucune chaîne d'outils à
maintenir pour l'afficher. La contrepartie, ce sont les conventions tenues à la
main (`MH.*`, un module par page) et des tests qui chargent les pages dans
jsdom.

**Une base embarquée plutôt qu'un prérequis.** L'application de bureau doit
marcher sur un PC sans environnement de développement. `lib/embedded-db.js`
utilise un MySQL qui répond déjà, sinon démarre la MariaDB livrée avec
l'installeur.

**`curl` pour parler aux sites.** Plusieurs sites filtrent l'empreinte TLS de
Node. `curl` passe là où `axios` est refusé. C'est une dépendance d'exécution
vérifiée au démarrage (`server.js`). Le proxy d'images s'en sert aussi, en
revérifiant chaque redirection.

**Le miroir local.** La bibliothèque est recopiée dans le navigateur
(`storage.js`, `cacheLibrary`). Une séance déconnectée, ou un hub injoignable,
affiche encore la bibliothèque en lecture seule au lieu d'une page vide.

**Le téléphone est un pair, pas un terminal.** Depuis l’app Android 1.4 (hub 2.8.2), l’APK lit et
écrit dans son propre stockage, interroge lui-même les sources qu'il sait
exécuter, et rejoue ses modifications vers le PC quand il le retrouve
(`synchro.js`). Les routes du serveur sont idempotentes pour que rejouer soit
sûr.

**Les sources sont des modules signés par empreinte.** Une extension installée
doit correspondre à l'empreinte publiée dans `extensions-community/hashes.json`.
Chaque source a une fixture de contrat
(`test/fixtures/extensions/`) qui distingue une panne du site d'une panne du
code.

**Rien ne se perd sans filet.** Un retrait passe par une corbeille de 30 jours.
Une sauvegarde est faite avant un gros retrait, une mise à jour, une migration
non réversible, un import ou une restauration. Un import est tout ou rien.

## Pour aller plus loin

- Variables d'environnement : [`variables-environnement.md`](../guides/variables-environnement.md)
- Référence de l'API : `server/openapi.json` (généré par `scripts/build/gen-openapi.js`)
- Écrire une source : [`extensions-community/README.md`](../../extensions-community/README.md)
- Audit en cours : [`AUDIT-2026-11-24.md`](../audit/AUDIT-2026-11-24.md)
