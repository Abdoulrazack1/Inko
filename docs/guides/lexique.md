# Lexique de l'interface

Un même mot pour une même action, partout. Avant de nommer un bouton, un
menu ou un message, vérifier ici (audit UX-02 : « Mettre à jour » désignait
trois actions différentes).

## Verbes d'action

| Verbe | Sens, et seulement celui-là | Exemples |
|---|---|---|
| **Chercher** | demander s’il existe une **nouvelle version** d'une extension ou de l'application | « Chercher une nouvelle version » (Inko), « Chercher des mises à jour d’extensions » |
| **Vérifier** | chercher de **nouveaux chapitres** auprès des sources | « Vérifier les chapitres », « Vérifier les nouveaux chapitres de mes séries », « Vérifier maintenant » |
| **Mettre à jour** | installer une **nouvelle version** d'une extension ou de l'application | « Mettre à jour les extensions », « Installer la nouvelle version » |
| **Actualiser** | **recharger la vue** courante, sans rien demander aux sources | « ↻ Actualiser » (notifications) |
| **Synchroniser** | aligner les données **entre appareils** ou avec un **service lié** | « Synchroniser maintenant », « Synchroniser avec AniList » |
| **Enregistrer** | garder une saisie (note, réglage, nom de liste) | bouton d'une note modifiée |
| **Retirer** | sortir une série de la bibliothèque ou d'une liste (annulable) | « Retirer de la bibliothèque » |
| **Supprimer** | effacer pour de bon (compte, fichier importé, sauvegarde) | « Supprimer mon compte » |

« Rafraîchir » n'est pas employé.

## Noms

| Terme | Désigne |
|---|---|
| **série** | une œuvre suivie ou consultée (manga, roman), quelle que soit sa source |
| **source** | un site interrogé par une extension |
| **extension** | le code qui sait lire une source |
| **bibliothèque** | les séries suivies par le compte |
| **liste** | un regroupement nommé de séries (« collection » dans les adresses) |
| **hub** | l'ordinateur ou le serveur qui fait tourner Inko pour les autres appareils |

## Règles

- Le bouton dit **ce qui va se passer**, pas l'état actuel.
- Un geste destructif dit s'il est **annulable** ; un geste annulable propose « Annuler ».
- L'anglais suit ce lexique (`web/assets/i18n/en.json`) : *Check* (chapitres),
  *Update* (extensions, application), *Refresh* (vue), *Sync* (appareils).
