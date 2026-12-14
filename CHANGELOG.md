# Journal des versions — Inko

Toutes les versions notables de l'application. Les installeurs Windows sont
publiés sur [la page des releases](https://github.com/Abdoulrazack1/Inko/releases).

## Non publié

<!-- Chaque PR qui change quelque chose pour l'utilisateur ajoute sa ligne ICI,
     dans la PR elle-même. Au moment de publier, ce titre devient
     « ## X.Y.Z — titre de la version » (voir docs/exploitation.md, § 1). -->

## 2.9.0 — Des sources qui répondent, et une app qui dit ce qu'elle fait

**Les sources.** Cinq des neuf fonctionnent désormais de bout en bout, contre deux
avant cette version — mesuré en déroulant la chaîne complète sur chacune.

- **Essayer une source avant de l'activer.** Un bouton « Essayer » dans Sources déroule
  la chaîne entière sur une seule série — chercher, ouvrir la fiche, lister les
  chapitres, récupérer les pages ou le texte — et rend chaque étape séparément, avec son
  temps. Rien n'est activé, installé ni enregistré. « Tester » ne répondait qu'à « la
  source répond-elle ? », ce qui ne suffit pas à décider.
- **Les deux Project Gutenberg revivent.** Elles paraissaient tombées (« pas de réponse
  en 20 s ») ; elles répondent en 80 ms. Une URL sans son slash final subit une
  redirection qui, combinée à un paramètre, ne revient jamais. Et le tri, que Gutendex ne
  sait plus servir avec un filtre de langue, est devenu facultatif : la liste sort sans
  tri plutôt que pas du tout.
- **NovelBin répare sa liste.** Le site a restructuré son balisage pour la seconde fois
  en quatre mois. L'extension essaie les deux formes connues, puis retombe sur les liens
  de fiche, qui ne bougent pas.
- **Une page d'erreur n'est plus prise pour du contenu.** Trois extensions acceptaient un
  « 429 Too Many Requests » comme une page valide, la mettaient en cache dix minutes et
  accusaient ensuite leur propre analyseur. Elles lisent maintenant le code HTTP et
  nomment la panne — limite, refus, page introuvable.
- **MangaDex dit ce qu'il ne peut pas servir.** Il référence des chapitres hébergés chez
  l'éditeur : One Piece rendait « 1 chapitre » sans un mot, là où vingt-neuf sont publiés
  ailleurs. La fiche l'explique désormais en une phrase.

**Les couvertures manquantes.** Le visuel de remplacement affichait une grande lettre —
le premier caractère d'un identifiant, donc un « 0 » ou un « a » qui ne désigne rien. Il
dessine maintenant un livre entrouvert, sur une teinte propre à l'œuvre. Et quand un
hébergeur refuse tout (MangaDex a placé ses couvertures derrière un défi anti-bot),
l'application cesse de le solliciter pendant deux minutes au lieu de lancer quarante-huit
requêtes vouées à l'échec par page.

**Nouveautés.**

- **Mode invité** : prêter son appareil sans que la lecture entre dans l'historique. Ni
  reprise, ni chapitres lus, ni statistiques — les favoris et les notes, eux, restent des
  gestes décidés. Un bandeau rappelle que le mode est actif tant qu'il l'est.
- **Emporter son apparence** : thème, accent, densité et typographie des romans dans un
  fichier, relisible sur un autre appareil. Rien n'est envoyé nulle part, et un fichier
  d'apparence ne peut rien faire que la page des réglages ne permette déjà.
- **Le bouton retour d'Android ferme ce qui est ouvert** au lieu de quitter l'écran, sur
  les six panneaux qui l'ignoraient.
- **Les chiffres derrière les couleurs** : jusqu'à sept paires de la palette des
  graphiques se confondent sous daltonisme. Un bouton ouvre le tableau des valeurs.
- **Un zéro n'occupe plus la place d'un résultat** : « 0 jour d'affilée » sortait dans la
  couleur de marque, celle du plus gros chiffre de la page.

**Corrections et robustesse.**

- Le proxy d'images servait des pages d'erreur étiquetées `image/jpeg`, et les mettait en
  cache : il vérifie désormais les octets reçus.
- La mise à jour de l'app de bureau reprend où elle s'est arrêtée. Elle ne pouvait pas
  aboutir sur une ligne lente : le fichier partiel était effacé à chaque tentative.
- Serveur éteint, la bibliothèque affiche son miroir local au lieu d'annoncer « la source
  ne répond pas » — ce n'était pas la source.
- Redimensionner la fenêtre ne tourne plus les pages à votre place.
- Perdre le réseau en cours de chapitre est annoncé une fois, pas dix.
- Le paquet mobile a maigri de 601 Ko : une bibliothèque 3D que plus aucune page ne
  charge. Un contrôle vérifie désormais, après chaque construction, que tout le paquet est
  lisible par le WebView d'Android 8 — il a trouvé deux trous en naissant, dont la page
  hors-ligne elle-même.
- Les migrations de base s'appliquent dans l'ordre de leurs numéros, et la mise à jour
  depuis deux versions en arrière est vérifiée sur une base jetable.

## 2.8.2 — Inko se tient comme une app sur téléphone

- **Sur téléphone, une vraie barre d'application** : le titre de l'écran, et un bouton retour sur les écrans secondaires ; la navigation passe par les onglets du bas. L'en-tête ne garde que musique, notifications et profil.
- **Paramètres › Ton PC** (application mobile) : état de la synchronisation avec le PC, modifications en attente, « Synchroniser maintenant ». Le PC n'a rien à faire : il reçoit les modifications du téléphone par les routes habituelles. Voir *Inko Mobile 1.4.0*.
- L'onglet « Plus » de la barre du bas avait une police différente des autres.
- Le lien « Aller au contenu » débordait par-dessus le titre de l'écran sur téléphone.
- Dépendances à jour (Capacitor 8.5.2, dotenv 18, multer 2.4, mysql2, nodemailer, Playwright, ESLint, jsdom).

## 2.8.1 — Lisible avec tous les accents, et traduite

- Le bandeau « Nouvelle version disponible » prenait la couleur d'accent comme fond : avec un accent clair (violet), son texte blanc devenait illisible. Fond sombre fixe, lisible quel que soit l'accent.
- Liens « Tout voir », « Tout effacer » et #tags de l'accueil, de la bibliothèque et du journal : couleur d'accent réservée au texte (contraste AA).
- La zone des catégories n'est plus annoncée comme une liste d'onglets quand elle ne contient que le bouton de création.
- Une centaine de nouveaux libellés traduits en anglais.
- Repli Android 8 pour les nouvelles grilles de couvertures.

## 2.8.0 — Inko se refait une tête : fiable, rangé, et centré sur ce qu'on lit

Une refonte en profondeur, partie d'un constat simple : l'app « faisait
amateur ». Trop de boutons, des chiffres faux, des sources qui se bloquaient
toutes seules, une musique qui se coupait à chaque clic.

### Fiabilité

- **Les sources ne se font plus bannir.** Une seule fiche série lançait
  ~110 recherches d'un coup (vérification des recommandations sur toutes les
  sources) : WeebCentral répondait « trop de requêtes » et le lecteur ouvert
  juste après affichait « Weebcentral ne répond pas ». Chaque source a
  désormais sa file d'attente (4 appels simultanés au plus), le lecteur passe
  toujours devant, et un « trop de requêtes » fait ralentir la source au lieu
  de l'insister (pause de 3 s à 1 min).
