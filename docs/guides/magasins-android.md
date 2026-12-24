# Inko dans les magasins d'applications libres

Inko n'est pas sur le Play Store. Trois chemins mènent à des mises à jour automatiques sans lui.

| Chemin | État | Ce qui manque |
|---|---|---|
| **Obtainium** | prêt | rien : il lit les versions publiées ici |
| **IzzyOnDroid** | fiche prête | une version signée avec la vraie clé, puis une demande d'ajout |
| **F-Droid** | fiche prête, recette en brouillon | la même version signée, puis une demande de fusion chez F-Droid |

## Obtainium

Depuis le téléphone, le lien du [README](../../README.md#android) ajoute Inko avec les bons filtres. À la main : adresse `https://github.com/Abdoulrazack1/Inko`, puis

| Réglage | Valeur | Pourquoi |
|---|---|---|
| Filter Release Titles by Regular Expression | `^Inko Mobile ` | l'ordinateur et le téléphone publient dans le même dépôt |
| Filter APKs by Regular Expression | `^Inko-[0-9.]*\.apk$` | un seul fichier par version |
| Fallback to older releases | activé | la dernière version publiée est souvent celle de l'ordinateur |

Le lien est fabriqué par `node scripts/mobile/lien-obtainium.js`. Si une version change de nom, d'étiquette ou de fichier (`android-release.yml`), un test le signale.

## Avant de demander une place

**La clé d'abord.** La version 1.4.1 est signée avec la clé d'essai d'Android. Une version signée avec la vraie clé ([android-signature.md](android-signature.md)) ne s'installera pas par-dessus : il faudra désinstaller, donc faire une sauvegarde avant. Mieux vaut le faire une fois, avant d'entrer dans un magasin.

F-Droid construit et signe lui-même, sauf si la construction est reproductible. Sa version et celle de GitHub ne se remplacent donc pas l'une l'autre.

## La fiche

`fastlane/metadata/android/` contient ce que lisent F-Droid et IzzyOnDroid, en français et en anglais : `title.txt` (50 signes au plus), `short_description.txt` (80), `full_description.txt` (4 000), `images/icon.png`, `images/phoneScreenshots/` et `changelogs/`.

À chaque version mobile, ajouter `changelogs/<code>.txt` dans les deux langues, 500 signes au plus. Le code vaut `majeure × 10000 + mineure × 100 + correctif`, soit `10401` pour la 1.4.1, sans descendre sous `versionCodeMobile` (`package.json`). Le test `magasins-android.test.js` refuse une version sans ses notes.

Les captures montrent des œuvres inventées : jamais de couverture ni de titre réels.

## Recette F-Droid (brouillon)

Jamais essayée avec `fdroidserver`. À proposer dans [fdroiddata](https://gitlab.com/fdroid/fdroiddata), fichier `metadata/app.inko.mobile.yml`.

```yaml
Categories:
  - Reading
License: Apache-2.0
SourceCode: https://github.com/Abdoulrazack1/Inko
IssueTracker: https://github.com/Abdoulrazack1/Inko/issues
Changelog: https://github.com/Abdoulrazack1/Inko/blob/HEAD/CHANGELOG.md

AntiFeatures:
  NonFreeNet:
    en-US: Some sources read third-party sites.

RepoType: git
Repo: https://github.com/Abdoulrazack1/Inko.git

Builds:
  - versionName: 1.4.1
    versionCode: 10401
    commit: mobile-v1.4.1
    subdir: android/app
    sudo:
      - apt-get update
      - apt-get install -y npm
    init:
      - cd ../..
      - npm ci
      - node scripts/mobile/build-mobile-www.js
      - npx cap sync android
    gradle:
      - yes
    scandelete:
      - node_modules

AutoUpdateMode: Version
UpdateCheckMode: Tags ^mobile-v[0-9.]+$
CurrentVersion: 1.4.1
CurrentVersionCode: 10401
```
