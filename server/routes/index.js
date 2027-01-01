// routes/index.js — assemble toutes les routes
const router  = require('express').Router();
const auth    = require('../middleware/auth');
const { adminRequired, pasDepuisUnAppareil } = require('../middleware/admin');
const { apiLimiter, authLimiter, refusLimiter, authLocaleLimiter, writeLimiter, searchLimiter, imgLimiter, relayLimiter } = require('../middleware/security');
const { saisieSaine, champsTexte } = require('../middleware/saisie');
const { schema, T } = require('../lib/schema');   // ING-06
const Auth    = require('../controllers/auth.controller');
const Profils = require('../controllers/profils.controller');   // CPT-08
const Parental = require('../controllers/parental.controller'); // CPT-11
const Inscriptions = require('../controllers/inscriptions.controller'); // CPT-05
const Dossiers = require('../controllers/dossiers.controller'); // FMT-02
const parental = require('../middleware/parental');
const Update  = require('../controllers/update.controller');
const Manga   = require('../controllers/manga.controller');
const User    = require('../controllers/user.controller');
const Artwork = require('../controllers/artwork.controller');
const AniList = require('../controllers/anilist.controller');
const Image   = require('../controllers/image.controller');
const Ext     = require('../controllers/extensions.controller');
const Admin   = require('../controllers/admin.controller');
const Notif   = require('../controllers/notif.controller');
const Notes   = require('../controllers/notes.controller');
const Reco    = require('../controllers/recommandations.controller');   // SOC-04
const Clubs   = require('../controllers/clubs.controller');              // SOC-09
const Reactions = require('../controllers/reactions.controller');       // SOC-07
const Mots      = require('../controllers/mots.controller');            // STA-10
const Profile = require('../controllers/profile.controller');
const Local   = require('../controllers/local.controller');
const Opds    = require('../controllers/opds.controller');
const OpdsLecture = require('../controllers/opds-lecture.controller');   // INT-01
const Flux    = require('../controllers/flux.controller');
const Koreader = require('../controllers/koreader.controller');   // INT-02
const Kobo = require('../controllers/kobo.controller');   // INT-05
const Migration = require('../controllers/migration.controller');   // audit XIII.1
const Devices   = require('../controllers/devices.controller');     // audit VIII.5.1
const Remote    = require('../controllers/remote.controller');      // audit P3.1

// Plafond global, avant toute route : voir `apiLimiter` (middleware/security.js).
router.use(apiLimiter);
router.use(saisieSaine);

// OPS-04 : chaque requête est comptée par motif de route (lib/metriques.js).
const Metriques = require('../lib/metriques');
router.use(Metriques.mesurer);

// ── SEC-10 : les paramètres de chemin sont validés AU BORD ──
// 49 usages de `req.params.*` sans contrôle : un `:mangaId` de 10 000
// caractères atteignait la base et les journaux. Les requêtes étaient
// paramétrées (aucune injection), mais rien ne bornait ce qui entrait. Une
// règle par NOM de paramètre, appliquée à toutes les routes qui le portent :
// mesurées sur la base réelle, les plus longues valeurs font 61 caractères
// (œuvre) et 48 (chapitre).
{
    const { idOeuvreValide } = require('../controllers/compte/commun');
    const refuser = (res) => res.status(400).json({ error: 'Paramètre d’adresse invalide', code: 'PARAM_INVALIDE' });
    const borne = (max) => (req, res, next, v) =>
        (typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f]/.test(v) ? next() : refuser(res));
    router.param('mangaId', (req, res, next, v) => (idOeuvreValide(v) ? next() : refuser(res)));
    router.param('sourceId', (req, res, next, v) => (/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(v) ? next() : refuser(res)));
    router.param('commentId', (req, res, next, v) => (/^\d{1,12}$/.test(v) ? next() : refuser(res)));
    // `:id` désigne selon la route un nombre (liste, note) ou un identifiant
    // de source (œuvre, chapitre) : on borne, sans imposer de forme.
    router.param('id', borne(512));
    router.param('chapterId', borne(512));
    router.param('file', borne(200));
    router.param('username', borne(64));
    router.param('nom', borne(128));
    router.param('langue', borne(8));
    router.param('mot', borne(80));
}

// ── Healthcheck ─────────────────────────────────
// Audit BUG-03 : cette route renvoyait `ok:true` en dur. Elle est la sonde du
// HEALTHCHECK Docker : un conteneur dont MySQL est mort restait « sain » et
// n'était donc JAMAIS redémarré. On teste désormais réellement la base.
// Le ping est borné (2 s) pour ne pas faire traîner la sonde, et son résultat
// est mis en cache 5 s : un healthcheck toutes les 30 s ne doit pas ouvrir une
// connexion à chaque appel de page.
let _healthCache = { at: 0, dbOk: false };
async function dbHealthy() {
    if (Date.now() - _healthCache.at < 5000) return _healthCache.dbOk;
    let ok = false;
    try {
        await Promise.race([
            require('../config/db').ping(),
            new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2000)),
        ]);
        ok = true;
    } catch (e) { ok = false; }
    _healthCache = { at: Date.now(), dbOk: ok };
    return ok;
}
function memeSecret(a, b) {
    const A = Buffer.from(a), B = Buffer.from(b);
    return A.length === B.length && require('crypto').timingSafeEqual(A, B);
}
router.get('/health', async (req, res) => {
    const dbOk = await dbHealthy();
    // VIII.44 / P2.8 : l'identité du hub voyage avec sa santé, parce que c'est
    // le seul appel qu'un appareil fait AVANT de faire confiance à une adresse.
    // Sans elle, un téléphone qui retrouve « son » hub à l'adresse mémorisée ne
    // peut pas savoir que le bail DHCP a changé de main et qu'il parle
    // maintenant à la machine du voisin.
    const id = await require('../lib/identite-hub').hubId();
    res.status(dbOk ? 200 : 503).json({
        ok: dbOk,
        db: dbOk ? 'up' : 'down',
        time: Date.now(),
        // API-10 : le contrat servi, lu par l'app avant tout (lib/contrat-api.js)
        api: require('../lib/contrat-api').API,
        apiMin: require('../lib/contrat-api').API_MIN,
        ...(id ? { hubId: id } : {}),
        // CNF-10 : ce hub parle aussi HTTPS sur ce port, avec cette clé.
        ...(require('../lib/tls-local').active() ? { cle: require('../lib/tls-local').active() } : {}),
        ...(dbOk ? {} : { error: 'Base de données injoignable' }),
        ...(process.env.APP_VERSION ? { version: process.env.APP_VERSION } : {}),
        // PLT-04 : seule l'app Windows s'installe elle-même ; ailleurs, la page mène au téléchargement.
        ...(process.env.APP_VERSION && process.platform !== 'win32' ? { majParPaquet: true } : {}),
        ...(process.env.INKO_DB_FALLBACK === '1' ? { dbFallback: true } : {}),
        ...(process.env.INKO_PORTABLE === '1' ? { portable: true } : {}),   // PLT-09
        // DSK-12 : l'écran de démarrage prouve qu'il parle au serveur qu'il a
        // lancé. Le secret n'est jamais renvoyé, seulement « ok » ou « autre ».
        ...(process.env.INKO_LANCEMENT && req.query.lancement
            ? { lancement: memeSecret(String(req.query.lancement), process.env.INKO_LANCEMENT) ? 'ok' : 'autre' }
            : {}),
    });
});
// MAJ intégrée (app desktop). authRequired (audit S2) : sans lui, n'importe
// quelle page web ouverte pendant que l'app tourne pouvait POST ici (CSRF
// simple request) et déclencher fermeture + réinstallation silencieuse.
router.post('/app/update', auth.authRequired, adminRequired, schema({ precedente: T.booleen(), essais: T.booleen() }), Update.runUpdate);   // SEC-19
router.get('/app/version-precedente', auth.authRequired, adminRequired, relayLimiter, Update.precedente);   // DSK-02
// DAT-06 : « Quitter Inko » tue le serveur ; le lanceur demande d'abord la
// sauvegarde du jour. Boucle locale + secret de lancement (lib/fermeture.js).
router.post('/app/avant-fermeture', authLimiter, schema({}), require('../lib/fermeture').avantFermeture);

// ── Reference de l'API (audit AMEL-119) ──────────
// Generee depuis CE fichier par scripts/build/gen-openapi.js, et verifiee en CI :
// une reference ecrite a la main diverge du code au premier ajout de route —
// c'est deja ce qui etait arrive ici (96 routes, une poignee documentees).
// DOC-09 : la même référence, lisible par un humain.
router.get('/docs', (_req, res) => res.redirect(302, '/reference-api.html'));
router.get('/openapi.json', (_req, res) => {
    try {
        res.json(require('../openapi.json'));
    } catch (e) {
        res.status(503).json({ error: 'Reference non generee — lance `npm run gen-openapi`' });
    }
});

