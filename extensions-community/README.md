# Extensions communautaires

Ce dossier contient des **extensions de référence** pour Inko.

> ⚠️ **AUCUNE extension de ce dossier n'est chargée automatiquement
> par Inko.** Le loader (`server/extensions/loader.js`) ne scanne QUE
> `server/extensions/`. Pour activer une extension présente ici, tu dois
> la **copier manuellement** vers `server/extensions/<id>/`.

## Pourquoi cette séparation ?

Inko adopte le modèle **Mihon strict** : le framework de base est neutre
et ne distribue aucun accès à du contenu tiers. Les extensions communautaires
sont fournies à titre d'**exemple de syntaxe** uniquement.

Tu en es seul·e responsable :

- Vérifie la **légalité** dans ton pays avant utilisation.
- Vérifie les **CGU** du site source — beaucoup interdisent le scraping.
- Les sites tiers peuvent **changer** ou se faire **fermer** à tout
  moment — l'extension cassera silencieusement.
- Beaucoup de sites utilisent **Cloudflare** ou autres protections
  anti-bot ; l'extension peut être bloquée.

## Installation

```bash
# Exemple : installer l'extension MangaDex
cp -r extensions-community/mangadex server/extensions/

# Puis redémarrer le backend
cd server && npm start
```

L'extension apparaît alors dans `GET /api/sources` et dans la page
**Sources** de l'app.

Pour la désactiver : supprime le dossier `server/extensions/<id>/`.

## Extensions disponibles

| ID | Site | Langue | Status | Note |
|---|---|---|---|---|
| `mangadex` | mangadex.org (API) | multi | ✅ Stable | API officielle, scanlations communautaires |
| `sushiscan` | sushiscan.fr | fr | ⚠️ Expérimental | Scraping HTML, peut casser à tout moment |
| `wikisource` | fr.wikisource.org (API) | fr | ✅ Stable | Domaine public, œuvres relues |
| `wikisource-en` | en.wikisource.org (API) | en | 🆕 Nouvelle | Domaine public, œuvres relues |
| `gallica` | gallica.bnf.fr (API) | fr | 🆕 Nouvelle | BD anciennes et livres du domaine public |
| `internet-archive` | archive.org (API) | multi | 🆕 Nouvelle | Livres d’avant 1931, numérisés page par page |
| `weebcentral` | weebcentral.com | en | ✅ Stable | Grand catalogue anglais (HTMX) |

## Développer ta propre extension

Deux commandes suffisent pour démarrer, sans lancer Inko :

```bash
npm run ext:nouvelle -- ma-source --nom "Ma Source" --lang fr --type manga
npm run ext:essayer -- ma-source
```

La première crée un squelette qui rend une œuvre d'exemple, en mémoire : il
passe la seconde tel quel. On remplace ensuite une méthode à la fois.
`ext:essayer` déroule une œuvre, un chapitre, une page, et nomme l'étape qui
échoue ou la forme de réponse que le hub refuserait. `--recherche "titre"`
part d'une recherche, `--dossier` (à la création) travaille hors du dépôt.

⚠️ `ext:essayer` **exécute** le code de l'extension, avec tes droits : ne
l'utilise pas sur un fichier que tu n'as pas lu.

Voir [`../server/lib/source-interface.js`](../server/lib/source-interface.js)
pour le contrat complet, et [`../server/extensions/README.md`](../server/extensions/README.md)
pour un modèle.

**Autocomplétion** : [`extension.d.ts`](extension.d.ts) décrit le même contrat
en types. Aucune étape de build ; en tête de ton `index.js` :

```js
// @ts-check
/** @type {import('../extension').Source} */
module.exports = { id: 'ma-source', name: 'Ma source', version: '1.0.0', /* … */ };
```

L'éditeur complète alors les méthodes et signale une forme de réponse fausse
avant même de lancer le hub. Un test vérifie que ces types restent alignés sur
ce que le hub refuse réellement.

