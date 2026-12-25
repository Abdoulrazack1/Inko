# Inko — Notice légale et politique d'utilisation

## Nature du projet

Inko est un **framework de lecture** — un cadre logiciel qui charge des
extensions de sources. Le code distribué **n'héberge, ne reproduit et ne
met à disposition aucune œuvre** : ni image de planche, ni texte de
chapitre, ni fichier de contenu. Seule exception, le décor de l'application :
six estampes et planches japonaises du domaine public, listées plus bas.

### Ce que la distribution contient réellement

Une version antérieure de ce document affirmait que « le core ne contient
aucune source par défaut ». C'était inexact, et le dire importe : une
notice légale approximative est pire qu'une notice absente, parce qu'elle
ressemble à une déclaration trompeuse.

Les distributions (installeur Windows, APK Android) **embarquent le code
des extensions** — des fichiers d'une trentaine de kilo-octets qui
décrivent *comment interroger* un site : quelles URL appeler, comment lire
la réponse. Ce sont des instructions d'accès, pas du contenu. Aucune œuvre
n'y figure, et aucune n'est téléchargée avant qu'un utilisateur ne demande
explicitement une lecture.

Chaque extension est vérifiée par empreinte SHA-256 avant exécution, sur
le poste comme sur le téléphone : ce qui s'exécute est exactement ce qui a
été publié, et rien d'autre.

### Qui effectue les requêtes

Lorsqu'une source est utilisée, la requête part **au nom de
l'utilisateur**, depuis son matériel, vers un serveur tiers qu'il a choisi
d'interroger — exactement comme le ferait un navigateur ouvert sur le même
site. Les réponses transitent sans copie persistante, sauf téléchargement
hors-ligne demandé explicitement, qui reste sur l'appareil.

⚠ **Depuis l'application Android en mode autonome**, ces requêtes partent
directement du téléphone : l'adresse IP visible des sites est donc celle
de l'utilisateur, et non celle d'un serveur intermédiaire. Voir la page de
confidentialité.

## Responsabilité de l'utilisateur

L'utilisateur est seul responsable :

1. Du choix des extensions qu'il installe.
2. De la légalité des sources accédées par ces extensions dans sa
   juridiction.
3. De l'usage du contenu obtenu (lecture personnelle, partage, etc.).

L'auteur de Inko et ses contributeurs **ne font aucune réclamation** sur
la légalité d'une extension tierce et **déclinent toute responsabilité**
liée à son installation ou à son utilisation.

## Données personnelles

Inko ne collecte **aucune donnée de télémétrie**. Les seules données stockées
sont :

- Côté serveur (si self-hébergé) : compte utilisateur (email + hash mdp),
  favoris, progression de lecture, listes, commentaires — uniquement pour
  l'utilisateur du compte.
- Côté client (navigateur) : préférences de lecture (mode, zoom),
  acceptation de la présente notice.

Aucune donnée ne quitte le serveur self-hébergé de l'utilisateur, à
l'exception des requêtes API directes vers les serveurs des extensions
qu'il a explicitement activées.

## Marques tierces

Tous les noms de produits, marques et logos cités dans la documentation
ou les extensions appartiennent à leurs propriétaires respectifs et sont
utilisés uniquement à des fins d'identification.

## DMCA / Demandes de retrait

Inko n'héberge aucun contenu copyrighté. Les demandes de retrait DMCA
doivent être adressées aux opérateurs des sites tiers, **pas au projet
Inko**.

## Licence

Voir [LICENSE](./LICENSE) — Apache License 2.0.

### Composants tiers livrés

Chaque version publiée embarque `assets/licences.txt` : la liste de tout ce
qu'elle contient, avec le texte de chaque licence. On la lit dans l'application,
Paramètres › Application › Licences des composants. Elle est écrite à la
construction par `scripts/build/gen-licences.js`, d'après ce qui est réellement
embarqué.

| Composant | Livré dans | Licence |
|---|---|---|
| MariaDB Server (binaires officiels, non modifiés) | installeur Windows | GPL-2.0 — [code source de chaque version](https://archive.mariadb.org/) |
| Node.js | installeur Windows, image Docker | MIT |
| Bibliothèques Rust de la fenêtre (Tauri et ses dépendances) | installeur Windows | MIT, Apache-2.0 et voisines |
| Paquets npm du serveur | installeur Windows, image Docker | MIT pour l'essentiel ; `web-push` est sous MPL-2.0 |
| Capacitor, AndroidX, Conscrypt, Cordova, Firebase Messaging | APK | MIT ou Apache-2.0 |
| Polices Archivo Narrow, Bitter, IBM Plex Sans, Yuji Boku (réduite aux signes des genres) | partout | OFL-1.1 |

### Estampes et planches du décor

Les écrans d'attente, d'accueil et de démarrage montrent des œuvres du domaine
public, recadrées. Les reproductions viennent du Metropolitan Museum of Art
(New York), qui les publie sous [CC0](https://www.metmuseum.org/policies/image-resources).

| Fichier (`web/assets/img/scenes/`) | Œuvre | Numéro au Met |
|---|---|---|
| `vague.webp` | Katsushika Hokusai, *Sous la vague au large de Kanagawa*, vers 1830-1832 | [JP1847](https://www.metmuseum.org/art/collection/search/45434) |
| `oies.webp` | Utagawa Hiroshige, *Pleine lune à Takanawa*, vers 1831 | [JP1313](https://www.metmuseum.org/art/collection/search/45293) |
| `pont.webp` | Utagawa Hiroshige, *Le quai aux bambous, pont Kyōbashi*, 1857 | [JP1548](https://www.metmuseum.org/art/collection/search/53682) |
| `prunier.webp` | Suzuki Harunobu, *Femme admirant un prunier en fleur la nuit*, vers 1766 | [JP1506](https://www.metmuseum.org/art/collection/search/41057) |
| `planche-guerrier.webp` | Katsushika Hokusai, *Hokusai Manga*, volume 15, 1878 | [JIB83](https://www.metmuseum.org/art/collection/search/57390) |
| `planche-lecteurs.webp` | Katsushika Hokusai, *Manji-ō sōhitsu gafu*, 1843 | [2013.875](https://www.metmuseum.org/art/collection/search/78765) |

L'écran de démarrage d'Android (`estampe_*`, `demarrage_icone*`) et la fenêtre
d'attente de l'application PC reprennent la vague et le pont. Les widgets d'Android
(`widget_*.webp`) reprennent la vague, les oies, le prunier et les deux planches.

### Bibliothèques tierces copiées dans le dépôt

Servies depuis `web/assets/vendor/` (la CSP de l'application interdit les scripts externes,
et l'APK doit fonctionner sans réseau). Chacune garde sa licence, dont l'en-tête est
conservé dans le fichier.

| Fichier | Bibliothèque | Licence |
|---|---|---|
| `qrcode.min.js` | qrcode-generator 2.0.4 — Kazuhiko Arase | MIT |
| `anime4k/x2-debruite.js` | Anime4K v3.2, poids du réseau « Upscale Denoise CNN x2 (VL) » — bloc97, tirés de anime4k-webgpu 1.0.0 | MIT |
| `three.min.js` | three.js r147 — Three.js Authors | MIT |
| `jszip.min.js` | JSZip 3.10.1 — Stuart Knightley | MIT ou GPLv3 (au choix ; utilisée sous MIT) |
| `pdf.min.js`, `pdf.worker.min.js` | PDF.js — Mozilla Foundation | Apache 2.0 |
