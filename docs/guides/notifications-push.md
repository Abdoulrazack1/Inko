# Notifications de nouveaux chapitres (P2.5)

**Les notifications marchent sans rien configurer.** Firebase est une option
qui les rend plus rapides, pas une condition pour qu'elles existent.

## Deux transports, essayés dans cet ordre

| | Délai | Ce qu'il faut |
|---|---|---|
| **Firebase (FCM)** | quelques secondes | un projet Google, deux fichiers de clés |
| **Veille locale** | 15 minutes au plus | **rien** |

La veille est le repli automatique : le téléphone interroge lui-même votre hub
via `WorkManager`, l'ordonnanceur d'Android. Aucun service tiers, aucun compte,
aucune clé — et pour un lecteur auto-hébergé dont le hub est le PC du salon,
passer par les serveurs de Google pour apprendre qu'un chapitre est arrivé à
trois mètres est une dépendance qu'on peut légitimement refuser.

Les deux lisent la **même** source : les notifications que le hub a déjà
décidé de créer. Il n'y a donc jamais deux logiques de détection qui pourraient
diverger — seulement deux façons de l'apprendre.

Quinze minutes est le minimum imposé par Android, pas un choix de confort : le
demander plus court ne le rend pas plus court, le système l'aligne en silence.

**Rien à faire pour l'activer** : Paramètres → Notifications de nouveaux
chapitres → Activer. Si Firebase n'est pas configuré, la veille prend le relais
et le message le dit.

---

## Si vous voulez la rapidité de Firebase

Il manque alors **deux fichiers de clés**, qui vous appartiennent et que je ne
peux pas créer à votre place : ils sont liés à votre compte Google.

Tant qu'ils sont absents, **rien ne casse**. Le hub le dit une fois au
démarrage, et la veille locale assure le service.

---

## Ce qu'il faut créer

### 1. Le projet Firebase (gratuit)

