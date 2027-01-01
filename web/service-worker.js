// service-worker.js — PWA Inko
// Stratégie : network-first pour /api (toujours frais)
//             stale-while-revalidate pour assets statiques
//             cache des couvertures mangadex (bande passante)

// Audit QUAL-08 : ce compteur est manuel et se désynchronise de la version
// applicative — un oubli de bump sert du code périmé, ce qui est exactement
// l'« écran noir après mise à jour » qui a motivé le bouton « Vider le cache ».
// Bump obligatoire à chaque changement d'asset ; la liste STATIC_ASSETS est
// désormais générée (npm run gen-precache) et vérifiée en CI.
const CACHE_VERSION = 'inko-2.9.0-3e3ba1';
const STATIC_CACHE  = `${CACHE_VERSION}-static`;
const COVERS_CACHE  = `${CACHE_VERSION}-covers`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;
const OFFLINE_CACHE = 'inko-offline';   // chapitres téléchargés (non versionné : persiste)
const OFFLINE_FALLBACK = '/offline.html';
// Dans l'app Android, chaque fichier est déjà sur le téléphone, et la WebView les
// sert l'un après l'autre. Les recopier tous dans un cache retardait les images et
// le worker lui-même : `build-mobile-www.js` met `true` ici, et rien n'est recopié.
const DANS_APP = false;

// Hôtes de couvertures à mettre en cache durable (cache-first)
function isCoverHost(hostname) {
    return hostname === 'uploads.mangadex.org'
        || hostname === 'mangadex.network' || hostname.endsWith('.mangadex.network')
        || hostname === 'temp.compsci88.com'      // WeebCentral
        || hostname === 'royalroadcdn.com' || hostname.endsWith('.royalroadcdn.com'); // Royal Road (covers directes)
}

