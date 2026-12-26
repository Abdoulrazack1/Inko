// ============================================================
// test/unit/interface/fonctionnalites-2026-09.test.js — les trois ajouts de septembre
// ------------------------------------------------------------
// Trois manques relevés en parcourant l'application, et non déduits d'une
// liste de souhaits :
//
//   · un chapitre de web novel fait couramment dix mille mots, et rien ne
//     permettait d'y chercher quoi que ce soit. Le `Ctrl+F` du navigateur ne
//     comble pas ce trou : en mode pages, le texte est en colonnes hors écran,
//     et le navigateur « trouve » sans jamais pouvoir amener sous les yeux ;
//   · « Reprendre » dit où l'on s'est arrêté ; rien ne disait ce qu'on
//     s'était promis de lire ensuite ;
//   · `MH.errors` retient cent erreurs depuis toujours, et rien ne les avait
//     jamais montrées — sur une app qu'on héberge soi-même, c'est la
//     différence entre « ça marche pas » et un rapport exploitable.
//
// Ces tests portent sur les DÉCISIONS qui rendent ces fonctions correctes, pas
// sur leur balisage : le repli d'accent, le fait que la file survive sans
// réseau, et le fait que le rapport ne transporte aucun secret.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const JS = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');
// Normalise les fins de ligne : git reecrit la copie de travail en CRLF
// sous Windows, et toutes les expressions ci-dessous attendent « \n ».
const normal = (s) => s.replace(/\r\n/g, '\n');
const lire = (f) => require('../../helpers/source-lecteur').sourcePage(f);

// ── Chercher dans le chapitre ───────────────────────────────

test('le lecteur de romans expose la recherche, au bouton ET au clavier', () => {
    const src = lire('lecture.js');
    assert.match(src, /id="btnNovelFind"/, 'un bouton doit exister dans la barre d’outils');
    assert.match(src, /id="btnNovelFind"[^>]*>[\s\S]*?<span>Rechercher dans le chapitre<\/span>/,
        'l’entrée du menu porte son nom écrit');
    assert.match(src, /case 'f': case 'F':/, 'la touche F doit ouvrir la recherche');
    assert.match(src, /basculerRecherche/, 'le raccourci et le bouton partagent la même bascule');
});

test('la recherche ignore la casse ET les accents, à longueur constante', () => {
    assert.match(lire('lecture.js'), /const plier = \(t\) => window\.MHSurlignages\.plier\(t\)/);
    const src = lire('surlignages.js');   // partagé avec les passages surlignés
    // Le pliage doit être fait CARACTÈRE PAR CARACTÈRE. Une normalisation NFD
    // change la longueur de la chaîne, et les positions trouvées ne
    // correspondraient plus au texte d'origine : on surlignerait à côté.
    assert.ok(!/normalize\(['"]NFD['"]\)/.test(src),
        'NFD décale les positions : le surlignage tomberait à côté du mot trouvé');
    assert.match(src, /const ACCENTS_PLIES/, 'une table de pliage 1 pour 1 doit exister');
    assert.match(src, /toLowerCase\(\)/, 'la casse doit être ignorée');

    // La table doit couvrir les accents français les plus courants — sans eux,
    // « evenement » ne trouve pas « événement », qui est le cas le plus
    // fréquent sur des traductions de fans.
    const table = /const ACCENTS_PLIES = \{([\s\S]*?)\};/.exec(src);
    assert.ok(table, 'la table doit rester lisible');
    for (const c of ['é', 'è', 'ê', 'à', 'ç', 'ô', 'û', 'ï']) {
        assert.ok(table[1].includes(`'${c}'`), `l’accent ${c} doit être plié`);
    }
});

test('fermer la recherche rend le texte intact', () => {
    const src = lire('lecture.js');
    // `normalize()` recolle les nœuds scindés par le surlignage. Sans lui,
    // chaque recherche fragmente un peu plus le chapitre, et la suivante ne
    // retrouve plus un terme à cheval sur deux morceaux.
    const retrait = /function retirerSurlignage\(\)([\s\S]*?)\n    \}/.exec(src);
    assert.ok(retrait, 'retirerSurlignage doit rester lisible');
    assert.match(retrait[1], /zone\.normalize\(\)/,
        'sans normalize(), le texte se fragmente à chaque recherche');
    assert.match(retrait[1], /replaceChild/, 'les marques doivent redevenir du texte');
});

// ── À lire ensuite ──────────────────────────────────────────

test('la file d’attente s’affiche sans réseau', () => {
    const ud = lire('userdata.js');
    // Le titre et la couverture sont stockés AVEC l'entrée. Une file qui ne
    // garderait que des identifiants exigerait un appel par ligne pour
    // s'afficher — donc une file invisible hors ligne, c'est-à-dire
    // exactement quand on cherche quoi lire.
    const bascule = /basculerFile\(entree\) \{([\s\S]*?)\n        \},/.exec(ud);
    assert.ok(bascule, 'basculerFile doit rester lisible');
    for (const champ of ['title', 'cover', 'source', 'id']) {
        assert.ok(bascule[1].includes(champ + ':'),
            `l’entrée doit porter ${champ} pour s’afficher hors ligne`);
    }

    const acc = lire('accueil.js');
    assert.match(acc, /function loadFile\(\)/, 'l’accueil doit rendre la file');
    assert.ok(!/await/.test(/function loadFile\(\)([\s\S]*?)\n    \}\n/.exec(acc)?.[1] || ''),
        'le rendu de la file ne doit attendre aucun appel réseau');
});