// ── Auth ─────────────────────────────────────────
// TST-02 : un mot de passe envoyé en objet ou en nombre faisait planter le
// hachage (500). Tous les champs d'identité sont du texte, sur toute route.
router.use('/auth', champsTexte('username', 'email', 'password', 'currentPassword', 'newPassword', 'token'));
router.get ('/auth/providers',      Auth.providers);
// `authLimiter` ici comme sur login/register/reset : c'est le seul point
// d'entree d'authentification qui n'en avait pas, et il est le plus couteux.
// Chaque appel part interroger `oauth2.googleapis.com/tokeninfo` avec un
// timeout de 10 s, et cree un compte si l'email est inconnu. Sans limite, on
// peut donc a la fois pilonner l'authentification et retenir les sockets du
// serveur avec des jetons bidons. `skipSuccessfulRequests` ne compte que les
// echecs : une connexion Google valide n'est jamais penalisee.
router.post('/auth/google',         authLimiter, schema({ credential: T.texte(8192), code: T.texte(32) }), Auth.googleAuth);
router.get ('/auth/google-config',  auth.authRequired, adminRequired, Auth.getGoogleConfig);   // SEC-19 : réglage de toute l'instance
router.put ('/auth/google-config',  auth.authRequired, adminRequired, schema({ clientId: T.texte(255) }), Auth.setGoogleConfig);
router.post('/auth/local',          auth.localOnly, authLocaleLimiter, schema({}), Auth.localAuth);   // SEC-01 : boucle locale uniquement
router.post('/auth/register',       authLimiter, schema({ username: T.texte(255), email: T.texte(255), password: T.texte(1024), invitation: T.texte(255) }), Auth.register);
router.get ('/auth/inscriptions',   authLimiter, Inscriptions.etat);   // CPT-05
router.post('/auth/login',          authLimiter, schema({ email: T.texte(255), password: T.texte(1024), code: T.texte(32) }), Auth.login);
// CPT-12 : double authentification (TOTP) et codes de secours.
const DoubleAuth = require('../controllers/double-auth.controller');
router.get   ('/me/2fa',             auth.authRequired, DoubleAuth.lire);
router.post  ('/me/2fa/preparer',    auth.authRequired, authLimiter, schema({}), DoubleAuth.preparer);
router.post  ('/me/2fa/activer',     auth.authRequired, authLimiter, schema({ code: T.texte(12).requis() }), DoubleAuth.activer);
router.post  ('/me/2fa/secours',     auth.authRequired, authLimiter, schema({ code: T.texte(16).requis() }), DoubleAuth.nouveauxSecours);
router.post  ('/me/2fa/desactiver',  auth.authRequired, authLimiter, schema({ code: T.texte(16).requis() }), DoubleAuth.desactiver);
// CPT-13 : clés d'accès, pour se connecter sans mot de passe.
const Cles = require('../controllers/cles-acces.controller');
const cleSignee = { id: T.texte(255).requis(), clientDataJSON: T.texte(4096).requis(), authenticatorData: T.texte(4096).requis() };
router.get   ('/me/cles-acces',          auth.authRequired, Cles.lister);
router.post  ('/me/cles-acces/options',  auth.authRequired, authLimiter, schema({ motDePasse: T.texte(1024) }), Cles.optionsCreation);
router.post  ('/me/cles-acces',          auth.authRequired, authLimiter, schema({ ...cleSignee, clePublique: T.texte(4096).requis(), algorithme: T.entier(-65535, 0).requis(), transports: T.liste(T.texte(20), 10), nom: T.texte(80) }), Cles.creer);
router.put   ('/me/cles-acces/:id',      auth.authRequired, schema({ nom: T.texte(80).requis() }), Cles.renommer);
router.delete('/me/cles-acces/:id',      auth.authRequired, Cles.retirer);
router.post  ('/auth/cle-acces/options', authLimiter, schema({}), Cles.optionsConnexion);
router.post  ('/auth/cle-acces',         authLimiter, schema({ ...cleSignee, signature: T.texte(4096).requis(), userHandle: T.texte(255) }), Cles.entrer);
// CPT-17 : le fournisseur d'identité du foyer (Authelia, Authentik, Keycloak…)
const Oidc = require('../controllers/oidc.controller');
router.post('/auth/oidc/depart',     authLimiter, schema({ retour: T.texte(300) }), Oidc.depart);
router.get ('/auth/oidc/retour',     Oidc.retour);
router.post('/auth/oidc/terminer',   authLimiter, schema({ code: T.texte(32) }), Oidc.terminer);
router.get   ('/me/oidc',            auth.authRequired, Oidc.mien);
router.post  ('/me/oidc/lier',       auth.authRequired, authLimiter, schema({ motDePasse: T.texte(1024) }), Oidc.lier);
router.delete('/me/oidc',            auth.authRequired, writeLimiter, Oidc.delier);
router.get   ('/app/oidc',           auth.authRequired, adminRequired, pasDepuisUnAppareil, Oidc.lire);
router.put   ('/app/oidc',           auth.authRequired, adminRequired, pasDepuisUnAppareil, writeLimiter, schema({ emetteur: T.texte(255).requis(), client: T.texte(255).requis(), secret: T.texte(1024), nom: T.texte(40), creer: T.booleen() }), Oidc.regler);
router.delete('/app/oidc',           auth.authRequired, adminRequired, pasDepuisUnAppareil, writeLimiter, Oidc.oublier);
router.post('/auth/logout', schema({}), Auth.logout);
// CPT-08 : plusieurs comptes ouverts sur un appareil partagé, « Qui lit ? »
router.post('/auth/profils', schema({ jetons: T.liste(T.texte(2048), 50) }), Profils.liste);
router.post('/auth/profils/garder', schema({ jetons: T.liste(T.texte(2048), 50) }), Profils.garder);
router.post('/auth/profils/choisir',  authLimiter, schema({ jetons: T.liste(T.texte(2048), 50), id: T.entier(), code: T.numero() }), Profils.choisir);
router.post('/auth/profils/oublier', schema({ jetons: T.liste(T.texte(2048), 50), id: T.entier(), code: T.numero() }), Profils.oublier);
// Sessions actives et politique de mot de passe (audit AMEL-69/70)
router.get   ('/auth/sessions',         auth.authRequired, Auth.listSessions);
router.get   ('/auth/connexions',       auth.authRequired, Auth.journalConnexions);   // CPT-16
router.delete('/auth/sessions/others',  auth.authRequired, Auth.revokeOtherSessions);
router.delete('/auth/sessions/:id',     auth.authRequired, Auth.revokeSession);
router.post  ('/auth/password-strength', authLimiter, schema({ password: T.texte(1024), username: T.texte(255), email: T.texte(255) }), Auth.passwordStrength);
router.get ('/auth/me', auth.authRequired, Auth.me);
router.post('/auth/forgot',         authLimiter, schema({ email: T.texte(255) }), Auth.requestReset);
router.post('/auth/reset',          authLimiter, schema({ email: T.texte(255), token: T.texte(255), newPassword: T.texte(1024) }), Auth.resetPassword);
router.put ('/auth/password', auth.authRequired, schema({ currentPassword: T.texte(1024), newPassword: T.texte(1024) }), Auth.changePassword);
router.put ('/auth/profile',  auth.authRequired, schema({ username: T.texte(255), avatar: T.texte(255) }), Auth.updateProfile);
// CPT-14 : photo de profil, déjà recadrée par le navigateur.
router.put   ('/me/photo',          auth.authRequired, writeLimiter, schema({ image: T.texte(220000).requis() }), Auth.definirPhoto);
router.delete('/me/photo',          auth.authRequired, Auth.retirerPhoto);
router.get   ('/users/:id/photo',   auth.authOptional, Auth.lirePhoto);
router.post('/auth/delete',   auth.authRequired, schema({ password: T.texte(1024) }), Auth.deleteAccount);

// ── Sources (extensions installées) ───────────────
router.get('/sources',              parental.garde('sources'), Manga.listSources);

// ── Extensions : mises à jour (modèle Mihon) ──────
// Audit SRC1 : updates/uninstalled exigent désormais au moins une session.
router.get ('/extensions/updates',  auth.authRequired, Ext.checkUpdates);
// Audit AMEL-65/68 : la sante et le journal repondent a une question
// d'utilisateur (« pourquoi cette source ne renvoie rien ? »), pas
// d'administrateur. Aucune donnee confidentielle : des compteurs de
// disponibilite de sites publics.
router.get ('/extensions/health',   auth.authRequired, Ext.healthStatus);
// SRC-11 : le contrôle quotidien des sources. Le lire est utile à tous ;
// le relancer sort vers chaque site, donc administrateur et limité.
router.get ('/extensions/controle', auth.authRequired, require('../lib/controle-sources').servirLecture);
router.post('/extensions/controle', auth.authRequired, adminRequired, relayLimiter, schema({}), require('../lib/controle-sources').servirLancement);
// Sante de l'instance (audit AMEL-116) : /api/health repond par oui/non et
// sert de sonde Docker. Celui-ci dit depuis quand, avec quoi, et si les
// sauvegardes tournent encore.
router.get ('/instance',            auth.authRequired, Ext.instanceStatus);
// OPS-04 : format Prometheus. Un collecteur présente METRICS_TOKEN ; sinon,
// une session d'administrateur.
router.get ('/instance/metrics',
    (req, res, next) => (Metriques.jetonCollecteur(req) ? Metriques.servir(req, res) : next()),
    auth.authRequired, adminRequired, Metriques.servir);
