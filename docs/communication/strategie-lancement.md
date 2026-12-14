# Faire connaître Inko — stratégie provisoire

> **Provisoire.** À dérouler quand une version stable existe. D'ici là, rien
> de public : une première impression ratée ne se rattrape pas.
> Point de départ relevé le 14 décembre 2026 : 2 étoiles, environ 70
> téléchargements au total, 34 PR ouvertes.
> Les chiffres cibles sont des paris, pas des promesses : leur rôle est de te
> dire quand changer de plan (§9).

## 1. Le vrai créneau

« Un lecteur de manga de plus » ne se lance pas : Mihon, Komga, Kavita et
Suwayomi existent et sont bons. Inko n'a de raison d'exister que là où ils
laissent un trou. Ce trou, c'est la **combinaison** suivante :

| | Mihon | Komga / Kavita | Suwayomi | **Inko** |
|---|---|---|---|---|
| Fonctionne sur PC | non (Android) | oui, via le navigateur | oui, via le navigateur | **application Windows** |
| Mangas **et** romans | manga | surtout fichiers locaux | manga | **les deux, même étagère** |
| Sources en ligne (extensions) | oui | non | oui | **oui** |
| Ses propres fichiers (EPUB, CBZ, PDF) | limité | oui, c'est leur métier | limité | **oui** |
| Le PC sert de base au téléphone | non | oui | oui | **oui** |
| Compte requis | non | oui (serveur) | non | **non** |
| Lecture audio (synthèse vocale) | non | non | non | **oui, avec reprise au mot près** |

> À vérifier avant de publier un tableau pareil : je l'ai écrit de mémoire sur
> les projets des autres. Un seul « non » faux dans un tableau comparatif suffit
> à faire perdre la confiance d'une communauté. Teste chaque ligne.

**La phrase qui en sort** (à tester, pas à graver) :

> *Mihon pour le PC, avec les romans en plus, et sans serveur à monter.*

Elle est vérifiable, elle s'adresse à quelqu'un qui connaît déjà Mihon, et elle
ne promet que ce que l'application fait.

## 2. Pour qui, précisément

Pas « les lecteurs de manga ». Trois personnes, et un message par personne :

1. **Le lecteur sur PC.** Il lit sur un grand écran, il a cherché « Mihon
   Windows » et n'a trouvé que des émulateurs Android. *Message : une vraie
   application Windows, installée en deux minutes, rien d'autre à configurer.*
2. **Le lecteur de light novels.** Il jongle entre un lecteur de manga, un
   lecteur d'EPUB et un tableur. *Message : la même étagère, la même progression,
   et la voix qui reprend au mot où il s'est arrêté.*
3. **Le self-hosteur.** Il a un NAS, il a essayé Komga, il veut aussi des
   sources en ligne. *Message : une image Docker versionnée, sauvegardes
   nocturnes, procédure de retour arrière documentée.* (`docs/guides/exploitation.md`
   est un argument de vente pour lui, pas seulement un document interne.)

Le premier est le plus nombreux, le troisième est le plus facile à atteindre et
le plus généreux en retours. **Commence par le troisième, vise le premier.**

## 3. Ce qui se démontre en dix secondes

Une communauté ne lit pas une liste de fonctions. Elle regarde un GIF. Cinq
démonstrations à tourner, chacune sous 15 secondes, sans son :

1. **Reprise au pixel près entre deux appareils** : je lis au PC, je ferme, je
   prends le téléphone, ça s'ouvre exactement là. C'est *le* plan d'ouverture.
2. **La voix qui suit le texte** : synthèse vocale d'un chapitre, surlignage du
   mot en cours, minuterie de sommeil, puis reprise au mot près le lendemain.
3. **« Ce que je peux finir ce week-end »** : le filtre de la bibliothèque qui
   classe les séries selon le temps restant.
4. **Glisser un EPUB, un CBZ et un PDF** dans la fenêtre : trois formats, une
   étagère, trois progressions.
5. **La mise à jour et le retour arrière** : un clic pour passer à la version
   suivante, une commande pour revenir. Rassurant, et rare dans ce milieu.

## 4. Les boucles de croissance déjà dans le produit

Le meilleur marketing, c'est qu'un utilisateur satisfait amène le suivant sans
effort. Inko a déjà de quoi le faire. Il faut seulement que ce soit **soigné**.

- **La rétrospective annuelle** (« Inko Wrapped » des lecteurs). Elle est
  générée localement et partageable. Elle tombe en **décembre–janvier**, au
  moment précis où tout le monde partage son année. Si une version stable existe
  à ce moment-là, c'est le meilleur levier de l'année, et il ne revient qu'une
  fois par an.
  - À faire : une carte de partage belle *hors de l'application* (1080×1350),
    une ligne discrète « fait avec Inko » et un lien, **sans donnée personnelle**
    dans le lien, jamais de partage automatique.
- **« Ouvrir dans Inko » depuis un lien de série.** Quelqu'un qui recommande une
  série envoie un lien ; l'autre l'ouvre directement. Ça transforme chaque
  recommandation entre lecteurs en un chemin d'installation.