const STATIC_ASSETS = [
    '/',
    '/404.html',
    '/accueil.html',
    '/aide.html',
    '/anilist.html',
    '/assets/aide.json',
    '/assets/css/accueil.css',
    '/assets/css/aide.css',
    '/assets/css/assistant.css',
    '/assets/css/auteur.css',
    '/assets/css/barre-lecteur.css',
    '/assets/css/bibliotheque-detail.css',
    '/assets/css/bibliotheque-tableau.css',
    '/assets/css/bibliotheque.css',
    '/assets/css/bienvenue.css',
    '/assets/css/blocs.css',
    '/assets/css/calendrier.css',
    '/assets/css/catalogue-tete.css',
    '/assets/css/catalogue.css',
    '/assets/css/chapitre.css',
    '/assets/css/clubs.css',
    '/assets/css/collection-detail.css',
    '/assets/css/collections.css',
    '/assets/css/comparer.css',
    '/assets/css/confidentialite.css',
    '/assets/css/connexion.css',
    '/assets/css/coquille.css',
    '/assets/css/demenager.css',
    '/assets/css/doublons.css',
    '/assets/css/downloads.css',
    '/assets/css/ecouter.css',
    '/assets/css/encre.css',
    '/assets/css/eventail.css',
    '/assets/css/fonts.css',
    '/assets/css/genre.css',
    '/assets/css/genres.css',
    '/assets/css/global.css',
    '/assets/css/historique.css',
    '/assets/css/import-listes.css',
    '/assets/css/import.css',
    '/assets/css/introuvable.css',
    '/assets/css/jour-marge.css',
    '/assets/css/journal-mois.css',
    '/assets/css/lecteur-fin.css',
    '/assets/css/lecteur-panneau.css',
    '/assets/css/lecteur-reactions.css',
    '/assets/css/lecteur-texte.css',
    '/assets/css/lecture.css',
    '/assets/css/listes.css',
    '/assets/css/localreader.css',
    '/assets/css/mots.css',
    '/assets/css/music.css',
    '/assets/css/notes.css',
    '/assets/css/notifications.css',
    '/assets/css/parametres.css',
    '/assets/css/parcours.css',
    '/assets/css/parental.css',
    '/assets/css/profil-affiche.css',
    '/assets/css/profil.css',
    '/assets/css/profils.css',
    '/assets/css/rangees.css',
    '/assets/css/recherche.css',
    '/assets/css/reference-api.css',
    '/assets/css/serie.css',
    '/assets/css/sources.css',
    '/assets/css/stats.css',
    '/assets/css/suivi.css',
    '/assets/css/systeme.css',
    '/assets/css/tendances.css',
    '/assets/css/tomes.css',
    '/assets/css/u.css',
    '/assets/css/versions.css',
    '/assets/i18n/en.json',
    '/assets/i18n/langues.json',
    '/assets/img/icon-192.png',
    '/assets/img/icon-512.png',
    '/assets/img/icon.svg',
    '/assets/img/scenes/oies.webp',
    '/assets/img/scenes/planche-guerrier.webp',
    '/assets/img/scenes/planche-lecteurs.webp',
    '/assets/img/scenes/prunier.webp',
    '/assets/img/scenes/vague.webp',
    '/assets/js/accueil-blocs.js',
    '/assets/js/accueil-clubs.js',
    '/assets/js/accueil-debut.js',
    '/assets/js/accueil-parcours.js',
    '/assets/js/accueil.js',
    '/assets/js/actions-page.js',
    '/assets/js/agrandir-image.js',
    '/assets/js/aide.js',
    '/assets/js/ajout-liste.js',
    '/assets/js/ambiance-ecran.js',
    '/assets/js/ambiance-sons.js',
    '/assets/js/ambiance.js',
    '/assets/js/anilist-retour.js',
    '/assets/js/anilist-seul.js',
    '/assets/js/anilist.js',
    '/assets/js/apercu-rapide.js',
    '/assets/js/api-admin.js',
    '/assets/js/api-extensions.js',
    '/assets/js/api.js',
    '/assets/js/appairage.js',
    '/assets/js/archives.js',
    '/assets/js/audio-livre.js',
    '/assets/js/auteur.js',
    '/assets/js/barre-fenetre.js',
    '/assets/js/barre-lecteur.js',
    '/assets/js/base-revenue.js',
    '/assets/js/bibliotheque-actions.js',
    '/assets/js/bibliotheque-cartes.js',
    '/assets/js/bibliotheque-categories-gestion.js',
    '/assets/js/bibliotheque-categories.js',
    '/assets/js/bibliotheque-detail.js',
    '/assets/js/bibliotheque-filtres.js',
    '/assets/js/bibliotheque-groupes.js',
    '/assets/js/bibliotheque-import.js',
    '/assets/js/bibliotheque-lot.js',
    '/assets/js/bibliotheque-maj.js',
    '/assets/js/bibliotheque-mobile.js',
    '/assets/js/bibliotheque-onglets.js',
    '/assets/js/bibliotheque-rangement.js',
    '/assets/js/bibliotheque-selection.js',
    '/assets/js/bibliotheque-sorties.js',
    '/assets/js/bibliotheque-tableau.js',
    '/assets/js/bibliotheque-vues.js',
    '/assets/js/bibliotheque.js',
    '/assets/js/bienvenue.js',
    '/assets/js/calendrier.js',
    '/assets/js/canaux-regles.js',
    '/assets/js/canaux-seul.js',
    '/assets/js/card-hover.js',
    '/assets/js/cartes-gestes.js',
    '/assets/js/catalogue-filtres.js',
    '/assets/js/catalogue-memoire.js',
    '/assets/js/catalogue-reglages.js',
    '/assets/js/catalogue-tete.js',
    '/assets/js/catalogue.js',
    '/assets/js/categories-cachees.js',
    '/assets/js/chapitre.js',
    '/assets/js/cles-acces.js',
    '/assets/js/cloche.js',
    '/assets/js/clubs-creer.js',
    '/assets/js/clubs-etapes.js',
    '/assets/js/clubs.js',
    '/assets/js/collection-detail.js',
    '/assets/js/collections.js',
    '/assets/js/commandes-vocales.js',
    '/assets/js/comparer.js',
    '/assets/js/confidentialite.js',
    '/assets/js/connexion.js',
    '/assets/js/connexions.js',
    '/assets/js/controle-sources.js',
    '/assets/js/copie-locale.js',
    '/assets/js/csv.js',
    '/assets/js/defile.js',
    '/assets/js/demenager.js',
    '/assets/js/depuis-navigateur.js',
    '/assets/js/derniers.js',
    '/assets/js/diagnostic.js',
    '/assets/js/dictionnaire-formes.js',
    '/assets/js/dictionnaire-yomitan.js',
    '/assets/js/dictionnaires-ecran.js',
    '/assets/js/dictionnaires.js',
    '/assets/js/dl-dossier.js',
    '/assets/js/dl-file-vue.js',
    '/assets/js/dl-file.js',
    '/assets/js/dl-regles-page.js',
    '/assets/js/dl-regles.js',
    '/assets/js/dossiers-surveilles.js',
    '/assets/js/double-auth.js',
    '/assets/js/doublons-page.js',
    '/assets/js/doublons.js',
    '/assets/js/downloads-page.js',
    '/assets/js/downloads.js',
    '/assets/js/ecouter.js',
    '/assets/js/ecritures.js',
    '/assets/js/emplacements.js',
    '/assets/js/empreinte-image.js',
    '/assets/js/equipes.js',
    '/assets/js/essai-personne.js',
    '/assets/js/eula.js',
    '/assets/js/eventail.js',
    '/assets/js/export-mal.js',
    '/assets/js/exports.js',
    '/assets/js/extensions-mihon.js',
    '/assets/js/extensions-romans.js',
    '/assets/js/favori-clic.js',
    '/assets/js/feuille.js',
    '/assets/js/fiche-fichier.js',
    '/assets/js/fiches-services.js',
    '/assets/js/fichiers-liste.js',
    '/assets/js/foyer-activite.js',
    '/assets/js/genre.js',
    '/assets/js/genres.js',
    '/assets/js/glisser-rangees.js',
    '/assets/js/global.js',
    '/assets/js/grille-fenetre.js',
    '/assets/js/gz.js',
    '/assets/js/historique.js',
    '/assets/js/home-assistant.js',
    '/assets/js/hors-ligne.js',
    '/assets/js/i18n.js',
    '/assets/js/images-vues.js',
    '/assets/js/import-adresse-seul.js',
    '/assets/js/import-listes.js',
    '/assets/js/import-lot.js',
    '/assets/js/import.js',
    '/assets/js/introuvable.js',
    '/assets/js/invitations.js',
    '/assets/js/iphone.js',
    '/assets/js/jetons-api.js',
    '/assets/js/jour-marge.js',
    '/assets/js/journal-ailleurs.js',
    '/assets/js/journal-mois.js',
    '/assets/js/journal-serveur.js',
    '/assets/js/kobo-reglage.js',
    '/assets/js/koreader-reglage.js',
    '/assets/js/koreader-regles.js',
    '/assets/js/koreader-seul.js',
    '/assets/js/lecteur-a-deux.js',
    '/assets/js/lecteur-annexes.js',
    '/assets/js/lecteur-bandes.js',
    '/assets/js/lecteur-barres.js',
    '/assets/js/lecteur-clavier.js',
    '/assets/js/lecteur-confort.js',
    '/assets/js/lecteur-curseur.js',
    '/assets/js/lecteur-defilement.js',
    '/assets/js/lecteur-ecoute.js',
    '/assets/js/lecteur-fin.js',
    '/assets/js/lecteur-gestes.js',
    '/assets/js/lecteur-nettete.js',
    '/assets/js/lecteur-panneau.js',
    '/assets/js/lecteur-planche.js',
    '/assets/js/lecteur-prechargement.js',
    '/assets/js/lecteur-reactions.js',
    '/assets/js/lecteur-recadrage.js',
    '/assets/js/lecteur-reglages.js',
    '/assets/js/lecteur-reperes.js',
    '/assets/js/lecteur-reprise.js',
    '/assets/js/lecteur-suite.js',
    '/assets/js/lecteur-texte.js',
    '/assets/js/lecteur-tiroir.js',
    '/assets/js/lecteur-zones.js',
    '/assets/js/lecteur-zoom.js',
    '/assets/js/lecture-recherche.js',
    '/assets/js/lecture-suivie.js',
    '/assets/js/lecture-tables.js',
    '/assets/js/lecture.js',
    '/assets/js/lien-serie.js',
    '/assets/js/liseuse-propose.js',
    '/assets/js/liseuse.js',
    '/assets/js/liste-membres.js',
    '/assets/js/liste-outils.js',
    '/assets/js/liste-virtuelle.js',
    '/assets/js/liste.js',
    '/assets/js/listes-apercu.js',
    '/assets/js/listes-livres.js',
    '/assets/js/listes-outils.js',
    '/assets/js/listes-seul.js',
    '/assets/js/livre-distant.js',
    '/assets/js/livre-vers-epub.js',
    '/assets/js/livres-audio-regles.js',
    '/assets/js/livres-audio.js',
    '/assets/js/localreader.js',
    '/assets/js/manette.js',
    '/assets/js/masquage.js',
    '/assets/js/menu-contexte.js',
    '/assets/js/menu-reprise.js',
    '/assets/js/metadonnees-fichier.js',
    '/assets/js/migration-seul.js',
    '/assets/js/migration.js',
    '/assets/js/mise-a-jour.js',
    '/assets/js/mode-tele.js',
    '/assets/js/moderation.js',
    '/assets/js/mot-touche.js',
    '/assets/js/moteurs-reglage.js',
    '/assets/js/mots.js',
    '/assets/js/music.js',
    '/assets/js/nettoyage-texte.js',
    '/assets/js/noms-auteurs.js',
    '/assets/js/noms-du-texte.js',
    '/assets/js/notes-bulle.js',
    '/assets/js/notes-image.js',
    '/assets/js/notes-ui.js',
    '/assets/js/notes.js',
    '/assets/js/notif-canaux.js',
    '/assets/js/notifications.js',
    '/assets/js/notifs-systeme.js',
    '/assets/js/notifs-telephone.js',
    '/assets/js/nouveautes-regles.js',
    '/assets/js/nouveautes.js',
    '/assets/js/oidc.js',
    '/assets/js/onboarding.js',
    '/assets/js/ouvrir-bureau.js',
    '/assets/js/palette.js',
    '/assets/js/parametres-anilist.js',
    '/assets/js/parametres-compte.js',
    '/assets/js/parametres-liseuses.js',
    '/assets/js/parametres-rubriques.js',
    '/assets/js/parametres-sauvegardes.js',
    '/assets/js/parametres-sommaire.js',
    '/assets/js/parametres-telephone.js',
    '/assets/js/parametres.js',
    '/assets/js/parcours-suivi.js',
    '/assets/js/parcours.js',
    '/assets/js/parental.js',
    '/assets/js/partage-qr.js',
    '/assets/js/perso-texte.js',
    '/assets/js/personnages.js',
    '/assets/js/photo-recadrage.js',
    '/assets/js/planches-fichier.js',
    '/assets/js/polices-perso.js',
    '/assets/js/positions-fichiers.js',
    '/assets/js/prechauffe.js',
    '/assets/js/premier-lancement.js',
    '/assets/js/presence-discord.js',
    '/assets/js/profil-historique.js',
    '/assets/js/profil.js',
    '/assets/js/profils-reglage.js',
    '/assets/js/profils-seul.js',
    '/assets/js/profils.js',
    '/assets/js/pwa.js',
    '/assets/js/quotas-comptes.js',
    '/assets/js/racine.js',
    '/assets/js/rangement-propose.js',
    '/assets/js/rattrapage.js',
    '/assets/js/recherche-champs.js',
    '/assets/js/recherche-critere.js',
    '/assets/js/recherche-filtres.js',
    '/assets/js/recherche-image.js',
    '/assets/js/recherche-rapide.js',
    '/assets/js/recherche-sens.js',
    '/assets/js/recherche-sources.js',
    '/assets/js/recherche.js',
    '/assets/js/recherches-criteres.js',
    '/assets/js/recherches-enregistrees.js',
    '/assets/js/reco-tags.js',
    '/assets/js/reessai-seul.js',
    '/assets/js/reference-api.js',
    '/assets/js/reglages-texte.js',
    '/assets/js/remplacements-texte.js',
    '/assets/js/reseau-hub.js',
    '/assets/js/retro-image.js',
    '/assets/js/romans-regles.js',
    '/assets/js/sagas.js',
    '/assets/js/sante.js',
    '/assets/js/sauvegarde-chiffree.js',
    '/assets/js/sauvegarde-distante.js',
    '/assets/js/sauvegardes-seules.js',
    '/assets/js/selection-souris.js',
    '/assets/js/serie-carnet.js',
    '/assets/js/serie-chapitres.js',
    '/assets/js/serie-commentaires.js',
    '/assets/js/serie-cote.js',
    '/assets/js/serie-couleur.js',
    '/assets/js/serie-couvertures.js',
    '/assets/js/serie-dates.js',
    '/assets/js/serie-edition.js',
    '/assets/js/serie-fichiers.js',
    '/assets/js/serie-liste.js',
    '/assets/js/serie-perso.js',
    '/assets/js/serie-rappel.js',
    '/assets/js/serie-recommander.js',
    '/assets/js/serie-relations.js',
    '/assets/js/serie-reprise.js',
    '/assets/js/serie-secours.js',
    '/assets/js/serie-similaires.js',
    '/assets/js/serie-tete.js',
    '/assets/js/serie.js',
    '/assets/js/source-actuelle.js',
    '/assets/js/source-secours.js',
    '/assets/js/sources-depots.js',
    '/assets/js/sources-fiche.js',
    '/assets/js/sources-liees.js',
    '/assets/js/sources-mihon.js',
    '/assets/js/sources-mortes.js',
    '/assets/js/sources-romans.js',
    '/assets/js/sources-serveurs.js',
    '/assets/js/sources.js',
    '/assets/js/stats-blocs.js',
    '/assets/js/stats-genres.js',
    '/assets/js/stats-objectifs.js',
    '/assets/js/stats-periode.js',
    '/assets/js/stats-temps.js',
    '/assets/js/stats-vitesse.js',
    '/assets/js/stats.js',
    '/assets/js/storage.js',
    '/assets/js/succes.js',
    '/assets/js/suivi-fiche.js',
    '/assets/js/suivi-page.js',
    '/assets/js/suivi-regles.js',
    '/assets/js/suivi-retour.js',
    '/assets/js/suivi-services.js',
    '/assets/js/suivi-seul.js',
    '/assets/js/suivi.js',
    '/assets/js/surlignages.js',
    '/assets/js/synchro-hubs.js',
    '/assets/js/systeme-composants.js',
    '/assets/js/systeme.js',
    '/assets/js/telecommande.js',
    '/assets/js/temps-lecture.js',
    '/assets/js/tendances.js',
    '/assets/js/texte-vers-epub.js',
    '/assets/js/theme.js',
    '/assets/js/tirer-rafraichir.js',
    '/assets/js/tomes-page.js',
    '/assets/js/tomes.js',
    '/assets/js/touches-bureau.js',
    '/assets/js/touches-lecteur.js',
    '/assets/js/traduction.js',
    '/assets/js/transitions.js',
    '/assets/js/u.js',
    '/assets/js/une-main.js',
    '/assets/js/userdata.js',
    '/assets/js/valise.js',
    '/assets/js/veille-seule.js',
    '/assets/js/verification-chapitres.js',
    '/assets/js/verrou-reglage.js',
    '/assets/js/verrou.js',
    '/assets/js/versions.js',
    '/assets/js/vibrations.js',
    '/assets/js/vitrine.js',
    '/assets/js/voix-hub.js',
    '/assets/js/voix.js',
    '/assets/js/widgets-reglages.js',
    '/assets/js/zoom-case.js',
    '/assets/parcours.json',
    '/assets/vendor/jszip.min.js',
    '/assets/versions.json',
    '/auteur.html',
    '/bibliotheque.html',
    '/bienvenue.html',
    '/calendrier.html',
    '/catalogue.html',
    '/chapitre.html',
    '/clubs.html',
    '/collection-detail.html',
    '/collections.html',
    '/comparer.html',
    '/confidentialite.html',
    '/connexion.html',
    '/demenager.html',
    '/doublons.html',
    '/downloads.html',
    '/ecouter.html',
    '/genre.html',
    '/historique.html',
    '/import.html',
    '/index.html',
    '/lecture.html',
    '/liste.html',
    '/localreader.html',
    '/manifest.webmanifest',
    '/notes.html',
    '/notifications.html',
    '/offline.html',
    '/parametres.html',
    '/parcours.html',
    '/profil.html',
    '/profils.html',
    '/recherche.html',
    '/reference-api.html',
    '/serie.html',
    '/sources.html',
    '/stats.html',
    '/suivi-retour.html',
    '/suivi.html',
    '/systeme.html',
    '/tendances.html',
    '/tomes.html',
    '/u.html',
    '/versions.html',
];