// API-08 : les dernières lignes du journal (?n=100&niveau=avert), pour le
// diagnostic des réglages. Administrateur seulement : on y lit qui a fait quoi.
router.get ('/instance/journal',    auth.authRequired, adminRequired, require('../lib/journal').servir);
// HUB-09 : les plantages du hub, gardés sur la machine, jamais envoyés.
router.get   ('/instance/plantages', auth.authRequired, adminRequired, require('../lib/plantages').servir);
router.delete('/instance/plantages', auth.authRequired, adminRequired, require('../lib/plantages').vider);
// CNF-06 : chaque hôte que le hub contacte, et un interrupteur par hôte.
// Administrateur : couper un hôte vaut pour toute l'instance.
router.get ('/instance/sorties',    auth.authRequired, adminRequired, require('../lib/sorties').servirListe);
router.put ('/instance/sorties/:hote', auth.authRequired, adminRequired, schema({ coupe: T.booleen() }), require('../lib/sorties').servirBascule);
// CNF-07 : proxy, réseau par source et DNS chiffré (administrateur).
router.get ('/instance/reseau',     auth.authRequired, adminRequired, require('../lib/reseau-sortant').servirLecture);
router.put ('/instance/reseau',     auth.authRequired, adminRequired, schema({ proxy: T.texte(2048), adresses: T.objet() }), require('../lib/reseau-sortant').servirEcriture);
// SRC-12 : Komga, Kavita et Suwayomi comme sources. Valable pour toute
// l'instance, et le hub y parle avec une clé : administrateur seulement.
const MesServeurs = require('../lib/mes-serveurs');
const formeServeur = { id: T.texte(16), type: T.texte(16), nom: T.texte(60), url: T.texte(2048), utilisateur: T.texte(255), secret: T.texte(1024), sources: T.liste(T.texte(32), 1000) };
router.get   ('/instance/serveurs',       auth.authRequired, adminRequired, MesServeurs.lister);
router.post  ('/instance/serveurs/essai', auth.authRequired, adminRequired, relayLimiter, schema(formeServeur), MesServeurs.essayer);
router.post  ('/instance/serveurs',       auth.authRequired, adminRequired, relayLimiter, schema(formeServeur), MesServeurs.enregistrer);
router.delete('/instance/serveurs/:id',   auth.authRequired, adminRequired, MesServeurs.oublier);
// SRC-13 : les extensions Mihon, par Suwayomi. Le moteur est un programme que
// le hub télécharge et lance : administrateur seulement, et pas d'un appareil relié (SEC-27).
router.get   ('/instance/serveurs/:id/extensions', auth.authRequired, adminRequired, MesServeurs.extensions);
router.post  ('/instance/serveurs/:id/extensions', auth.authRequired, adminRequired, pasDepuisUnAppareil, schema({ ids: T.liste(T.texte(200), 50), action: T.texte(16), langues: T.liste(T.texte(8), 20) }), MesServeurs.extensionsAgir);
router.post  ('/instance/serveurs/:id/depots',     auth.authRequired, adminRequired, pasDepuisUnAppareil, relayLimiter, schema({ url: T.texte(2048), retirer: T.booleen() }), MesServeurs.extensionsDepot);
router.get   ('/instance/moteur-mihon', auth.authRequired, adminRequired, require('../lib/moteur-mihon').servirLecture);
router.post  ('/instance/moteur-mihon', auth.authRequired, adminRequired, pasDepuisUnAppareil, schema({ action: T.texte(16) }), require('../lib/moteur-mihon').servirAction);
// SRC-14 : les extensions de romans de LNReader. Du code que le hub fait tourner :
// administrateur seulement, et pas d'un appareil relié (SEC-27).
const Romans = require('../lib/romans');
router.get   ('/instance/romans',            auth.authRequired, adminRequired, Romans.resume);
router.get   ('/instance/romans/extensions', auth.authRequired, adminRequired, Romans.lister);
router.put   ('/instance/romans/catalogue',  auth.authRequired, adminRequired, pasDepuisUnAppareil, relayLimiter, schema({ actif: T.booleen() }), Romans.reglerCatalogue);
router.post  ('/instance/romans/extensions', auth.authRequired, adminRequired, pasDepuisUnAppareil, schema({ id: T.texte(64).requis(), action: T.texte(16).requis() }), Romans.agir);
// ROM-15, ROM-16 : les moteurs du hub. Chacun s'en sert ; l'administrateur les règle.
const Moteurs = require('../lib/moteurs');
router.get   ('/moteurs',                auth.authRequired, Moteurs.ouverts);
router.post  ('/traduire',               auth.authRequired, relayLimiter, schema({ de: T.texte(10).requis(), vers: T.texte(10).requis(), textes: T.liste(T.texte(8000), 40).requis() }), Moteurs.traduire);
router.post  ('/voix',                   auth.authRequired, relayLimiter, schema({ texte: T.texte(1000).requis(), voix: T.texte(80).requis() }), Moteurs.parler);
router.post  ('/lire-texte',             auth.authRequired, relayLimiter, schema({ image: T.texte(1500000).requis(), langue: T.texte(10).requis(), vertical: T.booleen(), epars: T.booleen() }), Moteurs.lireTexte);   // LEC-15
// DEC-11 : chercher par l'histoire. Le relevé est un geste d'administrateur.
const Sens = require('../lib/recherche-sens');
router.get   ('/recherche-sens',          auth.authRequired, Sens.etat);
router.post  ('/recherche-sens',          auth.authRequired, searchLimiter, parental.garde('partout'), schema({ q: T.texte(400).requis() }), Sens.chercher);
router.post  ('/instance/recherche-sens', auth.authRequired, adminRequired, schema({ arreter: T.booleen() }), Sens.regler);
router.get   ('/instance/moteurs',       auth.authRequired, adminRequired, Moteurs.lister);
router.put   ('/instance/moteurs/:type', auth.authRequired, adminRequired, relayLimiter, schema({ url: T.texte(2048).requis(), cle: T.texte(1024) }), Moteurs.regler);
router.delete('/instance/moteurs/:type', auth.authRequired, adminRequired, Moteurs.oublier);
// HUB-06 : vérifier et réparer ce qui peut l'être sans rien effacer.
router.post('/instance/reparer',    auth.authRequired, adminRequired, relayLimiter, schema({}), require('../lib/reparation-instance').servir);
router.get ('/extensions/:id/log',  auth.authRequired, Ext.sourceLog);
router.get ('/extensions/:id/versions', auth.authRequired, Ext.journalVersions);   // SRC-03
// SRC-04 : réglages propres à chaque source (langues, qualité, rythme de vérification).
router.get ('/extensions/:id/reglages', auth.authRequired, Ext.lireReglages);
router.put ('/extensions/:id/reglages', auth.authRequired, adminRequired, schema({}), Ext.ecrireReglages);
router.get ('/extensions/:id/test', auth.authRequired, Ext.testSource);
// Le bac a sable sort vers un site tiers a chaque appel : il passe par le
// meme limiteur que les relais, pour qu'un clic repete ne devienne pas une
// charge pour la source d'en face.
router.post('/extensions/:id/bac-a-sable', auth.authRequired, relayLimiter, schema({ requete: T.texte(1000) }), Ext.bacASable);
// applyUpdates écrit des fichiers .js exécutés côté serveur pour toute l'instance :
// exige un rôle admin, pas seulement une session valide (audit §7.3).
router.post('/extensions/update',   auth.authRequired, adminRequired, schema({ ids: T.liste(T.id(64), 1000) }), Ext.applyUpdates);
// SRC-02 : dépôts d'extensions tiers. Du code exécuté par le serveur :
// administrateur seulement, signature obligatoire, clé retenue à l'ajout.
router.get ('/extensions/depots',          auth.authRequired, adminRequired, Ext.depotsListe);
router.post('/extensions/depots/apercu',   auth.authRequired, adminRequired, relayLimiter, schema({ url: T.texte(2048) }), Ext.depotsApercu);
router.post('/extensions/depots',          auth.authRequired, adminRequired, relayLimiter, schema({ url: T.texte(2048), empreinteCle: T.texte(255) }), Ext.depotsAjouter);
router.post('/extensions/depots/retirer',  auth.authRequired, adminRequired, schema({ url: T.texte(2048) }), Ext.depotsRetirer);
// Audit S9 : uninstall/reinstall désactivent une source pour TOUTE l'instance
// (même impact qu'applyUpdates) — adminRequired, pas seulement une session.
// Sans conséquence en mode local (compte unique = admin de facto).
router.post('/extensions/:id/uninstall', auth.authRequired, adminRequired, schema({}), Ext.uninstall);
router.post('/extensions/:id/reinstall', auth.authRequired, adminRequired, schema({}), Ext.reinstall);
// FEA-10 : les titres de Gutenberg gardés sur place. Le télécharger ou
// l'effacer vaut pour toute l'instance : réservé à l'administrateur.
router.get   ('/catalogue-local', auth.authRequired, Ext.catalogueLocal);
router.post  ('/catalogue-local', auth.authRequired, adminRequired, schema({}), Ext.telechargerCatalogue);
router.delete('/catalogue-local', auth.authRequired, adminRequired, Ext.supprimerCatalogue);
router.get ('/extensions/uninstalled', auth.authRequired, (_q, res) => res.json(require('../extensions/loader').uninstalledList()));

// ── Proxy de couvertures (cache + anti-hotlink) ───
router.get('/img',                  imgLimiter, Image.proxy);   // rate-limit (audit S14)

// ── Artwork officiel (AniList) pour le hero ───────
router.get('/artwork',              relayLimiter, Artwork.artwork);

// ── AniList (suivi : config OAuth implicite) ──────
router.get('/anilist/config',       AniList.config);
router.put('/anilist/config',       auth.authRequired, adminRequired, schema({ clientId: T.ou(T.id(64), T.texte(64)) }), AniList.setConfig);   // SEC-19
router.get('/anilist/similar',      relayLimiter, AniList.similar);
router.get('/fiche/edition',        relayLimiter, require('../lib/edition').servir);   // FIC-11
router.get('/fiche/couvertures',    relayLimiter, require('../lib/couvertures-tomes').servir);   // FIC-12
router.get('/tendances',            auth.authRequired, relayLimiter, require('../lib/tendances').servir);   // DEC-10
router.get('/tendances/saison',     auth.authRequired, relayLimiter, require('../lib/tendances').servirSaison);
router.get('/parcours',             auth.authRequired, relayLimiter, require('../lib/parcours').servir);   // DEC-13
router.get('/parcours/:id/couvertures', auth.authRequired, relayLimiter, require('../lib/parcours').servirCouvertures);
router.get('/fiche/propositions',   auth.authRequired, relayLimiter, require('../lib/fiches-proposees').servir);   // FMT-09
router.get('/fiche/propositions/detail', auth.authRequired, relayLimiter, require('../lib/fiches-proposees').servirDetail);
router.get('/anilist/public/:nom',  relayLimiter, AniList.publique);   // SEC-29

// ── Mangas (relais vers source active, ?source=<id> pour cibler) ──
router.get('/mangas/search',        relayLimiter, parental.garde('liste'), Manga.search);
router.get('/search-all',           searchLimiter, parental.garde('partout'), Manga.searchAll);   // recherche multi-sources (rate-limit audit S14)
router.get('/mangas/popular',       relayLimiter, parental.garde('liste'), Manga.popular);
router.get('/mangas/latest',        relayLimiter, parental.garde('liste'), Manga.latest);
router.get('/mangas/tags',          relayLimiter, parental.garde('lecture'), Manga.tags);
router.get('/mangas/:id',           relayLimiter, parental.garde('fiche'), Manga.getOne);
router.get('/mangas/:id/chapters',  relayLimiter, parental.garde('lecture'), Manga.chapters);
router.get('/chapters/:id/pages',   relayLimiter, parental.garde('lecture'), Manga.pages);
router.get('/chapters/:id/text',    relayLimiter, parental.garde('lecture'), Manga.text);     // sources de romans (novel)

