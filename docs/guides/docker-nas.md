# Installer Inko sur un NAS ou un Raspberry Pi

L'image `ghcr.io/abdoulrazack1/inko` est publiée à chaque version pour deux
architectures : **amd64** (PC, mini-PC, la plupart des NAS Intel ou AMD) et
**arm64** (Raspberry Pi 4 et 5, NAS ARM récents). Docker choisit tout seul la
bonne : la commande est la même partout.

Ce qu'il faut dans tous les cas :

- un système **64 bits** (les Raspberry Pi sous système 32 bits et les NAS ARM
  anciens, en armv7, ne sont pas pris en charge : MySQL 8 n'y existe pas) ;
- **2 Go de mémoire** au moins pour Inko et sa base ;
- le fichier [`docker-compose.yml`](../../docker-compose.yml) du dépôt, et un
  fichier `.env` à côté de lui :

```sh
JWT_SECRET=une-longue-suite-aleatoire     # openssl rand -hex 32
DB_PASSWORD=un-mot-de-passe-solide
INKO_VERSION=2.9.0                        # facultatif : sans lui, la dernière version
```

Inko répond ensuite sur le port **8088** de la machine. Le premier compte créé
sur la page de connexion devient administrateur. Une fois les comptes de la
maison créés, ajoute `INSCRIPTIONS=fermees` au `.env`, ou choisis « Sur invitation » dans
Paramètres, carte « Comptes et signalements », pour envoyer un lien à usage unique.

Les fichiers importés, les sauvegardes et le journal vivent dans des volumes
Docker (`inko-uploads`, `inko-backups`, `inko-journaux`) : ils survivent aux
mises à jour. Mettre à jour, revenir en arrière : voir
[exploitation.md](exploitation.md#docker-côté-hébergeur).

## Synology (DSM 7.2 et suivants)

1. Installe **Container Manager** depuis le Centre de paquets.
2. Dans **File Station**, crée un dossier, par exemple `docker/inko`, et
   dépose-y `docker-compose.yml` et `.env`.
3. Dans Container Manager, **Projet › Créer** : donne un nom, choisis le
   dossier `docker/inko`, puis **Utiliser le docker-compose.yml existant**.
4. Termine l'assistant : le projet télécharge l'image et démarre.
5. Ouvre `http://<adresse-du-nas>:8088`.

Si le port 8088 est déjà pris sur le NAS, change la partie gauche de
`"8088:8080"` dans `docker-compose.yml` (par exemple `"8090:8080"`).

## Unraid

1. Dans **Apps** (Community Applications), installe le greffon
   **Docker Compose Manager**.
2. Dans **Docker › Compose › Add New Stack**, nomme la pile `inko`.
3. **Edit Stack › Compose File** : colle le contenu de `docker-compose.yml`.
   **Env File** : colle le contenu du `.env`.
4. **Compose Up**, puis ouvre `http://<adresse-du-serveur>:8088`.

Pour garder les volumes sur le tableau plutôt que dans l'image Docker,
remplace les volumes nommés par des dossiers, par exemple
`/mnt/user/appdata/inko/uploads:/app/server/uploads`.

## Raspberry Pi (4 ou 5)

1. Installe **Raspberry Pi OS 64 bits** (Raspberry Pi Imager le propose).
   `uname -m` doit répondre `aarch64`.
2. Installe Docker :

   ```sh
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker "$USER"     # puis déconnecte-toi et reconnecte-toi
   ```

3. Dans un dossier avec `docker-compose.yml` et `.env` :

   ```sh
   docker compose pull
   docker compose up -d
   ```

4. Ouvre `http://<adresse-du-pi>:8088`.

Sur une carte SD, la base s'use vite et ralentit : un disque SSD en USB 3 est
nettement préférable pour un hub allumé en permanence.

## Vérifier l'architecture de l'image

```sh
docker image inspect --format '{{.Architecture}}' ghcr.io/abdoulrazack1/inko:latest
```

La réponse doit être celle de la machine (`amd64` ou `arm64`).
