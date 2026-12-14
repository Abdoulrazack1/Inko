# Feuille de route

> **Relevé du 14 décembre 2026.** Ce document décrit un état, pas une règle :
> quand le travail en attente ci-dessous est livré, mettre à jour la section 1
> ou la supprimer. Les règles durables sont dans `CONTRIBUTING.md`
> (« Le fil d'une PR ») et `docs/exploitation.md`.

## 1. Où on en est

- **Dernière version publiée : 2.9.0.** `main` contient la 2.9.0 et le travail
  d'infrastructure (protection de branche, CodeQL, épinglages, surveillance,
  retour arrière, publication en un clic).
- **Vingt-neuf PR sont en attente** (#344 à #373, hors #365). Elles sont
  **empilées** : chacune part de la précédente, et la dernière (#373)
  contient les vingt-huit autres, soit 40 commits. Aucune
  n'a ajouté de ligne au `CHANGELOG.md` : les notes d'une prochaine version
  sont à écrire à partir des titres.
- **Un correctif Windows attend à part** : #365 (6 fichiers). Sur la base
  livrée avec l'application de bureau (MariaDB), la migration 11 échouait
  (`DROP CHECK` n'existe pas dans MariaDB) et la base restait bloquée à cette
  étape. Le même correctif est dans #363, avec en plus l'essai de l'installeur.

## 2. Ce que contient la pile

| Thème | PR |
|---|---|
| **Fonctionnalités** | version précédente depuis Paramètres (#347), copie chiffrée des sauvegardes sur WebDAV (#348), source Wikisource (#364), retirer sa note (#362), réglages de lecture (#366), actions groupées sur les chapitres (#367), export des statistiques et des réglages (#368), listes et notifications (#369), vues enregistrées de la bibliothèque (#370), fiche série modifiable (#371), téléchargements automatiques (#372), heures calmes (#373) |
| **Corrections** | mot de passe atomique (#358), série de jours de lecture (#361), base embarquée Windows (#363, aussi #365), balises `<style>` refusées par la CSP (#353) |
| **Découpage du code** | `global.js` en modules à la demande (#344, #352, #360), lecteur (`chapitre.js`) en modules (#346, #350, #354), poids CSS plafonné (#349) |
| **Tests et CI** | contrat de chaque route (#356), captures de référence (#355), pages critiques essayées pour de vrai (#359), thèmes Android (#351), cache Gradle (#345), installeur essayé pour de vrai (#363) |
| **Documentation** | licences des composants livrés (#357) |

## 3. Comment les faire atterrir

Ordre recommandé, avec ce que chaque étape évite :

1. **#365 d'abord, seule.** Six fichiers, indépendante de la pile. Elle
   répare l'installation sur une machine neuve. Puis publier **2.9.1** :
   *Actions → Publier une version*, d'abord avec *Essai* coché.
2. **Ensuite la pile, en une fois : fusionner #373.** Elle contient les
   autres, donc une seule CI à attendre, et les vingt-huit PR contenues se
   marquent « fusionnées » toutes seules. Avant : relire le diff de #373 par
   thème (le tableau ci-dessus), parce que 40 commits d'un coup se relisent
   moins bien que des PR séparées.
   - *Variante prudente* : fusionner de bas en haut, #344 puis #345… Plus long
     (une CI par PR), mais chaque fusion se défait seule.
   - #363 contient le même changement que #365 : après la fusion de #365,
     git le reconnaît identique, et il n'y a en principe aucun conflit.
3. **Rédiger le `CHANGELOG`** de la 2.10.0 (version mineure : fonctionnalités) avec le tableau de la section 2 comme brouillon, puis
   publier.
4. **Seulement après**, les PR de rangement (#376) : elles déplacent des
   dossiers que la pile modifie, et seraient en conflit avec elle. Le
   déplacement est mécanique : il se refait sur `main` une fois la pile
   fusionnée, alors que l'inverse obligerait à réécrire vingt-neuf branches.

## 4. Ce qui reste avant de faire connaître l'application

La liste est dans [`docs/communication/strategie-lancement.md`](communication/strategie-lancement.md) :
définition de « stable », clé Android de production, décision sur les sources
non officielles, page de présentation, captures et textes à refaire. Les deux
premières sont des prérequis ; les autres peuvent avancer en parallèle de la
2.10.0.