// ── Routes scoping par source : /sources/:sourceId/mangas/* ──
router.get('/sources/:sourceId/mangas/search',       relayLimiter, parental.garde('liste'), Manga.search);
router.get('/sources/:sourceId/mangas/popular',      relayLimiter, parental.garde('liste'), Manga.popular);
router.get('/sources/:sourceId/mangas/latest',       relayLimiter, parental.garde('liste'), Manga.latest);
router.get('/sources/:sourceId/mangas/tags',         relayLimiter, parental.garde('lecture'), Manga.tags);
router.get('/sources/:sourceId/mangas/:id',          relayLimiter, parental.garde('fiche'), Manga.getOne);
router.get('/sources/:sourceId/mangas/:id/chapters', relayLimiter, parental.garde('lecture'), Manga.chapters);
// Un clic, un fichier : il faut un compte, comme pour importer depuis une adresse.
router.get('/sources/:sourceId/mangas/:id/files',         auth.authRequired, relayLimiter, parental.garde('lecture'), Manga.files);
router.get('/sources/:sourceId/mangas/:id/files/:fileId', auth.authRequired, relayLimiter, parental.garde('lecture'), Manga.file);
router.get('/sources/:sourceId/chapters/:id/pages',  relayLimiter, parental.garde('lecture'), Manga.pages);
router.get('/sources/:sourceId/chapters/:id/text',   relayLimiter, parental.garde('lecture'), Manga.text);

// ── User data (auth required) ───────────────────
router.get   ('/me/favorites',            auth.authRequired, User.getFavorites);
router.post  ('/me/favorites',            auth.authRequired, schema({ mangaId: T.id().requis(), source: T.texte(64), title: T.texte(512), cover: T.texte(65536) }), User.addFavorite);
router.delete('/me/favorites/:mangaId',   auth.authRequired, User.removeFavorite);
// Retrait en lot (atomique, précédé d'une sauvegarde) et corbeille de 30 jours
// (audit DAT-01 / DAT-03, incident du 9 novembre).
router.post  ('/me/favorites/bulk-remove',          auth.authRequired, writeLimiter, schema({ mangaIds: T.liste(T.id(), 10000).requis(), confirmer: T.entier() }), User.removeFavoritesBulk);
router.get   ('/me/favorites/corbeille',            auth.authRequired, User.getCorbeille);
router.post  ('/me/favorites/corbeille/restaurer',  auth.authRequired, writeLimiter, schema({ lot: T.texte(64), mangaIds: T.liste(T.id(), 10000) }), User.restaurerCorbeille);
// Chaque appel peut sortir vers une source et AniList : même limiteur que les relais.
router.post  ('/me/favorites/reparer-couvertures',  auth.authRequired, relayLimiter, schema({ mangaIds: T.liste(T.id(), 10000) }), User.reparerCouvertures);
router.put   ('/me/favorites/:mangaId/category', auth.authRequired, schema({ category: T.texte(100), title: T.texte(512), cover: T.texte(65536), source: T.texte(64) }), User.setFavoriteCategory);
router.put   ('/me/favorites/:mangaId/meta',     auth.authRequired, schema({ title: T.texte(2000), cover: T.texte(65536) }), User.completerFavori);
router.put   ('/me/favorites/:mangaId/perso',    auth.authRequired, writeLimiter, schema({ title: T.texte(2000), titleAlt: T.texte(2000), author: T.texte(2000), description: T.texte(20000), tags: T.ou(T.texte(5000), T.liste(T.texte(200), 200)), cover: T.texte(262144) }), User.definirPerso);
router.put   ('/me/favorites/:mangaId/sources',  auth.authRequired, writeLimiter, schema({ sources: T.liste(T.objet(), 10).requis() }), User.definirSources);   // BIB-09
router.put   ('/me/favorites/:mangaId/archive',  auth.authRequired, schema({ archive: T.booleen().requis() }), User.archiverFavori);   // BIB-20
router.put   ('/me/favorites/:mangaId/rappel',   auth.authRequired, writeLimiter, schema({ jours: T.entier(1, 365), chapitres: T.entier(1, 500) }), User.definirRappel);   // BIB-21
router.delete('/me/favorites/:mangaId/rappel',   auth.authRequired, User.retirerRappel);

router.get   ('/me/library',              auth.authRequired, User.getLibrary);
router.put   ('/me/library/:mangaId',     auth.authRequired, schema({ status: T.texte(16), rating: T.nombre() }), User.setLibraryStatus);

router.get   ('/me/progress',             auth.authRequired, User.getAllProgress);
router.put   ('/me/progress/:mangaId',    auth.authRequired, schema({ chapterId: T.id(), chapter: T.numero(), page: T.nombre(), totalPages: T.entier(0, 100000), source: T.texte(64), clientAt: T.texte(64), appareil: T.texte(200) }), User.setProgress);
router.delete('/me/progress/:mangaId',    auth.authRequired, User.deleteProgress);
// Audit AMEL-28 : positions precedentes, pour recuperer une place ecrasee par
// une ouverture accidentelle.
router.get   ('/me/progress/:mangaId/history', auth.authRequired, User.getProgressHistory);
router.get   ('/me/progress/:mangaId/appareils', auth.authRequired, User.getProgressAppareils);

router.get   ('/me/read-chapters',        auth.authRequired, User.getReadChapters);
router.post  ('/me/read-chapters',        auth.authRequired, schema({ mangaId: T.id().requis(), chapterId: T.id().requis(), chapter: T.numero(), read: T.booleen() }), User.markChapter);
router.post  ('/me/read-chapters/bulk',   auth.authRequired, schema({ mangaId: T.id().requis(), chapters: T.liste(T.objet(), 10000).requis(), le: T.texte(10) }), User.markChaptersBulk);
// Audit AMEL-40 : annulation d'un marquage en masse.
router.post  ('/me/read-chapters/unmark-bulk', auth.authRequired, schema({ mangaId: T.id().requis(), chapterIds: T.liste(T.id(), 10000).requis() }), User.unmarkChaptersBulk);

router.get   ('/me/lists',                auth.authRequired, User.getLists);
const LISTE = { name: T.texte(255), description: T.texte(20000), isPublic: T.ou(T.booleen(), T.entier(0, 1)), rules: T.ou(T.objet(), T.texte(20000)) };
router.post  ('/me/lists',                auth.authRequired, schema(LISTE), User.createList);
router.post  ('/me/lists/apercu',         auth.authRequired, schema({ rules: T.ou(T.objet(), T.texte(20000)) }), User.apercuListe);   // BIB-03
router.post  ('/me/lists/copier',         auth.authRequired, writeLimiter, schema({ depuis: T.liste(T.entier(1), 50), name: T.texte(255) }), User.copierListes);   // PAGE-06, PAGE-08
router.put   ('/me/lists/:id',            auth.authRequired, schema(LISTE), User.updateList);
router.delete('/me/lists/:id',            auth.authRequired, User.deleteList);
router.post  ('/me/lists/:id/items',                auth.authRequired, schema({ mangaId: T.id(), source: T.texte(64), title: T.texte(2000), cover: T.texte(65536) }), User.addToList);
router.delete('/me/lists/:id/items/:mangaId',       auth.authRequired, User.removeFromList);
// Audit AMEL-37 : `list_items.position` servait deja au tri mais n'etait
// ecrite nulle part — l'ordre affiche etait donc l'ordre d'ajout.
router.put   ('/me/lists/:id/order',                auth.authRequired, schema({ mangaIds: T.liste(T.id(), 10000) }), User.reorderList);
// SOC-05 : une liste à plusieurs mains, entre comptes du hub.
router.put   ('/me/lists/:id/membres',              auth.authRequired, writeLimiter, schema({ membres: T.liste(T.objet(), 50).requis() }), User.definirMembres);
router.delete('/me/lists/:id/membres/moi',          auth.authRequired, User.quitterListe);

// Audit AMEL-41 : les signets sortent du blob de reglages, qui etait recharge
// a chaque page et reecrit en entier au moindre ajout.
router.get   ('/me/bookmarks',            auth.authRequired, User.getBookmarks);
router.post  ('/me/bookmarks',            auth.authRequired, schema({ mangaId: T.id(), chapterId: T.id(), source: T.texte(64), title: T.texte(2000), cover: T.texte(65536), chapterNum: T.numero(), page: T.nombre(), label: T.texte(2000), note: T.texte(5000) }), User.addBookmark);
router.delete('/me/bookmarks/:mangaId/:chapterId', auth.authRequired, User.removeBookmark);

// ── Migration entre sources (audit XIII.1) ──────────────────
// Trois sources ne répondent plus et 13 séries en dépendent : leur
// progression existe mais l'œuvre est inatteignable. Ces routes transforment
// la perte sèche en déménagement, réversible sept jours.
//
// `searchLimiter` sur les candidats : un appel interroge TOUTES les autres
// sources installées à la fois. `writeLimiter` sur la migration, qui écrit
// dans six tables. La recherche de candidats est bornée par le limiteur le
// plus strict des deux parce que c'est elle qui part vers l'extérieur.
// ── Appairage d'appareils (audit VIII.5.1) ──────────────────
// `/devices/pair` est la SEULE route sans authentification ici : c'est le
// code d'appairage qui fait foi, et il est à usage unique, valable 2 minutes,
// émis par un compte authentifié. `authLimiter` la protège du balayage —
// 31^8 combinaisons, mais un attaquant sur le réseau ne doit pas pouvoir
// essayer sans fin.
router.post  ('/devices/pair-code',       auth.authRequired, pasDepuisUnAppareil, writeLimiter, schema({}), Devices.emettreCode);   // SEC-27
router.post  ('/devices/pair',            authLimiter, schema({ code: T.texte(64), nom: T.texte(1000), plateforme: T.texte(64), empreinte: T.texte(255), appVersion: T.texte(64) }),       Devices.appairer);
router.get   ('/devices',                 auth.authRequired, Devices.lister);
router.delete('/devices/:id',             auth.authRequired, Devices.revoquer);
// P2.5 : le jeton de notification d'un appareil. Place AVANT `/devices/:id`
// serait inutile ici (les methodes different), mais l'ordre reste explicite.
// ── P3.1 : la télécommande ───────────────────────────────
// L'écran qui LIT s'abonne au flux ; l'appareil qui PILOTE y poste des
// commandes. Les deux exigent une session, et le flux n'est indexé que par
// utilisateur : une commande ne sort jamais du compte qui l'a émise.
//
// Pas de `writeLimiter` sur les commandes : tourner les pages vite est
// l'usage normal d'une télécommande, et un plafond de formulaire ferait
// ignorer un appui sur deux. Le garde-fou est ailleurs — une commande ne va
// qu'aux appareils du même compte, et rien n'est stocké.
router.get   ('/me/remote/stream',        auth.authRequired, Remote.flux);
router.post  ('/me/remote',               auth.authRequired, schema({ action: T.texte(64), valeur: T.ou(T.nombre(), T.texte(32)) }), Remote.commander);
router.get   ('/me/remote/ecrans',        auth.authRequired, Remote.ecrans);

