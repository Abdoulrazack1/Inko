# Aide — questions fréquentes

Les réponses suivent l'interface telle qu'elle est : les noms entre
guillemets sont ceux des boutons et des réglages. La ligne « thème » sous chaque
titre dit où le sujet est rangé dans le centre d'aide.

## Une source ne répond plus
<!-- thème : Dépannage -->

1. Ouvre la page **Sources** et clique **Essayer** sur la source en cause.
   Le bac à sable déroule la chaîne complète sur une série (recherche, fiche,
   chapitres, pages ou texte) et dit **quelle étape** casse.
2. Ouvre le site de la source dans un navigateur. S'il ne s'affiche pas, ou
   affiche une page de maintenance, c'est lui qui est en panne : Inko n'y
   peut rien, et la source reviendra avec lui.
3. Quand une source échoue plusieurs fois de suite, Inko la met en pause une
   minute plutôt que de faire attendre chaque page. Le message d'erreur
   propose alors **Chercher ailleurs**, qui cherche la même œuvre dans les
   autres sources.
4. Si le site marche et qu'Inko échoue : ouvre une issue « Une source ne
   marche plus » et colle le rapport du bouton **Essayer**.

Certaines sources (NovelBin, Royal Road) refusent les applications avec une
page anti-robot. Inko ne contourne pas ces protections : la source reste
indiquée comme indisponible.

## Passer une série sur une autre source
<!-- thème : Bibliothèque et listes -->

Sur la fiche de la série, menu de la série › **Changer de source…**. Tu
choisis ce qui suit : favori, progression, chapitres lus, notes, note sur 10,
signets ; la place de la série dans tes listes suit aussi. Les chapitres sont
appariés par leur numéro, et le résultat dit lesquels n'existent pas sur la
nouvelle source. Il propose **Annuler la migration**, qui remet tout comme
avant.

## Archiver une série sans la retirer
<!-- thème : Bibliothèque et listes -->

Dans la bibliothèque, clic droit (ou appui long) sur une série, puis
**Archiver**. Elle quitte les vues et n'est plus vérifiée, mais sa
progression, ses chapitres lus et ses notes restent. Pour la retrouver :
menu **⋯**, **Séries archivées**, puis **Rendre à la bibliothèque** sur la
série.

## Ne plus sauter de ligne en lisant un roman
<!-- thème : Romans -->

Dans le lecteur de romans, **Réglages** (touche **S**), volet **Lecture** :
- **Règle de lecture** : une bande claire de deux lignes suit la souris ou le
  doigt, et le reste de la page s'assombrit.
- **Lecture bionique** : le début de chaque mot reste net, la fin s'estompe.
  L'œil s'accroche au début et devine le reste. La recherche, la sélection
  et la lecture vocale ne changent pas.

## Lire une note de bas de page sans perdre sa ligne
<!-- thème : Romans -->

Dans un roman ou un livre EPUB, touchez un appel de note (comme **[1]**) : la
note s'ouvre dans une bulle, juste à côté. Échap, un toucher ailleurs ou un
défilement la referme. **Aller à la note** descend jusqu'à la note, comme
avant.

## Renommer un personnage dans un roman
<!-- thème : Romans -->

Quand une traduction change le nom d'un personnage en cours de route,
sélectionnez le nom dans le texte, puis touchez **Remplacer…** et écrivez le
nom voulu. Il est remplacé dans tous les chapitres de la série. Seuls les
mots entiers sont remplacés, en respectant les majuscules : « Lin » ne touche
pas « Linda ». Dans les réglages de lecture, **Remplacements de noms…** montre
la liste, une ligne par remplacement (`Ancien → Nouveau`), pour la série ou
pour toute la source. Effacez une ligne pour revenir au texte d'origine.

## Mettre mon CSS ou mon script dans les romans
<!-- thème : Romans -->

Sur un ordinateur, ouvre un chapitre, puis **Aa › Lecture › CSS et script
personnels…**.

- **Mon CSS** change l'allure du texte du chapitre, et lui seul : les barres
  ne bougent pas. Par exemple `p { text-indent: 1.5em; }`.
- **Mon script** reçoit les paragraphes et rend ceux à afficher. Il contient
  une fonction `chapitre(paragraphes, infos)` ; `infos` donne la `serie`, le
  numéro du `chapitre`, son `titre`, la `source` et la `langue`.

Un script ne voit ni ton compte ni tes fichiers, et ne va pas sur Internet. Au
bout de deux secondes, il est coupé et le chapitre s'affiche comme avant.
**Tout remettre à zéro**, en haut de la fenêtre, retire les deux. Ils restent
sur cet ordinateur, sans passer sur tes autres appareils.

## Changer la langue des menus

<!-- thème : Appareils et sauvegardes -->

Ouvre **Paramètres › Lecture et apparence**, puis choisis dans **Langue de
l’interface**. La page change tout de suite, sans perdre ta place. Au premier
lancement, l'assistant pose la même question.

Inko parle français, anglais, espagnol, portugais, allemand et italien. Ce centre
d'aide est en français et en anglais : les autres langues le montrent en anglais.

Ce réglage ne touche pas aux chapitres. Leur langue se choisit juste au-dessus,
avec **Langue de lecture**.

## Faire essayer Inko à quelqu'un
<!-- thème : Dépannage -->

Pour savoir si Inko est simple, prête-le à quelqu'un qui ne le connaît pas :
**Paramètres**, **Aide**, **Faire essayer Inko**.

Il y a cinq choses à faire, chronométrées, puis dix phrases à noter de 1 à 5.
Inko en tire un **score sur 100** : 68 est la moyenne, au-dessus de 80 c'est très
bon. Le score de chaque version est gardé, pour voir si la suivante fait mieux.

Ne l'aide pas pendant l'essai. Cinq personnes suffisent à trouver la plupart des
blocages. Rien n'est envoyé : **Exporter** donne un tableau.

## Mettre Inko sur un iPhone ou un iPad
<!-- thème : Appareils et sauvegardes -->

Il n'y a pas d'application à télécharger : Inko se pose sur l'écran d'accueil.

1. Ouvre l'adresse de ton Inko dans **Safari**.
2. Touche **Partager**, puis **Sur l'écran d'accueil**, puis **Ajouter**.
3. Ouvre Inko par sa nouvelle icône : il prend tout l'écran.

Les téléchargements et les notifications demandent une adresse en **https**. Sans
elle, tu lis tant que l'ordinateur répond. Les notifications demandent aussi iOS
16.4 ou plus récent.

## Tourner les pages avec un casque ou une montre
<!-- thème : Lire -->

Dans l'application Android : **Paramètres**, **Ce téléphone**, puis **Tourner les
pages avec un casque ou une montre**.

- **Suivant** et **précédent** changent de page, dans les planches et les romans.
- Un écouteur à un seul bouton avance d'une page.
- Une montre reliée au téléphone montre ces boutons dans ses commandes de musique.

Pendant la lecture, ces boutons ne commandent plus la musique. Ils lui reviennent
dès que tu quittes la page. Les **touches de volume** tournent aussi les pages.

## Écouter un roman, écran éteint compris
<!-- thème : Romans -->

Dans le lecteur de romans, ou dans un livre EPUB de tes fichiers, touche le
haut-parleur. La voix commence au premier paragraphe visible, suit le texte mot
à mot et passe toute seule au chapitre suivant, qui se marque lu.

- **Dans l'application Android**, éteins l'écran ou change d'application : la
  voix continue. L'écran verrouillé montre pause, paragraphe précédent,
  paragraphe suivant et chapitre suivant. Les boutons d'un casque marchent aussi.
  Débrancher le casque ou recevoir un appel met en pause.
- **Dans un navigateur ou l'application Windows**, la page doit rester ouverte.

Pour commencer à un endroit précis, sélectionne quelques mots, puis **Écouter à
partir d'ici**. Si tu arrêtes, la voix reprend au même mot la prochaine fois.

Quitter le lecteur arrête la voix : c'est lui qui va chercher les chapitres.

## Changer la voix, sa vitesse, ou l'arrêter toute seule
<!-- thème : Romans -->

Pendant l'écoute, touche les curseurs dans la petite barre du bas. Tu y choisis
la **vitesse**, la **voix** et sa **hauteur**, et **S'arrêter tout seul** :
après 15 minutes à 1 heure, ou à la fin du chapitre. Chaque changement s'entend
tout de suite.

La voix et sa hauteur se retiennent par langue : celle que tu choisis pour un
roman en français ne lira pas un roman en anglais. Sur Android, **Ajouter une
voix** ouvre les réglages du téléphone, où tu peux en télécharger d'autres.

Si l'administrateur du hub y a relié un moteur de voix, la liste commence par les
**Voix du hub** : elles sonnent bien plus naturelles. La phrase qui se dit est
montrée dans le texte. **Garder l'audio de ce chapitre** le range sur l'appareil,
pour l'écouter sans réseau. Si le hub ne répond plus, une voix de l'appareil
continue au même endroit.

## Lire un roman avec ma propre police
<!-- thème : Romans -->

Dans le lecteur de romans, ouvrez les réglages (touche **S**), puis
**Importer une police…** sous les quatre polices proposées. Choisissez un fichier
TTF, OTF, WOFF ou WOFF2 de 5 Mo au plus, par exemple OpenDyslexic ou Atkinson
Hyperlegible. Elle apparaît à côté de **Aérée** et reste sur cet appareil
seulement. **Retirer ma police** l'efface et revient à la police d'origine.

## Régler le texte d'un roman
<!-- thème : Romans -->

Dans le lecteur de romans ou dans un livre importé, **Aa** (touche **S**)
ouvre les réglages. Chaque choix s'applique tout de suite, derrière :

- **Papier et texte** : la couleur du papier, la taille, la police.
- **Mise en page** : alignement, interligne, largeur des lignes, espace entre
  les paragraphes, marges, coupure des mots longs.
- **Lecture** : défilement ou pages, règle de lecture, lecture bionique,
  nettoyage du texte. Un livre importé n'a pas ce volet.

**Comme Inko** suit le thème de l'application, clair le jour et sombre la
nuit si tu l'as réglé ainsi. Les autres papiers ne changent que la lecture.

## Lire un roman en japonais, chinois, coréen ou arabe
<!-- thème : Romans -->

Rien à régler : Inko reconnaît l'écriture du texte, même quand la source annonce
une autre langue.

- **Arabe et hébreu** : le texte se lit de droite à gauche. En mode pages, la
  suite est à gauche : flèche **←**, ou un appui sur le bord gauche.
- **Japonais et chinois** : les lignes se coupent aux bons endroits, et le temps
  restant compte les caractères.
- **Coréen** : les mots ne sont jamais coupés au milieu.

C'est pareil pour un livre importé (EPUB, MOBI, FB2), même si le fichier annonce
une autre langue.

## Lire un CBZ ou un PDF page par page
<!-- thème : Lire -->

Ouvre le fichier, puis **Aa** (touche **S**) :

- **Affichage** : défilement, une page, ou deux pages côte à côte. La première
  page, la couverture, reste seule.
- **Sens de lecture** : vers la droite pour une BD, vers la gauche pour un manga.

Inko garde ton choix pour chaque fichier. Pour tourner la page : les flèches,
**Espace**, un clic sur un côté de la page, ou un balayage au téléphone. **F**
passe en plein écran.

## Trouver un réglage du lecteur
<!-- thème : Lire -->

Dans le lecteur, **Réglages** (touche **S**) s'ouvre sur quatre volets :

- **Page** : mode et sens de lecture, ajustement, écart, planches doubles.
- **Image** : fond, luminosité, lumière chaude, couleurs, qualité.
- **Gestes** : où toucher pour tourner la page, défilement, clavier.
- **Lecture** : quand compter un chapitre comme lu, rappel pour t'arrêter.

En bas, **Pour cette série seulement** garde le fond, le sens, l'ajustement
et les couleurs pour la série ouverte, sans toucher aux autres.

## Lire sur une tablette ou en tournant le téléphone

<!-- thème : Lire -->

Sur une tablette posée à plat, le manga s'ouvre tout seul en double page, comme
un livre. Tourne-la debout : tu repasses à une page à la fois. Pour garder une
seule page, choisis « Page » dans les réglages du lecteur.

Au téléphone couché, la page prend toute la largeur pour que les bulles restent
lisibles. Touche « suite » : tu descends dans la page, et elle ne se tourne
qu'une fois en bas. Pour revoir la page entière, décoche « Page large en
paysage » dans les réglages du lecteur, volet « Page ».

