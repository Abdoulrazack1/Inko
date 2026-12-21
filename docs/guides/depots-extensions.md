# Dépôts d'extensions tiers (SRC-02)

Un dépôt tiers publie ses propres extensions, en plus du canal officiel. Une extension est du JavaScript : celles des dépôts tiers ne tournent donc pas dans le serveur, mais à part (voir « Isolement » ci-dessous). Les règles sont plus strictes que pour le canal officiel, dès le départ.

## Ce qu'Inko vérifie

- **Une adresse en https.** Le http n'est accepté que sur la machine elle-même (`localhost`, `127.0.0.1`).
- **Une signature obligatoire.** Les empreintes (`hashes.json`) doivent être signées par la clé Ed25519 du dépôt. Sans signature valable, rien n'est installé.
- **La clé vue est la clé retenue.** À l'ajout, l'administrateur voit l'empreinte de la clé. L'ajout est refusé si la clé a changé entre l'aperçu et la confirmation. Si le dépôt change de clé plus tard, ses mises à jour sont bloquées, et la page Sources le signale.
- **Des mises à jour liées au dépôt d'origine.** Une extension installée depuis un dépôt ne se met à jour que depuis lui. Un dépôt ne peut pas remplacer une extension officielle, ni une extension d'un autre dépôt.
- **L'intégrité au chargement.** Le fichier installé garde son empreinte. Modifié après coup, il est refusé au démarrage, comme une extension officielle.

## Isolement (SRC-01)

Une extension venue d'un dépôt tourne dans son propre processus Node :

- **Les sites déclarés, et eux seuls.** L'extension exporte `hotes: ['api.exemple.org', '*.cdn.exemple.org']`. Le script de publication les recopie dans `index.json` ; Inko les montre avant l'ajout du dépôt et sur la carte de la source. Toute autre connexion est refusée, quelle que soit la bibliothèque utilisée (axios, http, fetch).
- **Pas d'accès au serveur.** Lecture de son seul dossier et des modules d'Inko ; ni écriture, ni processus, ni « worker » (modèle de permissions de Node).
- **Mémoire et durée bornées.** 192 Mo par défaut (`EXT_MEMOIRE_MO`) et 45 s par appel (`EXT_DUREE_MS`) : au-delà, le processus est arrêté et relancé au besoin.
- **Proxy.** Le proxy choisi dans Paramètres › Réseau s'applique aussi ; l'adresse de remplacement et le DNS chiffré, non.

Les extensions officielles, vérifiées par empreinte et publiées avec Inko, restent dans le serveur.

Retirer un dépôt laisse ses extensions installées, sans mises à jour. On peut ensuite les désinstaller depuis la page Sources.

L'état est gardé dans `depots.json`, dans le dossier des réglages (`INKO_REGLAGES_DIR`).

## Publier un dépôt

```sh
# Une fois : la clé privée, à garder hors de tout dépôt public
node scripts/extensions/publier-depot.js --generer ~/cles-inko

# À chaque changement : une extension par dossier (<id>/index.js)
node scripts/extensions/publier-depot.js ./mon-depot --nom "Mon dépôt" --cle ~/cles-inko/depot-cle-privee.pem
```

Le script écrit `index.json`, `hashes.json` et `hashes.json.sig`, puis affiche l'empreinte de la clé. Publie cette empreinte à côté de l'adresse du dépôt : c'est ce que les administrateurs compareront avant de te faire confiance. Il ne reste qu'à servir le dossier en https, tel quel.

```
<adresse>/index.json        { "nom", "cle", "extensions": { "<id>": { "version", "nom", "type", "hotes" } } }
<adresse>/hashes.json       { "<id>": "<sha256>" }
<adresse>/hashes.json.sig   signature Ed25519 de hashes.json (base64)
<adresse>/<id>/index.js     le code de l'extension
```
