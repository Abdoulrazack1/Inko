# scripts-ci — les outils du projet

Chaque script se lance depuis la **racine du dépôt** (`node scripts-ci/<dossier>/<script>.js`)
et la plupart ont un raccourci `npm run …` (voir `package.json`).

| Dossier | Rôle | Exemples |
|---|---|---|
| [`build/`](build/) | produire ce qui est livré : front minifié, précache du service worker, métadonnées de partage, OpenAPI, polices, nettoyage, préparation de l'environnement | `build-web.js`, `gen-precache.js`, `gen-meta.js`, `setup-env.js` |
| [`mobile/`](mobile/) | l'application Android : paquet web embarqué, vérification de l'APK et d'Android 8, mesures de démarrage, émulateur | `build-mobile-www.js`, `verifier-apk.js`, `mesure-demarrage.js` |
| [`release/`](release/) | publier une version : numéros, notes, installeur, alertes de surveillance | `release.js`, `verifier-version.js`, `alerte.sh` |
| [`extensions/`](extensions/) | les sources : créer, essayer, signer, empreintes, contrats enregistrés | `nouvelle-extension.js`, `essayer-extension.js`, `gen-ext-hashes.js` |
| [`qualite/`](qualite/) | garde-fous : tests unitaires, couverture, mutations, i18n, CSS mort, en-têtes, variables, audits et [sondes](qualite/sondes/) | `run-unit-tests.js`, `check-i18n.js`, `mutations.js` |

## Règles

- Un script **trouve la racine du dépôt** par `path.join(__dirname, '..', '..')`
  (deux niveaux : dossier de thème, puis `scripts-ci`). En déplacer un impose
  de revoir cette ligne.
- Un script qui fait échouer la CI écrit une ligne `::error::` : c'est ce
  qu'affiche GitHub Actions.
- Un nouveau script va dans le dossier de son **rôle**, pas de son auteur ni de
  sa date. Si aucun ne convient, c'est qu'il en faut un nouveau : en discuter.