Un roman lu en mode « Pages » s'ouvre sur deux colonnes dès que l'écran est
assez large.

## Faire glisser les pages en les tournant
<!-- thème : Lire -->

Dans le lecteur, **Réglages** (touche **S**), volet **Gestes**, **D'une page
à l'autre** : **Direct** (la page change d'un coup), **Glisser** (elle arrive
du côté où l'on lit) ou **Fondu**. Si les animations sont réduites, sur
l'appareil ou dans **Paramètres**, les pages changent toujours d'un coup.

## Inviter quelqu'un sur mon hub
<!-- thème : Comptes et foyer -->

Dans **Paramètres**, carte **Comptes et signalements** (administrateurs d'un
hub à plusieurs comptes), **Création de comptes** propose trois choix :
**Ouvertes**, **Sur invitation** ou **Fermées**. Sur invitation, **Créer un
lien d'invitation** donne un lien valable 1, 7 ou 30 jours, et une seule fois.
Copiez-le tout de suite : il ne sera plus affiché. La personne l'ouvre, et la
création de compte est déjà remplie avec son code. **Retirer** annule un lien
encore inutilisé.

## Exporter mes téléchargements en CBZ
<!-- thème : Fichiers et hors ligne -->

Dans **Téléchargements**, **Exporter en CBZ** sous une série crée une archive
lisible par toutes les liseuses de BD (et par Komga ou Kavita), avec un
fichier ComicInfo.xml : titre, nombre de chapitres et de pages, source,
langue. Pour plusieurs séries, touchez **Sélectionner**, cochez-les, puis
**Exporter en CBZ** : vous recevez une archive qui contient un CBZ par série.
Rien n'est retéléchargé : seules les pages déjà sur l'appareil sont incluses,
et les romans sont écartés.

## Suivre un parcours de lecture
<!-- thème : Bibliothèque et listes -->

**Catalogue › Tendances › Parcours de lecture** propose des classiques à lire
dans l'ordre : enquêtes, science-fiction, sport, webtoons, romans… Une série
**Terminée** dans ta bibliothèque compte toute seule. Pour une œuvre lue
ailleurs, touche **Déjà lu**.

**Suivre ce parcours** met la prochaine étape sur ton accueil, sur tous tes
appareils. **Sur ton accueil** l'en retire.

## Composer mon accueil
<!-- thème : Bibliothèque et listes -->

En bas de l'accueil, **Personnaliser l'accueil** permet de masquer et de
ranger les blocs. **Ajouter un rayon de ma bibliothèque** y ajoute un rayon
de plus : une catégorie, une étiquette, un statut, les séries les plus en
retard, ou celles laissées de côté (des chapitres attendent et rien n'a été
lu depuis 30 jours). Huit rayons au plus ; ✕ en retire un, **Rétablir**
revient à l'accueil d'origine.

## Regrouper ma bibliothèque
<!-- thème : Bibliothèque et listes -->

À côté du tri, la liste **Sans regroupement** propose de découper la
bibliothèque en sections : par statut, par source, par auteur, par catégorie,
ou mangas et romans. Le tri choisi s'applique dans chaque section. Touche le
titre d'une section pour la replier ou la déplier ; Inko s'en souvient.
L'auteur est celui saisi dans la fiche de la série (**Modifier la fiche**).

## Agir sur plusieurs séries d'un coup
<!-- thème : Bibliothèque et listes -->

Dans la **Bibliothèque**, touchez **Sélectionner**, puis les séries voulues
(ou **Tout**). Une barre apparaît en bas ; les actions qui n'y ont pas la
place, comme le statut, les étiquettes ou l'export, sont derrière **Plus** :

- **Marquer lu** marque tous les chapitres des séries choisies. **Annuler**,
  juste après, ne retire que ce qui vient d'être marqué.
- **Télécharger…** met en file les 5 ou 10 prochains chapitres non lus de
  chaque série, ou tous. Les romans se téléchargent depuis leur lecteur.
- **Exporter** enregistre un tableau (CSV) des séries choisies, à ouvrir dans
  un tableur.

## Créer une liste et la ranger
<!-- thème : Bibliothèque et listes -->

**Mes listes › Nouvelle liste**, puis **Ajouter une série** depuis sa page.
**Continuer** ouvre la première série déjà commencée, et la ligne sous le titre
compte celles que tu as terminées.

Depuis le catalogue, la page d'une série ou la bibliothèque, **Ajouter à une
liste** montre tes listes : touche-en une pour y ranger la série, touche-la
encore pour l'en retirer. Dans la bibliothèque, choisis plusieurs séries puis
**Liste…** pour les ranger d'un coup.

**Organiser** montre une rangée par série : glisse la poignée pour la changer
de place (au clavier, flèche haut ou bas), la corbeille la retire. **Mon
ordre** garde ce rangement ; les autres tris ne le touchent pas.

Une **liste intelligente** se remplit toute seule avec les séries de ta
bibliothèque qui suivent tes critères. Ses critères se règlent derrière **⋯ ›
Régler les critères**. Sous tes listes, quatre sont déjà réglées : **À
rattraper**, **Laissées de côté**, **Coups de cœur** et **À commencer**. Touche
celle que tu veux, puis enregistre.

## Remplir une liste à plusieurs
<!-- thème : Bibliothèque et listes -->

Depuis une liste, **⋯ › Inviter quelqu'un** montre les comptes de ton hub.
**Peut modifier** : ajouter, retirer et ranger des séries. **Peut lire** : la
voir, à jour, sans y toucher. La personne est prévenue par la cloche, et la
liste apparaît dans ses **Mes listes** avec ton nom.

Sous chaque série, on voit qui l'a ajoutée. Le nom de la liste, les invités et
la suppression restent à son auteur ; un invité peut la quitter quand il veut
(**⋯ › Quitter la liste**).

## Suivre ou signaler la liste de quelqu'un
<!-- thème : Bibliothèque et listes -->

Sur la page publique d'une liste, **Suivre** la range dans **Mes listes ›
Listes suivies** : c'est l'original, qui se met à jour quand son auteur y
ajoute des séries (pour en faire ta version, **Copier chez moi**). **Ne plus
suivre** la retire. **⋯ › Signaler** envoie la liste aux administrateurs du
hub, avec la raison que tu donnes ; ils peuvent la rendre privée.

**Sur le téléphone, sans PC** : **Mes listes › Ouvrir un lien**, puis colle le
lien reçu. **Suivre** et **Copier chez moi** marchent pareil. Le téléphone
demande la liste au PC de la personne qui la partage : s'il est éteint, tu vois
ta dernière copie. Une adresse qui commence par `192.168` ne s'ouvre que sur le
même Wi-Fi que ce PC.

## Montrer une liste à quelqu'un à côté de moi
<!-- thème : Bibliothèque et listes -->

Ouvre la liste, puis **⋯ › Partager**. Si elle est privée, Inko te propose de
la rendre publique. Un QR apparaît : la personne le scanne avec l'appareil
photo de son téléphone et la liste s'ouvre, sans compte. Le lien est aussi
affiché dessous, avec **Copier le lien** et **Envoyer…**. **⋯ › Rendre privée**
la referme : le lien ne s'ouvre plus.

## Trouver des images plus nettes
<!-- thème : Lire -->

Une page floue vient souvent de la source, pas de ton écran. Dans le lecteur,
**Réglages › Chercher des images plus nettes** mesure le chapitre chez toutes les
sources qui ont la série, et ouvre la meilleure à côté de la tienne.

La largeur des images est écrite en pixels : plus elle est grande, plus l'image
est fine. **Plus nette** n'apparaît que si la différence se voit. Si la série est
dans ta bibliothèque, **Adopter cette source** y déplace ta lecture ; c'est
annulable.

## Me souvenir d'une série laissée de côté
<!-- thème : Lire -->

Sur la fiche d'une série que tu n'as pas ouverte depuis deux semaines, **Où en
étais-tu ?** remontre les cinq dernières pages que tu as vues (ou, pour un
roman, les dernières phrases lues) et ta dernière note.

Rien n'y dépasse l'endroit où tu t'es arrêté : ni une page de plus, ni la note
d'un chapitre suivant. Touche une page pour y revenir. La croix masque ce rappel
jusqu'à la prochaine pause ; **⋯ › Où en étais-je ?** le montre quand tu veux.

## Me rappeler de reprendre une série
<!-- thème : Bibliothèque et listes -->

Sur la fiche d'une série de ta bibliothèque, le bouton de bibliothèque
propose **Me le rappeler…** : dans une semaine, deux semaines, un mois ou
trois mois, ou quand 5, 10, 20 ou 50 chapitres non lus attendent. Le rappel
arrive dans tes notifications, puis s'efface. Un nouveau choix remplace
l'ancien ; **Retirer le rappel** l'annule.

## Noter quand j'ai commencé et fini une série
<!-- thème : Journal et statistiques -->

Sur la fiche d'une série, sous **Mon avis**, le bloc **Mes dates** garde le
jour où vous l'avez commencée, celui où vous l'avez finie, et le nombre de
relectures. Si vous en avez déjà lu des chapitres, Inko propose ces dates
d'après vos lectures : **Reprendre** les remplit, vous pouvez les corriger
avant d'**Enregistrer mes dates**. Elles suivent votre compte et ses exports.

## Envoyer mon journal vers Obsidian ou Readwise
<!-- thème : Journal et statistiques -->

Dans le **Journal**, menu **⋯**, puis **Envoyer vers Obsidian ou Readwise**.
Une fois relié, chaque note part toute seule une demi-minute après que tu l'as
écrite.

- **Un dossier** : donne le chemin de ton coffre Obsidian, ou de n'importe quel
  dossier, sur l'ordinateur qui héberge Inko. Inko y crée un sous-dossier
  **Inko** avec un fichier par série. Il n'écrit qu'entre ses deux repères :
  ajoute tes liens et tes remarques au-dessus ou au-dessous, ils restent. Tu
  peux aussi renommer le fichier. Si tu effaces les repères, Inko laisse le
  fichier tel quel et te le dit. Il n'efface jamais rien dans ce dossier.
- **Readwise** : colle le jeton de la page *readwise.io/access_token*. Tes
  passages surlignés arrivent avec ton avis en note. Une note corrigée dans
  Inko est corrigée là-bas ; une note supprimée y reste.

## Voir quels genres je lis le plus
<!-- thème : Journal et statistiques -->

Dans **Statistiques**, le bloc **Ce que tu lis** montre tes cinq premiers
genres, avec leur part dans tes chapitres lus. Un genre ouvre sa page dans le
catalogue. Il faut trois genres pour que le bloc apparaisse. Les genres sont
ceux des fiches déjà ouvertes sur cet appareil. À droite de la carte de
l'année, le total de chaque jour de la semaine dit quand tu lis le plus.

## Savoir combien de temps il me faut pour rattraper
<!-- thème : Journal et statistiques -->

Dans **Statistiques**, le bloc **Vitesse de lecture** donne ton temps moyen
par chapitre, mesuré sur les trois derniers mois, puis le temps qu'il te
faudrait pour lire tous les chapitres en retard de tes séries en cours, et
les plus longues à rattraper : « Il te reste 3 h 20 ». Il faut au moins trois
jours de lecture dans Inko pour avoir un chiffre. Les chapitres marqués lus
en lot ne comptent pas dans le calcul.

## Voir à quoi je passe mon temps de lecture
<!-- thème : Journal et statistiques -->

Dans **Statistiques**, le bloc **Temps par série, source, genre et auteur**
montre le temps passé à lire, en tableau. Les boutons **Série**, **Source**,
**Genre** et **Auteur** changent le regroupement ; le choix est retenu. Le
temps se compte quand tu lis dans Inko : mangas, romans et fichiers importés.
Il s'arrête quand la page passe en arrière-plan, ou après dix minutes sans un
geste. Les genres sont ceux des fiches déjà ouvertes sur cet appareil, et une
série de deux genres compte dans les deux. L'auteur vient de la fiche de la
série dans ta bibliothèque.

## Me fixer plusieurs objectifs de lecture
<!-- thème : Journal et statistiques -->

Sur la page **Statistiques**, sous l'objectif de la semaine et le défi de
l'année, **Ajouter un objectif** en propose d'autres : des chapitres, des
heures ou des séries terminées, par semaine, par mois ou par an, pour tout ce
que vous lisez, les mangas et webtoons ou les romans seulement. Les heures
comptent toujours tout : le temps de lecture ne sait pas quelle série est
ouverte. Six objectifs au plus ; **Retirer** se rattrape avec **Annuler**.

## Mettre une photo de profil
<!-- thème : Comptes et foyer -->

Sur ton profil, **Éditer** puis **Importer une photo…** : choisis une image,
fais-la glisser et règle le zoom pour choisir ce qui reste dans le cercle,
puis **Utiliser cette photo**. Elle est réduite sur ton appareil avant
l'envoi ; la photo d'origine ne quitte pas ton appareil. **Retirer la photo**
remet ta lettre ou ton emoji. Si ton profil est privé, toi seul vois la photo.

## Quelqu'un a-t-il essayé d'entrer dans mon compte ?
<!-- thème : Comptes et foyer -->

**Paramètres**, carte **Sessions actives**, ligne **Journal des
connexions**, puis **Voir**. Les 100 dernières connexions y sont, réussies
ou non, avec l'appareil, l'adresse et l'heure. Si des tentatives ont échoué
ces 30 derniers jours, la ligne le dit. Une adresse inconnue : change ton
mot de passe, puis **Fermer les autres**.

## Effacer ce que j'ai lu ou regardé
<!-- thème : Journal et statistiques -->

**Paramètres**, ligne **Effacer mes traces**, puis **Choisir…**. Tu coches
ce qui part : ce que cet appareil garde en mémoire (couvertures et pages
vues, positions de lecture fines, reprise de la lecture vocale), ton
historique de lecture, tes notifications. Ta bibliothèque, tes listes, tes
notes, tes chapitres téléchargés et tes réglages restent.

## Je confonds le vert et le rouge
<!-- thème : Lire -->

**Paramètres**, carte **Apparence**, ligne **Couleurs des signaux** :
**Rouge-vert** remplace le vert par du bleu et le rouge par du vermillon,
**Bleu-jaune** remplace le bleu par du violet. Seules les couleurs qui
disent « réussi », « erreur », « information » et « attention » changent ;
la couleur d'accent reste celle que tu as choisie.

## Choisir ce que mon profil public montre

<!-- thème : Comptes et foyer -->

Ouvre « Profil », puis « Profil public ». Des interrupteurs y disent ce que les
autres voient. Tes chiffres, tes
listes publiques, ta bibliothèque : la page change aussitôt. « Profil privé » ne
laisse voir que ton pseudo.

« Choisir mes séries » compose ta vitrine. Touche les couvertures dans l'ordre où
tu veux les montrer. Les douze premières ouvrent ton profil, et toutes restent
en tête de ta bibliothèque.

« Aperçu public » te montre la page comme la voit quelqu'un qui n'est pas
connecté.

## Être prévenu des nouveaux chapitres sur mon téléphone
<!-- thème : Appareils et sauvegardes -->

Dans l'application Android, ouvre **Paramètres › Appareils** et allume **Notifications de nouveaux chapitres**. Le téléphone demande alors lui-même à ton hub ce qui est sorti, au plus toutes les quinze minutes, même application fermée.

Sans PC, il cherche tout seul dans tes sources, quand tu ouvres l'application puis plusieurs fois par jour quand elle est fermée. Android choisit le moment, et attend si la batterie est faible. Le rythme se choisit dans **Notifications**, menu **⋯**, **Quand me prévenir**. Pour faire taire une série, ouvre sa fiche.

Pour épargner ton forfait, allume **Vérifier seulement en Wi-Fi** : en données mobiles, il attend. Un partage de connexion depuis un autre téléphone ne compte pas comme du Wi-Fi.

Quelles séries vérifier, et à quel rythme ? Cela se règle dans la bibliothèque, onglet des nouveautés, catégorie par catégorie. Avec un PC, le hub s'en occupe : ton téléphone ne contacte aucun site.

## Recevoir mes notifications sur Discord, Telegram ou ntfy
<!-- thème : Appareils et sauvegardes -->

Sur la page **Notifications**, ouvre **Où les recevoir** (sur téléphone, dans le
menu **⋯**), puis **Ajouter un canal**. Discord, Telegram, ntfy, Gotify et les
webhooks marchent avec ou sans PC. Le courriel demande un PC. Un essai part tout
de suite : s'il n'arrive pas, rien n'est gardé et Inko dit quoi corriger.

Sans PC, c'est le téléphone qui envoie, dès qu'il trouve un nouveau chapitre.

## Me rappeler une notification plus tard
<!-- thème : Appareils et sauvegardes -->

Sur la page **Notifications**, chaque ligne a deux boutons. **Plus tard**
la fait disparaître et la ramène, non lue, dans 1 heure, 3 heures, demain ou
dans une semaine. **Archiver** la range sous le filtre **Archivées** : elle
n'est plus effacée, ni par **Effacer les lues** ni au bout de 30 jours.
**Remettre** la renvoie dans la liste.

## J'ai retiré des séries par erreur
<!-- thème : Bibliothèque et listes -->

Juste après un retrait, le message en bas de l'écran propose **Annuler** :
les séries reviennent avec tout ce qui les accompagnait. Côté serveur, une
série retirée reste **30 jours** dans une corbeille avant d'être effacée.
Avant de retirer 10 séries ou plus d'un coup, Inko fait aussi une sauvegarde
complète.

## Sauvegarder et restaurer
<!-- thème : Appareils et sauvegardes -->

- **Paramètres › Données › Exporter mes données** : un fichier JSON de tout ton
  compte. **Exporter une sauvegarde chiffrée** : le même, protégé par une
  phrase que tu choisis.
- **Paramètres › Données › Importer une sauvegarde** : relit un de ces
  fichiers. La restauration **fusionne** : rien de ce que tu as aujourd'hui
  n'est supprimé, et l'état d'avant est lui-même sauvegardé.
- **Paramètres › Sauvegardes automatiques** : le hub fait une sauvegarde
  chaque jour. Chaque ligne a un bouton **Restaurer** qui montre d'abord ce
  qu'elle contient.
- **Sur un téléphone sans PC**, la même carte garde une copie par jour quand
  quelque chose a changé, et une avant chaque import ou retour en arrière.
  **Revenir à ce jour** te rend la bibliothèque de ce jour-là. Ces copies restent
  dans l'application : la désinstaller les efface. **Exporter mes données** en
  met une ailleurs.
- Avec un PC, chaque sauvegarde du jour est aussitôt **relue et restaurée à blanc** : le
  hub la remet dans la base sous un compte temporaire, compare table par table
  avec le fichier, puis annule tout. La liste dit « vérifiée » ou « ne se
  restaure pas entièrement » ; dans le second cas, les administrateurs
  reçoivent une notification. Le bouton **Vérifier** relance l'essai sur
  n'importe quelle sauvegarde (administrateur).
- Les fichiers que tu as importés toi-même (EPUB, CBZ, PDF) ne sont **pas**
  dans ces sauvegardes. **Paramètres › Où sont mes données** indique leur
  dossier : copie-le à part.
- **Paramètres › Où sont mes données** dit aussi si le disque est chiffré. S'il
  ne l'est pas, qui prend l'ordinateur peut lire ta bibliothèque. Windows sait le
  chiffrer : **Ouvrir le réglage** y mène. Garde sa clé de récupération ailleurs
  que sur cet ordinateur : sans elle, plus personne ne lit le disque, toi compris.
- **Paramètres › Où sont mes données** montre aussi la place libre sur le
  disque de chaque dossier. Sous 2 Go libres (ou 5 % du disque), la carte
  l'écrit en rouge et les administrateurs reçoivent une notification, au plus
  une fois par jour : libère de la place avant que les sauvegardes échouent.

Si l'application ne démarre plus, la restauration se fait aussi en ligne de
commande, sur le PC qui héberge Inko :

```powershell
cd server
node scripts/restore-backup.js --list
node scripts/restore-backup.js <fichier> --user <id> --dry-run
node scripts/restore-backup.js <fichier> --user <id>
```

`--dry-run` montre ce qui serait restauré sans rien écrire.

### Garder une copie ailleurs que sur ce PC

Toutes ces sauvegardes vivent sur le disque qu'elles protègent. Pour qu'un
disque qui lâche ou un PC volé n'emporte pas tout, ouvre **Paramètres › Copie
sur un autre serveur** (administrateur) et choisis où elles partent aussi :

- **Nextcloud ou NAS** : l'adresse WebDAV du dossier, ton identifiant et ton
  mot de passe ;
- **Stockage S3** (Scaleway, OVH, Amazon, Backblaze B2, Cloudflare R2, ou un
  MinIO chez toi) : l'adresse du service, le nom du compartiment et une clé.
  Crée une clé limitée à ce compartiment, avec le droit de lire, d'écrire, de
  lister et d'effacer.

Les copies sont chiffrées avec une phrase que tu choisis. Note-la ailleurs que
sur ce PC : sans elle, personne ne peut les relire. **Copier maintenant** essaie
le réglage, et **Récupérer la dernière copie** la ramène sur un nouveau PC.

Pour Google Drive ou OneDrive, passe par le dossier que leur application
synchronise : désigne-le avec la variable `BACKUP_COPIE_DIR`. Elle accepte aussi
un disque externe ou un partage réseau. Chaque sauvegarde y est
recopiée, **toujours chiffrée**, avec la même rotation. Dans l'application de
bureau, la clé est celle de l'installation ; sur un serveur, pose aussi
`BACKUP_PASSPHRASE`, et garde cette phrase ailleurs que sur le serveur. L'état
de la dernière copie s'affiche dans **Paramètres › Santé de l'instance**.

Pour restaurer depuis une copie, donne son chemin complet à
`restore-backup.js`.

## Revenir aux réglages d'origine
<!-- thème : Dépannage -->

Dans **Paramètres**, un réglage modifié porte un **↺** qui le remet à sa
valeur d'origine. **Réinitialiser la lecture** et **Réinitialiser
l’apparence** font de même pour toute la section, et **Tout réinitialiser**
(carte Apparence, « Emporter tous mes réglages ») pour l'ensemble. Une
feuille liste d'abord ce qui va changer. Ton compte, ta bibliothèque et tes
notes ne sont pas touchés.

## Changer d'appareil
<!-- thème : Appareils et sauvegardes -->

**Paramètres › Données › Changer d'appareil** guide le déménagement d'un PC ou
d'un hub à un autre :

1. Sur l'ancien appareil, **Je pars d'ici** montre ce qui part et crée le
   fichier, protégé par une phrase de passe si tu veux.
2. Sur le nouveau, connecte-toi, puis **J'arrive ici** : choisis le fichier,
   regarde ce qu'il contient, importe.
3. Inko compare ensuite, catégorie par catégorie, le fichier et ton compte, et
   liste les sources à installer pour que toutes tes séries s'ouvrent.

Les fichiers importés à la main (EPUB, CBZ, PDF) ne voyagent pas avec : copie
leur dossier à part. Pour déménager tout un hub avec tous ses comptes, copie
plutôt une sauvegarde automatique et restaure-la là-bas.

## Relier un service de suivi
<!-- thème : Services et autres applications -->

**Paramètres › Comptes liés** relie, en plus d'AniList : MyAnimeList,
MangaUpdates, Kitsu, Shikimori, Bangumi et MangaBaka.

- **MangaUpdates, Kitsu** : identifiant et mot de passe. Le mot de passe sert
  une fois, à ouvrir la session ; Inko ne le garde pas.
- **Bangumi, MangaBaka** : un jeton personnel, créé dans ton compte sur le
  service, à coller dans Inko.
- **MyAnimeList, Shikimori** : la page du service s'ouvre, tu acceptes, et tu
  reviens dans Inko. L'administrateur du hub doit d'abord créer l'application
  (gratuite) et en saisir l'identifiant : le bouton **Configurer** de la même
  ligne explique quoi faire.

Les jetons restent chiffrés sur le hub et ne partent pas dans l'export.

**Sur le téléphone, sans PC**, tout se relie de la même façon. Pour MyAnimeList
et Shikimori, touche **Configurer**, crée ton application (gratuite) sur le site
du service avec l'adresse de retour affichée, `inko://suivi-retour`, puis colle
son identifiant dans Inko. Les envois partent quand Inko est ouvert. Si tu relies
ensuite un PC, connecte tes services sur le PC : c'est lui qui s'en charge.

### Ce que je lis part tout seul

Le menu de la bibliothèque ouvre la page **Services de suivi**.
Une fois tes séries associées, un chapitre lu, un statut ou une note partent
vers le service dans la minute. Inko ne fait jamais reculer ta progression
là-bas : si tu y es plus avancé, rien ne bouge.

- **Envois** montre ce qui attend, ce qui est parti et ce qui n'est pas passé,
  avec la raison. Si le service est en panne, Inko réessaie de plus en plus
  tard pendant un jour et demi ; ensuite, **Réessayer** relance l'envoi.
- L'interrupteur en haut de cet onglet arrête l'envoi automatique, service par
  service.
- **Écarts** met les deux versions côte à côte : touche celle que tu gardes.

AniList a sa propre synchronisation, réglée dans **Paramètres › Comptes liés**.

## Reprendre ma liste Goodreads, Hardcover ou MyAnimeList
<!-- thème : Services et autres applications -->

**Paramètres › Données › Reprendre une liste d'ailleurs** lit le fichier que ces
sites te laissent télécharger :

- **Goodreads** : « My Books », puis « Import and export ».
- **Hardcover, StoryGraph, Open Library** : l'export de ta bibliothèque, dans les
  réglages de ton compte.
- **MyAnimeList, AniList, Mihon** : l'export de ta liste ou la sauvegarde de
  l'application.

Inko cherche chaque titre dans ses sources. Un livre n'est ajouté que si le titre
et l'auteur correspondent ; ses statut, note, avis et dates suivent. Les autres
sont listés à la fin : beaucoup de romans récents n'existent dans aucune source
d'Inko. Reprendre deux fois le même fichier ne crée pas de doublon.

## Écouter un livre audio
<!-- thème : Fichiers et hors ligne -->

Dans **Bibliothèque › Mes fichiers**, ajoute un **M4B**, un **M4A** ou des
**MP3** (1 Go au plus par fichier). Inko lit dans le fichier le titre, l’auteur,
la voix, la durée, la couverture et les chapitres. Un livre découpé en plusieurs
MP3 ne fait qu’une carte : les parties s’enchaînent toutes seules. Si elles
n’ont pas d’étiquette, range-les dans un dossier au nom du livre et choisis **Un
dossier** : le numéro dans le nom du fichier donne l’ordre.

Touche la couverture pour écouter. Tu peux sauter de trente secondes, changer de
chapitre, régler la **vitesse** de 0,5 à 3, et demander l’arrêt dans quelques
minutes ou à la fin du chapitre avec le **minuteur**. Au clavier : espace pour
écouter ou mettre en pause, les flèches pour reculer et avancer, `N` et `P` pour
changer de chapitre. L’écran verrouillé et le casque commandent la lecture eux
aussi.

Ta place est gardée sur ton compte : tu reprends au même endroit sur un autre
appareil. Après une longue pause, Inko revient dix secondes en arrière pour te
remettre dans l’histoire. Le temps d’écoute compte dans tes statistiques.

Le son vient du hub à mesure que tu écoutes : il faut donc pouvoir le joindre.
Sur un téléphone sans hub, le livre est gardé sur l’appareil et s’écoute partout.
Un livre protégé par sa boutique (AAX) n’est pas lu.

## Lire mes propres fichiers
<!-- thème : Fichiers et hors ligne -->

**Bibliothèque › Importer un fichier** accepte les EPUB, PDF et CBZ, et aussi
les CBR, CB7 et CBT : ceux-là sont convertis en CBZ sur ton appareil avant
d’être rangés, planches dans l’ordre. La série, le numéro, les auteurs et les
genres que le fichier déclare (ComicInfo.xml d’un CBZ, fiche d’un EPUB) sont
repris : les tomes d’une même série se rangent ensemble. Le bouton **Fiche** d’un
fichier permet de tout corriger : titre, couverture, série, auteurs, genres,
résumé, et des notes visibles de toi seul.

Les livres **MOBI**, **AZW3** et **FB2** (anciennes liseuses, Kindle) deviennent
des EPUB sur ton appareil, avec leur sommaire, leurs images, leur couverture et
leurs notes. Un livre verrouillé par sa boutique (DRM) n'est pas ouvert : Inko te
le dit et ne range rien. Le format KFX n'est pas lu.

Tes propres textes s'importent aussi : un **.txt**, un **Markdown** (.md) ou un
document **Word** (.docx) devient un EPUB sur ton appareil, avant d'être rangé.
Les titres découpent les chapitres (dans un .txt, une ligne seule comme
« Chapitre 3 ») ; le gras, l'italique, les listes et les citations sont gardés.
Les images et les tableaux d'un document Word ne le sont pas. Dans un dossier
importé en entier, les .txt et .md sont laissés de côté (ce sont souvent des
« lisez-moi ») : choisis-les un par un.

**Une adresse** va chercher un livre à partir de son lien (celui du fichier, pas
de la page qui le présente). Ça marche aussi sur le téléphone sans PC.

**Importer un dossier entier** prend tous les fichiers lisibles d’un dossier,
sous-dossiers compris (on peut aussi le glisser sur la zone d’import). Ceux qui
sont déjà dans Inko sont passés : si l’import s’est arrêté en route, relance
le même dossier, il reprend là où il en était. Une archive protégée par un mot de
passe ne peut pas être ouverte. Un CBR importé avant cette conversion se
supprime puis s’importe de nouveau.

**Paramètres › Dossiers surveillés** (administrateur, sur l’ordinateur qui
héberge Inko) suit un dossier entier sans rien copier : ses CBZ, EPUB, PDF et
livres audio apparaissent dans **Mes fichiers**, rangés par série et par tome. La série vient
de ComicInfo.xml ou de la fiche EPUB, sinon du nom du sous-dossier
(« Lanfeust/Lanfeust T03.cbz »). Inko relit le dossier tous les quarts d’heure :
un fichier ajouté apparaît, un fichier supprimé disparaît. **Relire** le fait
tout de suite. Les CBR, CB7 et CBT ne sont pas suivis : importe-les par
**Importer un fichier**, qui les convertit.

**Sur Android**, un livre reçu dans un mail, dans WhatsApp ou trouvé dans
**Fichiers** s'ouvre directement : **Ouvrir avec › Inko**, ou **Partager › Inko**.
Il est ajouté à tes fichiers s'il n'y était pas, puis s'ouvre au lecteur. Partage
plusieurs fichiers à la fois pour les ajouter ensemble.

**Dans l'application Windows**, un double-clic sur un CBZ, CBR, CB7, CBT ou
EPUB l'ouvre dans Inko : il est importé s'il ne l'était pas, puis s'ouvre au
lecteur. Glisser un ou plusieurs fichiers sur la fenêtre fait de même. Un lien
`inko://serie?id=…&source=…` (dans un message, un raccourci) ouvre Inko sur
cette page. Pour qu'Inko ouvre ces fichiers par défaut : clic droit sur un
fichier, **Ouvrir avec › Choisir une autre application**, **Inko**, **Toujours**.

## Imprimer mon journal ou mes statistiques
<!-- thème : Journal et statistiques -->

Dans **Journal de lecture**, menu **⋯ › Imprimer**. Dans **Statistiques**, bouton
**Imprimer**, en bas. Pour une autre page : **Ctrl + K**, puis **Imprimer cette
page**, ou **Ctrl + P**.

Seul le contenu sort, sur fond blanc, même si tu utilises un thème sombre. Choisis
**Enregistrer au format PDF** dans la fenêtre d'impression pour garder un fichier.
L'application Android n'imprime pas : passe par un ordinateur.

## Lire plusieurs séries côte à côte sous Windows
<!-- thème : Lire -->

Dans l'application Windows, sur la fiche d'une série, le menu **⋯** d'un chapitre
propose **Lire dans une autre fenêtre**. Chaque série a la sienne, quatre au
plus, et chacune rouvre là où tu l'avais laissée. Un autre chapitre de la même
série remplace celui qui est ouvert.

Pour que ce soit toujours le cas : **Paramètres › Lire dans une autre fenêtre**.

## Ouvrir dans Inko une série vue sur un autre site
<!-- thème : Services et autres applications -->

**Paramètres › Depuis le navigateur** donne deux outils, déjà réglés sur ton
Inko. **Le favori** se glisse dans la barre de favoris : touche-le sur la page
d’une série. **L’extension** (Chrome, Edge, Brave, Opera) ajoute un bouton, le
clic droit sur un lien ou un mot, et le raccourci **Alt + Maj + I**.

Si le site est une de tes sources, la fiche de la série s’ouvre. Sinon, Inko
cherche le titre lu sur la page. L’extension ne lit une page que lorsque tu
touches son bouton. Pour changer l’adresse d’Inko : clic droit sur le bouton,
**Options**. Au téléphone, le menu **Partager** du navigateur fait la même
chose, une fois Inko installé sur l’écran d’accueil.

## Envoyer un livre à ma liseuse
<!-- thème : Appareils et sauvegardes -->

Sur la page **Mes fichiers**, ou dans **Téléchargements**, ouvre
**⋯ › Envoyer à ma liseuse**. Une BD est convertie en EPUB, à la taille de
l'écran d'une liseuse.

- **Avec un PC** dont le hub sait envoyer des courriels : écris l'adresse de ta
  liseuse, le livre y arrive tout seul.
- **Dans l'application Android, sans PC** : **Envoyer** ouvre la feuille de
  partage. Choisis l'application Kindle, un courriel ou ton stockage en ligne.
- Partout : **Enregistrer le fichier**, puis copie-le avec un câble.

## Où vont les fichiers que j'exporte sur mon téléphone ?
<!-- thème : Appareils et sauvegardes -->

Dans l'application Android, une sauvegarde, un tableau ou un livre exporté va
dans **Téléchargements**, dossier **Inko**. Une image va dans tes photos, album
**Inko**. Avant Android 10, le téléphone te demande où ranger chaque fichier.

## Lire ma bibliothèque sur une liseuse
<!-- thème : Services et autres applications -->

Une liseuse ou une application qui parle **OPDS** (KOReader, Moon+ Reader,
Librera, Panels, Thorium) peut parcourir ta bibliothèque et y lire. Dans
**Paramètres › Liseuses (OPDS)**, touche **Ouvrir l’accès** : tu obtiens une
adresse, ton nom et un jeton qui sert de mot de passe. Ajoute-les dans la
liseuse, rubrique **Catalogues OPDS**. Elle doit être sur le même réseau que
ton hub, ou pouvoir joindre son adresse publique.

Tu y trouves **À reprendre**, **Nouveautés**, **Ma bibliothèque**, **Mes
listes**, **Mes fichiers**, et une recherche. Dans une série, un chapitre se
lit de deux façons :

- **page par page**, si la liseuse le permet : dans KOReader, touche le
  chapitre puis **Diffuser les pages** ;
- **en entier**, en le téléchargeant : un CBZ pour un manga, un EPUB pour un
  roman. Il se lit ensuite sans réseau.

Lu page par page, le chapitre avance aussi dans Inko. Rouvrir un ancien
chapitre ne te fait jamais reculer. Pour que la liseuse ne touche à rien,
coupe **Garder ma page**, sur la même carte.

Les limites d’un profil s’appliquent aussi sur la liseuse : sources permises,
classification, horaires.

## Lire ma bibliothèque dans Mihon ou Komikku
<!-- thème : Services et autres applications -->

Inko répond comme un serveur **Komga**. Dans **Paramètres › Liseuses (OPDS)**,
**Ouvrir l’accès** (ou **Nouveau jeton**) donne l’adresse **Serveur Komga** : elle
finit par `/api/komga`. Dans Mihon ou Komikku, installe l’extension **Komga**,
ouvre ses réglages, puis recopie cette adresse, ton nom, et le jeton comme mot
de passe. Le téléphone doit être sur le même réseau que ton hub.

Tu y trouves les mangas, webtoons et BD de ta bibliothèque, sauf les séries
archivées ; tes listes y sont des **collections**. Les romans n’ont pas de
planches : lis-les par OPDS.

Avec le suivi **Komga** de l’application, ce que tu y lis est marqué lu dans
Inko. Un suivi en retard n’efface jamais une lecture. **Garder ma page**, sur la
même carte, coupe ce retour.

## Synchroniser une liseuse Kobo
<!-- thème : Services et autres applications -->

Une Kobo peut prendre ses livres dans Inko, sans câble ni application en plus.
Dans **Paramètres › Appareils et application › Liseuse Kobo**, **Relier** donne
une ligne à copier dans un fichier de la liseuse. Fais-le une fois :

1. branche la Kobo à un ordinateur ;
2. ouvre `.kobo/Kobo/Kobo eReader.conf` (le dossier `.kobo` est masqué) ;
3. sous `[OneStoreServices]`, note la ligne `api_endpoint`, puis remplace-la par
   celle d’Inko ;
4. éjecte la Kobo, et touche **Synchroniser**.

Tes EPUB importés arrivent sur la liseuse, sur le même réseau que ton hub. Ta
page suit dans les deux sens, au début du chapitre près, y compris avec
KOReader. Un livre effacé sur la Kobo reste dans Inko et n’y revient pas.

**Tant que la Kobo est reliée à Inko, tes achats de la boutique Kobo n’y arrivent
plus.** Pour revenir à la boutique, remets l’ancienne ligne `api_endpoint`, puis
**Retirer** dans Inko.

## Garder ma page avec KOReader
<!-- thème : Services et autres applications -->

Dans **Paramètres › Liseuses (OPDS)**, **Ouvrir l’accès** (ou **Nouveau jeton**
pour un jeton créé avant cette fonction) donne un nom, un jeton et l’adresse du
serveur de synchronisation. Dans KOReader, extension **Synchronisation de la
progression** : **Serveur personnalisé** avec cette adresse (elle finit par
`/api/koreader`), puis **Se connecter** avec le même nom et le jeton comme mot
de passe. Ne choisis pas **S’inscrire** : le compte existe déjà dans Inko.

Pour un fichier importé dans Inko, la position va dans les deux sens : rouvert
dans Inko, le livre reprend à la page lue sur la liseuse si elle est plus
récente, et KOReader propose la page lue dans Inko. Pour un EPUB, la reprise se
fait au début du chapitre. **Fermer l’accès** coupe aussi la synchronisation.

**Sans PC**, l’application Android se branche au même serveur que ta liseuse :
**Paramètres › Appareils et application › KOReader**, puis **Se connecter** avec
le nom et le mot de passe choisis dans KOReader. Le serveur proposé est celui de
KOReader ; le tien convient aussi. Le même fichier doit être sur la liseuse et
dans **Mes fichiers**. Seules partent l’empreinte du fichier et ta page, jamais
le titre.

## Suivre mes nouveautés dans un lecteur de flux ou un agenda
<!-- thème : Services et autres applications -->

Dans **Paramètres**, carte **Flux et agenda**, touche **Créer les
adresses**. Tu obtiens deux adresses, affichées une seule fois :

- **Nouveautés (RSS)** : à ajouter dans un lecteur de flux (Feedly,
  NetNewsWire, Thunderbird). Chaque nouveau chapitre trouvé par la
  vérification de fond y apparaît.
- **Sorties (ICS)** : à ajouter dans un agenda, rubrique « S'abonner par
  URL ». Les séries à rythme régulier y ont leur prochaine sortie probable.

L'agenda ou le lecteur doit pouvoir joindre le hub : sur le même réseau, ou
par l'adresse publique de ton serveur. Qui connaît une adresse peut lire ces
deux flux, rien d'autre ; **Couper les adresses** les rend inutilisables
aussitôt.

## Relier mon serveur Suwayomi, Komga ou Kavita
<!-- thème : Services et autres applications -->

Les œuvres de ton serveur rejoignent le catalogue d'Inko, avec le suivi et les
téléchargements. Rien n'est changé sur ton serveur.

1. Ouvre ton serveur dans un navigateur et copie son adresse. D'habitude :
   Suwayomi `http://192.168.1.20:4567`, Komga `http://192.168.1.20:25600`,
   Kavita `http://192.168.1.20:5000`. Le nombre du début est l'adresse de
   l'ordinateur où il tourne : `localhost` ne marche que si c'est aussi celui
   d'Inko.
2. Dans Inko, ouvre **Sources**, descends jusqu'à **Mes serveurs**, puis
   **Connecter un serveur**.
3. Choisis le serveur et colle son adresse.
   - **Suwayomi** : l'identifiant et le mot de passe restent vides, sauf si tu
     en as mis un dans ses réglages.
   - **Komga** et **Kavita** : colle une clé d'API. Elle se crée depuis ton
     compte, dans Komga comme dans Kavita.
   - **Livres (OPDS)** : Calibre-Web, COPS et les autres, en OPDS 1 ou 2.
     L'adresse finit souvent par `/opds`. Un EPUB se lit tout de suite ; un PDF,
     un CBZ ou un livre Kindle s'ajoute à **Mes fichiers**.
4. Avec Suwayomi, coche ensuite les sources à montrer. Sa bibliothèque est
   toujours ajoutée.

**Suwayomi n'a aucune source ?** Elles s'installent dans Suwayomi, pas dans Inko :
ajoute un dépôt d'extensions dans ses réglages, installe les extensions voulues,
puis reviens ici et touche **Modifier** pour les cocher.

**« Connecter » échoue ?** Vérifie que l'adresse s'ouvre depuis l'ordinateur où
tourne Inko, que les deux sont sur le même réseau et que son pare-feu laisse
passer ce port.

Tous les comptes de ton hub verront ces œuvres.

## Garder la même bibliothèque sur deux hubs
<!-- thème : Services et autres applications -->

Inko peut tourner à deux endroits : l'ordinateur du salon et un NAS, la maison
et un portable. Ton compte sur l'un et ton compte sur l'autre restent d'accord.

1. Sur le premier hub, dans **Paramètres › Hub › Jetons d'API**, crée un jeton
   « Lecture et écriture » sans échéance, et copie-le.
2. Sur le second, dans **Paramètres › Hub**, carte **Un deuxième hub**, donne
   l'adresse du premier et colle le jeton. Il faut un compte administrateur.

Une sauvegarde est faite sur les deux, puis les deux bibliothèques sont
réunies : rien n'est effacé la première fois. Ensuite tout se fait seul, toutes
les demi-heures, tant que les deux sont allumés.

**Ce qui voyage** : tes séries, leur statut et leur catégorie, ta progression et
tes chapitres lus, tes notes, tes avis, tes marque-pages, tes dates de lecture
et tes tomes. **Ce qui reste sur place** : les listes, les réglages, les
fichiers importés et les comptes de services.

Si la même série a changé des deux côtés, la modification la plus récente
l'emporte quand Inko connaît son heure, sinon celle du hub où tu as fait le
réglage ; la carte te dit lesquelles. Et si beaucoup de séries devaient
disparaître d'un coup, rien ne se fait sans ton accord.

## Relier Inko à Home Assistant
<!-- thème : Services et autres applications -->

Dans **Paramètres › Hub**, carte **Home Assistant**, touche
**Préparer**. Inko crée un jeton en lecture seule et te donne trois morceaux à
coller, puis il reste à redémarrer Home Assistant :

- **Le secret**, dans `secrets.yaml`. Il ne sera plus affiché.
- **Les capteurs**, dans `configuration.yaml` : chapitres non lus, minutes lues
  aujourd'hui, jours de suite, et « Inko en lecture ».
- **La lampe**, si tu veux : elle s'allume le soir quand tu ouvres un chapitre
  et s'éteint cinq minutes après. Remplace `light.salon` par la tienne.

Home Assistant doit pouvoir joindre le hub : sur le même réseau, ou par
l'adresse publique de ton serveur. Aucun titre n'est envoyé, seulement des
nombres. Pour couper le lien, révoque le jeton « Home Assistant ».

## Montrer ce que tu lis sur Discord
<!-- thème : Services et autres applications -->

Ton profil Discord peut dire « Regarde Inko », avec la série et le chapitre.
C'est coupé tant que tu ne l'allumes pas.

1. Ouvre `discord.com/developers/applications` et crée une application. Son nom
   est celui que Discord affichera : « Inko », par exemple.
2. Copie son **identifiant d'application** (Application ID).
3. Dans **Paramètres › Hub**, carte **Présence Discord**, colle-le, puis allume
   **Montrer ce que je lis**.
4. Touche **Essayer**, Discord ouvert sur cet ordinateur : une ligne d'essai
   paraît sur ton profil pendant une minute.

Seul ce que tu lis sur l'ordinateur qui héberge Inko est montré, pas ce que tu
lis sur ton téléphone. Rien ne part en lecture privée, ni pour une série cachée,
archivée ou d'une source pour adultes. Si une source mélange les genres, Discord
dit « Un manga », sans titre. Tu peux aussi couper **Donner le titre** pour tout.
Le statut s'efface dix minutes après la dernière page.

## Créer un profil enfant
<!-- thème : Comptes et foyer -->

Sur un hub à plusieurs comptes, l'administrateur ouvre **Paramètres ›
Comptes et signalements**, cherche le compte de l'enfant et choisit **Faire un profil
enfant**. On y règle :

- **la classification maximale** : *Enfant* (œuvres tous publics),
  *Adolescent* (tout sauf les œuvres pour adultes) ou *Sans limite d'âge* ;
- **les sources permises** : toutes, ou une liste. C'est la vraie protection :
  toutes les sources ne classent pas leurs œuvres, et une œuvre sans
  classification reste visible ;
- **les heures de lecture**, par exemple de 8 h à 20 h ;
- **un code** de 4 à 8 chiffres, demandé pour passer à un autre profil sur un
  appareil partagé (**Qui lit ?**).

Le hub applique ces limites lui-même : une adresse tapée à la main ne les
contourne pas. Tant qu'un profil enfant existe, lire demande d'être connecté.
Un administrateur ne peut pas être un profil enfant. Sur un téléphone sans PC,
c'est le téléphone qui les applique : voir **Partager son téléphone à plusieurs**.

## Partager son téléphone à plusieurs
<!-- thème : Comptes et foyer -->

Dans l'application Android, sans PC, plusieurs personnes peuvent lire sur le même
téléphone. **Paramètres › Profils sur cet appareil › Changer de profil** ouvre
« Qui lit ? », et **Ajouter un profil** demande seulement un nom.

- Chacun a sa bibliothèque, sa progression, ses notes et ses réglages.
- « Qui lit ? » revient à chaque ouverture. **Demander qui lit à chaque
  ouverture** l'enlève.
- **Gérer** permet de retirer un profil : sa bibliothèque est alors effacée du
  téléphone.
- Les chapitres téléchargés et les fichiers importés sont communs à l'appareil.

Coche **Profil enfant** à la création, ou **Gérer › Faire un profil enfant**,
pour limiter les sources, l'âge et les heures de lecture. Sur un profil enfant :

- le **code** est demandé pour passer à un autre profil. Personne ne peut le
  retrouver à ta place : note-le ;
- les Paramètres et les Sources se changent depuis un autre profil ;
- les chapitres et les fichiers gardés par les autres ne se voient pas.

Ces limites tiennent dans Inko. Elles ne remplacent pas le contrôle parental
d'Android, qui protège tout le téléphone.

## Aller à un chapitre précis
<!-- thème : Lire -->

Sur la fiche d'une série, onglet **Chapitres**, tape un numéro dans
« Chercher » puis **Entrée** : la liste entière défile jusqu'à ce chapitre,
encadré. S'il manque sur la source, la page le dit et mène au plus proche.
Un texte, lui, filtre la liste comme avant.

Sans quitter le lecteur d'images, le bouton **liste** de la barre (ou la
touche **C**) ouvre tous les chapitres sur le côté, celui en cours au milieu,
ceux déjà lus en gris. Tape un numéro ou un mot du titre pour filtrer, puis
**Entrée** pour ouvrir le premier trouvé. Le bouton sous le champ inverse
l'ordre ; **Échap** referme.