- **L'actualisation de la bibliothèque tourne en tâche de fond**, avec sa
  progression (« 142 / 491 »), une file par source (une source lente ne
  bloque plus les autres), et un mémo de 20 min : relancer juste après ne
  coûte rien.
- **Le lecteur réessaie tout seul** quand une source est saturée, et le dit.
- **Nombre de non-lus exact.** Il était *estimé* (dernier chapitre − chapitres
  marqués lus) : 65 740 non-lus annoncés sur une bibliothèque de 490 séries,
  « 1192 nouveaux » sur One Piece lu à jour. Il est maintenant calculé au scan,
  gardé en base, et compté *après* l'endroit où l'on en est.
- **Couvertures en cache disque** : elles s'affichent instantanément dès la
  deuxième ouverture de l'app.
- L'activité ne compte plus une « lecture » à chaque page tournée, et
  l'objectif hebdomadaire est le même sur le profil et les statistiques.

### Nouvelles fonctionnalités

- **Catégories de bibliothèque en onglets**, comme dans Mihon : créer,
  renommer, réordonner, supprimer ; ranger une sélection en un geste.
- **Migration en masse** : sélectionner des séries (ou toute une source morte
  via le filtre + « Tout sélectionner »), relire les correspondances proposées,
  migrer. Seules les correspondances sûres sont cochées d'office ; les
  candidats sont du même type (un roman ne migre plus vers son adaptation manga).
- **Journal enrichi** : écrire une entrée directement depuis le journal,
  types *note / citation / réflexion*, entrées épinglées, #tags cliquables,
  et une vue **Carnet** qui montre jour par jour ce que tu as lu — même sans
  rien écrire.
- **Stations de musique en flux radio directs** (YouTube en secours) : trois
  directs YouTube refusaient désormais la lecture intégrée. La radio reprend
  après un changement de page ; l'app de bureau autorise la lecture
  automatique.

### Écrans refaits

- **Accueil** : ta lecture en cours en grand, les nouveaux chapitres des séries
  commencées, « À lire ensuite », une recommandation expliquée, puis les rayons
  de la source. Fini le carrousel qui mettait en avant n'importe quelle série.
- **Fiche série** : trois actions au lieu de quinze — reprendre, un bouton de
  bibliothèque qui montre ton statut et range tout (statut, catégorie, alertes,
  changement de source), et « ⋯ » pour le reste. « En bref » n'affiche plus que
  des informations réelles.
- **Lecteur** : sans en-tête de site, planche ajustée à l'écran par défaut, plus
  de colonne vide à droite, barre d'outils réduite à l'essentiel.
- **Bibliothèque** : filtres regroupés dans un panneau, actions secondaires dans
  un menu, affichage immédiat.
- **Catalogue** : plus de slogans ni de filtres en double, une vraie recherche
  dans la source affichée.
- **Premier lancement** : une fenêtre au lieu de trois, visite en 3 écrans.

## 2.7.1 — « Tu as la derniere version » s'affichait sans avoir rien pu verifier

**La page Parametres annoncait « Tu as la derniere version ✓ » des que
l'appel a GitHub echouait.** `check()` avalait l'erreur, rendait
`hasUpdate: false`, et rien ne distinguait « verifie, rien de neuf » de
« je n'ai pas pu regarder ». Le `catch` de la page ne se declenchait jamais,
puisque `check()` ne levait pas. On repartait rassure sur une verification
qui n'avait pas eu lieu.

Le declencheur est concret : l'appel partait a CHAQUE chargement de page,
sans cache ni authentification. Le quota anonyme de l'API GitHub est de
soixante par heure et par ADRESSE IP — partage avec tout ce qui interroge
GitHub depuis le meme reseau. Une session de lecture soutenue l'epuise, et
l'app cesse alors de voir les nouvelles versions, en silence.

La verification rend desormais la RAISON de son echec. Le 403 avec
`x-ratelimit-remaining: 0` est lu pour ce qu'il est : un refus de repondre,
pas une absence de version.

Un cache de six heures : une journee de navigation coute quatre appels au
lieu de deux cents, et une version publiee le matin reste vue le jour meme.
Quand l'appel echoue, un releve perime est rendu plutot que rien — il dit au
moins ce qui existait il y a quelques heures, et il est marque comme date.

Les deux appelants n'ont volontairement pas le meme contrat :

- le bandeau au chargement reste MUET en cas d'echec. Il n'a pas ete demande,
  et annoncer « impossible de verifier » a chaque page serait du bruit sur un
  probleme que l'utilisateur ne peut pas regler ;
- le bouton des Parametres repond a un geste, et force une reponse fraiche.
  La, taire l'echec serait mentir.

Verifie dans le navigateur, en simulant une app installee :

    quota epuise, sans cache   -> « Verification impossible : Quota GitHub epuise »
    quota epuise, cache perime -> v2.7.0 annoncee, marquee « releve date »
    reseau mort, sans cache    -> « GitHub injoignable »
    2.6.1 + GitHub repond      -> « Nouvelle version disponible »
    2.7.1 + GitHub repond      -> « Tu as la derniere version ✓ »

Le « ✓ » n'apparait plus que lorsque la verification a reellement abouti.

## 2.7.0 — Un reglage change etait annule sous les doigts, et la musique n'existait que dans l'onglet

**Un reglage change etait annule sous les doigts, sans un mot.** La page
Parametres s'affiche sur le stockage local, puis chargeait les reglages du
serveur en ecrasant TOUTES les preferences. Un clic donne avant l'arrivee de
la reponse etait defait en silence.

Reproduit dans le navigateur, sur un vrai serveur :

    clic a l'ouverture : « Defilement » reste actif, readMode = scroll  <- perdu
    clic 2 s plus tard : « Double » s'active, readMode = double