test('la file bornée, et la section masquée quand elle est vide', () => {
    const ud = lire('userdata.js');
    // `userdata` part ENTIER dans les réglages à chaque synchronisation : une
    // file sans borne pèserait sur chaque écriture.
    assert.match(ud, /data\.file\.length > 100/, 'la file doit être bornée');

    const acc = lire('accueil.js');
    assert.match(acc, /section\.hidden = entrees\.length === 0/,
        'une section vide sur l’accueil est du bruit, pas une invitation');
});

// ── Diagnostic ──────────────────────────────────────────────

test('le rapport de diagnostic ne transporte aucun secret', () => {
    const src = lire('diagnostic.js');
    const bloc = /async function construireDiagnostic\(\)([\s\S]*?)\n    \}/.exec(src);
    assert.ok(bloc, 'construireDiagnostic doit rester lisible');

    // Un rapport qu'on hésite à coller dans un ticket public ne sert à rien :
    // il doit pouvoir partir tel quel.
    for (const interdit of ['token', 'jwt', 'email', 'password', 'INKO_HUB', 'motdepasse']) {
        assert.ok(!new RegExp(interdit, 'i').test(bloc[1]),
            `le rapport ne doit jamais lire « ${interdit} »`);
    }
    // Ce qu'il DOIT dire : le mode explique à lui seul la moitié des
    // symptômes rapportés.
    assert.match(bloc[1], /INKO_AUTONOME/, 'le rapport doit dire si l’app tourne sans hub');
    assert.match(bloc[1], /MH\?\.errors|MH\.errors/, 'le rapport doit joindre les dernières erreurs');
});

test('la copie refusée n’enferme pas l’utilisateur', () => {
    const src = lire('diagnostic.js');
    const bloc = /async function copierDiagnostic\(\{ zone, bouton \} = \{\}\)([\s\S]*?)\n    \}/.exec(src);
    assert.ok(bloc, 'copierDiagnostic doit rester lisible');
    // Le presse-papiers exige un contexte sûr et une permission. Un « copie
    // impossible » sans rien d'autre laisserait la seule information utile
    // hors de portée.
    assert.match(bloc[1], /catch/, 'le refus du presse-papiers doit être prévu');
    assert.match(bloc[1], /selectNodeContents|addRange/,
        'à défaut de copier, le rapport doit être sélectionné pour un Ctrl+C');
});

