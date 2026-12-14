# Les sources : quand on les garde, quand on les retire

Inko livre neuf extensions officielles dans `extensions-community/` : chireads,
gutenberg, gutenberg-fr, mangadex, novelbin, novelfull, royalroad, sushiscan,
weebcentral. Ce document fixe **à l'avance** ce qu'on fait d'une source qui tombe, et
ce qu'on répond à un ayant droit, pour ne pas décider dans l'urgence.

## Comment on sait qu'une source est en panne

Le workflow [`sources-health.yml`](../.github/workflows/sources-health.yml) interroge
chaque source tous les lundis et tient **une seule** issue ouverte, « Sources en panne —
vérification hebdomadaire ». Elle se met à jour quand la liste change et se ferme quand
tout répond.

Le rapport distingue deux états, qu'il ne faut pas confondre :

| Signe | Sens | Compte comme cassée ? |
|---|---|---|
| ✖ | la source répond mais ne rend rien d'exploitable, ou une erreur de certificat | oui |
| ⚠ | le runner GitHub est refusé (403, 429, délai) ou reçoit un défi anti-bot | **non** : ces sites bloquent les centres de données |

Un ⚠ ne dit donc rien de l'état réel chez un utilisateur. Seul un ✖ confirmé depuis une
connexion domestique (`node scripts-ci/check-sources.js`) justifie d'agir.

## Les trois états d'une source

| État | Quand | Ce qui change |
|---|---|---|
| **Active** | répond, ou ⚠ seulement | rien |
| **En panne connue** | ✖ confirmé en local | l'issue est ouverte ; on cherche la cause (balisage, certificat, blocage) |
| **Retirée** | voir ci-dessous | l'extension sort du catalogue officiel |

## Quand on retire une source

On retire une source du catalogue officiel dès qu'**une** de ces conditions est vraie :

1. **Un ayant droit le demande** et la demande est recevable (voir la section suivante).
2. **Elle est en panne connue depuis plus de 8 semaines** sans piste de réparation. Une
   source morte donne l'impression d'une application cassée ; mieux vaut dire « retirée »
   que « ne marche pas ».
3. **Elle expose les utilisateurs** : script injecté, redirection vers un site piégé,
   collecte de données.

Une source retirée n'est pas supprimée de l'historique : le retrait passe par une PR
(entrée au `CHANGELOG`, mise à jour de `hashes.json`, resignature si la clé est active,
voir [`signature-extensions.md`](signature-extensions.md)).

À l'inverse, on ne retire **pas** une source seulement parce que le runner GitHub la
voit en ⚠.

## Quand un ayant droit écrit

[`NOTICE.md`](../NOTICE.md) dit qu'Inko n'héberge aucun contenu et renvoie les demandes
de retrait aux opérateurs des sites. C'est exact pour le contenu, mais une extension est
du code **que ce dépôt distribue** : un ayant droit peut légitimement s'adresser au
projet à son sujet.

Procédure à suivre si un message arrive (issue, mail, avis GitHub) :

1. **Accuse réception sous 7 jours**, même si tu ne sais pas encore quoi répondre.
2. **Identifie l'extension visée** et ce qu'elle fait réellement : elle lit des pages
   publiques, elle ne stocke rien côté projet.
3. **Si la demande est précise et plausible**, retire l'extension (PR, version de
   correctif) puis réponds en le disant. Retirer une extension de neuf est peu coûteux ;
   un litige l'est beaucoup plus.
4. **Si la demande est vague ou abusive**, demande les éléments manquants (œuvre,
   adresse, base du droit) avant d'agir. Ne supprime rien sous la pression d'un message
   non vérifiable.
5. Un avis formel (DMCA, mise en demeure) se traite avec de l'aide : GitHub accompagne
   les mainteneurs, et un avis reçu par GitHub arrive aussi dans ta boîte.

Ce qu'on ne fait pas : héberger une copie du contenu pour « contourner » un retrait, ou
laisser entendre qu'Inko est responsable du contenu des sites sources.

## Rappel de ce qui est livré

Une extension officielle doit fonctionner avec `node scripts-ci/essayer-extension.js`
(bouton « Essayer » dans l'application) avant d'entrer au catalogue. Les extensions
tierces installées à la main restent de la responsabilité de leurs auteurs (voir
[`SECURITY.md`](../SECURITY.md)).
