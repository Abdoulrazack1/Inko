# Extensions Mihon (SRC-13)

Mihon et Komikku lisent des dépôts d'extensions. Une extension est un programme Android ; [Suwayomi](https://github.com/Suwayomi/Suwayomi-Server), libre (MPL 2.0), sait la faire tourner sur un ordinateur. Inko s'en sert comme moteur.

## Sur un PC (Windows, macOS, Linux)

**Sources › Extensions Mihon › Installer**, puis l'adresse d'un dépôt et les extensions voulues. Il faut environ 1,2 Go libres pendant l'installation, 500 Mo ensuite, et 300 à 800 Mo de mémoire quand le moteur tourne.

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

## Sur le téléphone

Relié au PC, il voit les mêmes sources et les gère de la même façon. Seul, il garde les sources livrées avec l'application.

## Ce qu'Inko garantit

- **Une version précise**, dont l'empreinte SHA-256 est écrite dans `server/lib/moteur-mihon.js`. Un autre fichier est effacé sans être ouvert.
- **Un moteur privé.** Il n'écoute que sur la machine, avec un mot de passe tiré au hasard.
- **Un arrêt avec Inko**, même si Inko est tué net (`server/lib/gardien-moteur.js`).
- **Aucun dépôt fourni.** Une extension est un programme, avec les droits de ton compte : n'ajoute que des dépôts en qui tu as confiance.
- **Aucun contournement.** Le navigateur intégré de Suwayomi, qui passe les vérifications anti-robot, est coupé. Les sites qui en exigent une ne répondent donc pas.

Le proxy choisi dans **Paramètres › Réseau** vaut pour le moteur. Le DNS chiffré, les hôtes coupés et le relevé des sorties ne le voient pas.

## Changer de version

Reprendre dans `Checksums.sha256` de la publication la taille et l'empreinte des quatre archives, puis laisser le contrôle « Moteur Mihon » (`.github/workflows/moteur-mihon.yml`) l'essayer sur Windows et Linux.