// ── Le résumé des filtres, rafraîchi par TOUS les chemins ────
//
// Le même défaut a été trouvé deux fois, sur deux pages, pour la même raison :
// le bloc « filtres actifs » était rafraîchi par certains gestionnaires et pas
// par d'autres.
//
//   · catalogue — cocher un genre appelait `cycleTag`, `peindreTag`,
//     `updateFiltersCount` et `runSearch`, mais jamais `renderResumeFiltres`.
//     Sept filtres actifs, et le bloc restait vide ET masqué ;
//   · bibliothèque — les puces le rafraîchissaient, la RECHERCHE non. Taper un
//     mot rétrécissait la liste sans que le résumé le dise.
//
// La parade est la même des deux côtés : appeler le rendu du résumé depuis la
// fonction par laquelle TOUT changement de filtre passe. C'est ce lien-là que
// ces tests tiennent — pas le nombre d'appelants, qui peut bouger.
test('le catalogue rafraîchit son résumé de filtres depuis runSearch', () => {
    const src = lire('catalogue.js');
    const bloc = /async function runSearch\(\)([\s\S]{0,900})/.exec(src);
    assert.ok(bloc, 'runSearch doit rester lisible');
    assert.match(bloc[1], /renderResumeFiltres\(\)/,
        'sinon cocher un genre laisse le bloc « Filtres actifs » vide et masqué');
});

test('la bibliothèque rafraîchit son résumé de filtres depuis render', () => {
    const src = lire('bibliotheque.js');
    const bloc = /function render\(\)([\s\S]{0,700})/.exec(src);
    assert.ok(bloc, 'render doit rester lisible');
    assert.match(bloc[1], /renderResumeFiltres\(\)/,
        'la recherche n’appelle que `render` : sans cela elle filtre en silence');
});

test('un genre s’affiche par son nom, jamais par son identifiant', () => {
    // MangaDex identifie ses genres par UUID. Le résumé montrait
    // « ea2bc92d-1c26-4930-9b7c-d5c0dc1b6869 » là où l'utilisateur avait coché
    // « Historical » — illisible, et impossible à retirer sciemment.
    const src = lire('catalogue.js');
    assert.match(src, /const nomTag = \(id\) =>/,
        'une correspondance identifiant → nom doit exister');
    assert.ok(!/activeTags\.forEach\(t\s*=>\s*actifs\.push\(\{ k: 'tag', v: t, l: t \}\)\)/.test(src),
        'le libellé ne doit plus être l’identifiant brut');
});

test('un état « aucun résultat » propose toujours de relâcher les filtres', () => {
    // « Modifiez les filtres » n'était qu'une phrase : aucun geste, et pas un
    // mot sur CE QUI filtre. Le bouton « Réinitialiser » existait pourtant —
    // dans la barre latérale, c'est-à-dire pas là où l'on constate le vide.
    for (const [f, attendu] of [['catalogue.js', /Effacer les filtres/],
        ['bibliotheque.js', /Effacer les filtres/]]) {
        assert.match(lire(f), attendu, `${f} : l’état vide doit offrir une sortie`);
    }
    assert.ok(!/Aucune série correspondante\. Modifiez les filtres\./.test(lire('catalogue.js')),
        'l’ancien message sans action ne doit plus exister');
});