En boucle locale la fenetre dure quelques dizaines de millisecondes. Sur un
hub distant elle dure un aller-retour, et c'est l'utilisateur qui perd son
reglage. Les cles touchees par un geste sont desormais protegees de la
reponse tardive. Les six autres appelants de `me.settings()` ont ete
verifies un par un : eux lisent au moment du geste, ou fusionnent par
horodatage.

**Le cache pouvait servir du code perime.** `CACHE_VERSION` est derive de la
version plus une empreinte, censee invalider le cache quand les assets
changent a version egale. Elle etait calculee sur la liste des CHEMINS, pas
sur le contenu : modifier dix scripts la laissait identique. Constate en
preparant cette version — l'empreinte n'avait pas bouge alors qu'une dizaine
de fichiers avaient change. C'etait le seul filet sous un oubli de bump,
c'est-a-dire exactement l'ecran noir apres mise a jour que ce mecanisme
existe pour empecher.

### Ce que la navigation par titres ne trouvait pas

L'accueil n'exposait QUE DEUX titres. Ses intertitres etaient des `div`
stylees : des titres a l'oeil, rien du tout pour la navigation par titres,
qui est le moyen de parcourir une page longue au lecteur d'ecran. Et le seul
`h1` etait le titre du manga mis en avant, DANS le carrousel — il changeait
toutes les quelques secondes.

    accueil : 2 titres -> 8
    serie   : 1 titre  -> 9

Le catalogue, le journal et le bloc « Details » du lecteur avaient le meme
defaut. Le piege etait de sur-appliquer le correctif : l'app compte une
trentaine de classes en « -title », mais les titres de CARTES n'en sont pas.
Les promouvoir aurait noye la navigation sous des dizaines d'entrees. La
liste a donc ete verifiee une par une, et la mise en page est inchangee au
pixel pres.

### Un piege au clavier sur dix-huit pages

L'iframe YouTube du lecteur d'ambiance restait atteignable au clavier. Son
conteneur est pose hors ecran, en 1x1, `overflow:hidden` — mais ni
`overflow:hidden` ni un decalage negatif ne retirent quoi que ce soit de la
tabulation. On tabulait dans le vide, puis a l'aveugle dans les commandes de
l'embarque.

La 2.6.1 avait classe ce constat comme normal. C'etait faux.

### Le reste, trouve en actionnant plutot qu'en lisant

- La cloche de notifications ouvrait et fermait parfaitement a la souris, et
  n'annoncait rien : aucun etat ouvert/ferme, Echap ne fermait pas alors que
  tout le reste de l'app ferme sur Echap, et le focus restait en dehors d'un
  panneau de trente lignes.
- Les pastilles de couleur portaient leur code hexadecimal en guise de nom :
  un lecteur d'ecran annoncait « diese trois b huit deux f six ». Elles ont
  un nom, et disent laquelle est choisie.
- Deux croix sans nom, dont une qui SUPPRIME un telechargement sans dire
  lequel.
- Anglais : les couleurs, leurs libelles et le theme « Contraste ».

### Le lecteur de musique

**La musique n'existait que dans l'onglet.** `mediaSession` n'etait branche
nulle part : sur telephone, l'ecran verrouille n'affichait rien, le bouton
du casque ne mettait pas en pause, et la notification media d'Android ne
montrait pas ce qui joue. On lit d'une main, l'appareil dans la poche —
c'est exactement la que ces commandes servent. Metadonnees, etat de lecture
et cinq actions systeme sont desormais exposes.

**L'icone de volume etait un ornement.** Un haut-parleur dessine a cote de
la glissiere, sur quoi on clique naturellement, et qui ne faisait rien. Elle
coupe le son maintenant, avec le volume memorise. C'est aussi le seul
reglage de volume qui reste sur telephone, ou la glissiere est masquee faute
de place : sans ce bouton, aucun moyen de faire taire la musique sans fermer
le lecteur et perdre la station en cours.

**Les stations qu'on garde.** Une etoile par resultat de recherche, et une
rangee « Mes stations ». L'adresse du flux est enregistree avec le nom : une
favorite qui ne garderait qu'un identifiant exigerait de reinterroger
l'annuaire pour s'afficher, donc pas de favorites quand l'annuaire tombe —
precisement quand on veut sa station habituelle.

**Six etiquettes de plus**, choisies en comptant ce que l'annuaire rend
vraiment : anime 61 stations, jpop 36, game music 33, chiptune 24, j-pop 21,
vocaloid 10. L'etiquette `ost` a ete ECARTEE malgre ses 100 stations —
l'echantillon rendait du jazz, du rock alternatif et des radios
generalistes. Une etiquette qui ramene surtout autre chose est un bouton qui
ment.

**Minuterie** : le decompte ne vivait que dans une infobulle, invisible au
doigt. Il s'ecrit sur le bouton, et l'extinction se fait en fondu sur vingt
secondes au lieu d'une coupure seche — ce qu'une minuterie de sommeil doit
justement eviter. Plus un raccourci `m`, remappable comme les autres, et
Echap qui replie le panneau SANS couper le son.

Une piste a ete tentee puis retiree : SomaFM. Sondee en ligne de commande,
elle repondait parfaitement. Testee dans un navigateur, tous ses flux
renvoient 403 — elle bloque le hotlinking depuis une page web, et l'outil de
sonde ne le voyait pas parce qu'il n'envoie pas les en-tetes d'un
navigateur. Mieux vaut pas de bouton qu'un bouton qui echoue.

### Outillage

L'audit des controles se connecte a un vrai compte pour mesurer. Il cliquait
donc des controles qui ENREGISTRENT, et repartait en laissant un mode de
lecture, un theme et une couleur d'accent que personne n'avait choisis —
quatre segments sur cinq se retrouvaient sur leur derniere option, ce qu'un
parcours de gauche a droite explique entierement. Il releve et repose
desormais les reglages, meme si la mesure plante en cours de route.

Deux fois de suite, sa liste « a corriger » a ete occupee par un controle en
parfait etat : un controle qui pose une valeur DEJA posee ne change rien de
mesurable. Ce cas a maintenant son propre verdict, distinct d'« inerte ».
Et trois pages signalees comme muettes disaient en realite exactement ce
qu'il fallait — le classifieur ne connaissait que le vocabulaire de la
panne.

Un rapport faux coute plus cher que pas de rapport : il envoie reparer ce
qui marche.

### Verifications

    312 tests frontend, 142 tests serveur, lint propre, 0 conflit CSS
    i18n : 0 chaine non traduite sur 23 pages
    clavier : 0 controle visible jamais atteint
    installeur : 3402 fichiers inspectes, aucune fuite, conforme

