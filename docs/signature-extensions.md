# La clé qui signe les extensions et les mises à jour

Ce document dit **où en est la signature**, comment l'activer, ce qu'il faut faire
à chaque version, et que faire si la clé est perdue ou volée. Le code est dans
[`server/lib/signature-extensions.js`](../server/lib/signature-extensions.js) et
[`scripts-ci/signer-extensions.js`](../scripts-ci/signer-extensions.js).

## Pourquoi une signature, alors que les empreintes SHA-256 existent déjà

`extensions-community/hashes.json` protège contre une source **corrompue** : le
serveur refuse une extension dont l'empreinte ne correspond pas. Il ne protège pas
contre un dépôt **compromis** : le même dépôt publie le code et les empreintes, donc
celui qui peut changer l'un change l'autre.

La signature Ed25519 comble ça. Elle est posée par le mainteneur avec une clé
privée qui ne quitte pas sa machine, et vérifiée par chaque application avec une
clé publique livrée avec elle. Quelqu'un qui pousse dans le dépôt après coup ne
change pas la clé des applications déjà installées, et ne sait pas signer.

## État actuel : en sommeil

Aucune clé publique n'est livrée : `server/lib/cle-extensions.pem` n'existe pas, et
`extensions-community/hashes.json.sig` non plus. Tant que c'est le cas, la
vérification est désactivée et seules les empreintes comptent (c'est ce que dit
`SECURITY.md`). **La signature n'est donc pas une protection aujourd'hui.**

## L'activer

À faire une fois, sur ta machine (pas en CI, pas dans le dépôt) :

1. Génère la paire, en écrivant la clé privée **hors du dépôt** :

   ```powershell
   node scripts-ci/signer-extensions.js --generer D:\cles-inko
   ```

   La clé privée (`inko-extensions-privee.pem`) reste dans ce dossier ; la clé
   publique est écrite dans `server/lib/cle-extensions.pem`.
2. **Sauvegarde la clé privée à deux endroits** (gestionnaire de mots de passe et
   clé USB, par exemple). Il n'existe aucun moyen de la recréer.
3. Signe les empreintes :

   ```powershell
   $env:EXT_CLE_PRIVEE_FICHIER = "D:\cles-inko\inko-extensions-privee.pem"
   node scripts-ci/signer-extensions.js
   ```

4. Commite `server/lib/cle-extensions.pem` et `extensions-community/hashes.json.sig`
   dans la même PR. La CI vérifie ensuite que la signature correspond aux
   empreintes (`signer-extensions.js --check`).

**Avant de faire l'étape 4, lis la section suivante** : à partir de là, une version
publiée sans signature casse la mise à jour du bureau.

## À chaque changement d'extension et à chaque version

Une fois la clé livrée, deux fichiers doivent être resignés à la main, parce que la
clé privée ne va jamais en CI (une CI qui sait signer est une CI dont la
compromission suffit, ce que la signature doit justement couvrir) :

- **Quand une extension change** : après `gen-ext-hashes.js`, relance la signature
  (étape 3). Sans cela la CI échoue sur `--check`, et une application installée
  refuserait toute mise à jour d'extension.
- **À chaque version du bureau** : le workflow « Publier une version » crée
  `SHA256SUMS`, mais **ne le signe pas**. Après la publication, télécharge-le, signe-le
  et téléverse le résultat dans la même release :

  ```powershell
  $env:EXT_CLE_PRIVEE_FICHIER = "D:\cles-inko\inko-extensions-privee.pem"
  node scripts-ci/signer-extensions.js --fichier SHA256SUMS
  ```

  Téléverse ensuite `SHA256SUMS.sig` à côté de `SHA256SUMS`. Sans lui, l'application
  ignore l'empreinte (« SHA256SUMS non signé ») et, l'installeur n'étant pas signé
  Authenticode, **refuse la mise à jour**. Ce trou est connu : tant qu'il n'est pas
  automatisé, il faut activer la signature **au moment** d'une version, pas avant.

## Si la clé privée est perdue

Rien ne casse tout de suite : les applications installées gardent la clé publique et
continuent de vérifier les signatures existantes. Mais plus rien de nouveau ne peut
être signé, donc plus de mise d'extension ni de mise à jour du bureau.

1. Génère une nouvelle paire (`--generer` refuse d'écraser : supprime d'abord
   `server/lib/cle-extensions.pem`, dans la PR de rotation).
2. Livre la nouvelle clé publique **dans une nouvelle version de l'application**.
3. Signe les empreintes et `SHA256SUMS` de cette version avec la **nouvelle** clé.

**Conséquence qu'on ne peut pas éviter** : une application déjà installée porte
l'ancienne clé publique. Elle refuse tout ce qui est signé par la nouvelle, y compris
la mise à jour qui lui apporterait cette clé. Ces utilisateurs doivent **réinstaller à
la main** depuis la page des versions. Dis-le dans la note de version.

## Si la clé privée est volée

C'est le même chemin que « perdue », mais avec l'urgence en plus : quelqu'un peut
signer des empreintes pour une extension piégée.

1. Rotation immédiate (les trois étapes ci-dessus) et version de correctif.
2. Publie un avis de sécurité sur le dépôt (Security → Advisories) : qui est concerné,
   depuis quand, et qu'il faut réinstaller à la main.
3. Retire de la release toute extension ou tout `SHA256SUMS` signé depuis la date
   probable du vol.
4. Les mêmes règles que `SECURITY.md` s'appliquent : réponse sous 7 jours.

## À retenir

- La clé privée n'est jamais dans le dépôt ni en CI. `--generer` le refuse.
- Une seule clé, un seul fichier : il n'y a pas de rotation en douceur.
- Tant que `cle-extensions.pem` est absent, rien de tout cela ne s'applique.
