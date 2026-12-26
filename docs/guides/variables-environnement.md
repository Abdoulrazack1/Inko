# Variables d'environnement du serveur

Toutes les variables que lit `server/` (hors tests). Le contrôle
`node scripts/qualite/verifier-variables.js` (en CI) échoue si le code en lit une
qui n'est pas dans ce document. Les valeurs entre parenthèses sont les défauts.

Modèle à copier : `server/.env.example`. L'application de bureau pose
elle-même ses variables (`APP_VERSION`, `PORT`, `LOCAL_MODE`,
`FRONTEND_DIR`, `INKO_LANCEMENT`, `DB_*`) : rien à régler à la main.

## Base de données

| Variable | Rôle |
|---|---|
| `DB_HOST` | hôte MySQL/MariaDB (`127.0.0.1`) |
| `DB_PORT` | port (`3306`) |
| `DB_USER` | utilisateur (`root`) |
| `DB_PASSWORD` | mot de passe (vide) |
| `DB_NAME` | nom de la base (`inko`) |
| `MIGRATE_TOLERANT` | `1` : une migration en échec est ignorée au lieu d'arrêter les suivantes (dépannage seulement) |
| `MIGRATE_SANS_SAUVEGARDE` | `1` applique une migration non réversible même si la sauvegarde préalable échoue (à éviter) |
| `SEED_DEMO` | `1` : `npm run init-db` crée un compte de démonstration |
| `INKO_EMBEDDED_DB_PORT` | port de la base embarquée de l'app de bureau (`3406`) |
| `INKO_PORTABLE` | `1` : version portable, posée par l'application ; la base embarquée est toujours utilisée et aucune mise à jour ne s'installe |
| `INKO_MARIADB_DIR` | dossier de MariaDB embarquée, s'il n'est pas à l'emplacement livré |
| `INKO_DB_FALLBACK` | posée par le serveur lui-même quand il bascule sur la base embarquée ; à ne pas définir |

## Réseau, accès et sécurité

| Variable | Rôle |
|---|---|
| `PORT` | port HTTP (`8088`) |
| `NODE_ENV` | `production` : CSP, HSTS, messages d'erreur internes masqués |
| `APP_URL` | adresse publique de l'instance (liens des e-mails, origine admise) |
| `INKO_HOTES` | noms d'hôte admis en plus de `APP_URL` et `CORS_ORIGINS`, séparés par des virgules |
| `INKO_LOCAL_ANY_HOST` | `1` : en mode local, accepte n'importe quel nom d'hôte (déconseillé) |
| `CORS_ORIGINS` | origines autorisées à appeler l'API, séparées par des virgules |
| `CORS_ALLOW_ANY` | `1` : toute origine (développement seulement) |
| `TRUST_PROXY` | nombre de mandataires de confiance devant le serveur (Caddy, Nginx) |
| `COOKIE_SECURE` | `1` : cookie de session `Secure` même si la requête arrive en HTTP |
| `DISABLE_CSP` | `1` : la CSP ne bloque plus rien, elle signale seulement dans la console (dépannage) |
| `DISABLE_HSTS` | `1` : coupe HSTS en production |
| `LOCAL_MODE` | `1` : un seul compte local connecté automatiquement (app de bureau) |
| `INSCRIPTIONS` | `fermees` : plus d'inscription libre après le premier compte ; `invitation` : seulement avec un lien d'invitation. Valeur de départ : un administrateur peut changer le mode dans les Paramètres, et ce choix l'emporte |
| `INKO_HTTPS_LOCAL` | `0` : le hub ne répond qu'en http sur son port (par défaut, le même port accepte aussi le https, avec un certificat propre au hub) |
| `INKO_MDNS` | `0` : n'annonce pas le hub sur le réseau local (mDNS) |
| `APP_VERSION` | version de l'app installée ; sa présence signale l'application de bureau |
| `INKO_LANCEMENT` | jeton de lancement que l'écran de démarrage vérifie (posé par l'app de bureau) |