### Limites connues

- **Aucun APK Android dans cette version.** La machine de build n'a pas de
  JDK. Les numeros de version Android sont donc restes en place : les
  incrementer sans produire l'APK correspondant ne creerait que de la
  derive.
- **L'API AniList est coupee** cote AniList (« temporarily disabled due to
  severe stability issues »). La liaison de compte est sans effet tant que le
  service ne revient pas. Rien a faire cote Inko.

## 2.6.1 — La mise a jour s'installe enfin, et l'app Android a son logo

**L'installeur bloquait « au desinstallement ».** Passer de la 2.5.7 a la
2.6.0 revenait indefiniment a la page de desinstallation, sans message.

La cause est dans mon propre correctif de la 2.5.4. Tauri lance l'ancien
desinstalleur avec `_?=$INSTDIR` : `uninstall.exe` tourne donc DEPUIS le
dossier d'installation. Or le hook arrete « tout ce qui s'execute sous
$INSTDIR » — il se visait donc lui-meme, et se tuait avant d'avoir rien
fait, avant meme d'ecrire sa trace. C'est ce silence qui a mis sur la
piste : l'installeur du 18 aout n'avait laisse AUCUN journal, la ou celui
du 11 aout en avait laisse un.

Reproduit sur un faux dossier d'installation, avant correction :

    ACTUEL  : sidecar.exe/8560, uninstall.exe/15608   <- il se vise lui-meme
    CORRIGE : sidecar.exe/8560

La parade n'ajoute pas de liste de noms, qui serait fragile : on remonte la
chaine des ancetres du processus qui applique le filtre, et on les epargne.
Le desinstalleur en fait partie par construction.

⚠ Cette correction protege les mises a jour **a partir de** la 2.6.1. Pour
passer une version anterieure, c'est l'ANCIEN desinstalleur qui tourne, avec
son defaut. Si l'installation bloque : fermer Inko, supprimer la cle
`HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Inko`, puis
relancer l'installeur — il posera la nouvelle version par-dessus. Aucune
donnee n'est touchee : la base et les reglages vivent dans `%APPDATA%\Inko`,
jamais dans le dossier programme.

**Le telechargement de la 2.6.0 n'etait pas propose.** GitHub designe comme
« derniere » la release publiee le plus recemment — c'etait donc « Inko
Mobile 1.0.0 », sortie quatre minutes apres. L'app comparait sa version a
« mobile-v1.0.0 », n'y trouvait aucun numero superieur, et se taisait. Le
lien de telechargement direct, lui, renvoyait un 404. Les deux sont
retablis, et les prochaines releases mobiles ne prendront plus la place de
la derniere version du bureau.

**L'app Android portait encore l'icone de Capacitor** — le X bleu du
gabarit, sur les cinq densites. Le vrai logo (le kanji 愛 sur degrade)
vivait dans `assets/img/icon.svg` et n'avait jamais ete porte cote Android.

Les deux couches de l'icone adaptative sont desormais des VectorDrawable :
une icone est redimensionnee et parfois animee par le lanceur, et le
vectoriel reste net partout. Mesure prise dans un navigateur plutot
qu'estimee : le kanji occupe 65,9 % x 70,3 % du carre, quand la zone sure
d'une icone adaptative vaut 66,7 % — la hauteur depassait. D'ou une
reduction a 0,90, qui met le caractere hors d'atteinte de tout masque de
lanceur.

Une couche `monochrome` est fournie pour les icones thematiques
d'Android 13+ : sans elle, le systeme se rabat sur un aplat de l'icone
complete, souvent illisible.

---

## 2.6.0 — Le telephone pilote le PC, et l'ecran d'accueil sait ou tu en es

**Telecommande.** On lit sur l'ecran du salon, et on se levait pour
tourner la page. Menu « Plus » -> Telecommande sur le telephone (ou
Ctrl+K sur le PC) : deux grandes fleches, le saut de chapitre, le plein
ecran, le defilement automatique. Le lecteur ouvert sur l'ordinateur
s'abonne tout seul, il n'y a rien a activer.

Le panneau annonce d'abord QUEL ecran il pilote, avant le premier
appui : une telecommande qui ne repond pas parce que rien n'ecoute est
indiscernable d'une telecommande cassee. L'ecran est nomme d'apres la
serie en cours, ce qui permet de savoir lequel on pilote quand deux
ecrans lisent.

Rien n'est memorise. Une commande qui ne trouve aucun ecran est perdue,
pas mise en file : « page suivante » rejoue trois minutes plus tard,
quand l'ecran affiche autre chose, ferait sauter des pages sans qu'on
comprenne pourquoi. Et jamais entre comptes — sur un hub familial,
personne ne tourne les pages de quelqu'un d'autre.

**Widget « Reprendre » (Android).** Reprendre demandait quatre gestes :
ouvrir Inko, attendre, retrouver la serie, retrouver le chapitre. Appui
long sur l'ecran d'accueil -> Widgets -> Inko - Reprendre. Un appui
suffit, et le widget AFFICHE ou on en est — souvent, ca dispense
d'ouvrir l'application.

La lecture privee n'y apparait pas, et le widget se vide a la
deconnexion : sinon l'ecran d'accueil continuerait d'annoncer la serie
d'un compte quitte, a la vue de quiconque regarde le telephone. Pas de
couverture non plus, pour la meme raison.

**Les couleurs de l'app.** La barre d'etat et l'ecran de lancement
d'Android affichaient l'indigo generique livre par defaut avec
Capacitor. Ils portent desormais le kakishibu d'Inko.

**Accessibilite.** Cinq pages n'avaient aucun titre de niveau 1, quatre
aucun repere principal, six champs aucune etiquette. Rien de tout ca ne
se voit a l'ecran : la page est parfaitement utilisable a la souris, et
parfaitement opaque au clavier et a la voix. Les titres invisibles
portent le contenu reel — la serie et le chapitre dans le lecteur, le
pseudo sur un profil public — parce qu'un titre fige a « Lecture »
annoncerait la meme chose sur les 268 series.

Le dernier gestionnaire ecrit en attribut a disparu : le bouton
« Reessayer » de la page hors-ligne, inerte sous la politique de
securite de l'app installee. C'etait le seul bouton d'une page qui ne
sert qu'a ca.

Et 1069 lignes de feuille de style morte supprimees — elle habillait
les pages de connexion, disparues avec le mode local.

Ces travaux terminent la phase 3 ET les 37 constats de l'audit du
12 aout.