// ── Paramètres : le geste prime sur la réponse tardive ───────
//
// Trouvé en vérifiant à la main un « INERTE » du rapport des contrôles, et non
// l'inverse : le bouton « Double » était bien branché.
//
// La page s'affiche sur le stockage local, puis charge les réglages du serveur
// et écrasait TOUTES les préférences avant de re-synchroniser les segments. Un
// clic donné avant l'arrivée de la réponse était défait sous les doigts, sans
// un mot. Reproduit dans le navigateur : cliquer « Double » à l'ouverture
// laissait « Défilement » actif et `readMode` à « scroll » ; la même page
// posée deux secondes, le bouton marche.
//
// En boucle locale la fenêtre dure quelques dizaines de millisecondes — assez
// pour que l'audit tombe dedans. Sur un hub distant elle dure un aller-retour,
// et c'est l'utilisateur qui perd son réglage.
test('un réglage changé n’est pas écrasé par les réglages du serveur', () => {
    const src = lire('parametres.js');
    const bloc = /const s = await API\.me\.settings\(\);([\s\S]{0,600})/.exec(src);
    assert.ok(bloc, 'le chargement des réglages serveur doit rester lisible');
    assert.match(bloc[1], /TOUCHEES\.has\(k\)/,
        'sans garde, la réponse serveur défait le clic qui l’a précédée');
    assert.match(bloc[1], /TOUCHEES\.has\('theme'\)/,
        'le thème aussi : il est appliqué à part, donc gardé à part');

    // La garde ne vaut que si CHAQUE enregistrement l'alimente.
    const save = /async function savePref\(key, val\) \{([\s\S]*?)\n    \}/.exec(src);
    assert.ok(save, 'savePref doit rester lisible');
    assert.match(save[1], /TOUCHEES\.add\(key\)/,
        'la clé doit être marquée AVANT toute écriture, sinon la garde reste vide');
});

test('une pastille de couleur s’annonce par son nom, pas par son code', () => {
    // Le `title` valait « #3b82f6 » : un lecteur d'écran annonçait « dièse
    // trois b huit deux f six », et la pastille n'est qu'un rond de couleur —
    // donc muette pour qui ne voit pas la couleur.
    const src = lire('parametres.js');
    assert.match(src, /aria-label="Couleur d’accentuation \$\{nom\}"/,
        'chaque pastille doit porter un nom lisible');
    assert.ok(!/title="\$\{c\}"/.test(src),
        'le code hexadécimal ne doit plus servir de nom accessible');
    assert.match(src, /aria-pressed=/,
        'laquelle est choisie ne doit pas tenir qu’à la bordure');
    for (const nom of ['Orange', 'Bleu', 'Violet', 'Vert', 'Rose', 'Rouge', 'Cyan', 'Ambre'])
        assert.ok(src.includes(`'${nom}'`), `la couleur ${nom} doit être nommée`);
});

// ── Un audit ne repart pas avec les réglages de quelqu'un ────
//
// La passe « hub » se connecte au vrai compte. Le garde-fou `DESTRUCTIF` ne
// couvre que les libellés qui annoncent une perte — pas les contrôles qui
// ENREGISTRENT. Relevé sur la machine : quatre segments sur cinq se sont
// retrouvés sur leur DERNIÈRE option (webtoon, scroll, saver, « + JA »), ce
// qu'aucun choix humain n'explique et qu'un parcours de gauche à droite
// explique entièrement.
test('l’audit des contrôles rend les réglages qu’il a modifiés', async () => {
    const { lireReglages, rendreReglages } = require('../../helpers/audit-controles/serveurs.js');
    let compte = { theme: 'amoled', density: 'cosy' };
    const rep = (corps) => ({ ok: () => true, json: async () => corps });
    const browser = { newContext: async () => ({
        request: {
            post: async () => rep({}),
            get: async () => rep({ ...compte }),
            // Côté serveur, la fusion est un JSON_MERGE_PATCH : seul null efface.
            put: async (_u, { data }) => {
                compte = Object.fromEntries(Object.entries({ ...compte, ...data }).filter(([, v]) => v !== null));
                return rep({});
            },
        },
        close: async () => {},
    }) };

    const avant = await lireReglages(browser, 'http://h');
    compte = { theme: 'clair', density: 'cosy', accent: '#3b82f6' };   // l'audit est passé
    assert.strictEqual(await rendreReglages(browser, 'http://h', avant), true);
    assert.deepStrictEqual(compte, { theme: 'amoled', density: 'cosy' },
        'valeur rendue, et clé créée par l’audit effacée');
    assert.strictEqual(await rendreReglages(browser, 'http://h', null), false, 'rien de relevé : rien à écrire');
});