router.post  ('/devices/push-token',      auth.authRequired, writeLimiter, schema({ token: T.texte(4096), plateforme: T.texte(64) }), Devices.enregistrerJetonPush);
router.delete('/devices/push-token',      auth.authRequired, Devices.retirerJetonPush);

router.get   ('/me/migrate',              auth.authRequired, Migration.liste);
router.get   ('/me/migrate/candidats',    auth.authRequired, searchLimiter, Migration.candidats);
router.post  ('/me/migrate',              auth.authRequired, writeLimiter, schema({ de: T.objet(), vers: T.objet(), conserver: T.liste(T.texte(64), 20), lier: T.booleen() }),  Migration.migrer);
router.post  ('/me/migrate/:id/annuler',  auth.authRequired, writeLimiter, schema({}),  Migration.annuler);

// Audit SEC-04 : cette route était la SEULE du groupe sans middleware d'auth.
// Un visiteur anonyme obtenait un flux en direct de « qui lit quoi » — texte du
// commentaire, pseudo, avatar, titre et source de l'œuvre, horodatage — alors
// que l'interface promet « ton avis reste privé pour l'instant ».
// Elle exige désormais une session, comme le reste de /me/*.
router.get   ('/comments-recent',  auth.authRequired, User.getRecentComments);
router.get   ('/comments/:mangaId',       auth.authOptional, User.getComments);
router.post  ('/comments/:mangaId',       auth.authRequired, writeLimiter, champsTexte('text'), schema({ text: T.texte(20000), chapterId: T.ou(T.id(), T.texte(191)), parentId: T.entier(), spoiler: T.ou(T.booleen(), T.entier(0, 1)), visibility: T.texte(16) }), User.addComment);
router.post  ('/comments/:commentId/report', auth.authRequired, writeLimiter, schema({ reason: T.texte(5000) }), User.reportComment);
router.delete('/comments/:commentId',     auth.authRequired, User.deleteComment);

// ── Import local (EPUB / PDF / CBZ) ─────────────
// Audit BUG-17 : ce commentaire annonçait « CBR » — un format que le
// contrôleur REFUSE explicitement (le lecteur ne sait pas lire le RAR) — et
// omettait le PDF, qui lui est réellement accepté. Voir ALLOWED dans
// local.controller.js, seule source de vérité.
router.post  ('/library/import/local',    auth.authRequired, Local.importLocal);
router.post  ('/library/import/adresse',  auth.authRequired, relayLimiter, schema({ adresse: T.texte(4096) }), require('../lib/import-adresse').servir);   // PAGE-13
// M27 : les livres audio gratuits de LibriVox, cherchés et relayés par le hub.
const LivresAudio = require('../lib/livres-audio');
router.get   ('/livres-audio',            auth.authRequired, relayLimiter, LivresAudio.rechercher);
router.get   ('/livres-audio/:id',        auth.authRequired, relayLimiter, LivresAudio.ouvrir);
router.get   ('/livres-audio/flux/:jeton/:n', relayLimiter, LivresAudio.flux);   // le jeton est l'accès, comme pour /library/local/flux
router.get   ('/library/local',           auth.authRequired, Local.listLocal);
router.get   ('/library/local/:id/file',  auth.authRequired, Local.getLocalFile);
router.get   ('/library/local/:id/couverture', auth.authRequired, Local.couvertureLocale);   // FMT-02
router.get   ('/library/local/:id/audio', auth.authRequired, Local.audioLocal);   // FMT-08
router.get   ('/library/local/flux/:jeton', Local.fluxAudio);   // une balise <audio> n'envoie pas d'en-tête : le jeton est l'accès
router.get   ('/library/local/flux/:jeton/couverture', Local.fluxCouverture);
router.get   ('/library/local/:id/koreader', auth.authRequired, Koreader.positionFichier);   // INT-02
router.delete('/library/local/:id',       auth.authRequired, Local.deleteLocal);
router.put   ('/library/local/:id',       auth.authRequired, schema({ title: T.texte(512), meta: T.objet(), cover: T.texte(300 * 1024) }), Local.modifierLocal);   // FMT-05

// ── INT-03 : jetons d'API personnels ──
// Gérés avec une session ordinaire ; un jeton ne peut pas y toucher
// (middleware/auth.js le refuse avant le contrôleur).
const JetonsApi = require('../controllers/compte/jetons-api');
router.get   ('/me/api-tokens',           auth.authRequired, JetonsApi.lister);
router.post  ('/me/api-tokens',           auth.authRequired, writeLimiter, schema({ nom: T.texte(1000), portee: T.texte(16), jours: T.numero() }), JetonsApi.creer);
router.delete('/me/api-tokens/:id',       auth.authRequired, JetonsApi.revoquer);

// ── SAU-09 : la même bibliothèque sur deux hubs ──
// Les quatre premières répondent à l'autre hub, avec un jeton d'API ; les
// suivantes se règlent ici. Donner une adresse à visiter est un geste d'administrateur.
const SynchroHubs = require('../lib/synchro-hubs');
router.get   ('/me/synchro',              auth.authRequired, SynchroHubs.qui);
router.get   ('/me/synchro/photo',        auth.authRequired, relayLimiter, SynchroHubs.servirPhoto);
router.post  ('/me/synchro/appliquer',    auth.authRequired, relayLimiter, schema({ table: T.texte(32).requis(), ecrire: T.liste(T.objet(), 50000), effacer: T.liste(T.objet(), 50000) }), SynchroHubs.servirAppliquer);
router.post  ('/me/synchro/sauvegarder',  auth.authRequired, relayLimiter, schema({}), SynchroHubs.servirSauvegarde);
router.get   ('/me/synchro/lien',         auth.authRequired, adminRequired, SynchroHubs.servirEtat);
router.post  ('/me/synchro/lien',         auth.authRequired, adminRequired, relayLimiter, schema({ url: T.texte(255).requis(), jeton: T.texte(512).requis() }), SynchroHubs.servirRelier);
router.delete('/me/synchro/lien',         auth.authRequired, adminRequired, SynchroHubs.servirOublier);
router.post  ('/me/synchro/lien/passage', auth.authRequired, adminRequired, relayLimiter, schema({ force: T.booleen() }), SynchroHubs.servirPassage);

// ── FEA-28, INT-01 : catalogue OPDS de la bibliothèque et des fichiers, pour les liseuses ──
// L'accès se gère depuis l'application (session ordinaire). Le flux, lui,
// n'accepte QUE le jeton dédié en HTTP Basic (opds.controller.js) — et ce
// jeton n'ouvre rien d'autre. `refusLimiter` ne compte que les refus : une
// liseuse qui parcourt son catalogue n'est jamais freinée, un essai de
// jetons au hasard l'est après 12 refus.
router.get   ('/me/opds',                 auth.authRequired, Opds.etat);
router.post  ('/me/opds',                 auth.authRequired, schema({}), Opds.creer);
router.put   ('/me/opds',                 auth.authRequired, writeLimiter, schema({ progression: T.booleen().requis() }), Opds.regler);
router.delete('/me/opds',                 auth.authRequired, Opds.revoquer);
router.get   ('/opds',                    refusLimiter, Opds.authOpds, OpdsLecture.racine);
router.get   ('/opds/recherche.xml',      refusLimiter, Opds.authOpds, OpdsLecture.descriptionRecherche);
router.get   ('/opds/rayon/:rayon',       refusLimiter, Opds.authOpds, OpdsLecture.rayon);
router.get   ('/opds/liste/:id',          refusLimiter, Opds.authOpds, OpdsLecture.liste);
router.get   ('/opds/serie/:source/:id',  refusLimiter, Opds.authOpds, OpdsLecture.serie);
router.get   ('/opds/chapitre/:source/:serie/:id', refusLimiter, Opds.authOpds, OpdsLecture.chapitre);
// Les mêmes rayons en OPDS 2.0 (JSON). Les fichiers, eux, n'ont qu'une adresse.
router.get   ('/opds/v2',                 refusLimiter, Opds.authOpds, OpdsLecture.racine);
router.get   ('/opds/v2/rayon/:rayon',    refusLimiter, Opds.authOpds, OpdsLecture.rayon);
router.get   ('/opds/v2/liste/:id',       refusLimiter, Opds.authOpds, OpdsLecture.liste);
router.get   ('/opds/v2/serie/:source/:id', refusLimiter, Opds.authOpds, OpdsLecture.serie);
router.get   ('/opds/v2/chapitre/:source/:serie/:id', refusLimiter, Opds.authOpds, OpdsLecture.chapitre);
router.get   ('/opds/page/:source/:serie/:id', refusLimiter, Opds.authOpds, OpdsLecture.page);
router.get   ('/opds/manifeste/:source/:serie/:id', refusLimiter, Opds.authOpds, OpdsLecture.manifeste);
router.get   ('/opds/cbz/:source/:serie/:id', refusLimiter, Opds.authOpds, OpdsLecture.cbz);
router.get   ('/opds/epub/:source/:serie/:id', refusLimiter, Opds.authOpds, OpdsLecture.epub);
router.get   ('/opds/couverture/:source/:serie', refusLimiter, Opds.authOpds, OpdsLecture.couverture);
router.get   ('/opds/fichier/:id',        refusLimiter, Opds.authOpds, Opds.fichier);
router.get   ('/opds/vignette/:id',       refusLimiter, Opds.authOpds, Opds.vignette);
// MAJ-06 : flux RSS des nouveautés et agenda ICS des sorties. Le jeton est
// dans l'adresse (un lecteur de flux ne sait pas s'authentifier) et n'ouvre
// que ces deux flux, en lecture (flux.controller.js).
router.get   ('/me/flux',                 auth.authRequired, Flux.etat);
router.post  ('/me/flux',                 auth.authRequired, schema({}), Flux.creer);
router.delete('/me/flux',                 auth.authRequired, Flux.revoquer);
router.get   ('/flux/:jeton/nouveautes.rss', authLimiter, Flux.authFlux, Flux.servirRss);
router.get   ('/flux/:jeton/sorties.ics',    authLimiter, Flux.authFlux, Flux.servirIcs);
// INT-02 : serveur de synchronisation KOReader (protocole kosync). Même jeton
// que les liseuses OPDS, envoyé en MD5 par KOReader (koreader.controller.js).
router.post  ('/koreader/users/create',   authLimiter, schema({ username: T.texte(191), password: T.texte(200) }), Koreader.creerCompte);
router.get   ('/koreader/users/auth',     authLimiter, Koreader.authKo, Koreader.autorise);
router.get   ('/koreader/healthcheck',    Koreader.sante);
router.put   ('/koreader/syncs/progress', authLimiter, Koreader.authKo, schema({ document: T.texte(64).requis(), progress: T.texte(512).requis(), percentage: T.nombre(), device: T.texte(100), device_id: T.texte(100) }), Koreader.envoyer);
router.get   ('/koreader/syncs/progress/:document', authLimiter, Koreader.authKo, Koreader.lire);