## Voir toutes les planches d'un chapitre
<!-- thème : Lire -->

Dans le lecteur, **▦ Grille** sous la planche (ou la touche **G**) montre
toutes les planches du chapitre d'un coup, la planche en cours encadrée.
Touche une planche pour y aller ; **Échap** referme la grille.

## Lire à la manette ou à la télécommande
<!-- thème : Lire -->

Branche une manette (Xbox, PlayStation, Switch Pro, 8BitDo) en USB ou en
Bluetooth, puis appuie sur un bouton : Inko l'annonce. Dans les deux lecteurs,
la croix ◀ ▶ (ou LB et RB) tourne les pages dans le sens de lecture, ▲ ▼
défile, les gâchettes LT et RT changent de chapitre, et le stick gauche
défile en continu. Dans le lecteur d'images, A tourne la page, X et Y
zooment, B quitte le zoom ou le mode immersif, Start ouvre les réglages.
Les touches « piste suivante » et « chaîne + » d'une télécommande de
télévision changent aussi de chapitre.

## Lire à la voix
<!-- thème : Lire -->

**Paramètres**, **Lecture**, **Commandes vocales**. Le navigateur demande le
micro une fois. Ensuite, dans les deux lecteurs, dis :

- « **page suivante** », « **page précédente** » ;
- « **chapitre suivant** », « **chapitre précédent** » ;
- « **descends** », « **remonte** » ;
- « **agrandis** », « **réduis** » pour les planches ;
- « **réglages** », puis « **ferme** » ;
- « **bibliothèque** » ou « **accueil** ».

