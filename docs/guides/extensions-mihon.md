# Extensions Mihon (SRC-13)

Mihon et Komikku lisent des dépôts d'extensions. Une extension est un programme Android ; [Suwayomi](https://github.com/Suwayomi/Suwayomi-Server), libre (MPL 2.0), sait la faire tourner sur un ordinateur. Inko s'en sert comme moteur.

## Sur un PC (Windows, macOS, Linux)

**Sources › Extensions Mihon › Installer**. Ensuite, **Ajouter le catalogue** ouvre celui qu'utilisent Mihon et Komikku ([Keiyoushi](https://github.com/keiyoushi/extensions)), puis **Installer** devant chaque extension voulue. **Dépôts** sert à le retirer ou à en ajouter d'autres. Inko n'héberge aucune de ces extensions. Il faut environ 1,2 Go libres pendant l'installation, 500 Mo ensuite, et 300 à 800 Mo de mémoire quand le moteur tourne.

Quand une extension existe en plusieurs langues, Inko garde celles que tu lis (langue de l'app, français, anglais). **Gérer › Choisir les sources visibles** change ce choix. 300 sources au plus.

## Docker et NAS

L'image d'Inko est bâtie sur Alpine, où le Java fourni avec Suwayomi ne tourne pas. Lance Suwayomi à côté, puis connecte-le dans **Sources › Mes serveurs** :

```yaml
  suwayomi:
    image: ghcr.io/suwayomi/suwayomi-server:stable
    restart: unless-stopped
    volumes:
      - suwayomi:/home/suwayomi/.local/share/Tachidesk
    networks: [inko]
```

Ajoute `suwayomi:` sous `volumes:`. L'adresse à donner est `http://suwayomi:4567`. Le bouton **Extensions** du serveur ouvre la même feuille que sur PC. Il faut Suwayomi 2.3 ou plus récent.

## Sur le téléphone (Android)

**Relié au PC**, il voit aussi les sources du PC. Leurs extensions s'installent seulement depuis le PC : c'est un programme que le PC exécute, et le hub refuse qu'un appareil relié l'y installe. La page Sources du téléphone gère les siennes.

**Seul**, il charge les extensions lui-même, sans Suwayomi ni PC : **Sources › Extensions Mihon › Parcourir les extensions**, puis **Ajouter le catalogue** et **Installer** devant celles que tu veux. C'est le module `android/moteur-mihon` qui les lit. À savoir :

- Les extensions du téléphone et celles du PC sont distinctes : une série suivie par l'une ne se rouvre pas par l'autre.
- Les réglages propres à une extension ne s'affichent pas encore ; ses valeurs d'origine s'appliquent.
- Avant de charger une extension, Inko vérifie que son certificat est celui qu'annonce son dépôt. Le fichier est ensuite gardé en lecture seule, dans l'espace privé de l'app.
- Une extension a les mêmes droits que l'app sur le téléphone : son espace privé et Internet.

## Ce qu'Inko garantit

- **Une version précise**, dont l'empreinte SHA-256 est écrite dans `server/lib/moteur-mihon.js`. Un autre fichier est effacé sans être ouvert.
- **Un moteur privé.** Sur le PC, il n'écoute que sur la machine, avec un mot de passe tiré au hasard.
- **Un arrêt avec Inko**, même si Inko est tué net (`server/lib/gardien-moteur.js`).
- **Aucun dépôt fourni.** Une extension est un programme, avec les droits de ton compte : n'ajoute que des dépôts en qui tu as confiance.
- **Aucun contournement.** Sur le PC, le navigateur intégré de Suwayomi, qui passe les vérifications anti-robot, est coupé ; sur le téléphone, il n'existe pas. Les sites qui en exigent une ne répondent donc pas.

Le proxy choisi dans **Paramètres › Réseau** vaut pour le moteur. Le DNS chiffré, les hôtes coupés et le relevé des sorties ne le voient pas.

## Changer de version

Reprendre dans `Checksums.sha256` de la publication la taille et l'empreinte des quatre archives, puis laisser le contrôle « Moteur Mihon » (`.github/workflows/moteur-mihon.yml`) l'essayer sur Windows et Linux.

Pour le téléphone, le contrôle « Moteur Mihon — téléphone » (`.github/workflows/moteur-mihon-android.yml`) charge de vraies extensions sur Android 8 et 15, puis suit le parcours entier dans l'app.