## Comptes et sessions

| Variable | Rôle |
|---|---|
| `JWT_SECRET` | secret de signature des jetons ; sans lui, un secret est tiré au sort et conservé par machine |
| `JWT_EXPIRES` | durée de vie d'un jeton et de sa session (`30d`) |
| `SESSIONS_MAX_PAR_COMPTE` | sessions de navigateur gardées par compte (`10`) |
| `DISABLE_SESSION_PURGE` | `1` : pas de purge quotidienne des sessions |
| `GOOGLE_CLIENT_ID` | connexion avec Google |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | connexion avec un fournisseur d'identité OpenID Connect (Authelia, Authentik, Keycloak…) ; se règle aussi dans Paramètres (CPT-17) |
| `OIDC_NAME`, `OIDC_CREATE` | le nom sur le bouton ; `0` : ne crée pas de compte à la première connexion |
| `ANILIST_CLIENT_ID` | client OAuth AniList (le client intégré sinon) |
| `ANILIST_REDIRECT_URI` | adresse de retour AniList (`http://127.0.0.1:<PORT>/anilist.html`) |

## Limites de débit

| Variable | Rôle |
|---|---|
| `AUTH_RATE_MAX` | échecs de connexion par adresse et par 15 min (`12`) |
| `SEARCH_RATE_MAX` | recherches multi-sources par minute (`30`) |
| `RELAY_RATE_MAX` | appels vers les sources par minute (`180`) |
| `IMG_RATE_MAX` | images relayées par minute (`300`) |
| `API_RATE_MAX` | toutes les requêtes à l'API par minute, en dernier recours (`1200` à distance, dix fois plus en local) |
| `ACCOUNT_WRITE_RATE_MAX` | écritures par session et par minute (`300`) |
| `LOCAL_RATE_FACTOR` | multiplicateur des plafonds pour la boucle locale (`10`) |
| `FAV_SUPPRESSION_MAX` | retraits de favoris à l'unité tolérés d'affilée (`20`) |
| `FAV_SUPPRESSION_FENETRE_MS` | fenêtre de ce décompte (`10000`) |

## Sources et extensions

