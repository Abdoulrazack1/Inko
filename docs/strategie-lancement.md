# Faire connaître Inko — stratégie provisoire

> **Provisoire.** À dérouler quand une version stable existe. D'ici là, rien
> de public : une première impression ratée ne se rattrape pas.
> Dernier état relevé : 14 décembre 2026 — 2 étoiles, environ 70 téléchargements
> au total, dépôt créé en février.

## 1. Le point de départ

Mihon n'est pas parti de zéro : c'est le successeur de Tachiyomi, arrêté en
janvier 2024 sous la menace juridique de Kakao Entertainment, et il en a repris
la communauté. Inko ne peut pas copier ce chemin. Son angle :

- **une seule app** pour mangas, light novels et livres ;
- **une vraie application Windows** (Mihon n'en a pas) ;
- **le PC qui sert de hub au téléphone** ;
- **aucun compte, aucune publicité, aucun pistage** ;
- **un public francophone** peu servi.

## 2. Ce qu'il faut avant de faire du bruit

Rien de ce qui suit ne se fait avant. Chaque visiteur amené trop tôt est perdu.

### Définir « stable »

À fixer ici, en une liste que tu peux cocher. Proposition de départ :

- [ ] l'installation Windows va au bout sur une machine neuve ;
- [ ] les sources qu'on met en avant fonctionnent (page *Sources* au vert) ;
- [ ] aucun bug bloquant ouvert (perte de données, plantage au démarrage) ;
- [ ] la mise à jour depuis la version précédente marche ;
- [ ] les captures d'écran montrent l'application actuelle (voir plus bas).

### Les freins connus

| Frein | Pourquoi c'est un problème | À faire |
|---|---|---|
| **Pas de page de présentation** | Le site public (`abdoulrazack1.github.io/Inko`) redirige vers l'application, qui a besoin d'un serveur : un curieux arrive sur une interface qui ne marche pas. | Une page statique : titre, captures, boutons de téléchargement par système, FAQ. La mettre dans un dossier à part (ex. `site/`), **hors des ~40 contrôles de gabarit** qui parcourent les pages de l'app (`readdirSync` sur la racine), puis pointer la racine dessus. Sans script ni requête vers un tiers : la page promet « sans pistage ». Une version FR et une EN. |
| **Clé de signature Android** | L'APK est signé avec la clé de debug. Passer à la clé de production plus tard = Android voit une autre application : tous les utilisateurs doivent désinstaller et réinstaller. | **Avant d'avoir des utilisateurs.** Voir `docs/android-signature.md`. |
| **Windows « éditeur inconnu »** | L'installeur n'est pas signé. SignPath (signature gratuite pour l'open source) a refusé des projets jugés trop peu connus. | Documenter (c'est fait dans le README), garder les empreintes publiées. Revoir la signature quand le projet aura une base d'utilisateurs. |
| **Risque juridique** | Tachiyomi s'est arrêté après des menaces de Kakao, Kotatsu aussi. Inko embarque cinq extensions vers des sites de scans ou de romans non officiels (SushiScan, WeebCentral, NovelFull, NovelBin, Chireads). Les promouvoir largement expose le dépôt à un retrait, donc la perte des utilisateurs avec. | **Décision à prendre.** Recommandation : l'app diffusée largement ne contient que des sources légales (MangaDex, Gutenberg, Royal Road, import local) ; les autres passent dans un dépôt d'extensions séparé, ajouté par l'utilisateur, jamais promu. C'est le modèle de Mihon. |
| **Captures d'écran périmées** | Celles du README montrent une ancienne interface avec « Déconnexion / Otaku Connecté » — ça contredit « sans compte » — et des pages d'un manga sous droits. | Les refaire sur l'application actuelle, avec du contenu neutre (livres du domaine public, fichiers à toi). |
| **Textes `promo/` périmés** | Ils décrivent un ancien produit (serveur MangaDex avec connexion par compte). | Les réécrire avant tout usage. |
| **Dépôt en désordre** | Une centaine de PR ouvertes, toutes de toi : un visiteur y voit un projet brouillon. | Fusionner ou fermer. |
| **Détails** | Le thème GitHub `dwwm` n'a rien à y faire. Le lien de partage n'affiche que le logo. | Retirer le thème ; ajouter une image de partage (1200×630) dans *Settings → Social preview*. |

## 3. Le plan, en quatre temps

1. **Fondations (2 semaines).** Tout le tableau ci-dessus. Objectif : qu'un
   inconnu puisse installer en moins de deux minutes.
2. **Premiers utilisateurs.** 20 à 50 personnes, en direct : Discord et Reddit
   francophones de manga et de light novels, amis, communautés de lecteurs.
   Poser des questions plutôt qu'annoncer. Objectif : des retours réels et des
   bugs que tu ne vois pas seul.
3. **Lancements publics**, un à la fois, avec un texte écrit pour chaque
   communauté : r/selfhosted (l'image Docker versionnée existe), r/LightNovels,
   AlternativeTo, Product Hunt, un « Show HN ». Objectif : les premières
   centaines d'utilisateurs.
4. **Durée.** Une release régulière avec des notes claires, des issues « bon
   premier ticket », une documentation pour écrire une extension. Objectif : que
   d'autres contribuent.

## 4. Règles

- Pas d'étoiles achetées ni gonflées : GitHub l'interdit, et ça se voit.
- Pas le même texte partout : chaque communauté a ses règles.
- Pas de promotion de sources piratées. r/manga, par exemple, l'interdit.
- Chaque publication publique est envoyée par toi, pas automatisée.

## 5. Mesurer, sans télémétrie

Inko ne remonte rien, et c'est voulu. On suit donc :

- les étoiles ;
- les téléchargements par release (page *Releases*) ;
- les visites : *Insights → Traffic* ;
- les issues et les discussions ouvertes ;
- un sondage dans *Discussions* (« comment as-tu connu Inko ? »).

## 6. Quand tu t'y mets

Dis-le, et on déroule dans l'ordre : définition de « stable », décision sur les
sources, page de présentation, captures, textes, tri des PR. Le plus long est
la décision sur les sources : mieux vaut la prendre tôt.
