# Contribuer à Inko

Merci de vouloir aider. Ce document dit comment le projet fonctionne — pas des
règles pour le plaisir, juste ce qu'il faut savoir pour que ta contribution
passe sans aller-retours inutiles.

Les échanges suivent le [code de conduite](CODE_OF_CONDUCT.md). Pour signaler
un problème, les modèles d'issue demandent ce qui permet de le résoudre — pour
une source, le rapport du bouton **Essayer** de la page Sources.

## Démarrer

```bash
git clone https://github.com/Abdoulrazack1/Inko.git
cd Inko/server && npm install && npm run init-db
cp .env.example .env        # renseigne au moins DB_* et JWT_SECRET
npm start                   # http://localhost:8088
```

Il te faut **MySQL 8** (ou MariaDB) et **Node 18+**. `curl` doit être dans le
PATH : plusieurs extensions et le proxy d'images s'en servent pour contourner
les empreintes TLS anti-bot. Le serveur te prévient au démarrage s'il manque.

## Le fil d'une PR

Le projet a un seul mainteneur et une CI d'environ dix minutes. Ce rythme se
prête mal aux PR empilées les unes sur les autres : au 14 décembre 2026, vingt-neuf
PR (#344 à #373) attendaient, chacune contenant les précédentes, sans une ligne
au journal des changements. Pour que ça ne se reproduise pas :

1. **Une branche = un sujet, créée depuis `main`** — jamais depuis une autre
   branche de travail. Nom : `feat/…`, `fix/…`, `refactor/…`, `test/…`,
   `docs/…`, `ci/…`, `perf/…`, `chore/…`.
2. **Au plus trois PR ouvertes à la fois.** Fusionner avant d'en commencer une
   quatrième. Une PR qui attend, c'est du travail que personne n'utilise, et un
   conflit de plus à résoudre plus tard.
3. **Le journal se remplit dans la PR**, pas à la publication : une ligne sous
   `## Non publié` dans `CHANGELOG.md` pour tout ce que l'utilisateur voit.
4. **`main` doit toujours pouvoir être publiée.** Quand `## Non publié` a de
   quoi faire une version, on publie (voir `docs/exploitation.md`, § 1),
   plutôt que d'attendre « encore une fonction ».
5. Le workflow *Rappels de PR* signale (sans bloquer) une PR empilée ou sans
   ligne au journal.

## Avant d'ouvrir une PR

```bash
npm run lint                # frontend + service worker
cd server && npm test       # 32 tests ; les tests d'intégration ont besoin de MySQL
```

La CI lance en plus : `npm audit`, un contrôle de syntaxe sur tous les modules
serveur, la vérification que le précache du service worker et les empreintes
d'extensions sont à jour, et un build Docker.

Si tu touches à un asset chargé par une page :

```bash
npm run gen-precache        # met à jour la liste du service worker
```

Si tu ajoutes une page : `npm run gen-meta` (métadonnées de partage).
Si tu touches au schéma de base : la version précédente doit encore tourner
dessus, sinon plus de retour arrière possible. Supprimer ou renommer se fait
en deux versions (voir [docs/exploitation.md](docs/exploitation.md), qui
décrit aussi la publication, les alertes et les retours arrière).
Si tu modifies une extension : `npm run gen-ext-hashes` — **sans ça, la mise à
jour de cette extension sera rejetée** (vérification d'empreinte fail-closed).

## Ce que le projet attend du code

**Vanilla assumé.** Pas de framework, pas de bundler côté front. Chaque module
est une IIFE qui pose ce qu'il expose sur `window.MH` / `window.API`. Ce n'est
pas une dette à rembourser : c'est un choix, pour qu'un fichier ouvert dans un
éditeur soit lisible sans chaîne d'outils.

**L'échappement passe par `MH.esc`.** Jamais de copie locale : le projet en a eu
quatre, dont trois n'échappaient pas le guillemet double — ce qui a produit une
XSS stockée exploitable. Pour une image, `MH.cover(...)` — il échappe *et* route
par le proxy.

**Pas de catch muet.** `no-empty` est une erreur de lint. Si tu avales
volontairement une exception, dis pourquoi en commentaire — le projet a perdu
des heures sur des `ReferenceError` invisibles avalées par des `catch (e) {}`.

**Les commentaires expliquent le POURQUOI.** Le code dit déjà ce qu'il fait. Les
commentaires utiles ici sont ceux qui expliquent une contrainte non évidente :
pourquoi un timeout à 20 s, pourquoi ce repli, quel bug a motivé ce garde-fou.

**Migrations : on ajoute, on ne modifie jamais.** `server/db/migrate.js` est
versionné. Une migration livrée est figée ; toute évolution est une entrée de
plus. Elles doivent être rejouables sans effet de bord.

## Structure

```
assets/js/       modules front, un par page + global.js partagé
assets/css/      styles, variables de thème dans global.css
server/
  controllers/   logique par domaine
  middleware/    auth, sécurité, erreurs
  lib/           utilitaires (cache borné, mailer, sauvegardes…)
  db/            schéma + migrations versionnées
  extensions/    sources chargées au runtime (gitignorées)
extensions-community/   sources de référence, versionnées + hashes.json
scripts-ci/      outils : précache, empreintes, métadonnées, polices, nettoyage
desktop-tauri/   application desktop (Rust + sidecar Node)
```

## Écrire une extension de source

Le contrat est dans `server/lib/source-interface.js` : un objet avec `id`,
`name`, `version`, `type` (`manga` | `novel` | `book`) et les méthodes
`popular`, `latest`, `search`, `getManga`, `getChapters`, plus `getPages`
(images) ou `getText` (texte).

Regarde `extensions-community/mangadex/` (API propre) ou `weebcentral/`
(scraping cheerio) comme modèles. Prévois un **timeout** et un **réessai** : un
site lent ne doit pas figer un scan de bibliothèque entier.

## Signaler un bug

Ouvre une issue avec le modèle **Bug** (ou **Source / extension en panne** si
une source ne répond plus) : il demande ce que tu attendais, ce qui s'est passé,
comment le reproduire, le mode d'exécution et la version.

En participant au projet, tu t'engages à respecter le
[code de conduite](CODE_OF_CONDUCT.md).

Pour une **faille de sécurité**, n'ouvre pas d'issue publique : voir
[SECURITY.md](SECURITY.md).

## Licence

En contribuant, tu acceptes que ton code soit publié sous [Apache-2.0](LICENSE).