Sur l'accueil, « **reprendre** » ouvre ta dernière lecture. Un bouton avec un
micro reste visible tant qu'Inko écoute : touche-le, ou dis « **arrête
d'écouter** ».

Ta voix ne quitte pas l'appareil. Le réglage n'apparaît donc que dans les
navigateurs qui savent la reconnaître sur place, comme Chrome sur ordinateur.
En anglais, dis « next page », « resume » ou « stop listening ».

## Lire sur une télévision
<!-- thème : Lire -->

Ouvre Inko dans le navigateur de la télévision, à l'adresse de ton hub, ou
installe l'application Android sur une Android TV ou une Google TV. La
télévision est reconnue : tout s'affiche en plus grand.

- Les **flèches** de la télécommande vont d'un bouton à l'autre ;
- **OK** ouvre, **Retour** revient ;
- la flèche gauche, au bord de la page, mène au menu ;
- une **manette** fait la même chose : la croix, A pour ouvrir, B pour revenir.

Dans un lecteur, les flèches tournent les pages. **OK** mène aux boutons du
haut, et la flèche du bas ramène à la page.

Si la télévision n'est pas reconnue, ou si c'est un ordinateur qui est branché
dessus, active **Paramètres › Apparence › Mode télévision**. Ce choix reste sur
cet appareil : ton téléphone ne change pas.