// ── Le chapitre suivant, préparé au bon moment ──────────────
//
// Le préchargement existait, et ne servait presque à rien :
//
//   · il ne tirait qu'UNE planche. La source met de 3,7 à 9 secondes par
//     page selon le moment — la deuxième arrivait donc aussi tard que si
//     rien n'avait été fait ;
//   · il n'avait lieu qu'au CHARGEMENT de la page, c'est-à-dire à la planche
//     1 sur 17. Dix minutes avant d'en avoir besoin, largement de quoi se
//     faire évincer du cache mémoire.
//
// Vérifié par contraste dans le navigateur, même manipulation sur deux
// serveurs : l'ancien code demandait `1191-001`, le corrigé demande `001`,
// `002` et `003`.
test('le chapitre suivant est préparé à l’approche de la fin, pas au chargement', () => {
    const src = lire('chapitre.js');

    // Le déclencheur doit vivre dans la mise à jour de page : c'est le seul
    // endroit qui sait qu'on arrive au bout.
    const maj = /function updateUIPage\(p\)([\s\S]{0,700})/.exec(src);
    assert.ok(maj, 'updateUIPage doit rester lisible');
    assert.match(maj[1], /p >= totalPages - 2/,
        'sans ce seuil, le préchargement reste calé sur le chargement de la page');
    assert.match(maj[1], /preloadNextChapter\(\{ profond: true \}\)/,
        'l’approche de la fin doit demander un préchargement PROFOND');

    // Et la profondeur suit la latence mesurée : une liaison poussive ne doit
    // pas être encombrée pour un chapitre qu'on n'ouvrira peut-être pas.
    const pre = /function preloadNextChapter\(([\s\S]*?)\n    \}/.exec(lire('lecteur-prechargement.js'));
    assert.ok(pre, 'preloadNextChapter doit rester lisible');
    assert.match(pre[1], /fenetrePrechargement\(\)/,
        'la profondeur doit dériver de la fenêtre calculée sur la latence réelle');

    // Le passage superficiel du chargement ne doit pas bloquer le profond :
    // c'est pour ça que le garde retient l'id ET la profondeur.
    assert.match(pre[1], /chapSuivantPrepare\.profond \|\| !profond/,
        'le garde doit laisser passer un second passage plus profond');

    // Audit PERF-08 : jamais l'URL brute, qui révélerait l'adresse IP.
    assert.match(pre[1], /MH\.proxify/, 'les planches préchargées passent par le proxy');
});