- **L'appairage par QR code** (PC → téléphone) : le premier contact d'un ami avec
  l'application se fait en trente secondes, sur ton écran. C'est une démo qui se
  fait en personne.
- **Les extensions.** Quelqu'un qui écrit une extension pour sa source préférée
  devient un porte-parole. Une page « Écrire une extension en 30 minutes » vaut
  plus qu'un post.

## 5. Du contenu de démonstration sans risque

Le problème n'est pas que les captures du README sont vieilles : c'est qu'elles
montrent des planches d'un manga sous droits. Le projet qui sort de l'ombre ne
peut pas se présenter avec ça.

- **Pepper&Carrot** (David Revoy, webcomic français, licence Creative Commons
  CC-BY, disponible au format CBZ) : parfait pour les captures, les GIF, et un
  « premier chapitre offert ». C'est en couleur, lisible en défilement vertical
  *et* en pages, et ça n'expose personne à un retrait. *(À vérifier : la licence
  de chaque épisode, et mentionner l'auteur comme la licence l'exige.)*
- **Project Gutenberg et Gutenberg FR** pour montrer le lecteur de romans et la
  synthèse vocale : textes du domaine public, rien à craindre.
- **Une bibliothèque d'accueil** : au premier lancement, l'étagère n'est pas
  vide, elle contient Pepper&Carrot et un classique. Un écran vide est le
  moment où la plupart des gens ferment une application.

## 6. Ce qui bloque, par ordre de gravité

| # | Frein | Pourquoi | À faire |
|---|---|---|---|
| 1 | **Les sources non officielles** | Tachiyomi s'est arrêté en janvier 2024 après des menaces de Kakao Entertainment ; Kotatsu a fermé. Inko embarque cinq extensions vers des sources non officielles (SushiScan, WeebCentral, NovelFull, NovelBin, Chireads). Les promouvoir largement, c'est offrir un motif de retrait du dépôt, donc la perte de tous les utilisateurs d'un coup. | **Décision à prendre.** Recommandation : l'application diffusée largement ne contient que MangaDex, Gutenberg, Royal Road et l'import local. Les autres vivent dans un dépôt d'extensions séparé, que l'utilisateur ajoute lui-même, et dont tu ne parles jamais. C'est le modèle de Mihon. |
| 2 | **La clé Android** | L'APK est signé avec la clé de debug. La changer plus tard oblige tous les utilisateurs à désinstaller puis réinstaller (et à perdre leurs données locales si elles ne sont pas exportées). | **Avant le premier utilisateur.** Voir `docs/guides/android-signature.md`. |
| 3 | **Windows « éditeur inconnu »** | L'installeur n'est pas signé ; SmartScreen fait peur, et c'est le premier écran que voit un nouvel utilisateur. SignPath (signature gratuite open source) a refusé des projets peu connus. | Publier sur **winget** et **Scoop** : des chemins d'installation que les utilisateurs de PC en ligne de commande connaissent et qui évitent l'effet « fichier téléchargé au hasard ». Garder les empreintes SHA-256 publiées. Reprendre la signature quand il y a une base d'utilisateurs. |
| 4 | **Pas de page de présentation** | Le site public (`abdoulrazack1.github.io/Inko`) redirige vers l'interface de l'app, qui a besoin d'un serveur : un curieux arrive sur quelque chose qui ne marche pas. | Une page statique : une phrase, un GIF, un bouton par système, la FAQ. Dans un dossier à part (ex. `site/`), **hors des ~40 contrôles de gabarit** qui parcourent les pages de l'app, avec une racine qui y renvoie. Sans script ni requête vers un tiers : la page promet « sans pistage », elle doit le tenir. FR et EN. |
| 5 | **Textes et captures périmés** | `promo/` décrit un ancien produit à comptes ; le README montre une ancienne interface avec « Déconnexion ». Un lecteur attentif y voit une contradiction avec « sans compte ». | Tout refaire avec le contenu du §5. |
| 6 | **Dépôt en désordre** | 34 PR ouvertes, toutes de toi. | Fusionner ou fermer, et garder quelques issues « bon premier ticket ». |
| 7 | **Détails** | Le sujet GitHub `dwwm` n'a rien à y faire ; le lien de partage n'affiche que le logo. | Retirer le sujet ; ajouter une image 1200×630 dans *Settings → Social preview*. |

## 7. Canaux : un par un, avec l'angle de chacun

On ne poste pas le même texte partout, et on ne poste pas tout le même jour.