## Agir sur un passage d'un roman
<!-- thème : Romans -->

Sélectionne un passage : une barre propose **Surligner** (le passage reste
surligné et entre dans ton journal), **Annoter** (une note qui commence par la
citation), **Citer** (copie le passage avec le titre et le chapitre),
**Traduire**, **Partager** et **Masquer ce passage**. Sur un mot seul,
**Définir** ouvre le Wiktionnaire dans la langue du texte. **Traduire** passe
par le hub ou par le navigateur quand l'un des deux sait traduire ; sinon, le
passage s'ouvre dans DeepL.

## Traduire un chapitre de roman
<!-- thème : Romans -->

Dans le lecteur de romans, **⋯ › Traduire le chapitre** pose la traduction à
côté de l'original, sans jamais le remplacer. Choisis les deux langues et
l'affichage : **Côte à côte** sur un grand écran, **Sous chaque paragraphe**, ou
**Traduction seule**. Ce que tu as sous les yeux se traduit d'abord. **Traduire
aussi les prochains chapitres de cette série** continue tout seul.

La traduction vient du hub si son administrateur y a relié un moteur, sinon de
ton navigateur quand il sait traduire sur l'appareil (Chrome et Edge sur
ordinateur). Si le moteur du hub est ailleurs que chez toi, son nom est affiché
avant que le texte parte. Un chapitre traduit reste sur l'appareil et se rouvre
sans réseau. **Retirer**, au-dessus du texte, rend la page comme avant.