// INT-10 : la bibliothèque telle qu'une application Komga (Mihon, Komikku…)
// la lit. Adresse à donner : …/api/komga. Même jeton que les liseuses. Ces
// routes suivent la documentation de Komga, pas la nôtre : fichier à part.
router.use('/komga', require('./komga'));

// INT-05 : une liseuse Kobo prend ses livres dans Inko au lieu de la boutique.
// Le jeton est dans l'adresse, un par liseuse (kobo.controller.js).
router.get   ('/me/kobo',                 auth.authRequired, Kobo.lister);
router.post  ('/me/kobo',                 auth.authRequired, writeLimiter, schema({ nom: T.texte(60) }), Kobo.ajouter);
router.delete('/me/kobo/:id',             auth.authRequired, writeLimiter, Kobo.retirer);
router.use('/kobo', require('./kobo'));

// ── Profils publics ─────────────────────────────
router.get   ('/users/profile/:username', auth.authOptional, Profile.publicProfile);
// Audit BUG-09 : `lists.is_public` était un drapeau mort — aucune route ne
// l'exposait, donc marquer une liste « publique » ne la rendait publique nulle
// part. Lecture seule, sans session (c'est le sens du mot), et une liste privée
// répond 404 plutôt que 403 pour ne pas révéler son existence.
router.get   ('/lists/:id',               auth.authOptional, Profile.publicList);
// PAGE-18 : suivre ou signaler une liste publique.
router.post  ('/lists/:listId/signaler',  auth.authRequired, writeLimiter, schema({ raison: T.texte(255) }), User.signalerListe);
router.get   ('/me/listes-suivies',            auth.authRequired, User.listerListesSuivies);
router.put   ('/me/listes-suivies/:listId',    auth.authRequired, writeLimiter, schema({}), User.suivreListe);
router.delete('/me/listes-suivies/:listId',    auth.authRequired, User.nePlusSuivreListe);

// ── Notifications in-app + Web Push ─────────────
router.get   ('/me/notifications',            auth.authRequired, Notif.list);
router.get   ('/me/notifications/unread',     auth.authRequired, Notif.unreadCount);
router.delete('/me/notifications',            auth.authRequired, Notif.effacer);   // PAGE-10
router.post  ('/me/notifications/read-all',   auth.authRequired, schema({}), Notif.markAllRead);
router.post  ('/me/notifications/:id/read',   auth.authRequired, schema({}), Notif.markRead);
router.post  ('/me/notifications/:id/reporter', auth.authRequired, schema({ heures: T.entier(1, 168).requis() }), Notif.reporter);   // MAJ-07
// MAJ-05 : les canaux où recevoir aussi ses notifications.
const Canaux = require('../lib/canaux-notif');
router.get   ('/me/notif-canaux',           auth.authRequired, Canaux.lister);
router.post  ('/me/notif-canaux',           auth.authRequired, relayLimiter, schema({ type: T.texte(16).requis(), adresse: T.texte(2048), jeton: T.texte(1024), conversation: T.texte(64) }), Canaux.ajouter);
router.post  ('/me/notif-canaux/:id/essai', auth.authRequired, relayLimiter, schema({}), Canaux.essayer);
router.put   ('/me/notif-canaux/:id',       auth.authRequired, schema({ actif: T.booleen().requis() }), Canaux.regler);
router.delete('/me/notif-canaux/:id',       auth.authRequired, Canaux.retirer);
// INT-06 : envoyer un EPUB ou un PDF à sa liseuse, par courriel.
const Liseuse = require('../lib/liseuse');
router.get   ('/me/liseuse',                auth.authRequired, Liseuse.etat);
router.post  ('/me/liseuse',                auth.authRequired, relayLimiter, Liseuse.envoyerFichier);
router.post  ('/me/liseuse/import/:id',     auth.authRequired, relayLimiter, schema({ adresse: T.texte(256).requis() }), Liseuse.envoyerImport);
router.put   ('/me/notifications/:id/archive',  auth.authRequired, schema({ archive: T.booleen().requis() }), Notif.archiver);   // MAJ-07
// Réglages de notification (audit AMEL-54)
router.get   ('/me/notif-prefs',              auth.authRequired, Notif.getPrefs);
router.put   ('/me/notif-prefs',              auth.authRequired, schema({ everyHours: T.entier(), calme: T.texte(16), resume: T.entier(), categories: T.objet(), fuseau: T.texte(64) }), Notif.setPrefs);
router.put   ('/me/notif-watch/:mangaId',     auth.authRequired, schema({ notify: T.ou(T.booleen(), T.entier(0, 2), T.texte(16)) }), Notif.setWatch);
router.get   ('/push/vapid',                   Notif.vapid);
router.post  ('/me/push/subscribe',           auth.authRequired, schema({ endpoint: T.texte(2048), keys: T.objet() }), Notif.subscribe);

// ── Administration & modération (role=admin) ────
router.get   ('/admin/stats',                 auth.authRequired, adminRequired, Admin.stats);
router.get   ('/admin/users',                 auth.authRequired, adminRequired, Admin.listUsers);
router.put   ('/admin/users/:id/role',        auth.authRequired, adminRequired, schema({ role: T.texte(16) }), Admin.setUserRole);
router.put   ('/admin/users/:id/ban',         auth.authRequired, adminRequired, schema({ banned: T.ou(T.booleen(), T.entier(0, 1)) }), Admin.setUserBan);
// CPT-11 : profil enfant d'un compte (classification, sources, horaires, code pour en sortir).
router.get   ('/admin/users/:id/parental',    auth.authRequired, adminRequired, Parental.lire);
router.put   ('/admin/users/:id/parental',    auth.authRequired, adminRequired, schema({ classification: T.parmi(['enfant', 'ado', 'tous']).requis(), sources: T.liste(T.texte(64), 200), plage: T.texte(5), fuseau: T.texte(64), code: T.texte(8) }), Parental.regler);
router.delete('/admin/users/:id/parental',    auth.authRequired, adminRequired, Parental.retirer);
// CPT-15 : quota d'imports, chapitres par jour et sources permises, compte par compte.
router.get   ('/me/telechargements',         auth.authRequired, require('../lib/quotas-comptes').servirJournee);
router.post  ('/me/telechargements',         relayLimiter, auth.authRequired, schema({ chapitre: T.texte(2048).requis() }), require('../lib/quotas-comptes').servirNote);
router.get   ('/admin/users/:id/quotas',      auth.authRequired, adminRequired, require('../lib/quotas-comptes').servirLecture);
router.put   ('/admin/users/:id/quotas',      auth.authRequired, adminRequired, schema({ importsMo: T.entier(0, 1024 * 1024), chapitresJour: T.entier(0, 10000), sources: T.liste(T.texte(64), 200) }), require('../lib/quotas-comptes').servirEcriture);
router.delete('/admin/users/:id/quotas',      auth.authRequired, adminRequired, require('../lib/quotas-comptes').servirRetrait);
router.delete('/admin/users/:id/2fa',         auth.authRequired, adminRequired, DoubleAuth.retirerParAdmin);   // CPT-12
router.get   ('/me/parental',                 auth.authRequired, Parental.moi);
// FMT-02 : dossiers du hub indexés sans copie, depuis l'ordinateur qui héberge Inko.
router.get   ('/admin/dossiers',              auth.authRequired, adminRequired, pasDepuisUnAppareil, Dossiers.liste);
router.post  ('/admin/dossiers',              auth.authRequired, adminRequired, pasDepuisUnAppareil, writeLimiter, schema({ chemin: T.texte(1024).requis() }), Dossiers.ajouter);
router.post  ('/admin/dossiers/:id/analyser', auth.authRequired, adminRequired, pasDepuisUnAppareil, writeLimiter, schema({}), Dossiers.analyser);
router.delete('/admin/dossiers/:id',          auth.authRequired, adminRequired, pasDepuisUnAppareil, Dossiers.retirer);
// CPT-05 : ouvertes, sur invitation ou fermées ; liens d'invitation à usage unique.
router.get   ('/admin/inscriptions',          auth.authRequired, adminRequired, Inscriptions.lire);
router.put   ('/admin/inscriptions',          auth.authRequired, adminRequired, writeLimiter, schema({ mode: T.parmi(['ouvertes', 'invitation', 'fermees']).requis() }), Inscriptions.regler);
router.post  ('/admin/invitations',           auth.authRequired, adminRequired, writeLimiter, schema({ note: T.texte(80), jours: T.entier(1, 30) }), Inscriptions.inviter);
router.delete('/admin/invitations/:id',       auth.authRequired, adminRequired, writeLimiter, Inscriptions.retirer);
router.get   ('/admin/reports',               auth.authRequired, adminRequired, Admin.listReports);
router.post  ('/admin/reports/:id/resolve',   auth.authRequired, adminRequired, schema({ action: T.texte(16) }), Admin.resolveReport);