**L'app Android suit desormais sa propre ligne de versions.** Les deux
plateformes partageaient un tag, donc un numero : ca tenait tant que
l'APK n'etait pas publie. L'application mobile sort en 1.0.0 — c'est sa
premiere version — quand le bureau en est a sa 2.6.0. Chaque produit a
son tag, sa release et ses notes.

## 2.5.7 — SushiScan trouve enfin ses titres, et la recherche classe par pertinence

**SushiScan ne trouvait pas « Solo Leveling ».** Le titre le plus lu de
son catalogue, introuvable : la recherche s'appuyait sur un index
construit a partir des SLUGS d'URL, et le slug de Solo Leveling est
`na-honjaman-level-up`. Le vrai titre n'entrait jamais dans l'index. On
obtenait ses deux spin-offs, jamais l'oeuvre.

Le code partait du principe que le moteur du site etait hors service.
Verifie : il fonctionne, et rend les vrais noms d'affichage. SushiScan
l'interroge desormais en premier ; l'index de slugs reste en secours
quand le site ne repond pas. « Solo Leveling » arrive en tete, et les
titres s'affichent tels que le site les ecrit — accents et ponctuation
compris.

Le moteur du site ratisse large : « chainsaw man » ramenait « Look
Back » et « 22-26 ». Ne sont gardes que les resultats partageant au
moins un mot avec la requete — et si ce tamis ne laisse rien, la liste
brute est rendue plutot qu'un « aucun resultat » trompeur.

**Genres SushiScan.** Le site en expose 26 ; l'extension n'en declarait
aucun, la section « Genres » restait donc vide pour cette source. Elle
lit maintenant la liste sur le site (elle suivra donc ses ajouts) et
sait parcourir un genre, ou croiser jusqu'a trois genres — ce que le
site ne fait pas lui-meme.

SushiScan declare aussi ses tris reels (popularite, dernieres sorties,
alphabetique) et son seul filtre reel (genre). Avant, l'interface
proposait « Note » et des filtres de statut ou d'annee qui ne
changeaient rien.

**Recherche multi-sources : la pertinence avant le nombre de sources.**
L'ordre ne tenait qu'au nombre de catalogues ou une oeuvre apparait.
Pour « solo leveling », « Solo Apocalypse » et « After Becoming a Solo
Player… » passaient devant « Solo Leveling: Ragnarok ». Le titre le plus
proche de ce que tu tapes vient d'abord ; le nombre de sources departage
a pertinence egale.

Et une meme oeuvre portant deux noms selon la source — « Solo Leveling »
ici, « Na Honjaman Level-Up » la — donnait deux cartes. Les titres
alternatifs sont desormais rapproches.

Extension sushiscan en 1.1.0.

## 2.5.6 — Les planches WeebCentral repassent par le proxy

WeebCentral a change de CDN. Le proxy d'images d'Inko est ferme par
defaut : il n'ouvre que les hotes qu'une extension DECLARE. La liste ne
connaissait plus que les anciens, si bien que chaque planche se voyait
refuser le proxy — 17 reponses 403 sur un chapitre de One Piece.

Le lecteur retombait alors sur l'URL directe. La page s'affichait, mais
ton adresse IP partait chez la source a chaque planche tournee, ce qui
est exactement ce que le proxy existe pour eviter. Et sur une source qui
limite le debit, ces chargements directs echouent en rafale.

L'extension WeebCentral declare desormais ses quatre hotes reels
(planeptune.us, lastation.us, lowee.us, compsci88.com), releves sur six
series aux premier, milieu et dernier chapitres. Verifie : 17 reponses
200 la ou il y avait 17 refus, et plus aucun chargement direct.

Extension weebcentral en 1.4.0.

## 2.5.5 — La pagination du catalogue redevient atteignable

« Ou est la pagination ? On ne fait que descendre. » Elle etait la
depuis le debut, sous la grille, et elle annonce 3 483 pages sur
MangaDex. Simplement, personne ne pouvait l'atteindre : le chargement
automatique se declenche 400 pixels AVANT le bas, donc la grille
grandissait toujours plus vite qu'on ne descendait. Le raccourci avait
mange la fonctionnalite.

Le chargement automatique est desormais **borne a deux pages**. Ensuite,
le bouton « Charger la suite » reste — rien ne devient inatteignable —
et la barre de pagination arrive a l'ecran. Le quota repart a zero a
chaque nouvelle recherche et a chaque changement de filtre : la borne
vaut par serie de defilement, pas pour la session.

Et **un saut de page ne charge plus que la page demandee**. Cliquer
« 3 » y ajoutait aussitot la page 4 — la grille etant courte apres un
saut, l'observateur se declenchait dans la foulee — si bien que l'URL
affichait `page=4` quand on avait clique 3. Demander une page precise
est une demande explicite : elle est servie telle quelle.

Cote tests : la suite e2e verifie maintenant que le serveur interroge
sert bien le code du depot. `reuseExistingServer` reprend n'importe quel
serveur repondant sur le port — y compris l'application installee, qui
sert son frontend embarque fige au dernier build. Une modification a
ete validee « verte » alors que le fichier servi ne la contenait pas :
un test qui valide un autre code que celui qu'on vient d'ecrire est pire
qu'un test absent.

## 2.5.4 — L'installeur ferme le serveur avant d'ecrire

**« Erreur lors de l'ouverture du fichier en ecriture : node.exe »**, avec
Abandonner / Recommencer / Ignorer, et une installation bloquee a 94 %.

NSIS sait fermer l'application qu'il installe : il cherche `inko.exe`.
Mais Inko ne tient pas ses fichiers avec `inko.exe`, il les tient avec
son serveur — un `node.exe` lance depuis le dossier d'installation, que
l'installeur ne connaissait pas. Et comme la croix REDUIT Inko dans la
zone de notification, on croit l'avoir ferme alors qu'il tourne
toujours : ce n'etait pas un cas rare, c'etait le cas normal. La mise a
jour integree lance justement cet installeur pendant que l'app tourne.

« Ignorer » etait le piege : l'installation se poursuivait avec l'ancien
`node.exe` et les nouvelles ressources — deux versions dans la meme app.

L'installeur arrete maintenant le serveur, la base embarquee et la
fenetre avant d'ecrire, en filtrant par CHEMIN : jamais ton Node ni ton
MariaDB personnels. La desinstallation fait de meme, sinon le dossier
resiste a la suppression.