## Mettre un son de fond pendant la lecture
<!-- thème : Lire -->

Dans les deux lecteurs, **⋯ › Ambiance** pose un son discret derrière ta
lecture : pluie, orage, vent, mer, feu de bois, nuit d'été, train, espace ou
cloches. Inko le choisit d'après les genres de la série. Touche un autre son et
il est retenu pour cette série, ou **Aucun son pour cette série**.

Ces sons sont fabriqués par ton appareil : ils n'utilisent pas Internet et
marchent hors ligne. Ils baissent quand la lecture à voix haute parle, et
s'arrêtent quand tu changes d'onglet. Tu peux aussi choisir une **station de
musique** : celle-là vient d'Internet, et s'arrête quand tu quittes le lecteur.

## Retrouver qui est qui dans un roman
<!-- thème : Romans -->

Un nom revient et tu ne sais plus qui c'est ? Sélectionne-le et touche **Qui
est-ce ?** : tu retrouves la phrase où tu l'as lu la première fois, et la
dernière. **⋯ › Personnages** montre tout le carnet : personnages, lieux et
autres noms, avec le chapitre où tu les as vus en dernier.

Le carnet se remplit tout seul, un chapitre à la fois, quand tu l'ouvres. Il
s'arrête à la ligne que tu lis : rien de la suite n'y apparaît. Si tu commences
Inko au milieu d'une série, **Les parcourir** relève les chapitres d'avant.

Les noms sont trouvés par des règles simples, sur ton appareil, et elles se
trompent parfois. Dans une fiche, change le type, dis que deux noms sont **la
même personne**, écris ta note, ou **Retirer du carnet**. Ces corrections
suivent ton compte. Rien n'est relevé en lecture privée, et **Paramètres ›
Effacer mes traces** vide le carnet de l'appareil.

## Lire et écouter le même livre
<!-- thème : Lire -->

Certains EPUB contiennent leur narration, lue par une personne. Importe le livre
et ouvre-le : le bouton de lecture audio fait alors entendre cette voix. La
phrase entendue est surlignée et la page la suit. Touche une phrase pour que le
son y aille, ou arrête l'écoute et continue à lire : tu es déjà au bon endroit.

La vitesse se change dans la barre d'écoute. Un EPUB sans
narration se lit avec les voix de ton appareil, comme avant. Si tu as le texte et
le livre audio séparément, un outil libre comme Storyteller sait les réunir en un
seul EPUB.

## Relier un moteur de voix au hub
<!-- thème : Services et autres applications -->

Kokoro est un moteur de voix libre qui tourne chez toi, et parle huit langues
dont le français. Lance-le sur une machine de ton réseau :

`docker run -d -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu`

Puis, dans **Paramètres › Hub**, carte **Moteurs du hub**, touche **Relier** à
côté de **Voix naturelles** et donne son adresse. Inko lui fait dire quelques
mots avant de la garder. Tout moteur qui répond à la même interface convient.

Chaque lecteur choisit ensuite sa voix pendant l'écoute d'un roman. Une phrase
déjà dite est gardée sur le hub, 500 Mo au plus : le même chapitre ne se prépare
pas deux fois. Sur une petite machine, la voix peut se faire attendre entre deux
phrases ; **Garder l'audio de ce chapitre** le prépare à l'avance.

## Relier un moteur de traduction au hub
<!-- thème : Services et autres applications -->

LibreTranslate est un traducteur libre qui tourne chez toi. Lance-le sur une
machine de ton réseau :

`docker run -d -p 5000:5000 -e LT_LOAD_ONLY=fr,en,ja libretranslate/libretranslate`

Puis, dans **Paramètres › Hub**, carte **Moteurs du hub**, touche **Relier** et
donne son adresse. Inko l'essaie avant de la garder. Tous les comptes peuvent
alors traduire un chapitre, même loin de la maison : c'est le hub qui parle au
moteur. Compte un gigaoctet de mémoire pour trois langues ; sur un petit hub, un
chapitre prend une à deux minutes.

## Chercher un auteur, un ISBN ou une catégorie
<!-- thème : Services et autres applications -->

Sous le champ de la page **Recherche**, choisis ce que tu tapes :

- **Titre** ou **Auteur** : Inko ne garde que les œuvres dont le titre, ou
  l'auteur, contient ces mots.
- **ISBN** : les 10 ou 13 chiffres au dos du livre. Inko demande à Open Library
  quel livre porte ce numéro, puis le cherche dans tes sources. Un ISBN tapé sans
  rien choisir se reconnaît tout seul.
- **Catégorie** : policier, poésie, voyage… Seules quelques sources savent chercher
  ainsi : Project Gutenberg, Livres en français, Gallica et Internet Archive.

## Télécharger un livre en EPUB ou en PDF
<!-- thème : Services et autres applications -->

Quand une bibliothèque a le droit de donner un livre, sa fiche montre **Télécharger
le livre**, avec les formats disponibles. C'est le cas de Project Gutenberg, de Livres
en français, d'Internet Archive et des catalogues OPDS que tu as connectés.

- **Ajouter à mes fichiers** : le livre rejoint la page **Mes fichiers** et s'ouvre
  dans Inko, comme un fichier que tu aurais importé.
- **Enregistrer** : il arrive dans les téléchargements de ton appareil.

**Rien ne s'affiche ?** La source ne donne pas de fichier, ou ne dit pas que ce livre
peut être distribué. Il se lit alors en ligne.

## Chercher par l'histoire
<!-- thème : Services et autres applications -->

« Une histoire de cuisine dans un monde de fantasy » : sur la page Recherche,
touche **Par l'histoire** et raconte ce que tu cherches, dans ta langue. Inko
compare ta phrase aux résumés des œuvres les plus suivies de tes sources.

Les deux boutons apparaissent quand l'administrateur a relié un moteur. Ollama est
libre et tourne chez toi :

`docker run -d -p 11434:11434 --name ollama ollama/ollama`

`docker exec ollama ollama pull bge-m3`

Puis, dans **Paramètres › Hub**, carte **Moteurs du hub**, relie **Recherche par
l'histoire** et touche **Relever** : le hub lit les résumés, sans se presser pour
ne pas gêner les sources. Tu peux fermer la page. **Mettre à jour** ajoute les
nouveautés plus tard. Seules les sources qui donnent un résumé dans leurs listes,
comme MangaDex, y sont, et aucune œuvre adulte.

## Copier ou traduire le texte d'une bulle
<!-- thème : Lire -->

Dans un manga, ouvre le menu d'une planche (appui long, ou clic droit) et touche
**Lire une bulle**. Trace un cadre autour d'elle : le texte apparaît dans un
champ, où tu peux corriger une lettre mal lue, puis **Copier**, **Traduire** ou
**Chercher sur le web**. Seul ce que le cadre entoure est lu. La langue choisie
est retenue pour la série.

## Rendre un vieux scan plus net
<!-- thème : Lire -->

Une petite image étirée sur un grand écran est floue. Dans le lecteur,
**Réglages › Image › Redessiner les petits scans** retrace les traits deux fois
plus finement et efface les carrés des images trop compressées. Les planches déjà
assez grandes ne changent pas.

Pour juger d'abord, ouvre le menu d'une planche (appui long, ou clic droit) à
l'endroit qui t'intéresse et touche **Netteté : avant et après**.

Tout se calcule sur ton appareil, avec sa carte graphique. Sur un vieux
téléphone, chaque page peut demander quelques secondes et un peu de batterie.
L'image d'origine n'est pas modifiée : c'est elle qu'on enregistre ou partage.

## Faire lire le texte des planches
<!-- thème : Lire -->

Dans le lecteur, touche **T**, ou **⋯ › Texte de la page** : le texte de la page
s'affiche case par case, dans l'ordre de lecture. **Écouter** le dit avec la voix
de l'appareil.

**Pour les pages suivantes** choisit la suite : ne rien lire tout seul, annoncer
le texte à ton lecteur d'écran, ou le dire à voix haute à chaque page. Seul le
texte est lu : le dessin n'est pas décrit, et des lettres très stylisées peuvent
être mal reconnues.

Il faut le même moteur que pour lire une bulle.

## Relier un moteur qui lit les bulles
<!-- thème : Services et autres applications -->

Lire une bulle ou une page demande un moteur, relié au hub par
l'administrateur. Tesseract est libre et tourne chez toi :

`docker run -d -p 8884:8884 hertzg/tesseract-server`

Puis, dans **Paramètres › Hub**, carte **Moteurs du hub**, touche **Relier** à
côté de **Texte des bulles**. Cette image lit l'anglais, le français, l'allemand,
le polonais et le russe ; Inko reconnaît les autres langues que tu y ajoutes,
japonais écrit de haut en bas compris. Pour traduire, relie aussi un moteur de
traduction, ou lis dans un navigateur qui sait le faire.

## Lire sur une liseuse à encre électronique
<!-- thème : Lire -->

Sur une Kobo, une Boox ou une PocketBook, ouvrez **Réglages › Apparence** et
mettez **Mode liseuse** sur **Oui**. L'écran passe en noir sur blanc, sans
animation ni ombre, et les boutons grandissent. **Éclair à chaque page** fait
un bref écran noir quand la page tourne : il efface les traces de la page
précédente. Mettez-le sur **Non** s'il vous gêne. Quand Inko reconnaît une liseuse, il
vous propose ce mode une seule fois, au premier lancement.

