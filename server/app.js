// app.js — Inko backend (chargé par server.js APRÈS ensureDatabase :
// le pool MySQL de config/db lit process.env au moment du require)
// CNF-06 : le relevé des sorties s'installe AVANT tout module qui contacte
// l'extérieur — plusieurs gardent `execFile` dès leur chargement.
require('./lib/sorties').installer();
// CNF-07 : proxy, réseau par source et DNS chiffré, posés au même moment.
require('./lib/reseau-sortant').installer();
const path         = require('path');
const express      = require('express');
const compression  = require('compression');
const cookieParser = require('cookie-parser');
const cors         = require('cors');
const { ping }     = require('./config/db');
const routes       = require('./routes');
const extensions   = require('./extensions/loader');
require('./lib/reseau-sortant').connaitreSources(() => extensions.getAll().map((s) => ({ id: s.id, baseUrl: s.baseUrl })));
const { notFound, errorHandler } = require('./middleware/errorHandler');
const { securityHeaders, protectionCsrf, corsOptions, compteLimiter, sansCache } = require('./middleware/security');

const app  = express();
// Défaut aligné sur le frontend (api.js suppose 8088 hors même-origine) — audit §8
const PORT = parseInt(process.env.PORT || '8088', 10);

// Derrière un reverse-proxy (déploiement en ligne), TRUST_PROXY=1 rend
// req.ip fiable pour le rate limiting. Inactif en local par défaut.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);

// Compression gzip (optimisation) : les gros modules JS (global.js ~88 Ko,
// chapitre/serie ~64 Ko) tombent à ~1/4 sur le réseau. Gain direct au 1er
// chargement et sur mobile/hub distant.
app.use(compression());
// SEC-31 : seule une connexion de la machine elle-même peut venir d'une page
// dont le domaine a été redirigé vers 127.0.0.1. Ses noms d'hôte sont donc
// vérifiés ; un appareil du réseau ou un relais déclaré n'est pas concerné.
{
    const { IP_LOCALES, estRelayee, hoteAdmis } = require('./lib/reseau');
    app.use((req, res, next) => {
        const socket = (req.socket && req.socket.remoteAddress) || '';
        if (!IP_LOCALES.has(socket) || estRelayee(req) || hoteAdmis(req.headers.host)) return next();
        res.status(421).type('text/plain; charset=utf-8')
            .send('Nom d’hôte non reconnu. Ouvre Inko par http://127.0.0.1, ou déclare ce nom dans INKO_HOTES.');
    });
}
app.use(securityHeaders);
app.use(cors(corsOptions()));
// SEC-21 : la limite de 12 Mo, posée pour l'import, valait pour TOUTES les
// routes et s'appliquait avant toute authentification : n'importe qui pouvait
// faire lire 11 Mo au serveur par requête. 2 Mo partout (réglages et
// bibliothèques volumineuses compris) ; l'import lit son corps lui-même,
// une fois le compte vérifié (routes/index.js).
const LIMITE_JSON = express.json({ limit: '2mb' });
const ROUTE_IMPORT = /^\/api(\/v1)?\/me\/import\/?$/;
app.use((req, res, next) => (req.method === 'POST' && ROUTE_IMPORT.test(req.path) ? next() : LIMITE_JSON(req, res, next)));
app.use(cookieParser());
app.use(protectionCsrf);

// API-08 : identifiant de requête (X-Request-Id) et journal JSON-lignes.
// La console garde sa ligne lisible par requête.
app.use(require('./lib/journal').requete);

// API
// Audit AMEL-120 : versionner AVANT d'ouvrir a des clients tiers. Le modele
// Mihon invite explicitement des clients externes ; sans prefixe de version,
// le premier changement de forme de reponse casse chacun d'eux sans recours.
//
// `/api` reste monte et le restera : c'est ce qu'utilise le frontend embarque,
// qui est livre AVEC le serveur et ne peut donc pas se desynchroniser. Le
// prefixe versionne existe pour ceux qui n'ont pas cette garantie.
// SEC-07 / SEC-06 : réponses du compte jamais mises en cache ; écritures du
// compte plafonnées par session (middleware/security.js).
app.use(['/api/me', '/api/v1/me', '/api/auth', '/api/v1/auth'], sansCache);
app.use(['/api/me', '/api/v1/me'], compteLimiter);
app.use('/api/v1', routes);
app.use('/api', routes);

// Static frontend (sert tout sauf /api/*).
// FRONTEND_DIR est défini par Electron en prod (resources/frontend/).
// Sinon (dépôt cloné) : le dossier web/, à côté de server/.
const FRONTEND_DIR = process.env.FRONTEND_DIR || path.join(__dirname, '..', 'web');