**L'app ne demarrait plus du tout.** « Impossible de demarrer / Serveur
interne ne repond pas », apres 150 secondes d'attente — pendant que le
serveur repondait 200. L'ecran de demarrage est servi par la webview,
donc depuis `tauri://localhost` : vis-a-vis du serveur embarque, c'est
une origine tierce. Le durcissement CORS de la 2.5.0 (SEC-09), qui
empeche n'importe quelle page web d'interroger `127.0.0.1:8088`, fermait
aussi cette porte-la. Les 303 sondes etaient bien dans le journal du
serveur : la requete arrivait, c'est la REPONSE que la webview jetait,
faute d'en-tete `Access-Control-Allow-Origin`. Les trois origines de la
webview sont desormais reconnues — une liste fermee, qu'aucun site web
ne peut se donner : la protection reste entiere.

**Une seule instance.** Recliquer sur le raccourci pendant qu'Inko etait
reduit lancait une SECONDE application complete, serveur compris, qui se
disputait le port 8088 avec la premiere — trois instances empilees
constatees en une soiree. Le second lancement rend desormais la fenetre
qui existe deja.

## 2.5.3 — Les sources arrivent vraiment dans l'installeur

**A installer si tu as telecharge la 2.5.1 ou la 2.5.2.** Les deux
s'ouvraient sur « Impossible de demarrer ».

La 2.5.2 devait corriger l'absence de sources. Elle ne l'a pas fait : le
dossier de reference etait bien prepare, mais Tauri ne met dans
l'installeur que ce que sa liste blanche declare, et il n'y figurait
pas. Le controle ajoute en 2.5.2 regardait le dossier de preparation —
il etait vert sur un installeur vide.

Un installeur ne se verifie pas par ce qu'on a voulu y mettre. La chaine
de publication **ouvre desormais le .exe produit** et refuse de le
publier s'il ne contient pas au moins 5 sources, leurs empreintes, le
serveur, le frontend et la base — ou s'il contient la moindre donnee
personnelle (`backups`, `uploads`, `.env`, secrets de configuration).
Le controle a d'abord ete lance sur l'installeur 2.5.2 : il le refuse.

## 2.5.2 — L'installeur 2.5.1 ne contenait aucune source

**A installer si tu as telecharge la 2.5.1.** Celle-ci s'ouvrait sur
« Impossible de demarrer / Serveur interne ne repond pas » : elle etait
livree sans aucune source, donc sans rien a lire.

`server/extensions/` est le dossier d'execution, et il est *gitignore* :
il contient ce que chaque machine a installe. Sur la mienne il y avait
9 sources, donc mon installeur en contenait 9 ; sur le checkout propre
de la CI il est vide, donc l'installeur publie n'en contenait aucune.
Le build local ne pouvait pas reveler le defaut, puisqu'il est
precisement ce qui le masquait.

L'installeur embarque desormais `extensions-community/` — la reference
versionnee, celle qui porte aussi les empreintes d'integrite — et la
preparation du bundle **purge** ce qui vient du dossier d'execution
local : le paquet est identique qu'il soit construit ici ou en CI. Un
controle arrete le build si moins de 5 sources ou les empreintes
manquent, parce qu'une source absente ne se voit pas au build : elle se
voit au demarrage, chez toi.

## 2.5.1 — Catalogue : filtres etendus, et un catalogue qui ne s'arrete plus a 48

**Le catalogue s'arretait a 48 series.** Il chargeait deux pages puis
plus rien. Les sources qui ignorent la taille de leur catalogue
renvoient un total *provisoire* — une borne basse qui grandit a chaque
page. Le code gardait le PLUS GRAND total vu ; des qu'une page
renvoyait une estimation plus prudente que la precedente, le compteur
restait bloque au-dessus du nombre charge et le defilement infini
concluait « tout est charge ». On prend desormais la valeur la plus
recente, qui est la mieux informee.

Et tant qu'un total n'est qu'une borne basse, l'affichage ne pretend
plus le connaitre : « Affichage de 48 series — d'autres sont
disponibles » plutot qu'un « 48 sur 48 » qui a l'air definitif.

**Trois filtres etaient acceptes par MangaDex depuis toujours sans
qu'aucune interface ne les expose** — annee de publication, langue de
traduction, classification. Ils sont la.

- **Annee** en liste deroulante, pas en saisie libre : l'API attend une
  annee exacte, et un champ texte inviterait a taper « 2020-2024 », qui
  ne renverrait rien sans expliquer pourquoi.
- **Traduit en** : 11 langues, cumulables.
- **Classification** : tout public, suggestif, erotique.
- **Recherche dans les genres** : 25 tags sur MangaDex, sans quoi
  trouver « Psychological » demande de parcourir toute la liste.
- **Resume des filtres actifs**, avec compteur, en haut de la barre :
  sur une colonne longue on perd de vue ce qui est coche, et donc
  pourquoi le catalogue semble vide. Chaque filtre se retire d'un clic.

Une section de filtre que la source ne sait pas traiter est **masquee**
au lieu d'etre affichee sans effet. MangaDex montre les six, WeebCentral
trois. Un filtre visible qui ne change rien est pire qu'un filtre
absent : on le coche, le resultat ne bouge pas, et on croit le catalogue
casse.

Les trois nouveaux filtres se partagent par l'URL, comme les autres.

**Accueil** : « Reprendre la lecture » remontait au-dessus du hero des
qu'une lecture etait en cours. La page changeait donc de structure selon
l'etat du compte, et le hero passait sous la ligne de flottaison pour
tout utilisateur actif. La section reste maintenant a sa place, juste
en dessous.

Extensions mangadex et weebcentral en 1.3.0 (declaration des filtres
supportes, et langue de traduction pour mangadex).

## 2.5.0 — Remediation complete de l'audit de juillet 2026

Cette version traite l'integralite de la partie « ameliorations » de
l'audit du 28 juillet : 32 domaines fonctionnels, hors interface
d'administration. Chaque lot a ete verifie dans un vrai navigateur, sur
les vraies donnees, et pas seulement par des tests.

**Notations et avis**
- **Demi-etoiles** : la note passe sur 10 et s'affiche en 5 etoiles avec
  demis. Cinq crans, c'etait trop grossier — tout finissait a 4.
- On te propose de noter une serie **au moment ou tu la termines**, une
  seule fois, jamais si tu l'as deja notee.
- Ta note est comparee a la **moyenne AniList** : « 4/5 » ne veut rien
  dire sans point de comparaison.

**Commentaires**
- **Portee explicite** a la publication : moi seul, les membres, ou tout
  le monde. L'interface promettait « prive » pendant que l'API servait
  tout a n'importe quel visiteur — ce n'etait pas un reglage manquant,
  c'etait une promesse fausse.