// ── Ratings ─────────────────────────────────────
router.get   ('/ratings/:mangaId',        auth.authOptional, User.getMangaRating);
router.put   ('/ratings/:mangaId',        auth.authRequired, schema({ rating: T.nombre(), scale: T.entier(), review: T.texte(20000) }), User.setMangaRating);
router.delete('/ratings/:mangaId',        auth.authRequired, User.deleteMangaRating);
// ── Journal de lecture : notes personnelles ──
// DEC-08 : le hub relance les recherches enregistrées toutes les heures ;
// `relancer` le lui demande tout de suite. `alerte` sert au téléphone qui
// lit sans hub et relance lui-même : ses trouvailles arrivent ici ensuite.
router.post  ('/me/recherches/alerte',    auth.authRequired, writeLimiter, schema({ nom: T.texte(80).requis(), nombre: T.entier(1, 500).requis(), lien: T.texte(1000).requis(), exemples: T.liste(T.texte(255), 3) }), Reco.alerteRecherche);
router.post  ('/me/recherches/relancer',  auth.authRequired, writeLimiter, schema({}), Reco.relancerRecherches);
// SOC-04 : recommander une série à un membre du foyer.
router.get   ('/me/foyer',                auth.authRequired, Reco.foyer);
// SOC-07 : réagir à une planche ; le foyer ne le voit qu'après l'avoir lue.
router.get   ('/me/reactions',            auth.authRequired, Reactions.lire);
// SOC-08 : la même page sur deux écrans. En mémoire, rien en base.
const ADeux = require('../controllers/lecture-a-deux.controller');
router.post  ('/me/a-deux',                 auth.authRequired, writeLimiter, schema({ mangaId: T.id().requis(), source: T.texte(64), chapitre: T.ou(T.id(), T.texte(191)).requis(), page: T.entier(1, 5000) }), ADeux.ouvrir);
router.post  ('/me/a-deux/:code/rejoindre', auth.authRequired, authLimiter, schema({}), ADeux.rejoindre);
router.get   ('/me/a-deux/:code',           auth.authRequired, ADeux.attendre);
router.put   ('/me/a-deux/:code',           auth.authRequired, schema({ moi: T.texte(64).requis(), chapitre: T.ou(T.id(), T.texte(191)).requis(), page: T.entier(1, 5000) }), ADeux.aller);
router.delete('/me/a-deux/:code',           auth.authRequired, ADeux.quitter);
router.put   ('/me/reactions',            auth.authRequired, writeLimiter, schema({ mangaId: T.id().requis(), source: T.texte(64), chapitre: T.ou(T.id(), T.texte(191)).requis(), numero: T.nombre(), page: T.entier(0, 5000), reaction: T.texte(16) }), Reactions.poser);
// STA-10 : les mots gardés en lisant, revus à intervalles de plus en plus longs.
// Pas de `writeLimiter` : une révision envoie une réponse par mot, en rafale.
router.get   ('/me/mots',                 auth.authRequired, Mots.lister);
router.post  ('/me/mots',                 auth.authRequired, schema({ mot: T.texte(80).requis(), langue: T.texte(16), definition: T.texte(2000), phrase: T.texte(400), source: T.texte(64), mangaId: T.id(), titre: T.texte(255), chapterId: T.ou(T.id(), T.texte(191)), chapitre: T.nombre(), etape: T.entier(0, 20), du: T.texte(10), jour: T.texte(10) }), Mots.garder);
router.put   ('/me/mots/:langue/:mot',    auth.authRequired, schema({ definition: T.texte(2000).requis() }), Mots.definir);
router.delete('/me/mots/:langue/:mot',    auth.authRequired, Mots.retirer);
router.post  ('/me/mots/:langue/:mot/revoir', auth.authRequired, schema({ reponse: T.parmi(['encore', 'su', 'facile']).requis(), jour: T.texte(10) }), Mots.revoir);
// SOC-06 : l'activité récente du foyer, désactivable par chacun.
router.get   ('/me/foyer/activite',       auth.authRequired, Reco.activiteFoyer);
// SOC-09 : lire la même série au même rythme. Une étape se nomme par le chapitre où elle finit.
const CLUB = { nom: T.texte(80), etapes: T.liste(T.objet(), 200), membres: T.liste(T.entier(1), 30) };
router.get   ('/me/clubs',                auth.authRequired, Clubs.lister);
router.post  ('/me/clubs',                auth.authRequired, writeLimiter, schema({ ...CLUB, mangaId: T.id().requis(), source: T.texte(64), titre: T.texte(255).requis(), cover: T.texte(2048), etapes: CLUB.etapes.requis() }), Clubs.creer);
router.get   ('/me/clubs/:id',            auth.authRequired, Clubs.voir);
router.put   ('/me/clubs/:id',            auth.authRequired, writeLimiter, schema(CLUB), Clubs.modifier);
router.delete('/me/clubs/:id',            auth.authRequired, writeLimiter, Clubs.supprimer);
router.post  ('/me/clubs/:id/reponse',    auth.authRequired, writeLimiter, schema({ accepte: T.booleen().requis() }), Clubs.repondre);
router.put   ('/me/clubs/:id/position',   auth.authRequired, writeLimiter, schema({ chapitre: T.nombre().requis() }), Clubs.situer);
router.delete('/me/clubs/:id/membres/moi', auth.authRequired, writeLimiter, Clubs.quitter);
router.get   ('/me/clubs/:id/etapes/:au/messages', auth.authRequired, Clubs.messages);
router.post  ('/me/clubs/:id/etapes/:au/messages', auth.authRequired, writeLimiter, schema({ texte: T.texte(2000).requis() }), Clubs.ecrire);
router.delete('/me/clubs/:id/messages/:message',   auth.authRequired, writeLimiter, Clubs.effacer);
router.post  ('/me/recommandations',      auth.authRequired, writeLimiter, schema({ destinataire: T.entier(1).requis(), mangaId: T.id().requis(), source: T.texte(64), titre: T.texte(255), cover: T.texte(512), mot: T.texte(280) }), Reco.recommander);
router.get   ('/me/notes',                auth.authRequired, Notes.listNotes);
router.get   ('/me/notes/stats',          auth.authRequired, Notes.notesStats);
router.get   ('/me/journal/activite',     auth.authRequired, Notes.activite);
router.get   ('/me/notes/:id/image',      auth.authRequired, Notes.imageNote);   // STA-08
const NOTE = { body: T.texte(20000), mood: T.texte(32), kind: T.texte(32), image: T.texte(262144) };
router.post  ('/me/notes',                auth.authRequired, schema({ ...NOTE, mangaId: T.id().requis(), source: T.texte(64), mangaTitle: T.texte(1000), cover: T.texte(65536),
    chapterId: T.id(), chapterNum: T.numero(), page: T.nombre() }), Notes.createNote);
router.put   ('/me/notes/:id',            auth.authRequired, schema({ ...NOTE, pinned: T.ou(T.booleen(), T.entier(0, 1)) }), Notes.updateNote);
router.delete('/me/notes/:id',            auth.authRequired, Notes.deleteNote);
// STA-07 : le journal se tient à jour ailleurs. Un dossier du hub se choisit depuis sa machine.
const Ailleurs = require('../lib/journal-ailleurs');
router.get   ('/me/journal/ailleurs',               auth.authRequired, Ailleurs.voir);
router.put   ('/me/journal/ailleurs/dossier',       auth.authRequired, adminRequired, pasDepuisUnAppareil, writeLimiter, schema({ chemin: T.texte(1024).requis() }), Ailleurs.relierDossier);
router.put   ('/me/journal/ailleurs/readwise',      auth.authRequired, relayLimiter, schema({ jeton: T.texte(200).requis(), adresse: T.texte(300) }), Ailleurs.relierReadwise);
router.post  ('/me/journal/ailleurs/:type/envoyer', auth.authRequired, relayLimiter, schema({}), Ailleurs.maintenant);
router.delete('/me/journal/ailleurs/:type',         auth.authRequired, Ailleurs.delier);

router.get   ('/me/ratings',              auth.authRequired, User.getMyRatings);
// FIC-14 : début, fin et relectures d'une série, à côté de la note et de l'avis.
router.get   ('/me/dates-lecture/:mangaId', auth.authRequired, User.getDatesLecture);
router.put   ('/me/dates-lecture/:mangaId', auth.authRequired, writeLimiter, schema({ debut: T.texte(10), fin: T.texte(10), relectures: T.entier(0, 999) }), User.setDatesLecture);
router.delete('/me/dates-lecture/:mangaId', auth.authRequired, writeLimiter, User.deleteDatesLecture);

// ── Settings synchronisés ───────────────────────
router.get   ('/me/settings',             auth.authRequired, User.getSettings);
router.put   ('/me/settings',             auth.authRequired, schema({}), User.setSettings);
// Audit PERF-09 : le cache titre → id AniList vivait dans user_settings.data,
// rechargé À CHAQUE PAGE (7 348 des 8 188 octets du blob, sans éviction).
// Table dédiée, chargée seulement par anilist.js.
router.get   ('/me/anilist-links',        auth.authRequired, User.getAnilistLinks);
router.put   ('/me/anilist-links',        auth.authRequired, schema({}), User.setAnilistLinks);

