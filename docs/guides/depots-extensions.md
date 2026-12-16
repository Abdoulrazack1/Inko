# Dépôts d'extensions tiers (SRC-02)

Un dépôt tiers publie ses propres extensions, en plus du canal officiel. Une extension est du JavaScript exécuté par le serveur, avec tous ses droits. Les règles sont donc plus strictes que pour le canal officiel, dès le départ.

## Ce qu'Inko vérifie

- **Une adresse en https.** Le http n'est accepté que sur la machine elle-même (`localhost`, `127.0.0.1`).
- **Une signature obligatoire.** Les empreintes (`hashes.json`) doivent être signées par la clé Ed25519 du dépôt. Sans signature valable, rien n'est installé.
- **La clé vue est la clé retenue.** À l'ajout, l'administrateur voit l'empreinte de la clé. L'ajout est refusé si la clé a changé entre l'aperçu et la confirmation. Si le dépôt change de clé plus tard, ses mises à jour sont bloquées, et la page Sources le signale.
- **Des mises à jour liées au dépôt d'origine.** Une extension installée depuis un dépôt ne se met à jour que depuis lui. Un dépôt ne peut pas remplacer une extension officielle, ni une extension d'un autre dépôt.
- **L'intégrité au chargement.** Le fichier installé garde son empreinte. Modifié après coup, il est refusé au démarrage, comme une extension officielle.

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
<adresse>/index.json        { "nom", "cle", "extensions": { "<id>": { "version", "nom", "type" } } }
<adresse>/hashes.json       { "<id>": "<sha256>" }
<adresse>/hashes.json.sig   signature Ed25519 de hashes.json (base64)
<adresse>/<id>/index.js     le code de l'extension
```
