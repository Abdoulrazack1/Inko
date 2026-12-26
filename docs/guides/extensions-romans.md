# Extensions de romans et livres gratuits (SRC-14)

## Les extensions de LNReader

[LNReader](https://github.com/LNReader/lnreader) (MIT) lit des romans et light novels par des extensions, publiées dans un [dépôt public](https://github.com/LNReader/lnreader-plugins). Elles sont en JavaScript : Inko les fait tourner lui-même.

**Sources › Extensions de romans › Parcourir**, puis **Ajouter le catalogue**, puis **Installer** devant chaque extension voulue. Réservé à l'administrateur, depuis le PC. Le téléphone relié voit ensuite ces sources comme les autres ; sans PC, il ne les a pas encore.

### Ce qu'Inko garantit

- **Rien d'office.** Le dépôt n'est pas contacté avant l'ajout du catalogue, et une mise à jour attend un clic.
- **Un processus à part** (`server/lib/isolement`) : ni disque, ni programme, mémoire et durée bornées, arrêt après cinq minutes sans appel.
- **Des sites limités** : celui de l'extension, et ceux que son code nomme. La fiche de la source les montre.
- **Un fichier inchangé** : son empreinte est prise à l'installation ; modifié ensuite, il est refusé.
- **Aucun contournement** des vérifications anti-robot : ces sites répondent par un message clair.

### Limites

- Les 389 extensions du dépôt se chargent (essai du 25 décembre 2026, sans réseau). Cela ne dit pas que chaque site répond.
- **Le dépôt ne signe pas ses fichiers.** L'empreinte prouve que le fichier n'a pas changé depuis l'installation, pas qui l'a écrit.
- **Le contenu n'est pas classé** par le dépôt. Inko marque ces sources « Mixte », et une œuvre comme adulte si ses genres le disent. Pour un profil enfant, règle la liste des sources permises.
- Les filtres et réglages propres à une extension ne s'affichent pas. Trois extensions utilisent, en tout ou partie, un format (protobuf) qu'Inko ne lit pas.
- L'extension Komga de LNReader est écartée : Komga se connecte dans « Mes serveurs ».

## Les livres gratuits

**Sources › Livres gratuits** ajoute une bibliothèque en ligne comme serveur OPDS (SRC-12). Elle se renomme et se retire dans « Mes serveurs ». La liste est dans `web/assets/js/sources-romans.js` : n'y mettre que des catalogues sans compte, d'œuvres libres ou du domaine public.

- Ebooks libres et gratuits, en français.
- Gallica (EPUB), les livres numériques de la BnF.

Project Gutenberg et Wikisource ont déjà leur extension officielle. Le flux complet de Standard Ebooks est réservé à ses mécènes.
