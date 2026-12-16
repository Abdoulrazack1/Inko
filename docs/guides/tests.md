# Les tests d'Inko

Chaque fichier de test prouve quelque chose de précis. Cette page dit quoi, et
quel type de test écrire.

| Classe | Ce qu'elle prouve | Où |
|---|---|---|
| **comportement** | Le code est exécuté ; on regarde ce qu'il fait | `test/unit/<domaine>/`, `server/test/` |
| **base** | Le serveur contre une vraie base MySQL jetable | `server/test/*.db.test.js` |
| **navigateur** | L'application entière, dans Chromium | `test/e2e/` |
| **décision** | Le test lit le code source et fige un choix : un délai, un en-tête, une règle de style | `test/unit/` |

Un test de **décision** empêche de revenir sur un choix. Il ne prouve pas que le
code marche : il reste vert si la fonction est cassée. Il ne remplace donc
jamais un test de comportement.

Pour voir la classe de chaque fichier, et les modules qu'aucun test n'exécute :

```
node scripts/qualite/classer-tests.js --liste
```

## Écrire un test de comportement

- **Une page entière** : `test/helpers/page.js`. `ouvrirPage('bibliotheque.html', { routes })`
  charge la page avec tous ses scripts, face à un serveur simulé. On clique, on
  regarde l'écran et les requêtes envoyées. Les fichiers
  `test/unit/comportement-*.test.js` servent de modèle.
- **Un module seul** : `test/helpers/dom.js`.
- **Une route du serveur** : un fichier `server/test/*.db.test.js`, avec sa propre
  base `inko_test_*`.

## Les règles

1. Corriger un bug, c'est d'abord écrire un test qui échoue sans la correction.
2. Ce test exécute le code dès que c'est possible.
3. Avant de faire confiance à un nouveau test, casser le code exprès : le test
   doit échouer.

## Les modules critiques

Une panne de ces modules fait perdre des données ou bloque l'application.
`test/unit/depot/tests-critiques.test.js` vérifie que chacun garde son test de
comportement.

| Module | Ce qui est essayé | Fichier |
|---|---|---|
| `api.js` | file d'attente hors ligne, reprise | `test/unit/hors-ligne/file-hors-ligne.test.js` |
| `storage.js` | la copie locale de la bibliothèque survit à une réponse vide | `test/unit/bibliotheque/comportement-bibliotheque.test.js` |
| `bibliotheque.js` | affichage, panne, retrait groupé, mise à jour | `test/unit/bibliotheque/comportement-bibliotheque.test.js` |
| `serie.js` | suivre, retirer, hors ligne, progression | `test/unit/bibliotheque/comportement-serie.test.js` |
| `lecture.js` | texte, position, chapitre lu, lecture privée | `test/unit/lecteur/comportement-romans.test.js` |
| `connexion.js` | connexion, inscription, mot de passe oublié | `test/unit/interface/comportement-connexion.test.js` |
| `chapitre.js` | pages, modes, réglages, chapitre suivant | `test/e2e/lecteur-modules.spec.js` |
| `moi-local.js` | les données du téléphone sans ordinateur | `test/unit/mobile/moi-local.test.js` |
| `synchro.js` | échange entre téléphone et ordinateur | `test/unit/hors-ligne/synchro.test.js` |

## Les parcours essentiels

`test/e2e/parcours-essentiels.spec.js` enchaîne, dans un vrai navigateur et
avec le vrai serveur, ce qu'une personne fait le plus souvent : ajouter une
série, la lire, la reprendre à la bonne planche, exporter une sauvegarde,
retirer la série, restaurer la sauvegarde, puis mettre à jour une extension.
Seuls le site de la source et le dépôt d'extensions sont simulés, pour qu'un
site tiers en panne ne fasse pas rougir le test. Le test efface ce qu'il a
écrit dans la base de test.