// ── Une annulation qui détruit est pire que pas d'annulation ──
//
// « Marquer jusqu'ici » touchait des centaines de chapitres sans retour
// arrière. Le serveur offrait pourtant `unmark-bulk` depuis l'audit AMEL-40,
// et le bandeau avec action depuis l'audit IX.6 : les deux briques
// existaient, le lecteur ne s'en servait pas.
//
// Le piège est dans le détail. Le geste envoie TOUS les chapitres
// précédents, y compris ceux lus il y a des mois. Défaire l'ensemble
// effacerait la frontière entre lu et non lu — la donnée la plus longue à
// reconstituer, et précisément celle qu'une annulation est censée protéger.
test('l’annulation d’un marquage ne défait que ce que le geste a ajouté', () => {
    const src = lire('lecteur-annexes.js');
    const bloc = /async function bulkMark\(items, msg\)([\s\S]*?)\n    \}\n/.exec(src);
    assert.ok(bloc, 'bulkMark doit rester lisible');

    // L'état AVANT écriture : sans lui, impossible de distinguer l'ajout de
    // l'existant.
    assert.match(bloc[1], /API\.me\.readChapters\(\)/,
        'l’état lu doit être relevé avant d’écrire');
    assert.match(bloc[1], /items\.filter\(i => !dejaLus\.has\(i\.chapterId\)\)/,
        'seuls les chapitres réellement nouveaux sont annulables');
    assert.match(bloc[1], /unmarkChaptersBulk\(manga\.id, nouveaux\.map/,
        'l’annulation doit porter sur les nouveaux, jamais sur `items`');

    // Et si l'état n'a pas pu être relevé, on n'offre RIEN — un bouton qui
    // démarquerait d'anciennes lectures serait pire que son absence.
    assert.match(bloc[1], /if \(!dejaLus \|\| !nouveaux\.length\)/,
        'sans état fiable, aucune annulation ne doit être proposée');

    // Le bandeau, pas le toast : lui seul peut porter une action.
    assert.match(bloc[1], /MH\.bandeau\?\.\(msg, \{/, 'l’annulation passe par le bandeau');
    assert.match(bloc[1], /action: 'Annuler'/, 'l’action doit être nommée');
});

// ── Les filtres survivent à la page, la recherche non ───────
//
// L'onglet de catégorie était mémorisé ; les quatre filtres de la
// bibliothèque ne l'étaient pas. Restreindre à « non lus », ouvrir une série,
// revenir — et tout était relâché. Sur 495 titres, c'est le filtrage entier à
// refaire pour un réglage qu'on vient de poser.
//
// Vérifié dans le navigateur, aller-retour complet : `nonLus: true` écrit,
// rechargement, puis « FILTRES ACTIFS · Non lus » affiché et badge
// « Filtres1 ». Restauré ET appliqué, pas seulement stocké.
test('les filtres de la bibliothèque survivent au rechargement', () => {
    const src = lire('bibliotheque.js');

    assert.match(src, /function restaurerFiltres\(\)/, 'la restauration doit exister');
    assert.match(src, /function sauverFiltres\(\)/, 'la sauvegarde doit exister');

    // La sauvegarde vit dans `render()` — le seul point par lequel TOUT
    // changement de filtre passe. S'accrocher aux dix-sept endroits qui les
    // modifient reviendrait à en oublier un au prochain ajout, ce qui était
    // déjà arrivé au résumé des filtres.
    // Première version : une fenêtre de 1200 caractères depuis
    // `function render(`. Elle a cassé au premier paragraphe de commentaire
    // ajouté dans `render()` — un test qui échoue parce qu'on a expliqué le
    // code ne mesure pas ce qu'il prétend mesurer.
    //
    // Ce qu'on veut dire tient sans compteur : UN SEUL appel dans tout le
    // fichier, et il est dans `render()`. Deux appels voudraient dire qu'on a
    // recommencé à s'accrocher aux mutations une par une.
    const appels = (src.match(/^\s*sauverFiltres\(\);/gm) || []).length;
    assert.equal(appels, 1,
        'la sauvegarde doit passer par l’entonnoir, pas par chaque mutation');
    assert.ok(src.search(/^\s*sauverFiltres\(\);/m) > src.indexOf('function render()'),
        'et cet appel unique doit être dans render()');

    // La recherche reste éphémère : un champ encore rempli d'un mot tapé la
    // veille se lit comme une bibliothèque vide, et l'on cherche le défaut
    // ailleurs.
    const sauve = /function sauverFiltres\(\)([\s\S]*?)\n    \}/.exec(src);
    assert.ok(sauve, 'sauverFiltres doit rester lisible');
    assert.ok(!/libSearch/.test(sauve[1]),
        'la recherche ne doit pas être mémorisée');

    // Et un stockage refusé ne doit jamais empêcher la page de fonctionner.
    assert.match(sauve[1], /catch/, 'un stockage refusé doit être absorbé');
});

// ── Une série de lecture à zéro est un reproche, pas un chiffre ──
//
// Vu sur l'accueil : « 0 jour d'affilée » occupait le même poids visuel que
// « 495 séries suivies », en tête de page. Une série à zéro ne mesure rien —
// elle constate qu'on a laissé tomber, et c'est la première chose qu'on lit
// en ouvrant l'application.
//
// `chapters_this_month` est déjà calculé par le serveur et énonce un fait.
// La série ne s'affiche donc que lorsqu'elle existe, c'est-à-dire quand elle
// encourage au lieu d'accuser.
//
// Vérifié en direct pour la branche NON NULLE (série à 1 → « 1 jour
// d'affilée »). La branche zéro n'a pas pu être observée sans effacer un
// historique de lecture réel : c'est ce test qui la tient.
test('l’accueil n’affiche une série de lecture que si elle existe', () => {
    const src = lire('accueil.js');
    const bloc = /async function rendreStats\(\)([\s\S]*?)\n    \}/.exec(src);
    assert.ok(bloc, 'rendreStats doit rester lisible');

    assert.match(bloc[1], /serie > 0\s*\n?\s*\?/,
        'la série ne doit être rendue que lorsqu’elle est supérieure à zéro');
    assert.match(bloc[1], /chapters_this_month/,
        'le repli doit être un fait déjà calculé, pas une valeur inventée');
    assert.match(bloc[1], /chapitres ce mois/, 'le libellé de repli doit être lisible');

    // Le champ doit exister côté serveur, sinon le repli affiche un vide.
    const ctl = normal(fs.readFileSync(

        path.join(__dirname, '..', '..', '..', 'server', 'controllers', 'compte', 'activite.js'), 'utf8'));   // ARC-03
    assert.match(ctl, /AS chapters_this_month/,
        'le serveur doit réellement fournir ce champ');
});