1. [console.firebase.google.com](https://console.firebase.google.com) → **Ajouter un projet**.
   Le nom n'a pas d'importance ; Google Analytics est inutile ici.
2. Dans le projet : **Ajouter une application** → **Android**.
3. Nom du package : **`app.inko.mobile`**. Il doit correspondre exactement —
   c'est lui qui lie le paquet Android au projet Firebase.
4. Téléchargez le `google-services.json` proposé.

### 2. Poser le fichier côté application

```
android/app/google-services.json
```

Le `build.gradle` le détecte tout seul : présent, il active le greffon Google ;
absent, il l'ignore et le journal de compilation le note. Rien à modifier.

> Ce fichier n'est pas un secret au sens strict — il est embarqué dans chaque
> APK publié — mais il identifie **votre** projet. Il est ignoré par git dans ce
> dépôt : c'est volontaire, pour que le projet reste celui de qui construit.

### 3. La clé du serveur

C'est celle qui autorise le hub à ENVOYER. Elle, en revanche, est un secret.

1. Firebase → ⚙ **Paramètres du projet** → **Comptes de service**
   → **Générer une nouvelle clé privée**. Un fichier JSON est téléchargé.
2. Rangez-le **hors du dépôt**, par exemple `C:\Users\<vous>\inko-fcm.json`.
3. Dans `server/.env` :

```
FCM_SERVICE_ACCOUNT=C:\Users\<vous>\inko-fcm.json
```

Redémarrez le hub. Le message « notifications désactivées » disparaît.

---

## Vérifier que ça marche

1. Sur le téléphone : **Paramètres → Notifications → Activer**.
   Android demande l'autorisation ; elle n'est demandée **qu'à ce moment**, et
   c'est délibéré — une demande au premier lancement se refuse d'un réflexe, et
   Android ne la repose jamais : la fonction serait perdue pour de bon.
2. Le jeton part vers le hub (`POST /api/devices/push-token`) et se range dans
   `device_push_tokens`, rattaché à **l'appareil** et non au compte.
3. Vérification en base :

```sql
SELECT d.nom, t.plateforme, t.created_at
FROM device_push_tokens t JOIN devices d ON d.id = t.device_id;
```

### Sur l'écran verrouillé

Une notification dit ce qu'on lit : c'est une donnée personnelle. Le canal
« Nouveaux chapitres » est créé **privé**, et le hub envoie ses messages en
`visibility: PRIVATE`. Le titre de l'œuvre n'apparaît donc sur l'écran
verrouillé que si la personne autorise le contenu sensible dans les réglages
d'Android (sinon : « Contenu masqué »). Android fige un canal à sa création :
une installation antérieure garde l'ancien réglage, modifiable dans
**Android › Applications › Inko › Notifications**.

### Vers courriel, Discord, Telegram, ntfy, Gotify ou un webhook, par compte

Sur la page **Notifications**, « Recevoir ailleurs » : chacun relie ses canaux
(huit au plus). Relier envoie un essai ; rien n'est gardé s'il n'arrive pas.
Les canaux reçoivent ce que reçoit la cloche, au même moment : heures calmes,
résumé du jour et séries en sourdine s'appliquent. Plusieurs nouveautés
arrivées ensemble font un seul message.

- **Courriel** : demande un serveur SMTP (`SMTP_HOST`…). Un compte écrit à sa
  propre adresse ; la personne qui gère le hub peut en choisir une autre.
- **Telegram** : créer un robot avec @BotFather, lui écrire un message, coller
  son jeton. Inko trouve la conversation.
- **ntfy, Gotify, webhook** : l'adresse est libre. Seule la personne qui gère
  le hub peut viser son réseau local ; les autres comptes, Internet seulement.
- Les liens dans les messages demandent `APP_URL`, l'adresse publique du hub.

### Vers ntfy, Gotify ou un webhook, pour l'instance

Un hub auto-hébergé a souvent déjà son canal de notification. Inko y relaie
les siennes, en plus du Web Push et de FCM :

```
NOTIF_SORTANTE_URL=https://ntfy.sh/mon-sujet-secret
NOTIF_SORTANTE_FORMAT=ntfy          # ou gotify, ou json (webhook, défaut)
NOTIF_SORTANTE_JETON=tk_…           # facultatif
```

Seules les notifications des **administrateurs** partent par ce canal : il
appartient à l'instance et à la personne qui l'a réglé. Sur un hub à
plusieurs comptes, ce que lisent les autres n'y apparaît jamais. Un canal
injoignable ne retarde rien de plus de dix secondes et ne fait rien échouer.

---

## Ce qui a été construit, et pourquoi ainsi

**Le jeton appartient à l'appareil.** Révoquer un téléphone perdu depuis le PC
efface son jeton par cascade. Sans ce lien, l'appareil retiré continuerait de
recevoir les nouveaux chapitres de la bibliothèque de son ancien propriétaire —
ce n'est pas un défaut de confort.

**Le jeton est unique en base.** Google le réattribue à un autre appareil après
une réinstallation ; deux lignes pour un même jeton enverraient chaque
notification en double, et la ligne périmée pointerait vers le mauvais compte.
L'enregistrement reprend donc la ligne existante au lieu d'en ajouter une.

**Un jeton mort est supprimé.** Quand Google répond `UNREGISTERED`,
l'application a été désinstallée. Sans nettoyage, la table grossit de jetons
morts — un par réinstallation — et chaque envoi part vers des adresses qui
n'existent plus.

**Pas de `firebase-admin`.** Le paquet officiel tire une cinquantaine de
dépendances pour, ici, une signature RS256 et deux appels HTTPS. Sur un hub
qu'on installe chez soi, chaque dépendance est une mise à jour de sécurité de
plus à suivre.

**Priorité `normal`, canal `chapitres`.** Un nouveau chapitre n'est pas une
urgence : la priorité haute réveille l'appareil et se paie en batterie. Le canal
dédié permet à l'utilisateur de régler ces notifications séparément dans les
paramètres d'Android, plutôt que de couper Inko en entier.