| Variable | Rôle |
|---|---|
| `EXT_SOURCE` | `distant` : lire le dépôt d'extensions en ligne d'abord (automatique dans l'app installée) |
| `EXT_UPDATE_REF` | branche ou étiquette du dépôt d'extensions à suivre (épinglage manuel) |
| `EXT_ALLOW_MODIFIED` | `1` : charge une extension officielle modifiée localement (développement) |
| `ALLOW_UNVERIFIED_EXTENSIONS` | `1` : installe une extension sans empreinte publiée (déconseillé) |
| `EXT_MEMOIRE_MO` | mémoire d’une extension isolée (dépôt tiers), en Mo (`192`) |
| `EXT_DUREE_MS` | durée maximale d’un appel à une extension isolée, en ms (`45000`) |
| `SOURCE_CONCURRENCY` | appels simultanés vers une même source (`4`) |
| `SOURCE_ESPACEMENT_FOND_MS` | écart minimal entre deux appels de fond (scan des nouveautés) à une même source (`500`, EXT-16) |
| `METRICS_TOKEN` | jeton (16 caractères au moins) qu’un collecteur Prometheus présente en `Authorization: Bearer` pour lire `/api/instance/metrics` ; sans lui, réservé aux administrateurs (OPS-04) |
| `JOURNAL_AILLEURS_ATTENTE_MS` | délai entre une note écrite et son envoi vers le dossier ou Readwise (`30000`) |
| `OPDS_RAFALE_MS` | pause sans demande de page avant de noter où en est une liseuse (`2000`) |
| `NOTIF_SORTANTE_URL` | relaie les notifications des administrateurs vers ntfy, Gotify ou un webhook (FEA-30) |
| `NOTIF_SORTANTE_FORMAT` | `json` (défaut), `ntfy` ou `gotify` |
| `NOTIF_SORTANTE_JETON` | jeton du canal sortant (ntfy : Bearer ; Gotify : clé d’application) |
| `SOURCE_PAUSE_SEUIL` | échecs d’affilée avant de mettre une source au repos (`4`) |
| `SOURCE_PAUSE_MS` | durée de ce repos (`60000`) |
| `SOURCE_META_TTL_MS` | cache des fiches (`900000`) |
| `SOURCE_CHAP_TTL_MS` | cache des listes de chapitres (`300000`) |
| `SOURCE_SEARCH_TTL_MS` | cache des recherches (`600000`) |
| `LIST_FRESH_MS` | âge sous lequel une liste de catalogue (populaires, nouveautés) est servie sans redemander la source (`900000`) |
| `LIST_STALE_MS` | âge au-delà duquel une liste périmée n’est plus servie en attendant la source (`86400000`) |
| `LIST_CACHE_DIR` | dossier de la copie disque des listes de catalogue (`%APPDATA%/Inko/cache-listes`) |
| `SANDBOX_STEP_TIMEOUT_MS` | délai par étape du bac à sable des sources (`20000`) |
| `UPDATES_MEMO_MS` | mémoire du dernier scan de nouveaux chapitres (`1200000`) |
| `COVER_SOURCE_TIMEOUT_MS` | délai par source pour réparer une couverture (`8000`) |
| `COVER_REPAIR_MAX` | couvertures examinées par passe de fond, au démarrage et après chaque scan (`50` ; `0` coupe la passe) |
| `STATS_TZ` | fuseau des statistiques et du journal (`Europe/Paris`) |

## Proxy d'images

| Variable | Rôle |
|---|---|
| `IMG_CACHE_MB` | cache mémoire (`150`) |
| `IMG_DISK_CACHE` | `0` : pas de cache disque |
| `IMG_DISK_CACHE_MB` | cache disque (`512`) |
| `IMG_UPSTREAM_MAX` | téléchargements simultanés vers les sites (`4`) |
| `IMG_TIMEOUT_S` | délai d'un téléchargement (`60`) |
| `IMG_HOTE_SEUIL` | échecs avant de mettre un hôte au repos (`6`) |
| `IMG_HOTE_REPOS_MS` | durée de ce repos (`120000`) |
| `IMG_PROXY_ALLOW` | domaines d'images admis en plus de la liste intégrée |
| `IMG_PROXY_OPEN` | `1` : tout domaine public (déconseillé sur une instance exposée) |

## Données, sauvegardes et fichiers

| Variable | Rôle |
|---|---|
| `BACKUP_DIR` | dossier des sauvegardes (`server/backups`, ou `%APPDATA%\Inko\backups` dans l'app installée) |
| `BACKUP_KEEP` | sauvegardes quotidiennes gardées (`14`) |
| `BACKUP_PASSPHRASE` | chiffre les sauvegardes (l'app installée en tire une au sort) |
| `BACKUP_COPIE_DIR` | copie de chaque sauvegarde hors de la machine (dossier synchronisé, disque externe, partage monté), toujours chiffrée ; sur un serveur, exige `BACKUP_PASSPHRASE` (OPS-03) |
| `BACKUP_WEBDAV_URL`, `BACKUP_WEBDAV_USER`, `BACKUP_WEBDAV_PASSWORD` | copie de chaque sauvegarde sur un WebDAV (Nextcloud, NAS), chiffrée avec `BACKUP_PASSPHRASE` ; se règle aussi dans Paramètres (FEA-05) |
| `BACKUP_S3_URL`, `BACKUP_S3_BUCKET`, `BACKUP_S3_KEY`, `BACKUP_S3_SECRET` | la même copie sur un stockage S3 (Amazon, Scaleway, OVH, Backblaze B2, Cloudflare R2, MinIO) ; passe avant le WebDAV ; se règle aussi dans Paramètres (SAU-04) |
| `BACKUP_S3_REGION`, `BACKUP_S3_PREFIX` | la région, si l'adresse ne la dit pas, et un dossier dans le compartiment |
| `DISABLE_BACKUPS` | `1` : pas de sauvegarde quotidienne |
| `DISQUE_ALERTE_GO`, `DISQUE_ALERTE_POURCENT` | seuil de l'alerte « disque presque plein » envoyée aux administrateurs, au plus une fois par jour : moins de `2` Go libres ou moins de `5` % du disque, sous l'un des dossiers de données (HUB-08) |
| `CONTROLE_SOURCES` | `0` coupe le contrôle quotidien des sources : chaque source installée interrogée une fois par jour, administrateurs prévenus d'une panne nouvelle et du retour (SRC-11) |
| `INKO_UPLOADS_DIR` | dossier des fichiers importés (`server/uploads`, ou `%APPDATA%\Inko\uploads` dans l'app installée) |
| `INKO_LIVRES_DIR` | cache des livres rapportés d’un catalogue OPDS, les 30 derniers (`server/livres`, ou `%APPDATA%\Inko\livres` dans l'app installée) |
| `INKO_MOTEUR_MIHON_DIR` | moteur des extensions Mihon et ses données, environ 500 Mo (`server/moteur-mihon`, ou `%APPDATA%\Inko\moteur-mihon` dans l'app installée) — SRC-13 |
| `INKO_ROMANS_DIR` | extensions de romans LNReader installées (`server/romans`, ou `%APPDATA%\Inko\romans` dans l'app installée) — SRC-14 |
| `INKO_ROMANS_DEPOT` | adresse du catalogue LNReader, pour les essais (le dépôt public par défaut) — SRC-14 |
| `INKO_VOIX_DIR` | voix déjà faites par le moteur du hub, 500 Mo au plus, les moins écoutées partent les premières (`server/voix`, ou `%APPDATA%\Inko\voix` dans l'app installée) |
| `INKO_LOG_DIR` | dossier du journal JSON-lignes du hub, `inko.jsonl` tournant à 2 Mo (`server/journaux`, ou `%APPDATA%\Inko\journaux` dans l'app installée) — API-08 |
| `LOCAL_IMPORT_QUOTA_MB` | quota de fichiers importés par compte |
| `FRONTEND_DIR` | dossier des pages servies (par défaut `web/`). `npm run build:web` en produit une version minifiée dans `dist/web`, celle que livrent l’image Docker et l’app de bureau — PER-01 |

## Mises à jour de l'application de bureau

| Variable | Rôle |
|---|---|
| `UPDATE_TIMEOUT_S` | délai du téléchargement de l'installeur (`3600`) |
| `INSTALLER_ALLOW_UNVERIFIED` | `1` : installe sans signature ni empreinte vérifiée (déconseillé) |

## E-mail et notifications

| Variable | Rôle |
|---|---|
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | serveur d'envoi (réinitialisation du mot de passe, notifications, envoi vers une liseuse) |
| `MAIL_FROM` | expéditeur (à approuver chez Amazon pour écrire à un Kindle) |
| `LISEUSE_PIECE_MO` | poids maximal d'un fichier envoyé à une liseuse, de 1 à 48 Mo (`18`) ; une série plus lourde part en plusieurs courriels |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | clés des notifications web (générées si absentes) |
| `VAPID_SUBJECT` | contact déclaré aux services de notification (`mailto:admin@inko.app`) |
| `FCM_SERVICE_ACCOUNT` | chemin du compte de service Firebase (notifications Android) |
| `PUSH_HOTES` | services de notification admis en plus de la liste intégrée |

## Lues du système

`APPDATA` (dossier de profil Windows) et `USERNAME` ne se règlent pas : le
serveur les lit pour ranger ses données et nommer l'appareil.