## Retrouver mes notes et mes signets d'une série
<!-- thème : Journal et statistiques -->

Sur la fiche d'une série, l'onglet **Carnet** réunit tes notes de lecture et
tes signets, dans l'ordre des chapitres. Les notes épinglées viennent en
premier. Un clic sur « Chapitre 12, page 7 » rouvre la page où tu as pris la
note. **Tout le journal** ouvre toutes tes notes, toutes séries confondues.

## Lire à deux, la même page sur deux écrans
<!-- thème : Lire -->

Dans un chapitre, ouvre « ⋯ », **Lire à deux**, puis **Commencer ici** : un code
de six signes s'affiche. Sur l'autre écran, le même menu et ce code suffisent ;
**Montrer le lien** donne aussi un QR à scanner.

Quand l'un tourne la page ou change de chapitre, l'autre suit. Chacun garde son
compte, son mode de lecture et ses limites : si la série t'est fermée par le
contrôle parental, le code ne l'ouvre pas.

- Il faut un hub commun : cela marche entre deux comptes, ou entre ton
  ordinateur et ton téléphone.
- La pastille sous la barre dit qui est là. Touche-la, puis **Arrêter**, pour
  partir : l'autre garde sa page.
- Pour les mangas et les BD, pas pour les romans.

## Lire une série à plusieurs, au même rythme
<!-- thème : Comptes et foyer -->

Un **club de lecture** réunit des comptes de ton hub autour d'une série, avec
une étape à finir chaque semaine et de quoi en parler sans se raconter la suite.

Depuis la fiche de la série, **⋯ › Lire à plusieurs** : choisis avec qui, ce
qu'est une étape (dix chapitres, un tome…), et le rythme. Chacun reçoit une
invitation dans ses notifications.

- **La discussion d'une étape s'ouvre à qui l'a finie.** Avant, tu vois qu'il y
  a des messages, pas ce qu'ils disent. **Lire quand même** l'ouvre si tu
  préfères. Les notifications ne citent jamais un message.
- **Où en est chacun** : le dernier chapitre lu par chaque membre, dans cette
  série seulement. Entrer dans un club, c'est accepter de le montrer aux autres.
- **Tu lis ailleurs, ou sur papier ?** **⋯ › Dire où j'en suis**. Si la même
  série est dans ta bibliothèque depuis une autre source, Inko fait le lien
  tout seul quand le titre est le même.
- Qui a créé le club peut nommer les étapes (un arc, un tome), déplacer les
  dates et inviter d'autres comptes : **⋯ › Modifier le club**. Si cette
  personne s'en va, le plus ancien membre prend la suite.

Tes clubs sont sur l'accueil et dans **Clubs de lecture**. Ils vivent sur le
hub : la sauvegarde de ton compte ne les emporte pas.

## Recommander une série à quelqu'un du foyer
<!-- thème : Comptes et foyer -->

Sur la fiche d'une série, le menu **⋯** propose **Recommander à quelqu'un du
foyer**. Choisis un autre compte de ce hub, ajoute un mot si tu veux, puis
**Envoyer**. La recommandation arrive dans ses notifications, avec ton nom et
un lien vers la fiche. Trente envois par jour au plus.

## Réagir à une planche
<!-- thème : Comptes et foyer -->

Garde le doigt sur une planche (ou fais un clic droit) : six signes en haut du
menu disent si elle est drôle, surprenante, émouvante, effrayante, intense ou si
tu l'adores. À la fin du chapitre, tu peux aussi réagir au chapitre entier. Un
second appui retire la réaction.

Les autres comptes de ce hub ne voient ta réaction **qu'après avoir lu la
planche**, et celle du chapitre entier qu'après l'avoir fini : rien n'est dévoilé
avant. Les réactions suivent le réglage **Partager mon activité avec le foyer**,
dans **Paramètres** : si tu dis non, tu ne montres rien et ne vois rien. En
lecture privée, les signes ne sont pas proposés. Effacer ton historique efface
aussi tes réactions.

## Retrouver une œuvre avec une image
<!-- thème : Bibliothèque et listes -->

Tu as une couverture ou une capture d'écran, mais plus le titre ? Ouvre **Recherche** et touche l'icône d'image au bout du champ. Tu peux aussi coller l'image (Ctrl V) ou la déposer sur la page.

Inko la compare d'abord à ce que cet appareil connaît :

- les couvertures de ta bibliothèque ;
- les planches ouvertes dans le lecteur : il te dit alors le chapitre et la page.

Une capture d'écran entière ou un morceau de planche suffisent. Un cadre montre ce qui a été reconnu. Si rien ne ressemble, **Chercher dans les catalogues** compare ton image aux couvertures les plus demandées de tes sources.

Ton image ne quitte pas l'appareil. Les planches lues avant cette version, ou en lecture privée, ne sont pas retenues. **Effacer mes traces**, dans les paramètres, oublie aussi celles-là.

## Enregistrer une recherche et être prévenu des nouveautés
<!-- thème : Bibliothèque et listes -->

Après une recherche, règle les filtres (type, statut, genres, années), puis
appuie sur **Enregistrer cette recherche**. Donne-lui un nom et laisse
**Me prévenir des nouveautés** coché : une fois par jour, Inko la relance et
t'envoie une notification si de nouvelles œuvres y entrent. Avec un hub, pas
besoin d'ouvrir Inko : c'est lui qui cherche. Sur un téléphone sans hub, la
relance se fait à l'ouverture de l'accueil ou de la recherche. Une source que
tu viens d'installer n'annonce pas tout son catalogue. Tes recherches enregistrées
s'affichent sur la page **Recherche** quand le champ est vide : tu peux y
couper l'alerte ou les retirer. Dix au plus.

## Suivre un auteur
<!-- thème : Bibliothèque et listes -->

Sur la fiche d'une série, le nom de l'auteur ouvre sa page : toutes ses œuvres,
sur toutes tes sources. **Me prévenir des nouveautés** t'envoie une notification
quand une œuvre qui n'y était pas arrive. Une œuvre déjà connue qui paraît sur
une source de plus n'en fait pas. Dix auteurs au plus ; ils s'affichent avec tes
recherches enregistrées, sur la page **Recherche**.

## Demander un code ou mon empreinte à l'ouverture d'Inko
<!-- thème : Comptes et foyer -->

Dans **Paramètres › Compte et sécurité › Verrou de l'application**, touche **Choisir un code**. Inko le demande à l'ouverture, ou après le délai choisi. Sur un téléphone Android 9 ou plus récent, **Empreinte ou visage** évite de le taper : la fenêtre est celle du téléphone, Inko ne voit jamais ton empreinte.

Code oublié ? Dans l'application Android, Inko demande le verrouillage du téléphone, puis retire le code. Dans un navigateur, il faut se reconnecter à son compte. Ce verrou cache la bibliothèque aux regards, il ne chiffre rien.

## Prêter mon téléphone ou reprendre en un geste
<!-- thème : Comptes et foyer -->

Un appui long sur l'icône d'Inko propose **Prêter (mode invité)** : la
lecture de la personne à qui vous prêtez le téléphone n'entre ni dans votre
historique ni dans vos statistiques. Le bandeau en haut de l'écran permet de
quitter ce mode. Sur Android, vous pouvez aussi ajouter la tuile **Reprendre
Inko** aux réglages rapides (volet des notifications, crayon) : elle rouvre
la dernière planche lue.

## Quand Inko a planté
<!-- thème : Dépannage -->

Si une page s'est figée ou a affiché une erreur, Inko la note sur ton appareil, même après un rechargement. Dans **Paramètres › Aide › Diagnostic**, touche **Afficher** : les derniers plantages y sont, avec la page et le message. **Copier le rapport** les met dans le presse-papiers pour un signalement ; rien n'est envoyé sans ce geste. Si tu administres le hub, le rapport montre aussi les plantages du serveur. **Effacer les plantages** les oublie.

## Ranger ma bibliothèque sans tout faire à la main
<!-- thème : Bibliothèque et listes -->

Dans la bibliothèque, ouvre **⋯ › Gérer les catégories…** puis touche **Proposer un rangement…**. Inko regarde les genres de tes séries sans catégorie et propose : la catégorie où tu ranges déjà ce genre de séries, ou une nouvelle catégorie quand au moins trois séries partagent un genre. Décoche ce qui ne te va pas, puis touche **Ranger la sélection**. Rien ne bouge sans ce geste.

## Voir ce que lit le foyer
<!-- thème : Comptes et foyer -->

Sur un hub partagé (famille, colocation), l'accueil montre **Dans le foyer** : les séries que les autres comptes ont commencées ou terminées ces deux dernières semaines. Rien d'autre : ni chapitre, ni heure, ni note. Les séries rangées dans une catégorie cachée n'y apparaissent jamais. **Paramètres › Foyer** coupe le partage ; c'est réciproque : si tu ne montres pas ton activité, tu ne vois pas celle des autres. Un compte sous contrôle parental ne voit pas ce bloc.

## Me connecter sans mot de passe
<!-- thème : Comptes et foyer -->

Une **clé d'accès** ouvre ton compte avec ton empreinte, ton visage ou le code de ton appareil. Rien à retenir, rien à taper, et rien à voler : la clé ne quitte pas l'appareil (ou son gestionnaire de mots de passe), et elle ne répond qu'à l'adresse de ton hub.