**Les formes de réponse attendues sont données en exemples exécutables** dans
[`../server/extensions/exemples.js`](../server/extensions/exemples.js) : copie
celui de la capacité que tu implémentes, c'est exactement ce que le hub
attend. Le fichier porte aussi des contre-exemples — ce qui sera refusé, et
pourquoi.

Ces exemples ne sont pas de la prose : la suite de tests les fait passer par
le validateur réel (`server/lib/formes-extensions.js`). Si le contrat change,
ils échouent. La documentation ne peut donc pas dériver du code.

### Donner les fichiers d'un livre

Une source de livres peut proposer ses EPUB, PDF, CBZ ou Kindle : la fiche montre
alors « Télécharger le livre », et le fichier peut rejoindre « Mes fichiers ».

```js
async getFiles(id) {
    return { results: [{
        id: 'epub', format: 'epub', label: 'EPUB avec images',
        url: 'https://exemple.org/livre.epub', droits: 'domaine-public',
    }] };
}
```

`droits` est **obligatoire** : `domaine-public`, `libre` (licence libre) ou
`catalogue` (serveur que la personne a connecté elle-même). Sans lui, le hub refuse
le fichier. Ne déclare jamais un fichier dont la source n'annonce pas les droits. Une
extension isolée ne peut donner que des adresses `https` de ses hôtes déclarés.

### Chercher par auteur ou par catégorie

`searchBy: ['title', 'author', 'subject']` dit quels critères l'API du site connaît :
`searchManga` reçoit alors `by`. Sans cette ligne, le hub cherche normalement et trie
les réponses par titre ou par auteur. L'ISBN n'a rien à déclarer : il est traduit en
titre et auteur. `subjectLang: 'en'` demande les catégories en anglais.

## Dépendances optionnelles

Certaines extensions (ex : sushiscan) ont besoin de modules npm
supplémentaires comme `cheerio` ou `node-fetch`. Installe-les dans `server/`
si tu utilises ces extensions :

```bash
cd server
npm install cheerio
```

## Publier une nouvelle version

1. Monte `version` dans l'`index.js` de l'extension.
2. Ajoute dans `changelog.json` une entrée `{ "version", "date", "notes": [...] }`
   qui dit, en phrases simples, ce qui change pour le lecteur. La page Sources
   l'affiche **avant** l'installation ; la CI échoue si elle manque
   (`scripts/extensions/verifier-changelog-extensions.js`).
3. Regénère les empreintes : `npm run gen-ext-hashes`. Sans empreinte publiée,
   l'installation est refusée (et le bouton est désactivé dans la page Sources).
4. Signe les empreintes, si une clé publique est livrée
   (`server/lib/cle-extensions.pem`, voir « Signature des empreintes » plus bas) :
   `EXT_CLE_PRIVEE_FICHIER=<ta clé privée> node scripts/extensions/signer-extensions.js`.
5. Réenregistre sa fixture de contrat, depuis une connexion domestique :
   `npm run ext:enregistrer -- <id>`. Le scénario (populaires → fiche →
   chapitres → pages ou texte → recherche) est joué contre le vrai site, puis
   rejoué hors ligne avant d'être écrit dans `test/fixtures/extensions/<id>.json.gz`.

## Bonne conduite envers les sites (EXT-16)

Le site d'une source est tenu par quelqu'un. Inko s'y tient par construction,
quelle que soit l'extension (`server/lib/ordonnanceur.js`,
`server/lib/source-health.js`) :

- au plus **4 appels simultanés** par source (`SOURCE_CONCURRENCY`) ;
- ce que l'utilisateur attend à l'écran passe d'abord, les tâches de fond
  ensuite ;
- les tâches de fond (scan des nouveautés) gardent **500 ms** au moins entre
  deux appels à une même source (`SOURCE_ESPACEMENT_FOND_MS`) ;
- un « trop de requêtes » (429) fait taire la source, puis espace les appels,
  en respectant `Retry-After` ;