// Audit S1 : si FRONTEND_DIR désigne la racine du dépôt (c'était le défaut
// jusqu'à ce que le front ait son dossier), express.static servirait
// TOUT le dépôt — y compris server/backups/*.json (dump de tous les comptes)
// et server/config/vapid.json (clé privée Web Push). On refuse explicitement
// les dossiers qui n'ont rien à faire côté client, quel que soit le mode.
const BLOCKED_DIRS = /^\/(server|node_modules|desktop|desktop-tauri|tools|promo|\.git|\.github)([\\/]|$)/i;
app.use((req, res, next) => {
    if (BLOCKED_DIRS.test(req.path)) return res.status(404).json({ error: 'Not found' });
    next();
});
const { estPublic, pagesDe } = require('./lib/fichiers-publics');
const PAGES = pagesDe(FRONTEND_DIR);
const servirPublic = express.static(FRONTEND_DIR, {
    extensions: ['html'],
    index: 'accueil.html',
    etag: true,
    // Cache différencié (optimisation) : les assets immuables (polices, images,
    // libs vendorisées, icônes) sont mis en cache 30 jours — ils ne changent
    // pas entre deux versions. Le HTML/JS/CSS applicatif reste en revalidation
    // (ETag, max-age=0) pour que les mises à jour soient prises immédiatement,
    // sans risque de servir du code périmé (le Service Worker gère l'offline).
    setHeaders(res, filePath) {
        const isVendorDir = /[\\/]assets[\\/](vendor|img|fonts)[\\/]/i.test(filePath);
        const isAssetExt  = /\.(woff2?|ttf|otf|png|jpe?g|gif|webp|svg|ico)$/i.test(filePath);
        if (isVendorDir || isAssetExt) {
            res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');   // 30 j
        } else {
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        }
    },
});
// Liste BLANCHE (audit SEC-02) : tout le reste tombe dans le repli ci-dessous
// (page d'accueil pour une adresse sans extension, 404 pour un fichier).
app.use((req, res, next) => (estPublic(req.path, PAGES) ? servirPublic(req, res, next) : next()));

// HUB-04 : une adresse inconnue rendait l'accueil, en 200 — un lien cassé ne se
// voyait pas. Elle rend désormais 404.html, avec le bon statut.
app.get(/^(?!\/api).*$/, (req, res, next) => {
    if (req.path.includes('.') && !/\.html$/i.test(req.path)) return next(); // un fichier manquant reste un 404 sec
    res.status(404).sendFile(path.join(FRONTEND_DIR, '404.html'));
});

// 404 + erreur globale (pour /api/*)
app.use('/api/v1', notFound);
app.use('/api', notFound);
app.use(errorHandler);