// ── Chercher un réglage parmi vingt-sept ────────────────────
//
// Au-delà d'une dizaine, on ne parcourt plus une page de réglages : on y
// cherche quelque chose qu'on sait exister et qu'on ne retrouve pas.
//
// Vérifié dans le navigateur : « theme » comme « thème » ramènent la même
// ligne unique, « zzzz » rend l'état vide annoncé, et Échap relâche tout —
// 260 lignes revenues.
test('la page Réglages se cherche, sans révéler ce que l’app masque', () => {
    const src = lire('parametres.js');
    const bloc = /function brancherRechercheReglages\(\)([\s\S]*?)\n    \}\n/.exec(src);
    assert.ok(bloc, 'brancherRechercheReglages doit rester lisible');

    // Les accents sont pliés : on ne sait jamais lequel des deux l'utilisateur
    // tapera, et les deux doivent trouver.
    assert.match(src, /normalize\('NFD'\)/, 'la comparaison doit plier les accents');

    // LE point qui compte : `hidden` appartient à l'application, qui s'en sert
    // pour les réglages propres au tactile. Un filtre qui le manipulerait
    // ferait apparaître, au premier mot cherché, des réglages sans effet sur
    // cet appareil.
    assert.match(bloc[1], /if \(ligne\.hidden\)/,
        'une ligne masquée par l’app doit être ignorée du filtre');
    assert.ok(!/ligne\.hidden\s*=/.test(bloc[1]),
        'le filtre ne doit JAMAIS écrire dans `hidden`');
    assert.match(bloc[1], /classList\.toggle\('sr-filtre'/,
        'le masquage par recherche passe par sa propre classe');

    // Le titre de carte compte aussi : chercher « compte » doit ramener la
    // carte entière, même si aucune ligne ne porte le mot.
    assert.match(bloc[1], /parLeTitre/, 'le titre de carte doit être cherchable');

    // Un filtrage silencieux ne dit rien à qui ne voit pas la liste rétrécir.
    const html = fs.readFileSync(
        path.join(__dirname, '..', '..', '..', 'web', 'parametres.html'), 'utf8').replace(/\r\n/g, '\n');
    assert.match(html, /id="setSearchEmpty"[^>]*role="status"/,
        'l’absence de résultat doit être annoncée');
});