- Avertissement **spoiler** avec devoilement au clic, et rattachement
  d'un commentaire a un chapitre precis.

**Notifications**
- **Regroupement** : une serie qui publie trois fois occupe une ligne,
  pas trois. Les 110 notifications accumulees ont ete fusionnees en 61.
- **Frequence reglable** (jamais, 4 h, 12 h, 24 h, 3 jours) et **mise en
  sourdine par serie**, sans cesser de la suivre.
- « Lire maintenant » ouvre le premier chapitre **non lu**, plus le
  dernier paru : sur trois chapitres de retard, l'ancien lien faisait
  sauter les deux du milieu.
- Les notifications lues de plus de 30 jours sont effacees.

**Statistiques**
- Repartition de tes lectures **par source et par mois**, sur 12 mois,
  avec la part scans / romans.
- **Retrospective annuelle** copiable dans le presse-papiers.
- Les badges affichent ce qu'il **reste a faire** et nomment le prochain
  palier a portee.
- L'objectif hebdomadaire peut se caler sur **ton rythme reel** (mediane
  des 8 dernieres semaines).

**Profil**
- **Confidentialite par section** : statistiques, listes, series
  epinglees et bibliotheque se reglent separement.
- **Apercu public** : voir son profil exactement comme le voit un
  inconnu.
- **Vitrine de series epinglees**, choisie depuis une fiche.

**Historique**
- **Suppression ciblee** : retirer une serie, ou un seul chapitre, sans
  perdre le reste.
- **Export** de l'historique en CSV ou JSON.
- « Reprendre » rouvre a la **position exacte**, pas au debut du
  chapitre.

**Lecture privee**
- **Bandeau permanent** qui nomme l'etat et se coupe d'un clic : un
  liseré de 3 px ne disait pas ce qui etait actif.
- Couverture etendue : progression, chapitres lus, **activite** et
  **recherches recentes** ne sont plus enregistres.
- **Portee par serie** : masquer une lecture sans couper toute la
  session.

**Premier lancement**
- La visite guidee est **interruptible et reprenable** : quitter posait
  le meme drapeau que terminer.
- **« Refuser » les conditions fait enfin quelque chose** : le choix est
  memorise et respecte, avec une explication et un retour possible.
  Auparavant, recharger la page suffisait a passer outre.
- Chaque page presente son **astuce** a la premiere visite, au lieu de
  sept ecrans avant d'avoir rien vu.

**Sources**
- **Etat de chaque source** visible en permanence, et **journal des
  derniers appels** pour comprendre pourquoi une source ne repond pas.
- **Ordre de preference** personnalisable.
- Duree de cache propre a chaque source (un livre du domaine public ne
  change jamais).

**Compte et securite**
- **Sessions actives** listees et revocables **une par une** : changer
  son mot de passe deconnectait jusqu'ici tous ses propres appareils.
- **Politique de mot de passe** : 8 caracteres minimum, refus des mots
  de passe les plus courants et de ceux contenant ton pseudo. La
  longueur prime sur la composition.

**Sauvegarde**
- **Restauration depuis les parametres** : apercu de ce qui va entrer,
  puis confirmation. Le script existait mais demandait un acces SSH.

**Hors-ligne**
- **Poids de chaque serie telechargee** et tri par taille : « 6 Mo
  utilises » ne disait pas par quoi.
- La **file de synchronisation** est visible : une ecriture en attente
  qu'on ne voit pas ressemble a une ecriture perdue.

**Interface**
- **Raccourcis clavier personnalisables**, avec detection des conflits.
- **Theme a contraste renforce** (AAA), pour la basse vision et les
  ecrans en plein soleil.

**Musique**
- Un flux mort **bascule sur un secours** au lieu d'afficher « en
  lecture » sans un son.
- **Ambiance suggeree** selon les tags de la serie.
- Le volume **baisse automatiquement** quand une autre source audio
  demarre, et le dock le dit.

**Application de bureau**
- La croix **reduit dans la zone de notification** et garde le serveur
  actif : la fermer coupait la lecture des autres appareils.
- **Demarrage au login**, desactive par defaut.
- L'ecran de demarrage **dit ce qui a echoue** (serveur, base ou
  extensions) au lieu d'un message unique.

**Deploiement et API**
- `npm run setup` genere une configuration complete avec un vrai secret,
  et `npm run setup:check` l'audite.
- **Page de sante de l'instance** : base, volumes, extensions, age de la
  derniere sauvegarde, espace disque.
- **HTTPS automatique** via une surcouche Caddy optionnelle.
- **Reference d'API generee** (128 operations) et prefixe **`/api/v1`**
  pour les clients tiers.
- Pagination `limit`/`offset` sur les collections, **sans changer la
  forme de reponse existante**.

**Corrections trouvees en verifiant**
- Une image sans source sur le profil rechargeait la page entiere comme
  image.
- Un roman consulte depuis l'historique ouvrait le lecteur d'images.
- Les listes marquees « publiques » n'apparaissaient sur aucun ecran.
- Sept boutons et interrupteurs presents dans l'interface n'etaient
  relies a aucun code.
- Cinq flux Web Push simultanes se remplacaient l'un l'autre : un seul
  arrivait.

## 2.3.4 — Lecture fluide sur les longs chapitres et les volumes

**Lecteur**
- **Le mode défilement ne charge plus tout le chapitre d'un coup.** Toutes les
  pages étaient réclamées en même temps dès l'ouverture : supportable sur un
  chapitre court, ingérable sur un chapitre long — et catastrophique sur un
  **volume complet**. Les pages sont désormais chargées au fil du défilement,
  par petits paquets, et celles qu'on a laissées loin derrière sont libérées.
- **La barre de défilement est juste dès l'ouverture** : chaque page réserve sa
  place avant même d'être chargée, donc plus de sauts pendant la lecture.
- **Fichiers importés (CBZ) : gros gain sur les volumes.** Chaque page était
  décompressée et gardée en mémoire jusqu'à la fermeture du fichier. Sur un
  volume de 300 pages, la mémoire utilisée passe d'environ **1 Go à 8 Mo**.
- Une page qui a échoué se recharge proprement avec « Réessayer », sans
  relancer tout le chapitre.

**Paramètres**
- Nouveau bouton **« Vider le cache »** (section Application) : remet l'app à
  neuf si l'affichage reste figé ou incohérent après une mise à jour. Ton
  compte, ta bibliothèque, ta progression et tes **chapitres téléchargés
  hors-ligne sont conservés**.

## 2.3.3 — Audit de juillet : sécurité, synchro multi-appareils & radio