(async () => {
    try {
        await ping();
        console.log('MySQL OK');
        // Migrations additives idempotentes (threads, reports, notifications…)
        // Audit DB-05 : on ne bloque pas le démarrage — une base en retard vaut
        // mieux qu'une app qui refuse de s'ouvrir — mais l'échec doit être
        // IMPOSSIBLE À MANQUER, pas un warning noyé dans les logs.
        try { await require('./db/migrate').ensureSchema(); }
        catch (e) {
            console.error('════════════════════════════════════════════════════');
            console.error('[migrate] ✖ LE SCHÉMA N\'EST PAS À JOUR :', e.message);
            console.error('          L\'app démarre, mais certaines fonctions peuvent échouer.');
            console.error('          Corrige la base, puis redémarre. En dépannage :');
            console.error('          MIGRATE_TOLERANT=1 pour ignorer les erreurs de migration.');
            console.error('════════════════════════════════════════════════════');
        }
        require('./lib/integrite-base').planifier();   // DSK-06 : app installée seulement, différé
    } catch (e) {
        console.error('MySQL inaccessible — vérifiez Laragon et lancez `npm run init-db`');
        console.error('   ' + e.message);
    }

    // Chargement des extensions de sources
    extensions.loadAll();
    const count = extensions.getAll().length;
    if (count === 0) {
        console.warn(' Aucune extension chargée. Place une source dans server/extensions/<id>/index.js');
    } else {
        console.log(`${count} extension(s) chargée(s)`);
    }

    // Pré-chauffage des extensions qui exposent warmup() (ex. SushiScan, qui
    // construit un gros index de catalogue) — en arrière-plan, non bloquant,
    // pour que la 1re recherche de l'utilisateur soit rapide.
    for (const s of extensions.getAll()) {
        if (typeof s.warmup === 'function') {
            Promise.resolve().then(() => s.warmup()).catch(() => {});
        }
    }

    // Ménage quotidien (RGPD art. 5(1)(e), audit P5) : purge les tokens de
    // reset expirés et borne l'historique d'events (la heatmap couvre 365 j).
    const { pool } = require('./config/db');
    async function housekeeping() {
        try {
            await pool.query('DELETE FROM password_resets WHERE expires_at < NOW() - INTERVAL 1 DAY');
            await pool.query('DELETE FROM events WHERE created_at < NOW() - INTERVAL 400 DAY');
            // La corbeille de la bibliothèque garde 30 jours (audit DAT-01).
            await require('./lib/corbeille').purger(pool);
        } catch (e) { /* DB down : réessaiera au prochain cycle */ }
    }
    housekeeping();
    setInterval(housekeeping, 24 * 3600 * 1000).unref();
    // SRC-06 : l'historique de santé des sources part en base toutes les 5 min.
    require('./lib/sante-historique').demarrer();
    // FMT-02 : les dossiers surveillés, relus toutes les 15 min.
    require('./lib/dossier-surveille').demarrer();
    // HUB-08 : prévenir les administrateurs avant que le disque soit plein.
    require('./lib/espace-disque').demarrer();
    require('./lib/rappels-series').demarrer();   // BIB-21
    require('./lib/recherches-relances').demarrer();   // DEC-08
    require('./lib/journal-ailleurs').demarrer();   // STA-07
    require('./lib/synchro-hubs').demarrer();   // SAU-09
    require('./lib/controle-sources').demarrer();   // SRC-11
    require('./lib/suivi/envois').demarrer();   // SUI-06

    // Tâche de fond §15.3/15.7 : scanne les bibliothèques et notifie les
    // nouveaux chapitres (cloche in-app + Web Push si abonné). Toutes les
    // 4h ; premier passage 90 s après le démarrage — l'app desktop vit le
    // temps d'une session de lecture, 5 min ratait souvent le coche.
    const { backgroundScan } = require('./lib/updates');
    setTimeout(backgroundScan, 90 * 1000).unref();
    setInterval(backgroundScan, 4 * 3600 * 1000).unref();
    // MAJ-02 : ce que les heures calmes ou le résumé ont retenu. Au démarrage
    // aussi : l'application était peut-être fermée à l'heure dite.
    const { livrer } = require('./lib/notif-horaires');
    setTimeout(livrer, 30 * 1000).unref();
    setInterval(livrer, 5 * 60 * 1000).unref();

    // Sauvegarde automatique quotidienne (audit N35) : dump JSON de tous les
    // comptes dans server/backups/ avec rotation — désactivable via
    // DISABLE_BACKUPS=1, dossier configurable via BACKUP_DIR.
    require('./lib/backup').scheduleBackups();

    // Purge des sessions périmées (audit DB-01) : la table grossissait d'une
    // ligne par PAGE AFFICHÉE et rien ne l'expirait — 4 578 lignes pour un
    // seul compte. La migration 18 pose les échéances, `localAuth` cesse d'en
    // créer une par page, et ce passage quotidien emporte ce qui a expiré.
    require('./lib/sessions').planifier();

    // OPS-10 : avec Express 5, cette fonction est AUSSI appelée en cas
    // d'erreur d'écoute, avec l'erreur en argument. Elle l'ignorait : sur un
    // port déjà pris, le serveur annonçait « Inko backend → … » et restait en
    // vie sans rien écouter. Rejoué.
    const serveur = app.listen(PORT, async (erreur) => {
        if (erreur) {
            console.error(erreur.code === 'EADDRINUSE'
                ? `[inko] ✖ le port ${PORT} est déjà utilisé — une autre copie d'Inko tourne peut-être. Ferme-la, ou choisis un autre PORT.`
                : `[inko] ✖ impossible d'écouter sur le port ${PORT} : ${erreur.message}`);
            process.exit(1);
        }
        console.log(`Inko backend → http://localhost:${PORT}`);
        console.log(`   API base  → http://localhost:${PORT}/api`);
        console.log(`   Frontend  → http://localhost:${PORT}/accueil.html`);

        // CNF-10 : la même porte accepte aussi le HTTPS. Avant l'annonce, pour
        // qu'un téléphone qui accourt trouve les deux.
        try { await require('./lib/tls-local').brancher(serveur); }
        catch (e) { console.warn(`[https] le hub reste en http : ${e.message}`); }

        // P2.8 : le hub se fait trouver sur le réseau local. Annoncé APRÈS
        // l'ouverture du port, jamais avant : un service annoncé qui ne répond
        // pas encore envoie les téléphones sur une porte fermée, et l'échec
        // ressemble à un hub cassé plutôt qu'à un hub qui démarre.
        //
        // Le port ANNONCÉ est celui qui écoute réellement — pas la constante :
        // derrière Docker ou un reverse proxy, ils diffèrent.
        try {
            const { hubId } = require('./lib/identite-hub');
            await require('./lib/annonce-mdns').demarrer(PORT, await hubId());
        } catch (e) {
            console.warn(`[mdns] annonce ignorée : ${e.message}`);
        }
    });

    // SRC-13 : le moteur des extensions Mihon, s'il est installé.
    require('./lib/moteur-mihon').reprendre();

    // Retirer l'annonce à l'arrêt. Un service qui reste publié après la
    // fermeture envoie les téléphones sur une adresse morte, et l'expiration
    // mDNS se compte en minutes — pendant lesquelles l'app paraît en panne.
    let enFermeture = false;
    const fermer = async (signal, code = 0) => {
        if (enFermeture) return;
        enFermeture = true;
        try { await require('./lib/annonce-mdns').arreter(); } catch (e) { /* déjà arrêté */ }
        require('./lib/moteur-mihon').arreter().catch(() => {});   // son gardien y veille aussi
        serveur.close(() => process.exit(code));
        // Filet : une connexion longue (SSE) empêcherait `close` d'aboutir.
        setTimeout(() => process.exit(code), 2500).unref();
        void signal;
    };
    // Quatre signaux, et les deux derniers sont la raison de ce bloc.
    //
    // SIGINT et SIGTERM sont les signaux POSIX. Sous Windows, SIGTERM n'est
    // JAMAIS delivre — Node le documente — et SIGINT ne l'est qu'au Ctrl+C
    // dans une console. Fermer la fenetre, ou recevoir un Ctrl+Break d'un
    // processus parent, ne declenchait donc aucune fermeture propre.
    //
    // La consequence est celle que le commentaire ci-dessus decrit deja :
    // l'annonce mDNS reste publiee, et les telephones sont envoyes vers une
    // adresse morte pendant les minutes que dure l'expiration. L'app de
    // bureau relance son serveur a chaque ouverture : le cas est frequent,
    // pas exotique.
    //
    // SIGBREAK est specifique a Windows (Ctrl+Break). SIGHUP y est emis a la
    // fermeture de la console, et le processus est tue environ dix secondes
    // plus tard : largement de quoi retirer l'annonce et fermer les
    // connexions.
    ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'].forEach((sig) => {
        // Un signal inconnu de la plateforme fait lever `process.on` : on
        // enregistre ce qu'elle accepte, et on ignore le reste en silence.
        try { process.on(sig, () => fermer(sig)); } catch (e) { /* absent ici */ }
    });

    // ── Ce qui n'a pas ete rattrape ailleurs ─────────────────
    //
    // Le hub tournait sans aucun filet de dernier recours. Constate : sept
    // heures de service, puis une sortie en code 1 — et RIEN dans la sortie
    // pour dire pourquoi. Deux consequences, dont la seconde est la pire :
    //
    //   · l'exploitant ne sait pas ce qui est arrive, donc ne peut pas le
    //     corriger. C'est la panne la plus couteuse : celle qu'on ne peut
    //     que constater ;
    //   · `fermer()` n'etait branche que sur SIGINT/SIGTERM. Un plantage ne
    //     retirait donc PAS l'annonce mDNS, et les telephones continuaient
    //     d'etre envoyes vers une adresse morte pendant les minutes que dure
    //     l'expiration — exactement ce que le commentaire ci-dessus dit
    //     vouloir eviter.
    //
    // Une promesse rejetee et non traitee ne tue plus le hub : depuis Node 15
    // c'est pourtant le defaut, et une seule requete mal gardee suffisait
    // alors a couper le service pour tout le monde. On la journalise et on
    // continue de servir.
    process.on('unhandledRejection', (raison) => {
        const d = raison instanceof Error ? (raison.stack || raison.message) : String(raison);
        console.error('[fatal] promesse rejetée sans traitement — le hub CONTINUE de servir :');
        console.error(d);
        require('./lib/plantages').noter('promesse', raison);   // HUB-09
    });

    // Une exception non rattrapee laisse, elle, le processus dans un etat dont
    // on ne peut rien dire. On sort — mais proprement, et en DISANT pourquoi.
    // En Docker (`restart: unless-stopped`) le conteneur repart ; en bureau et
    // en developpement, l'exploitant a enfin de quoi comprendre.
    process.on('uncaughtException', (e) => {
        console.error('[fatal] exception non rattrapée — arrêt du hub :');
        console.error(e && e.stack ? e.stack : e);
        require('./lib/plantages').noter('exception', e);   // HUB-09 : avant l'arrêt
        fermer('uncaughtException', 1);
    });
})();