| Canal | À qui on parle | L'angle | Piège |
|---|---|---|---|
| **r/selfhosted** | Gens qui ont un serveur et ont testé Komga | « Une alternative à Komga qui lit aussi les romans, avec des sources en ligne ; image Docker versionnée, sauvegardes, retour arrière. » Poste la procédure, pas l'enthousiasme. | Ces gens lisent le Dockerfile. Il doit être propre (il l'est, après les épinglages). |
| **Discord / Reddit FR manga et light novels** | Francophones, souvent sur téléphone | Un message court, une vidéo, « je cherche des testeurs, voilà ce qui ne marche pas encore ». Les gens aident plus quand on admet les défauts. | Pas de promo de sources piratées : règle quasi universelle. |
| **Communauté Mihon** | Gens qui veulent Mihon sur PC | **Ne pas venir en concurrent.** Répondre, honnêtement et en disant que tu es l'auteur, aux gens qui demandent « Mihon sur PC » ou « un équivalent Windows ». | Se faire passer pour un utilisateur neutre : ça se voit toujours et ça détruit tout. |
| **r/LightNovels et communautés de traduction** | Lecteurs de romans, mal servis côté outils | La synthèse vocale avec reprise au mot près, et l'import EPUB. Un seul angle. | Même règle sur les sources. |
| **AlternativeTo, Product Hunt, Show HN** | Curieux, développeurs | Un jour chacun, **après** les canaux précédents, avec du recul sur les bugs trouvés. HN apprécie « local, sans compte, Apache 2.0, voici l'architecture ». | Un lancement raté sur HN ne se rejoue pas : attendre d'être prêt. |
| **Obtainium / IzzyOnDroid / F-Droid** (Android) | Utilisateurs d'applications hors Play Store | Ce sont les chemins naturels de l'écosystème Mihon. Publier un APK signé avec la **clé de production** (frein n°2). | F-Droid a ses propres règles de construction : les lire avant de promettre. |
| **Salons (Japan Expo, conventions locales)** | Public manga francophone | Plutôt qu'un stand : un autocollant ou une carte avec un QR vers la page. Faible effort, aucun risque. | Pas de planche de manga sur le support. |

## 8. Les 90 premiers jours après la version stable

**Semaines 1-2 : fondations.** Freins n°1 à 7 du §6. Contenu de démo, 5 GIF,
page de présentation, winget et Scoop, clé Android, tri des PR.

**Semaines 3-4 : 20 testeurs, en direct.** Pas d'annonce. Tu trouves 20
personnes (Discord FR, amis, collègues, un commentaire utile sur r/selfhosted)
et tu les regardes installer, en visio si possible. **Note chaque endroit où
ils hésitent.** Ces 20 sessions vaudront plus que tout ce qui suit.
Sortie attendue : une liste de 10 frictions, dont 5 corrigées.

**Semaines 5-6 : premier lancement public**, un seul canal : r/selfhosted.
Réponds à *chaque* commentaire sous 24 h pendant une semaine. Objectif : une
centaine d'installations, et une vraie liste de bugs.

**Semaines 7-10 : les autres canaux**, un toutes les deux semaines, chacun avec
son propre texte et son propre GIF, en intégrant ce qui a été appris du
précédent.

**Semaines 11-13 : tenir.** Une release toutes les 2 à 4 semaines avec des
notes lisibles, des issues « bon premier ticket », le guide pour écrire une
extension. Un projet qui s'arrête trois mois après son lancement est enterré.

## 9. Mesurer sans télémétrie, et savoir s'arrêter

Inko ne remonte rien, et c'est voulu. On suit donc ce que GitHub donne déjà :

- **téléchargements par release** (page *Releases*) ;
- **visites** : *Insights → Traffic* ;
- **étoiles**, issues et discussions ouvertes ;
- **un sondage** dans *Discussions* : « comment as-tu connu Inko ? ».

Trois mesures comptent plus que les étoiles :

| Mesure | Pourquoi | Seuil de départ (un pari) |
|---|---|---|
| **Retour à J+7** (sondage et retours directs) | Un lecteur qui revient une semaine plus tard a un vrai usage. | Au moins la moitié des 20 testeurs |
| **Issues ouvertes par quelqu'un d'autre que toi** | Quelqu'un s'est investi assez pour signaler. | Au moins 10 sur les 3 premiers mois |
| **Premiers contributeurs** (une PR, une extension) | La preuve que le projet peut survivre à ton emploi du temps. | Au moins 1 |

**Quand changer de plan :** si après les 20 testeurs moins du quart reviennent,
**ne lance pas** : le problème est le produit, pas la visibilité. Si après deux
canaux publics il y a moins de 50 installations, le message est mauvais :
retourne à la phrase du §1 et reteste-la sur quelqu'un qui ne te connaît pas.

## 10. Règles

- Pas d'étoiles achetées ni gonflées : GitHub l'interdit, et ça se voit.
- Pas de faux comptes, pas de faux avis. Quand tu parles d'Inko, tu dis que tu
  en es l'auteur.
- Pas le même texte partout : chaque communauté a ses règles, lis-les d'abord.
- Pas de promotion de sources piratées, jamais, même « en passant ».
- Aucune planche de manga sous droits dans un support de promotion.
- Chaque publication publique est écrite et envoyée par toi, pas automatisée.
- Ne rien promettre qui n'est pas dans la version stable. « En chantier » est
  une phrase honnête, et les communautés open source la respectent.

## 11. Quand tu t'y mets

Dis-le, et on déroule dans cet ordre : décision sur les sources (la plus longue
à trancher), clé Android, contenu de démo, définition de « stable », puis page
de présentation, GIF et textes. Si la version stable arrive avant la fin
décembre, la rétrospective annuelle (§4) mérite d'être préparée en priorité.