**Sécurité (audit du 21-22 juillet, traité en entier)**
- Trois vecteurs XSS fermés : pseudo piégé via le bouton « Répondre », liens
  `javascript:` dans les chapitres de romans scrapés (assainis côté serveur ET
  côté lecteur) et dans les EPUB importés.
- Le déploiement « hub sans Docker » ne peut plus exposer `server/` (sauvegardes,
  clé Web Push) ; la mise à jour intégrée exige désormais une session (anti-CSRF).
- Proxy d'images restreint aux domaines des sources connues (`IMG_PROXY_ALLOW`
  pour étendre), rate-limit sur la recherche multi-sources et les images,
  cache d'images borné en mémoire.
- « Mot de passe oublié » envoie un **vrai email** quand un SMTP est configuré ;
  sans SMTP en production, la réponse est honnête au lieu d'un faux succès.
  Le formulaire newsletter du pied de page (qui ne faisait rien) est retiré.
- Désinstallation/réinstallation d'extensions réservées aux admins ; cookie de
  session `Secure` en production ; les erreurs 5xx ne fuient plus de détails
  internes ; base embarquée protégée par mot de passe aléatoire.
- Profil privé : plus aucune fuite (avatar, bio, date d'inscription).

**Accès distant & multi-appareils**
- **L'accès via Cloudflare Tunnel fonctionne** (détection d'origine corrigée).
- L'état activé/désactivé des sources et la **position de lecture des fichiers
  importés** suivent désormais le compte d'un appareil à l'autre.
- Les actions faites hors-ligne (marquer lu, progression) sont **rejouées
  automatiquement** au retour du réseau.

**Interface & accessibilité**
- Journal, Sources, Statistiques et Collections enfin accessibles sur mobile
  (bouton « Plus » dans la barre du bas) ; l'app installée n'est plus verrouillée
  en portrait.
- Aperçu des cartes et suggestions de recherche utilisables **au clavier**
  (flèches, Échap) avec la sémantique d'accessibilité correspondante ; le
  carrousel d'accueil respecte « réduire les animations » et se met en pause
  au focus clavier.
- Messages honnêtes : « Connexion requise » remplace le trompeur « Serveur
  injoignable » sur 8 pages.

**Contenu & données**
- « Tendances » affiche les séries **réellement mises à jour récemment**
  (distinctes du Top manga) ; genres populaires calculés depuis la source active.
- Pourcentage de lecture exact (fini le « 20 pages » deviné) ; pagination du
  Journal, des notifications et de l'historique ; humeur d'une note enfin
  effaçable ; import de sauvegarde beaucoup plus rapide (batché).
- Page profil : 5× moins d'appels serveur au chargement, panneau « Top séries »
  réparé, double fenêtre d'édition corrigée.

**Musique**
- Nouvel onglet **Radio** : des milliers de stations via l'annuaire libre
  Radio Browser (recherche + genres), sans inscription ni clé.

**Sous le capot**
- Migrations de base versionnées, quota de stockage par utilisateur sur les
  imports, alertes de stockage avant téléchargement, caches mémoire bornés,
  Dependabot, **32 tests** (unitaires + intégration MySQL).
- Démarrage de la base embarquée à toute épreuve : le durcissement du mot de
  passe root est best-effort et ne peut jamais empêcher l'app de se lancer.

## 2.3.2 — Fenêtre premium, actualisation fiable & MAJ robustes

**Interface bureau**
- **Fenêtre « premium » sans bordure système** : Inko a désormais sa propre
  barre de titre intégrée (déplacer / réduire / agrandir / fermer) dans le thème
  de l'app, à la place de la barre blanche de Windows. Le splash de démarrage est
  déplaçable avec une croix de secours ; `Alt+F4` reste toujours actif.

**Fiabilité**
- **Bouton « Actualiser » (nouveaux chapitres)** : ne s'interrompt plus avec
  « le serveur met trop de temps à répondre ». Le scan tolère les sources lentes
  (délai de 20 s par série côté serveur, timeout de 3 min côté client), et une
  source bloquée (Cloudflare, site HS) n'empêche plus les autres de se mettre à
  jour. Retour visuel clair pendant la recherche.
- **Mise à jour de l'app plus robuste** : l'installeur est retrouvé
  automatiquement via l'API GitHub (nom stable *ou* installeur versionné), avec
  des messages clairs quand une publication est encore en cours.

## 2.3.1 — Sécurité, téléchargements pause/reprise & performance

**Sécurité (audit du 18 juillet)**
- Déploiement Docker durci : refus de démarrer avec un secret JWT par défaut,
  CORS strict par défaut en production.
- Mises à jour d'extensions épinglées sur une release et vérifiées par SHA-256.
- Proxy d'images durci contre le DNS rebinding ; CSP active aussi en desktop ;
  compte de démonstration retiré par défaut.

**Téléchargements**
- **Pause / reprise / annulation** d'un téléchargement en cours.
- Reprise intelligente (les pages déjà récupérées ne sont pas re-téléchargées)
  et bouton **« Relancer »** pour compléter un chapitre incomplet.

**Performance**
- Compression gzip (scripts ~4× plus légers sur le réseau), cache long pour les
  ressources immuables, chargement paresseux des couvertures de listes.

**Fiabilité**
- Erreurs autrefois silencieuses désormais tracées ; erreurs serveur journalisées
  en production ; vérification hebdomadaire automatique de l'état des sources.

## 2.3.0 — App bilingue FR/EN & audit fonctionnel complet

- **Interface entièrement traduisible FR / EN** (sélecteur de langue au pied de
  page) — sans jamais altérer les titres d'œuvres ni le contenu des chapitres.
- **Filtre de contenu adulte** : œuvres +18 floutées par défaut, avec
  confirmation d'ouverture, réglable dans les paramètres.
- **Rattachement AniList corrigeable** (voir / changer la fiche liée).
- Catalogue « Toutes les sources » paginé, recherche plus profonde (36/source),
  export CSV de la bibliothèque, sauvegarde automatique quotidienne (mode hub).
- Nombreuses corrections : commentaires paginés (plus de disparitions au-delà de
  300), heatmap et séries de lecture en heure locale, sources qui remplissent
  enfin toute la grille, encodage des classiques Gutenberg, stations musicales,
  refonte des notifications.

## Versions antérieures

- **2.2.x** — App 100 % autonome (base embarquée), visite guidée, filtres
  catalogue enrichis, extension « Livres FR », synchronisation AniList complète,
  mise à jour intégrée, splash avec progression.
- **2.2.0** — Client AniList officiel embarqué (connexion en un clic).
- **2.1.0** — Retrait de Spotify, passage en app locale « façon Mihon ».