self.addEventListener('install', (event) => {
    // Pré-cache par asset : un 404 isolé n'annule plus tout le lot
    // (audit SW3 : cache.addAll échoue en bloc au moindre asset manquant).
    event.waitUntil((async () => {
        const c = await caches.open(STATIC_CACHE);
        // Pas `allSettled` (Chrome 76) : il levait sur Android 8, et le worker,
        // donc tout le hors ligne, ne s'y installait jamais.
        let failed = 0;
        if (!DANS_APP) await Promise.all(STATIC_ASSETS.map(a => c.add(a).catch(() => { failed++; })));
        if (failed) console.warn(`[sw] pré-cache : ${failed}/${STATIC_ASSETS.length} asset(s) non mis en cache`);
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        // Navigation preload : la requête part pendant le réveil du SW (audit SW6)
        if (self.registration.navigationPreload) {
            try { await self.registration.navigationPreload[DANS_APP ? 'disable' : 'enable'](); } catch (e) { /* navigationPreload non supporte */ }
        }
        const keys = await caches.keys();
        await Promise.all(keys
            .filter(k => !k.startsWith(CACHE_VERSION) && k !== OFFLINE_CACHE)
            .map(k => caches.delete(k))
        );
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);

    // 0) Images : sert depuis le cache hors-ligne si téléchargées
    if (req.destination === 'image') {
        event.respondWith(url.origin === self.location.origin && url.pathname.startsWith('/_inko_mihon_/') ? imageMihon(event, url) : offlineImage(req, url));
        return;
    }

    // Le son d'un livre audio arrive par morceaux (FMT-08) : un morceau n'est pas
    // le fichier, et le garder servirait le mauvais bout au saut suivant.
    if (req.headers.has('range') || url.pathname.startsWith('/api/library/local/flux/')) return;

    // MOB-23 : un livre confié par une autre application Android. Il va dans
    // « Mes fichiers », pas dans le cache, et chaque numéro ne vaut qu'une fois.
    if (url.pathname.startsWith('/_inko_recu_/')) return;

    // 1) API : network-first. Les GET publics (catalogue, sources, chapitres…)
    //    gardent une copie de secours pour consultation hors-ligne (audit SW8).
    //    Jamais les endpoints par compte (/me, /auth, /admin, /spotify).
    if (url.pathname.startsWith('/api/')) {
        const isPublicGet = !/^\/api\/(me|auth|admin|spotify)(\/|$)/.test(url.pathname);
        event.respondWith(networkFirst(req, isPublicGet ? RUNTIME_CACHE : undefined));
        return;
    }

    // 2) Covers / pages MangaDex : cache-first (économise bande passante)
    if (isCoverHost(url.hostname)) {
        event.respondWith(cacheFirst(req, COVERS_CACHE));
        return;
    }

    // 3) Code de l'app (HTML/JS/CSS) : network-first → toujours à jour,
    //    cache uniquement en secours hors-ligne. Évite le code périmé.
    if (url.origin === self.location.origin && !DANS_APP) {
        const isCode = /\.(html|js|css|webmanifest)$/.test(url.pathname) || url.pathname === '/';
        event.respondWith(isCode ? networkFirst(req, RUNTIME_CACHE, event) : staleWhileRevalidate(req));
        return;
    }
});

// Borne un cache à `max` entrées (éviction des plus anciennes) — audit SW7
async function trimCache(cacheName, max) {
    try {
        const cache = await caches.open(cacheName);
        const keys = await cache.keys();
        if (keys.length <= max) return;
        await Promise.all(keys.slice(0, keys.length - max).map(k => cache.delete(k)));
    } catch (e) { /* cache indisponible : on reessaiera au prochain passage */ }
}

// SRC-13 : dans l'app Android, chaque image d'une extension occupe un des rares
// fils de la WebView jusqu'à sa fin. Quatre images lentes les prenaient tous, et
// les pages de l'app attendaient derrière. Deux à la fois : il en reste.
const MIHON_A_LA_FOIS = 2;
const mihonAttend = [];
let mihonEnCours = 0;
async function imageMihon(event, url) {
    const couverture = url.pathname.startsWith('/_inko_mihon_/couverture/');
    const garde = couverture ? await caches.open(COVERS_CACHE).catch(() => null) : null;
    const deja = garde && await garde.match(event.request);
    if (deja) return deja;
    if (mihonEnCours < MIHON_A_LA_FOIS) mihonEnCours++;
    else await new Promise((f) => { mihonAttend.push(f); });
    try {
        // La page a été quittée pendant l'attente : son image ne sert plus.
        if (event.clientId && !await self.clients.get(event.clientId)) return Response.error();
        const r = await fetch(event.request);
        const corps = await r.blob();   // la place se rend à la fin de l'image, pas à ses en-têtes
        const rendre = () => new Response(corps, { status: r.status, headers: { 'Content-Type': corps.type || 'image/*' } });
        if (garde && r.ok && corps.size) garde.put(event.request, rendre()).then(() => trimCache(COVERS_CACHE, 400)).catch(() => {});
        return rendre();
    } catch (e) {
        return Response.error();
    } finally {
        const suivante = mihonAttend.shift();
        if (suivante) suivante(); else mihonEnCours--;
    }
}

async function offlineImage(req, url) {
    try {
        const off = await caches.open(OFFLINE_CACHE);
        const hit = await off.match(req, { ignoreVary: true });
        if (hit) return hit;
    } catch (e) { /* cache hors-ligne absent : on tente le reseau */ }
    // Couvertures (proxifiées /api/img + hôtes de covers connus) : cache-first
    if ((url.origin === self.location.origin && url.pathname === '/api/img')
        || isCoverHost(url.hostname)) {
        return cacheFirst(req, COVERS_CACHE);
    }
    try { return await fetch(req); }
    catch (e) { const c = await caches.match(req); return c || new Response('', { status: 504 }); }
}

async function networkFirst(req, cacheName, event) {
    try {
        // Navigation preload si dispo (réponse déjà en route pendant le réveil du SW)
        const preload = event ? await event.preloadResponse.catch(() => null) : null;
        const res = preload || await fetch(req);
        // Met en cache la version fraîche pour le mode hors-ligne
        if (cacheName && res.ok && req.url.startsWith('http')) {
            const c = await caches.open(cacheName);
            c.put(req, res.clone()).catch(() => {});
        }
        return res;
    } catch (e) {
        // DL-10 : « liste.html?id=3 » est la page « liste.html ». Sans cela, une
        // liste ou une recherche ouverte hors ligne tombait sur la page de repli.
        const cached = await caches.match(req)
            || (req.mode === 'navigate' && await caches.match(req, { ignoreSearch: true }));
        if (cached) return cached;
        // Navigation hors-ligne sans cache → page de repli offline.html (audit SW1)
        if (req.mode === 'navigate') {
            const off = await caches.match(OFFLINE_FALLBACK);
            if (off) return off;
        }
        // horsLigne : api.js y reconnaît une coupure, pas une panne du serveur.
        return Response.json({ error: 'Hors ligne', horsLigne: true }, { status: 503 });
    }
}

async function cacheFirst(req, cacheName) {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(req);
    if (cached) return cached;
    try {
        const res = await fetch(req);
        if (res.ok) {
            cache.put(req, res.clone()).catch(() => {});
            trimCache(cacheName, 400);   // le cache covers ne grossit plus indéfiniment (audit SW7)
        }
        return res;
    } catch (e) {
        return new Response('', { status: 504 });
    }
}

async function staleWhileRevalidate(req) {
    const cache = await caches.open(RUNTIME_CACHE);
    const cached = await cache.match(req);
    const networkPromise = fetch(req).then(res => {
        if (res.ok && req.url.startsWith('http')) {
            cache.put(req, res.clone()).catch(() => {});
        }
        return res;
    }).catch(() => null);
    return cached || (await networkPromise) || new Response('', { status: 504 });
}

// ── Web Push (audit §6.3 / SW) ────────────────────────────────
self.addEventListener('push', (event) => {
    let data = {};
    try { data = event.data ? event.data.json() : {}; }
    catch (e) { data = { body: event.data && event.data.text() }; }
    const title = data.title || 'Inko';
    // Réveil des onglets ouverts (audit G.4) : le badge de la cloche se
    // rafraîchit immédiatement sans attendre le prochain sondage.
    event.waitUntil((async () => {
        try {
            const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
            all.forEach(c => { try { c.postMessage({ type: 'notif:new' }); } catch (e) { /* onglet ferme entre-temps */ } });
        } catch (e) { /* aucun client a reveiller */ }
    })());
    event.waitUntil(self.registration.showNotification(title, {
        body:  data.body || '',
        icon:  '/assets/img/icon-192.png',
        badge: '/assets/img/icon-192.png',
        // Audit AMEL-53 : le tag valait `data.type` pour TOUT le monde — cinq
        // séries avec du nouveau produisaient cinq push qui se remplaçaient
        // l'un l'autre, et l'utilisateur n'en voyait qu'un. Le tag est
        // désormais l'œuvre : une série remplace sa propre notification
        // (c'est le regroupement voulu) et jamais celle d'une autre.
        tag:   data.groupKey ? `${data.type}:${data.groupKey}` : (data.type || 'inko'),
        data:  { link: data.link || '/' },
        // Audit AMEL-55 : ouvrir le chapitre demandait de cliquer la
        // notification puis de retrouver où on en était. Une action explicite
        // économise ce détour — et n'apparaît que là où elle a un sens.
        actions: data.type === 'new_chapter'
            ? [{ action: 'lire', title: 'Lire maintenant' }]
            : [],
    }));
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    // Le clic sur le corps et le clic sur « Lire maintenant » mènent au même
    // endroit : le lien porte déjà le premier chapitre NON LU (calculé côté
    // serveur), pas le dernier paru.
    const link = (event.notification.data && event.notification.data.link) || '/';
    event.waitUntil((async () => {
        const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const c of all) {
            if ('focus' in c) { try { await c.navigate(link); } catch (e) { /* navigation refusee : on focus quand meme */ } return c.focus(); }
        }
        if (self.clients.openWindow) return self.clients.openWindow(link);
    })());
});