- une source qui échoue quatre fois de suite est mise de côté une minute ;
- le bac à sable n'essaie qu'une œuvre, un chapitre, une page ;
- aucune extension ne remplit de formulaire de connexion, et Inko ne
  contourne pas les pages de vérification anti-robot.

**`robots.txt` n'est pas lu**, et c'est une décision. Ce fichier s'adresse aux
robots d'indexation, qui parcourent un site pour le copier. Inko agit pour une
personne qui lit, comme son navigateur : il ne demande que les pages qu'elle
ouvre, et ses tâches de fond se limitent aux séries de **sa** bibliothèque,
espacées comme ci-dessus. Le User-Agent reste celui d'un navigateur, sauf là
où le site demande explicitement qu'un client s'identifie (MangaDex).

## Tests de contrat hors ligne

`server/test/contrats-extensions.test.js` rejoue chaque fixture **sans réseau**.
Une source **nouvelle** doit arriver avec la sienne (ou une raison écrite dans
`SANS_FIXTURE`), sinon le test échoue.

| `sources-health.yml` (en direct) | contrat (fixture) | où est la panne |
|---|---|---|
| rouge | vert | côté **site** : il a changé, il est tombé, ou il bloque la CI |
| rouge | rouge | côté **code** : l'extension ne lit plus ce qu'elle lisait |

## Signature des empreintes (EXT-15)

`hashes.json` protège contre une source **corrompue** : le serveur refuse un fichier dont l'empreinte SHA-256 ne correspond pas. Il ne protège pas contre un dépôt **compromis**, puisque le même dépôt publie le code et les empreintes.

La signature couvre ce cas. Le mainteneur signe `hashes.json` avec une clé Ed25519 **privée**, qui ne quitte pas sa machine. Le serveur vérifie `hashes.json.sig` avec la clé **publique** livrée dans l'application (`server/lib/cle-extensions.pem`). Une application déjà installée garde sa clé : un attaquant qui pousse dans le dépôt ne sait pas signer.

**Activation** (une fois) :

```sh
node scripts/extensions/signer-extensions.js --generer <dossier HORS du dépôt>
EXT_CLE_PRIVEE_FICHIER=<dossier>/inko-extensions-privee.pem node scripts/extensions/signer-extensions.js
git add server/lib/cle-extensions.pem extensions-community/hashes.json.sig
```

Ensuite, re-signe à chaque `npm run gen-ext-hashes`. La CI (`signer-extensions.js --check`) échoue si la signature ne correspond plus aux empreintes.

- **Avant l'activation** : rien ne change, les empreintes seules sont vérifiées.
- **Après l'activation** : une signature absente ou fausse vaut refus. Aucune extension ne s'installe ni ne se met à jour.
- **Clé privée perdue** : il faut générer une nouvelle paire et publier une version de l'application qui livre la nouvelle clé publique. Les installations existantes ne prendront plus de mises à jour d'extensions avant d'avoir reçu cette version.
- **La clé privée ne va jamais dans la CI** : une CI qui sait signer suffirait à un attaquant qui la compromet.

### La même clé pour les mises à jour de l'app de bureau (DSK-02)

L'installeur et son `SHA256SUMS` sont publiés dans la même release : celui qui peut publier l'un peut publier l'autre. Une fois la clé publique livrée, l'app installée n'accepte l'empreinte que si `SHA256SUMS.sig` la signe. Sinon, seule une signature Authenticode valide peut encore autoriser l'installation.

À chaque release, après la publication par la CI :

```sh
gh release download vX.Y.Z -p SHA256SUMS
EXT_CLE_PRIVEE_FICHIER=<ta clé privée> node scripts/extensions/signer-extensions.js --fichier SHA256SUMS
gh release upload vX.Y.Z SHA256SUMS.sig
```

Entre la publication et la signature, la mise à jour intégrée répond « non vérifiable » et propose de réessayer. Rien n'est installé.