// ── Données ─────────────────────────────────────
// SUI-01 à SUI-05 : services de suivi (MyAnimeList, MangaUpdates, Kitsu, Shikimori, Bangumi, MangaBaka).
const Suivi = require('../controllers/suivi.controller');
router.get   ('/me/suivi',                            auth.authRequired, Suivi.liste);
router.get   ('/me/suivi/liens',                      auth.authRequired, Suivi.liens);
router.post  ('/me/suivi/retour',                     auth.authRequired, authLimiter, schema({ etat: T.texte(255), code: T.texte(4096) }), Suivi.retour);
router.get   ('/me/suivi/envois',                     auth.authRequired, Suivi.envois);     // SUI-06
router.post  ('/me/suivi/envois/rejouer',             auth.authRequired, writeLimiter, schema({ id: T.entier(1), service: T.texte(32) }), Suivi.rejouer);
router.delete('/me/suivi/envois/:id',                 auth.authRequired, Suivi.retirerEnvoi);
router.post  ('/me/suivi/:service/envoyer',           auth.authRequired, writeLimiter, schema({ series: T.liste(T.objet(), 1000) }), Suivi.envoyer);
router.put   ('/me/suivi/:service/auto',              auth.authRequired, schema({ auto: T.booleen() }), Suivi.regler);
router.post  ('/me/suivi/:service/connecter',         auth.authRequired, authLimiter, schema({ identifiant: T.texte(255), motDePasse: T.texte(1024), jeton: T.texte(8192) }), Suivi.connecter);
router.post  ('/me/suivi/:service/autoriser',         auth.authRequired, schema({ redirection: T.texte(2048), app: T.booleen() }), Suivi.autoriser);
router.delete('/me/suivi/:service',                   auth.authRequired, Suivi.deconnecter);
router.get   ('/me/suivi/:service/chercher',          auth.authRequired, relayLimiter, Suivi.chercher);
router.put   ('/me/suivi/:service/lien',              auth.authRequired, schema({ mangaId: T.id(), source: T.texte(64), distantId: T.ou(T.id(64), T.texte(64)), distantTitre: T.texte(2000) }), Suivi.lier);
router.post  ('/me/suivi/:service/proposer',          auth.authRequired, relayLimiter, schema({ series: T.liste(T.objet(), 1000) }), Suivi.proposer);   // SUI-04
router.post  ('/me/suivi/:service/liens',             auth.authRequired, schema({ liens: T.liste(T.objet(), 1000) }), Suivi.lierEnLot);                // SUI-04
router.get   ('/me/suivi/:service/ecarts',            auth.authRequired, relayLimiter, Suivi.ecarts);     // SUI-05
router.get   ('/me/suivi/:service/liste',             auth.authRequired, relayLimiter, Suivi.listeDistante);
router.get   ('/me/suivi/:service/entree/:distantId', auth.authRequired, relayLimiter, Suivi.lire);
router.put   ('/me/suivi/:service/entree/:distantId', auth.authRequired, relayLimiter, schema({ entree: T.objet() }), Suivi.ecrire);
router.get   ('/suivi/config',                        auth.authRequired, adminRequired, Suivi.config);
router.put   ('/suivi/config/:service',               auth.authRequired, adminRequired, schema({ clientId: T.texte(255), secret: T.texte(1024) }), Suivi.poserConfig);
router.get   ('/me/demenagement/bilan',  auth.authRequired, User.bilanDemenagement);   // SAU-07
router.get   ('/me/export',               auth.authRequired, User.exportData);
router.post  ('/me/import',               auth.authRequired, require('express').json({ limit: '48mb' }), schema({}), User.importData);   // SEC-21 ; 48 Mo depuis que les notes portent des images (STA-08)
router.post  ('/me/clear-history',        auth.authRequired, schema({ days: T.entier(0, 100000) }), User.clearHistory);
// Historique : suppression ciblee et export dedie (audit AMEL-112/113)
router.get   ('/me/history',              auth.authRequired, User.lireHistorique);   // STA-04
router.get   ('/me/history/export',       auth.authRequired, User.exportHistory);
// Sauvegardes : lister, previsualiser, restaurer SON compte (audit AMEL-73)
router.get   ('/me/backups',              auth.authRequired, pasDepuisUnAppareil, User.listBackups);   // SEC-27
router.post  ('/me/backups',              auth.authRequired, adminRequired, pasDepuisUnAppareil, writeLimiter, schema({}), User.creerBackup);   // SAU-05
router.post  ('/me/backups/:file/preview', auth.authRequired, pasDepuisUnAppareil, schema({ passphrase: T.texte(1024) }), User.previewBackup);
router.post  ('/me/backups/:file/verifier', auth.authRequired, adminRequired, pasDepuisUnAppareil, writeLimiter, schema({}), User.verifierBackup);   // SAU-11
// FEA-05 : copie chiffrée sur un WebDAV. Réglage de toute l'instance.
// HUB-07 : où sont les données, et les montrer dans l'explorateur.
const Emplacements = require('../controllers/emplacements.controller');
router.get   ('/app/emplacements',              auth.authRequired, adminRequired, pasDepuisUnAppareil, Emplacements.lire);
router.get   ('/app/emplacements/chiffrement',  auth.authRequired, adminRequired, pasDepuisUnAppareil, Emplacements.chiffrement);
router.post  ('/app/emplacements/:cle/ouvrir',  auth.authRequired, adminRequired, pasDepuisUnAppareil, writeLimiter, schema({}), Emplacements.ouvrir);
// INT-08 : Discord tourne sur l'ordinateur qui héberge Inko, le réglage s'y fait.
const Discord = require('../controllers/presence-discord.controller');
router.get   ('/app/discord',       auth.authRequired, adminRequired, pasDepuisUnAppareil, Discord.lire);
router.put   ('/app/discord',       auth.authRequired, adminRequired, pasDepuisUnAppareil, writeLimiter, schema({ actif: T.booleen().requis(), application: T.texte(40), titre: T.booleen(), langue: T.texte(5) }), Discord.regler);
router.post  ('/app/discord/essai', auth.authRequired, adminRequired, pasDepuisUnAppareil, writeLimiter, schema({}), Discord.essayer);
const Distante = require('../controllers/sauvegarde-distante.controller');
router.get   ('/app/sauvegarde-distante',           auth.authRequired, adminRequired, pasDepuisUnAppareil, Distante.lire);
router.put   ('/app/sauvegarde-distante',           auth.authRequired, adminRequired, pasDepuisUnAppareil, writeLimiter, schema({ type: T.parmi(['webdav', 's3']), compartiment: T.texte(63), region: T.texte(40), dossier: T.texte(255), url: T.texte(2048), utilisateur: T.texte(255), motDePasse: T.texte(1024), phrase: T.texte(1024) }), Distante.regler);
router.delete('/app/sauvegarde-distante',           auth.authRequired, adminRequired, pasDepuisUnAppareil, writeLimiter, Distante.oublier);
router.post  ('/app/sauvegarde-distante/copier',    auth.authRequired, adminRequired, pasDepuisUnAppareil, relayLimiter, schema({}), Distante.copier);
router.post  ('/app/sauvegarde-distante/recuperer', auth.authRequired, adminRequired, pasDepuisUnAppareil, relayLimiter, schema({}), Distante.recuperer);
router.post  ('/me/backups/:file/restore', auth.authRequired, pasDepuisUnAppareil, writeLimiter, schema({ passphrase: T.texte(1024) }), User.restoreBackup);
router.post  ('/me/backups/:file/revenir', auth.authRequired, pasDepuisUnAppareil, writeLimiter, schema({ passphrase: T.texte(500) }), User.revenirBackup);   // SAU-08
router.delete('/me/history/:mangaId',     auth.authRequired, User.deleteHistoryEntry);

router.get   ('/me/events',               auth.authRequired, User.getEvents);
// Le lecteur mesure le temps par tranches de 30 s et verse ici. La route
// manquait : les mesures partaient en 404 depuis toujours.
// `writeLimiter` : une tranche toutes les 30 s par appareil, le plafond
// d'ecriture habituel est largement au-dessus.
router.post  ('/me/temps-lecture',        auth.authRequired, writeLimiter, schema({ secondes: T.nombre(), mangaId: T.texte(191), source: T.texte(64) }), User.ajouterTempsLecture);
router.get   ('/me/temps-lecture',        auth.authRequired, User.getTempsLecture);
// INT-09 : les compteurs d'un tableau de bord, et « en train de lire ».
// Sans titre : un écran dans le salon n'a pas à dire ce qu'on lit.
router.get   ('/me/domotique',            auth.authRequired, require('../controllers/compte/domotique').lireDomotique);
router.get   ('/me/stats',                auth.authRequired, User.getStats);
router.get   ('/me/stats/periode',            auth.authRequired, User.getStatsPeriode);   // STA-02
router.get   ('/me/stats/vitesse',            auth.authRequired, User.getStatsVitesse);   // STA-06
router.get   ('/me/stats/temps-series',       auth.authRequired, User.getStatsTempsSeries);   // STA-03
router.get   ('/me/stats/distribution',       auth.authRequired, User.getStatsDistribution);   // audit AMEL-57
router.get   ('/me/updates',              auth.authRequired, User.checkUpdates);
router.post  ('/me/updates/scan',         auth.authRequired, schema({ scope: T.texte(16), lang: T.texte(255), force: T.booleen() }), User.startUpdatesScan);
router.post  ('/me/categories/rename',    auth.authRequired, schema({ from: T.texte(255), to: T.texte(255) }), User.renameCategory);
router.post  ('/me/categories/delete',    auth.authRequired, schema({ name: T.texte(255) }), User.deleteCategory);
router.post  ('/me/favorites/category-bulk', auth.authRequired, schema({ mangaIds: T.liste(T.id(), 10000), category: T.texte(255) }), User.setCategoryBulk);
router.put   ('/me/sagas',                auth.authRequired, writeLimiter, schema({ nom: T.texte(160), ancien: T.texte(160), series: T.liste(T.id(), 200) }), User.definirSaga);   // BIB-15
// BIB-17 : la collection papier.
router.get   ('/me/tomes',                auth.authRequired, User.getTomes);
router.get   ('/me/tomes/:mangaId',       auth.authRequired, User.getTomesSerie);
router.put   ('/me/tomes/:mangaId',       auth.authRequired, writeLimiter, schema({ source: T.texte(64), title: T.texte(255), cover: T.texte(4096), total: T.entier(0, 999), poser: T.liste(T.objet(), 999), oter: T.liste(T.entier(0, 999), 999) }), User.modifierTomes);
router.post  ('/me/favorites/etiquettes', auth.authRequired, writeLimiter, schema({ mangaIds: T.liste(T.id(), 10000), ajouter: T.liste(T.texte(255), 200), retirer: T.liste(T.texte(255), 200) }), User.setEtiquettesBulk);   // FEA-21
router.get   ('/me/updates/scan',         auth.authRequired, User.getUpdatesScan);
router.delete('/me/updates/scan',         auth.authRequired, User.annulerUpdatesScan);   // UPD-07


module.exports = router;