Ouvre ton hub dans un navigateur, par une adresse en **https** qui porte un nom (`https://inko.exemple.fr`, pas `http://192.168.1.10:8088` : les navigateurs refusent les clés d'accès aux adresses IP). Dans **Paramètres › Compte et sécurité › Clés d'accès**, touche **Ajouter une clé d'accès** et suis ce que l'appareil demande. Si ta connexion n'est pas récente, Inko te demande d'abord ton mot de passe.

À la connexion, touche **Utiliser une clé d'accès**, ou choisis la clé proposée dans le champ de l'adresse e-mail. Le code de double authentification n'est pas demandé en plus : l'appareil t'a déjà reconnu. Ton mot de passe marche toujours. Appareil perdu ? Retire sa clé dans la même carte.

## Limiter ce qu'un compte prend sur le hub
<!-- thème : Comptes et foyer -->

Si tu administres un hub partagé, ouvre **Paramètres › Hub**, cherche le compte dans la modération, puis touche **Limites…** :

- **Quota d'imports** : la place de ses fichiers importés, en Mo.
- **Chapitres téléchargés par jour** : ceux qu'il garde pour lire hors ligne. Arrivée à la limite, sa file attend et reprend le lendemain, sans rien perdre. Un chapitre repris après une coupure ne compte qu'une fois.
- **Sources permises** : toutes, ou celles que tu coches.

Lire en ligne n'est jamais limité, et un administrateur n'a pas de limites. La limite de chapitres est tenue par l'application : elle évite les excès, elle n'arrête pas quelqu'un qui la contourne exprès.

## Me connecter avec Authelia, Authentik ou Keycloak
<!-- thème : Comptes et foyer -->

Si tu héberges déjà un **fournisseur d'identité** (Authelia, Authentik, Keycloak, Pocket ID…), il peut aussi ouvrir Inko : un seul compte pour tous les services de la maison.

1. Dans **Paramètres › Hub › Fournisseur d'identité** (administrateur), copie l'adresse de retour. Ouvre cette page par l'adresse que tout le monde utilise : c'est elle qui sera enregistrée.
2. Chez ton fournisseur, crée un client OpenID Connect avec cette adresse, le type **confidentiel**, et les portées `openid`, `profile` et `email`. PKCE (S256) est utilisé : tu peux l'exiger.
3. Reviens dans Inko, donne l'adresse du fournisseur, l'identifiant et le secret du client, puis **Vérifier et enregistrer**.

L'écran de connexion a maintenant un bouton à son nom. À la première connexion, Inko crée un compte, ou retrouve celui qui a la même adresse e-mail si le fournisseur dit l'avoir vérifiée. Sinon, connecte-toi avec ton mot de passe, puis touche **Relier mon compte** dans Paramètres › Compte.

La double authentification d'Inko reste demandée si tu l'as activée ici. L'application Android et l'application de bureau ne proposent pas ce bouton : elles se relient au hub avec un code.

## Protéger mon compte avec un code en plus
<!-- thème : Comptes et foyer -->

Si ton hub est joignable depuis Internet, le mot de passe seul ne suffit pas. Dans **Paramètres › Double authentification**, touche **Activer**, scanne le QR code avec une application d'authentification (Aegis, 2FAS, celle de ton gestionnaire de mots de passe…), puis entre le code à six chiffres qu'elle affiche. Inko te donne alors **dix codes de secours** : garde-les hors du téléphone, chacun sert une fois. À la connexion, Inko demande désormais le code de l'application, ou un code de secours. Si tu as perdu le téléphone et les codes, un administrateur du hub peut retirer la double authentification de ton compte. La connexion automatique sur l'ordinateur qui héberge Inko n'en demande pas.

## Télécharger en quittant l'application Android
<!-- thème : Fichiers et hors ligne -->

Dans l'application Android, les chapitres continuent de se télécharger quand tu la fermes. Une notification montre le chapitre en cours et combien suivent ; son bouton **Pause** arrête tout de suite, et **Téléchargements › Reprendre** repart de la même page. Un redémarrage du téléphone ou une coupure de réseau n'y change rien : ce qui est pris reste pris, et la suite reprend toute seule.

Tes conditions (**Téléchargements › Téléchargement automatique et conditions**) valent aussi application fermée. Avec « Seulement entre 22 h et 7 h », lance tes chapitres quand tu y penses : ils arrivent la nuit.

Tu peux refuser la notification, le téléchargement se fait sans. Si tout s'arrête dès que tu quittes l'application, c'est ton téléphone qui la ferme pour économiser la batterie : dans les réglages d'Android, **Applications › Inko › Batterie**, choisis **Sans restriction**.

## Mettre Inko sur l'écran d'accueil du téléphone
<!-- thème : Lire -->

Dans l'application Android, **Paramètres › Widgets sur l'écran d'accueil** propose quatre widgets : **Reprendre** ouvre ta lecture à la bonne page, **Nouveaux chapitres** liste tes séries en cours qui ont une suite, **À lire ensuite** montre ta file en couvertures, **Mon objectif** suit ta semaine et tes jours d'affilée. Touche **Ajouter** : Android demande où le poser. Si ton lanceur ne sait pas faire, appuie longtemps sur l'écran d'accueil, puis **Widgets**, puis **Inko**.

Agrandis un widget pour y voir plus de séries. Ils suivent le thème clair ou sombre du téléphone et se mettent à jour quand tu ouvres Inko ou que tu finis un chapitre ; avec les notifications activées, « Nouveaux chapitres » se met aussi à jour application fermée. Les catégories cachées, la lecture privée et les séries réservées aux adultes n'y apparaissent jamais, et changer de profil les vide.

## Ranger mes chapitres sur la carte mémoire
<!-- thème : Fichiers et hors ligne -->

Dans l'application Android, ouvre **Téléchargements › Rangement des chapitres** et touche **Choisir un dossier**. Prends un dossier du téléphone ou de sa carte mémoire (Android refuse la racine : crée un dossier). Chaque chapitre y devient un fichier CBZ, dans un dossier au nom de la série, et l'image ne prend pas deux fois la place.

Les chapitres déjà téléchargés restent dans l'application tant que tu ne touches pas **Déplacer**. Inko lit directement dans les fichiers : si tu les renommes ou les déplaces, il ne les retrouve plus. Carte retirée, les nouveaux chapitres restent dans l'application et rien ne se perd. Supprimer un chapitre dans Inko supprime aussi son fichier.

## Continuer quand le serveur est éteint
<!-- thème : Fichiers et hors ligne -->

Dans un navigateur, tes données vivent sur l'ordinateur qui fait tourner Inko. S'il est éteint ou injoignable, la bibliothèque, l'historique, le journal, les listes et les statistiques s'affichent comme la dernière fois que tu les as ouverts sur cet appareil. Un message en bas dit de quand ils datent.

Tu peux continuer : suivre une série ou la retirer, la ranger dans une liste, écrire, corriger ou effacer une note, poser un signet. Ces gestes se voient tout de suite et partent au retour du serveur. Créer une liste, chercher dans les sources et ouvrir un chapitre non téléchargé attendent, eux, qu'il revienne.

La copie reste sur ton appareil ; te déconnecter l'efface. Dans l'application Android, tout cela marche déjà sans ordinateur.

## Emporter de la lecture pour un voyage
<!-- thème : Fichiers et hors ligne -->

Avant un trajet sans réseau, ouvre **Téléchargements** et touche **Valise de voyage**. Choisis une taille (500 Mo, 1 Go, 2 Go ou 5 Go) : Inko prend les prochains chapitres de tes séries en cours, la plus récemment lue d'abord, puis le début des séries rangées « À lire ». Il pioche à tour de rôle pour que la valise ne contienne pas qu'une seule série. Tu vois la liste et la taille estimée avant de toucher **Tout télécharger** ; les chapitres passent alors par la file habituelle, avec tes réglages Wi-Fi et secteur. Les romans ne sont pas concernés.

## Voir où j'en suis dans un roman
<!-- thème : Romans -->

Dans le lecteur de romans, le bouton **Table des chapitres** (ou la touche
**C**) ouvre la liste des chapitres sur le côté. Chacun dit s'il est lu (✓),
téléchargé sur cet appareil (↓) ou annoté (✎, avec le nombre de notes). Le
chapitre en cours est mis en avant ; un clic ouvre un autre chapitre.

## Garder un mot et le revoir
<!-- thème : Romans -->

Dans un roman ou un livre importé, sélectionne un mot (ou deux ou trois), puis
**Garder ce mot**. La phrase où tu l'as lu est gardée avec lui ; écris son
sens si tu veux. Un dictionnaire de l'appareil, s'il y en a un, en propose un.

Il t'attend dans **Journal › Mots**. **Réviser** montre un mot et sa phrase :
cherche son sens, touche **Voir le sens**, puis réponds :
- **Oublié** : il repasse avant la fin de la révision ;
- **Su** : il revient de plus en plus tard, d'abord le lendemain, puis au bout
  de trois jours, d'une semaine, et jusqu'à six mois ;
- **Facile** : il saute une étape.

Au clavier, **Espace** retourne la carte et **1**, **2**, **3** répondent. Pour
un mot vu dans un manga, touche **Ajouter un mot**.

## Définir un mot sans réseau
<!-- thème : Romans -->

**Définir**, dans la barre qui apparaît sur un mot sélectionné, ouvre le
Wiktionnaire. Pour définir sans réseau, ajoute un dictionnaire : **Réglages de
lecture › Dictionnaires hors ligne**. Deux formats sont lus :
- **Yomitan**, une archive .zip : celui des dictionnaires japonais, coréens et
  chinois libres (Jitendex, JMdict, KRDICT, CC-CEDICT) ;
- **StarDict**, celui de KOReader et GoldenDict : une archive .zip ou .tar.gz,
  ou les fichiers .ifo, .idx et .dict (ou .dict.dz) choisis ensemble.

Une archive .zip peut aussi être téléchargée par son adresse. Les dictionnaires
de la langue du roman passent en premier, et restent sur l'appareil où ils ont
été ajoutés.

Avec **Toucher un mot pour le définir**, au même endroit, un simple toucher ou
un clic sur un mot ouvre son sens à côté de lui, avec sa prononciation. En
japonais, en coréen et en chinois, Inko trouve seul où le mot commence et finit,
et le ramène à sa forme du dictionnaire : 食べませんでした donne 食べる. **Garder
ce mot** l'ajoute à **Journal › Mots** avec sa phrase. En mode pages, les bords
de l'écran continuent de tourner la page. Les livres que tu importes s'en
servent aussi.

Un mot au pluriel ou élidé (« l'arbre », « plaines ») est cherché aussi sous sa
forme simple. **Wiktionnaire**, dans la fiche, reste à portée quand le mot
manque.

## Retirer les publicités d'un roman
<!-- thème : Romans -->

Dans un roman, les lignes que les sites glissent entre les paragraphes
(« Read the latest chapters at… », « Translator: … », liens Patreon) sont
retirées d'office. Seules les lignes courtes sont visées : une phrase du récit
n'est jamais emportée par ces motifs.

Pour le reste, sélectionne la ligne et choisis **Masquer ce passage** : elle
disparaît de toute la série. **Réglages de lecture › Publicités et notes de la
source** montre ce qui a été retiré dans le chapitre, et permet d'écrire ses
règles, pour la série ou pour toute la source : un texte à trouver par ligne,
ou une expression entre barres obliques. Les règles suivent ton compte d'un
appareil à l'autre.

## Revoir un mois de lecture
<!-- thème : Journal et statistiques -->

Dans **Journal**, l'onglet **Mois** montre un calendrier : chaque jour porte la couverture de la série que tu as le plus lue ce jour-là. **+2** veut dire deux autres séries, le crayon une note écrite. Touche un jour pour voir ce que tu y as lu et noté. Les flèches remontent jusqu'à un an ; à côté, le nombre de jours de lecture, de chapitres et de notes du mois, et les séries les plus lues.

## Exporter ou supprimer plusieurs notes
<!-- thème : Journal et statistiques -->

Dans **Journal**, les filtres (à droite sur PC, bouton **Filtres** au téléphone)
trient les notes par type, humeur, tag, série et date (les 7 ou 30 derniers
jours, ou un mois où tu as écrit). Pour agir sur plusieurs notes, ouvre le menu
**⋯**, touche **Choisir des notes**, coche-les (ou **Tout sélectionner**,
qui prend les notes affichées par les filtres), puis **Exporter** en Markdown
ou **Supprimer**. Exporte avant de supprimer si tu veux les garder.

## Éviter les spoilers dans les commentaires
<!-- thème : Lire -->

Un commentaire rattaché à un chapitre que tu n'as pas encore lu reste replié
sur la fiche de la série, ses réponses aussi : touche-le pour l'afficher. Un
chapitre compte comme lu s'il est marqué lu ou si ta lecture en est là. Tes
propres commentaires restent toujours visibles.

## Connecter mon téléphone au PC
<!-- thème : Appareils et sauvegardes -->

Sur le PC : **Paramètres › Appareils › Connecter un appareil** affiche un
code valable 2 minutes, à usage unique. Scanne-le depuis l'application
Android. Le téléphone reste utilisable seul : sans le PC, il lit et note dans
son propre stockage et rattrape tout à la prochaine connexion. Si le PC change
d'adresse sur le réseau (redémarrage de la box), le téléphone le retrouve
tout seul. Un appareil se déconnecte depuis la même section.

Entre les deux, tout passe **chiffré**. Le code affiché donne aussi au téléphone
de quoi reconnaître ton PC : une autre machine du réseau ne peut ni prendre sa
place, ni lire ce qui circule. Un téléphone déjà connecté y passe tout seul, une
fois l'application et le PC à jour. Si l'adresse et le code sont tapés à la main
au lieu d'être scannés, le téléphone retient le PC qui lui répond ce jour-là.

Dans un navigateur, l'adresse habituelle marche aussi avec **https://** devant.
Il affiche un avertissement la première fois : ce certificat est celui de ton
PC, aucun organisme ne le signe.

## Mettre Inko sur une clé USB
<!-- thème : Appareils et sauvegardes -->

La version portable s'ouvre sans installation, et ne laisse rien sur
l'ordinateur. Télécharge `Inko-Portable.zip`, copie le dossier **Inko** sur la
clé et ouvre `inko.exe`. Ta bibliothèque, tes fichiers et tes réglages vont dans
le dossier **Donnees**, à côté.

Fermer la fenêtre arrête vraiment Inko : attends quelques secondes avant de
retirer la clé. Si Inko est aussi installé sur cet ordinateur et ouvert,
quitte-le d'abord.

Pour mettre à jour, remplace tout le dossier par le nouveau, **sauf Donnees**.
Une clé se perd : garde une sauvegarde ailleurs (**Paramètres › Données**).

## Windows bloque l'installeur
<!-- thème : Dépannage -->

L'installeur n'est pas signé : Windows affiche « éditeur inconnu ». Compare
d'abord son empreinte avec le fichier `SHA256SUMS` de la version :

```powershell
Get-FileHash .\Inko-Setup.exe -Algorithm SHA256
```

Si elles sont identiques : **Informations complémentaires › Exécuter quand
même**.

## Signaler un problème
<!-- thème : Dépannage -->

**Paramètres › Aide › Diagnostic › Copier le rapport** donne la version, le
mode et les dernières erreurs. Un message d'erreur d'Inko finit souvent par
une référence (« réf. 7F3A ») qui permet de retrouver la cause dans le
journal du hub. Joins les deux à une issue, et masque ce qui est personnel.
