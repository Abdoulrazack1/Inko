// @ts-check
// ============================================================
// api.js — Client API Inko (vers backend Node sur /api)
// ============================================================
// Doit être chargé en premier (avant data.js si conservé).
// Expose window.API et émet 'auth:change' / 'api:error' sur window.
// ============================================================
(function () {
    'use strict';

    // Si l'app est servie par le backend Node : même origine — c'est le cas
    // en local (:8088), en Docker direct (:8088→8080) ET derrière un
    // reverse-proxy HTTPS standard (Cloudflare Tunnel, Caddy… port implicite),
    // où le backend sert aussi le frontend (audit S7 : l'ancienne détection
    // « port === 8088 » cassait l'accès distant via tunnel).
    // Seul cas de backend séparé : serveur statique de dev (Live Server & co).
    const DEV_STATIC_PORTS = ['5500', '5501', '5173', '4173', '3000'];
    const SAME_ORIGIN_BACKEND = location.protocol !== 'file:'
        && !DEV_STATIC_PORTS.includes(location.port);

    // ── App mobile : l'API vit sur une AUTRE machine ────────────
    // Dans l'APK, l'interface est embarquée et servie depuis
    // `http://localhost` par la WebView, tandis que l'API tourne sur le hub —
    // le PC ou le NAS de l'utilisateur, à une adresse qu'il configure.
    // `hub.js` est chargé AVANT ce fichier et pose alors `window.INKO_HUB`.
    //
    // Il n'y a pas de valeur par défaut à deviner : une adresse de hub ne se
    // devine pas, et pointer au hasard produirait des erreurs réseau
    // incompréhensibles. Sans hub configuré, `hub.js` affiche son écran de
    // configuration et cette page n'appelle rien.
    const HUB = (typeof window !== 'undefined' && window.INKO_HUB) || null;
    const API_BASE = HUB ? (HUB.replace(/\/+$/, '') + '/api')
        : (SAME_ORIGIN_BACKEND ? '/api' : 'http://localhost:8088/api');

    // ── État courant ──────────────────────────────────────────
    // Audit SEC-06 : le JWT était persisté dans localStorage EN PLUS du cookie
    // httpOnly. Le cookie protège justement du vol par XSS — la copie en
    // localStorage annulait cette protection : toute injection pouvait lire
    // `mh_session` et repartir avec un jeton valide 30 jours.
    //
    // Le cookie suffit dans le cas nominal (même origine : local, Docker,
    // desktop, tunnel HTTPS). Le Bearer n'est nécessaire QUE lorsque le
    // frontend est servi par un serveur statique de dev, sur une autre origine
    // que l'API — c'est déjà ce que détecte SAME_ORIGIN_BACKEND ci-dessus.
    // Dans ce cas seulement, le jeton est gardé EN MÉMOIRE (perdu au
    // rechargement, ce qui est acceptable pour du développement).
    // Dans l'APK, le jeton doit être PERSISTÉ : il vient de l'appairage
    // (audit VIII.5.1), l'app n'a pas de cookie sur cette origine, et le
    // perdre au rechargement obligerait à réappairer à chaque ouverture.
    // Le compromis de SEC-06 — cookie httpOnly plutôt que localStorage —
    // suppose une origine commune ; il ne s'applique pas ici.
    const PERSIST_TOKEN = !SAME_ORIGIN_BACKEND || !!HUB;
    let _user  = null;
    let _token = (typeof window !== 'undefined' && window.INKO_TOKEN) || null;
    try {
        const saved = localStorage.getItem('mh_session');
        if (saved) {
            const o = JSON.parse(saved);
            _user  = o.user  || null;
            // Migration silencieuse : on relit l'ancien jeton une dernière fois
            // pour ne pas déconnecter les sessions existantes, puis on cesse de
            // l'écrire (la réécriture ci-dessous ne le remettra pas).
            // Le jeton d'appareil (APK) prime : il vient de l'appairage et
            // reste valide tant que l'appareil n'est pas révoqué.
            _token = _token || o.token || null;
        }
    } catch (e) { window.MH?.err?.('api.js', e); }

    function persist() {
        try {
            // Sans PC, le profil vit dans moi-local.js : le garder ici ferait croire à un compte.
            if (_user && !_user.local) {
                const payload = PERSIST_TOKEN
                    ? { user: _user, token: _token }
                    : { user: _user };          // le jeton reste en mémoire
                localStorage.setItem('mh_session', JSON.stringify(payload));
            } else {
                localStorage.removeItem('mh_session');
            }
        } catch (e) { window.MH?.err?.('api.js', e); }
        try { window.dispatchEvent(new CustomEvent('auth:change', { detail: { user: _user } })); } catch (e) { window.MH?.err?.('api.js', e); }
    }

    // Nettoie TOUTES les données locales liées au compte (audit DF1) :
    // vie privée sur machine partagée — la déconnexion ne doit pas laisser
    // préférences, miroir bibliothèque, signets, tokens AniList, NSFW…
    // Les profils de l'appareil (CPT-08) ne sont à aucun compte : ils restent.
    // Changer de profil garde aussi le verrou et l'identifiant de l'appareil.
    function clearLocalUserData({ garder = [] } = {}) {
        oublierBase('inko-derniers');   // DL-10
        const reste = new Set([...GARDES_TOUJOURS, ...garder]);
        try {
            for (let i = localStorage.length - 1; i >= 0; i--) {
                const k = localStorage.key(i);
                if (!k || reste.has(k)) continue;
                if (/^(mh_|inko_)/i.test(k) || /anilist|nsfw|userdata|bookmark|mirror|music/i.test(k)) {
                    localStorage.removeItem(k);
                }
            }
        } catch (e) { window.MH?.err?.('api.js', e); }
    }

    function oublierBase(nom) {
        try { window.indexedDB?.deleteDatabase(nom); } catch (e) { /* stockage refusé : rien n'y a été écrit */ }
    }
    // Ce qui dit, sur l'appareil, ce qu'on a lu : les vignettes des planches vues (DEC-12),
    // les chapitres traduits (ROM-16) ou dits par le hub (ROM-15), les personnages (ROM-17).
    function oublierLectures() {
        ['inko-images', 'inko-traductions', 'inko-voix', 'inko-personnages'].forEach(oublierBase);
    }

    // ── CPT-08 : les profils de l'appareil ───────────────────
    const GARDES_APPAREIL = ['inko_verrou', 'inko_appareil'];
    // PLT-11 : une télévision reste une télévision, même quand on change de compte.
    const GARDES_TOUJOURS = ['inko_profils', 'inko_tele', 'inko_tele_vu'];
    function lireProfils() {
        try { const o = JSON.parse(localStorage.getItem('inko_profils') || '{}'); return o && typeof o === 'object' ? o : {}; }
        catch (e) { return {}; }
    }
    function ecrireProfils(maj) {
        try { localStorage.setItem('inko_profils', JSON.stringify({ ...lireProfils(), ...maj })); } catch (e) { /* stockage plein ou refusé */ }
    }
    async function profilsAppel(chemin, corps = {}) {
        const garde = lireProfils();
        const r = await post(chemin, PERSIST_TOKEN ? { ...corps, jetons: garde.jetons || [] } : corps);
        const maj = {};
        if (PERSIST_TOKEN && Array.isArray(r && r.jetons)) maj.jetons = r.jetons;
        if (Array.isArray(r && r.profils)) { maj.n = r.profils.length; maj.local = !!r.localMode; }
        if (Object.keys(maj).length) ecrireProfils(maj);
        return r;
    }
    /** Le profil de cette session est choisi : on ne redemande plus jusqu'à la prochaine ouverture. */
    function profilOuvert({ rafraichir = true } = {}) {
        try { sessionStorage.setItem('inko_profil_ok', '1'); } catch (e) { /* noop */ }
        if (rafraichir) setTimeout(() => window.API?.profils.liste().catch(() => { /* hors ligne */ }), 0);
    }

    // ── Fetch helper ──────────────────────────────────────────
    // Timeout via AbortController : sans ça, un serveur qui ne répond pas
    // fige l'UI indéfiniment (audit API1/DF4, critique).
    const DEFAULT_TIMEOUT = 30000;
    const LENTEUR = 10000;   // au-delà, l'écran propose de réessayer
    // Mode global, ou serie explicitement privee dont l'identifiant apparait
    // dans le chemin ou dans ce qu'on envoie. Passer le drapeau a travers chaque appelant aurait
    // demande de toucher des dizaines de signatures pour le meme resultat.
    function estRequetePrivee(path, corps) {
        const MH = window.MH;
        if (!MH || !MH.isIncognito) return false;
        if (MH.isIncognito()) return true;
        try {
            const s = JSON.parse(sessionStorage.getItem('inko_incognito_series') || '[]');
            if (!s.length) return false;
            const decode = decodeURIComponent(path);
            return s.some(id => decode.includes(id) || (corps && String(corps.mangaId) === id));
        } catch (e) { return false; }
    }

    // Sentinelle : `undefined` et `null` sont des réponses LÉGITIMES d'une
    // API. Sans valeur distincte, « le moteur embarqué ne sait pas répondre »
    // serait confondu avec « il a répondu, et c'est vide ».
    const ABSENT = Symbol('absent');

    /**
     * Sans hub, ce que le téléphone sait lire seul : ses sources (l'aiguillage
     * est dans sources-embarquees.js) et ses fichiers. Rend `ABSENT` sinon.
     */
    async function viaSourcesEmbarquees(method, path, body) {
        const moteur = window.INKO_SOURCES_EMBARQUEES, chemin = String(path).split('?')[0];
        const fl = window.INKO_FICHIERS_LOCAUX;
        // Les fichiers importés, gardés sur l'appareil dans IndexedDB.
        const supp = fl && method === 'DELETE' && /^\/library\/local\/([^/]+)$/.exec(chemin);
        if (supp) return fl.supprimer(decodeURIComponent(supp[1]));
        // SRC-13 : les extensions Mihon que le téléphone fait tourner lui-même.
        if (window.INKO_MIHON && chemin.startsWith('/instance/serveurs/telephone/')) return window.INKO_MIHON.repondre(method, path, body);
        if (!moteur || method !== 'GET') return ABSENT;
        if (fl && chemin === '/library/local') return { items: await fl.lister(), quota: null };   // la forme du hub
        const r = await moteur.repondre(path, HUB && !window.INKO_HORS_LIGNE ? () => request('GET', path, null, { auPc: true }) : null);
        return r === undefined ? ABSENT : r;
    }

    // ── Mode invité : lire sans rien inscrire ───────────────
    //
    // On prête son téléphone. Sans ce mode, les chapitres que l'autre
    // ouvre entrent dans l'historique, déplacent les reprises, comptent
    // dans les statistiques et déclenchent des notifications — et rien
    // ne permet de les démêler après coup.
    //
    // Le filtre est posé ICI, dans l'unique passage par lequel toutes
    // les écritures sortent, et non à chaque appel. Trois endroits
    // écrivent une progression (`chapitre.js`, `lecture.js`,
    // `import-listes.js`) et quatre marquent des chapitres lus : les
    // garder un par un, c'est se préparer à en oublier un au prochain
    // ajout — le défaut de l'étape 2, encore.
    //
    // CE QUE LE MODE N'EMPÊCHE PAS, et c'est délibéré : les favoris,
    // les notes, les réglages. Ce sont des gestes DÉCIDÉS. Ce qu'on
    // bloque, c'est ce que la lecture écrit toute seule dans le dos de
    // celui qui prête son appareil.
    //
    // Le refus est SILENCIEUX et RÉUSSI : l'appelant reçoit une réponse
    // normale. Lever une erreur ferait apparaître « échec de
    // l'enregistrement » à chaque page tournée, et l'invité se demanderait
    // ce qu'il a cassé. Mais rien n'est perdu non plus : la mesure
    // n'avait pas à être prise.
    const ECRITURES_HISTORIQUE = [
        /^\/me\/progress\//,              // reprise de lecture
        /^\/me\/read-chapters/,            // chapitres lus, y compris en masse
        /^\/me\/temps-lecture/,            // temps réellement mesuré
    ];
    function invite() {
        try { return window.Storage?.getPref?.('modeInvite') === true; } catch (e) { return false; }
    }
    function ecritureDHistorique(method, path) {
        if (method === 'GET') return false;
        return ECRITURES_HISTORIQUE.some((re) => re.test(path));
    }

    let _reseauEnPanne = false;
    let _fileReglages = Promise.resolve();   // voir `saveSettings`

    // Un réglage changé juste avant de quitter la page partait… ou pas. S'il
    // ne partait pas, la page suivante relisait l'ancien sur le hub et
    // défaisait le choix, sans rien dire. Tout ce que le hub n'a pas confirmé
    // reste donc noté ici, passe devant ce qu'il renvoie, et repart.
    const CLE_ATTENTE = 'inko_reglages_attente';
    const _ecrits = new Map();   // clé → { v, t } : écrits par cette page
    function attente() {
        try {
            const a = JSON.parse(localStorage.getItem(CLE_ATTENTE) || 'null');
            return a && a.u === (_user?.id ?? null) && a.d && typeof a.d === 'object' ? a.d : {};
        } catch (e) { return {}; }
    }
    function noterAttente(d) {
        try {
            if (Object.keys(d).length) localStorage.setItem(CLE_ATTENTE, JSON.stringify({ u: _user?.id ?? null, d }));
            else localStorage.removeItem(CLE_ATTENTE);
        } catch (e) { /* stockage plein : l'envoi part quand même */ }
    }
    function envoyerReglages(data) {
        const p = _fileReglages.then(() => put('/me/settings', data)).then((r) => { confirmer(data); return r; }, (e) => {
            // Refusé pour de bon : le garder le renverrait à chaque page.
            if (e?.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status)) confirmer(data);
            throw e;
        });
        _fileReglages = p.catch(() => { /* l'appelant reçoit l'erreur */ });
        return p;
    }
    /** Ces valeurs sont arrivées ; celles changées depuis restent à envoyer. */
    function confirmer(data) {
        const d = attente();
        for (const [k, v] of Object.entries(data)) if (JSON.stringify(d[k]) === JSON.stringify(v)) delete d[k];
        noterAttente(d);
    }
    let _repris = false;
    async function lireReglages() {
        const t = Date.now(), avant = attente();
        if (!_repris && Object.keys(avant).length) { _repris = true; envoyerReglages(avant).catch(() => { /* la prochaine page */ }); }
        const r = await get('/me/settings');
        const recents = {};
        for (const [k, e] of _ecrits) if (e.t >= t) recents[k] = e.v;
        return r && typeof r === 'object' ? { ...r, ...avant, ...attente(), ...recents } : r;
    }
    /** @type {string | null} */
    let _sourceDeLaPage = null;   // voir `API.sources.pourLaPage`
    let _sessionPrete = false;   // `API.ready` terminée
    async function request(method, path, body, { timeout = DEFAULT_TIMEOUT, keepalive = false, sansFile = false, apresDemarrage = false, auPc = false } = {}) {
        if (ecritureDHistorique(method, path) && invite()) {
            return { ok: true, invite: true, ignore: path };
        }
        // Audit PERF-02 : toute écriture périme le cache de lectures partagées.
        // Sans ça, « ajouter aux favoris » puis relire la liste dans la seconde
        // qui suit renverrait l'ancienne. On vide tout plutôt que de raisonner
        // par préfixe : une écriture est rare, une lecture périmée est un bug.
        if (method !== 'GET') sharedCache.clear();

        // ── P2.3 : hors ligne, on échoue VITE ───────────────
        // `hub.js` pose `INKO_HORS_LIGNE` quand le hub n'a pas répondu au
        // lancement. Sans ce raccourci, chaque appel attendrait son délai
        // complet : une page en enchaîne trente, et l'application paraîtrait
        // gelée alors qu'elle sait déjà qu'il n'y a personne au bout.
        //
        // Les ÉCRITURES, elles, partent quand même : la file hors-ligne existe
        // pour ça (audit AMEL-79), et une progression de lecture doit pouvoir
        // s'y ranger même quand le hub est éteint.
        // En autonome, le moteur local répond d'abord : « hors ligne » ne
        // concerne que ce qui DOIT partir vers le PC (traité plus bas).
        if (window.INKO_HORS_LIGNE && method === 'GET' && !window.INKO_AUTONOME) {
            const e = new Error('Hors ligne — le serveur n’est pas joignable.');
            e.network = true; e.horsLigne = true;
            throw e;
        }
        // Une requête partie avant la fin de la session automatique peut
        // revenir en 401 : on la rejoue une fois la session ouverte (voir
        // plus bas, `!res.ok`).
        const avantSession = !_sessionPrete;

        // ── Mode autonome : aucun hub n'a jamais été connecté ──
        //
        // Distinct de « hors ligne », qui veut dire « un hub existe mais ne
        // répond pas ». Ici il n'y en a pas, et il n'y en aura pas tant que
        // l'utilisateur n'en connecte pas un — ce qui est un choix légitime,
        // pas une panne.
        //
        // Sans ce raccourci, `API_BASE` vaut `http://localhost:8088/api` :
        // une adresse qui n'existe pas sur un téléphone. Chaque appel
        // attendrait son délai complet, et une page qui en enchaîne trente
        // paraîtrait gelée. L'application aurait l'air CASSÉE là où elle est
        // simplement non connectée.
        //
        // Les écritures échouent aussi : sans hub, il n'y a pas de compte
        // distant où ranger quoi que ce soit, et la file hors-ligne rejouerait
        // vers un serveur qui n'a jamais existé.
        if (window.INKO_AUTONOME) {
            // Ce que le téléphone sait faire SEUL passe par le moteur
            // embarqué. Le reste (synchronisation, sources qui scrapent du
            // HTML) n'a pas de sens sans hub et échoue vite, avec un message
            // qui dit quoi faire.
            const local = auPc ? ABSENT : await viaSourcesEmbarquees(method, path, body);
            if (local !== ABSENT) return local;

            // Les données PERSONNELLES vivent sur l'appareil : favoris,
            // progression, notes, listes, réglages. Contrairement au reste,
            // les ÉCRITURES comptent ici — mettre en favori sans hub doit
            // marcher, sinon l'application ne garde rien de ce qu'on fait.
            const moi = window.INKO_MOI_LOCAL;
            if (moi) {
                const r = moi.repondre(method, path, body);
                if (r !== moi.ABSENT) return r;
            }

            // Local d'abord, PC en renfort (modèle Spotify, voir synchro.js) :
            // ce que le téléphone ne sait pas faire seul part vers le PC appairé,
            // s'il répond. Sinon, on le dit clairement.
            if (!HUB || window.INKO_HORS_LIGNE) {
                const e = new Error(HUB
                    ? 'Ton PC ne répond pas — cette fonction revient dès qu’il est joignable.'
                    : 'Disponible avec un PC connecté — Paramètres → Ton PC.');
                e.network = true; e.autonome = true;
                throw e;
            }
        }

        const ctrl  = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeout);
        // DS-02 : une lecture ordinaire qui traîne se signale ; celles dont le
        // délai est long (recherche de mises à jour…) sont lentes par nature.
        const alerte = method === 'GET' && timeout <= DEFAULT_TIMEOUT
            ? setTimeout(() => { try { window.dispatchEvent(new CustomEvent('api:lent')); } catch (_) { /* noop */ } }, LENTEUR) : null;
        const opts = {
            method,
            credentials: /** @type {RequestCredentials} */ ('include'),
            headers: { 'Accept': 'application/json' },
            signal: ctrl.signal,
            // keepalive : la requête survit à la navigation (audit N52/N53 —
            // sauvegarde de progression / marquage lu au moment de quitter la page)
            keepalive,
        };
        if (_token) opts.headers['Authorization'] = `Bearer ${_token}`;
        if (body)   { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
        // Audit AMEL-107 : la table `events` alimente le flux d'activité et le
        // profil — c'est une trace, et elle était écrite même en lecture
        // privée puisque le serveur ignorait tout du mode. L'en-tête le lui
        // dit. Le geste demandé (ajouter un favori, poser un statut) est
        // toujours exécuté : seule sa trace dans l'historique est omise.
        if (method !== 'GET' && estRequetePrivee(path, body)) opts.headers['X-Inko-Private'] = '1';
        // FEA-04 : chaque écriture dit de quel client elle vient ; le serveur
        // le note dans l'origine de l'événement (DAT-02), le journal le rend.
        if (method !== 'GET') opts.headers['X-Inko-Client'] = window.Capacitor?.isNativePlatform?.() ? 'android' : (window.__TAURI__ ? 'bureau' : 'web');

        let res;
        try {
            res = await fetch(API_BASE + path, opts);
        } catch (e) {
            const err = new Error(e && e.name === 'AbortError'
                ? 'Délai dépassé — le serveur met trop de temps à répondre.'
                : 'Connexion impossible — vérifie ta connexion réseau.');
            err.status = 0; err.network = true; _reseauEnPanne = true;
            err.delai = !!(e && e.name === 'AbortError');
            // Audit BUG-04 : mémorise la dernière erreur pour que l'UI puisse
            // distinguer « pas de session » de « serveur/base en panne ».
            try { (window.MH = window.MH || /** @type {any} */ ({})).lastApiError = err; } catch (_) { /* noop */ }
            // Audit M8 : les écritures de lecture faites hors-ligne (marquer
            // lu, progression) étaient simplement perdues — elles sont
            // désormais mises en file et rejouées au retour du réseau.
            // sansFile : la rejouée de la file elle-même — elle doit échouer
            // franchement pour que l'entrée reste en file, pas s'y remettre.
            const gardee = sansFile ? null : queueOffline(method, path, body);
            if (gardee && gardee.resout) return enAttente();   // DAT-20
            try { window.dispatchEvent(new CustomEvent('api:error', { detail: err })); } catch (_) { window.MH?.err?.('api.js', _); }
            throw err;
        } finally {
            clearTimeout(timer); clearTimeout(alerte);
        }
        // ROB-01 : un portail Wi-Fi d'hôtel ou un proxy répond 200 avec sa
        // propre page HTML. Le corps illisible devenait `null`, rendu comme un
        // SUCCÈS : sept pages plantaient alors sur « Cannot read properties of
        // null ». Une réponse réussie qui n'est pas du JSON est une erreur de
        // réseau, et se traite comme telle (file hors ligne comprise).
        if (res.ok && res.status !== 204 && res.headers && typeof res.headers.get === 'function'
            && !/json/i.test(res.headers.get('content-type') || '')) {
            const err = new Error('Réponse inattendue : un portail Wi-Fi ou un proxy s’interpose peut-être. Ouvre une page web pour te connecter au réseau, puis réessaie.');
            err.status = 0; err.network = true; _reseauEnPanne = true; err.portail = true;
            try { (window.MH = window.MH || /** @type {any} */ ({})).lastApiError = err; } catch (_) { /* noop */ }
            // sansFile : la rejouée de la file elle-même — elle doit échouer
            // franchement pour que l'entrée reste en file, pas s'y remettre.
            const gardee = sansFile ? null : queueOffline(method, path, body);
            if (gardee && gardee.resout) return enAttente();   // DAT-20
            try { window.dispatchEvent(new CustomEvent('api:error', { detail: err })); } catch (_) { window.MH?.err?.('api.js', _); }
            throw err;
        }
        // Le serveur répond de nouveau après une panne réseau : l'écran peut
        // retirer son bandeau (HL-SILENCE), la file repart.
        if (_reseauEnPanne) {
            _reseauEnPanne = false;
            try { window.dispatchEvent(new CustomEvent('api:retour')); } catch (_) { /* noop */ }
            setTimeout(flushOfflineQueue, 500);
        }
        let data = null;
        try { data = await res.json(); } catch (e) { data = null; }

        if (!res.ok) {
            // Au chargement, la page peut demander ses données avant que la
            // session automatique (`API.ready`) ait posé son cookie : la
            // réponse est alors « Non authentifié », alors que la session
            // arrive quelques millisecondes plus tard. Un geste fait trop tôt
            // (ajouter aux favoris dès l'ouverture) échouait ainsi au hasard.
            // On attend la session, puis on rejoue la requête une seule fois.
            if (res.status === 401 && avantSession && !apresDemarrage && !/^\/auth\//.test(path) && API.ready) {
                const ok = await API.ready.catch(() => false);
                if (ok) return request(method, path, body, { timeout, keepalive, sansFile, apresDemarrage: true });
            }
            const err = new Error(data?.error || `HTTP ${res.status}`);
            err.status = res.status;
            err.retryAfter = +(res.headers?.get?.('Retry-After') || 0) || 0; err.data = data;
            // API-08 : la référence de la requête dans le journal du hub.
            err.rid = res.headers?.get?.('X-Request-Id') || data?.rid || null;
            // Réponse du service worker quand le réseau manque : c'est une
            // coupure, à traiter comme telle (bandeau, réessai, retour).
            if (res.status === 503 && data && data.horsLigne) { err.network = true; _reseauEnPanne = true; }
            // Audit BUG-04 : un 5xx (base morte) ne doit pas être présenté
            // comme une session expirée.
            try { (window.MH = window.MH || /** @type {any} */ ({})).lastApiError = err; } catch (_) { /* noop */ }
            // Si token Inko invalide → déconnecte.
            // (Les 401 de services tiers liés — AniList, etc. — répondent 424,
            //  on ne purge donc la session que sur un vrai rejet d'auth Inko.)
            if (res.status === 401 && _token) {
                _user = null; _token = null; persist();
            }
            try { window.dispatchEvent(new CustomEvent('api:error', { detail: err })); } catch (e) { window.MH?.err?.('api.js', e); }
            throw err;
        }
        return data;
    }

    // GET avec un réessai automatique (audit DF9) : uniquement les lectures
    // (idempotentes) et uniquement sur erreur réseau ou 5xx — jamais sur 4xx.
    //
    // Source qui dit « trop de requêtes » : le serveur l'a mise en pause. On
    // attend et on réessaie (3 s, 6 s, 10 s) au lieu d'afficher une impasse,
    // et on le signale (`api:retry`) pour que l'écran dise ce qui se passe.
    const LIMITEE = /limit|saturée|trop de requ|too many/i;
    async function getWithRetry(p) {
        try { return await request('GET', p); }
        catch (e) {
            if (LIMITEE.test(e.message || '') && e.status >= 500) {
                let derniere = e;
                for (const [i, attente] of [3000, 6000, 10000].entries()) {
                    try { window.dispatchEvent(new CustomEvent('api:retry', { detail: { path: p, attente, tentative: i + 1 } })); } catch (_) { /* noop */ }
                    await new Promise(r => setTimeout(r, attente));
                    try { return await request('GET', p); }
                    catch (e2) { derniere = e2; if (!LIMITEE.test(e2.message || '')) throw e2; }
                }
                throw derniere;
            }
            // DS-02 : trente secondes d'attente ne se doublent pas en silence.
            if (e.delai) throw e;
            if (e.network || (e.status >= 500 && e.status <= 599)) {
                await new Promise(r => setTimeout(r, 800));
                return request('GET', p);
            }
            throw e;
        }
    }

    /**
     * La réponse, si elle contient bien les listes attendues ; une erreur
     * sinon. Un hub d'une autre version ou un relais peut répondre 200 avec
     * autre chose : sans ce contrôle, la page plantait sur `.map` et restait
     * sur ses squelettes. Une erreur, elle, s'affiche avec « Réessayer ».
     * Sans clé, c'est la réponse elle-même qui doit être une liste.
     */
    async function avecListes(demande, ...cles) {
        const r = await demande;
        if (cles.length ? cles.every((c) => Array.isArray(r?.[c])) : Array.isArray(r)) return r;
        throw Object.assign(new Error('Le hub a répondu autre chose que prévu. Mets-le à jour s’il est plus ancien que cette application.'), { forme: true });
    }

    // ── Lectures partagées (audit PERF-02) ───────────────────
    // Mesuré sur l'accueil : 39 appels /api, dont /me/progress ×4,
    // /me/notifications/unread ×3, /me/favorites ×2, /health ×2. Personne ne
    // les demandait deux fois « exprès » : global.js (en-tête, cloche, avatar)
    // et le script de page interrogent les mêmes ressources sans se connaître,
    // et rien ne les met en commun. Le problème n'est donc pas sur l'accueil,
    // il est ici — chaque page le reproduit à sa façon.
    //
    // Ces routes sont des lectures idempotentes et propres à l'utilisateur :
    // deux demandes à quelques centaines de ms d'intervalle ont, par
    // construction, la même réponse. On coalesce donc les appels concurrents
    // sur une seule requête réseau, et on garde le résultat pendant une fenêtre
    // très courte pour couvrir les appels séquentiels du chargement de page.
    //
    // Volontairement PAS mis en commun : /sources/*/mangas/* (dépend d'une
    // source tierce et peut être long), les recherches (paramétrées), et tout
    // ce qui n'est pas un GET.
    const SHARED_GET = [
        /^\/me\/favorites$/,
        /^\/me\/progress$/,
        /^\/me\/settings$/,
        /^\/me\/stats$/,
        /^\/me\/notifications\/unread$/,
        /^\/sources$/,
        /^\/health$/,
    ];
    const SHARED_TTL = 3000;
    const sharedCache = new Map();   // chemin → { at, promise }

    // Les appelants reçoivent une COPIE : plusieurs modules partagent désormais
    // la même réponse, et il suffirait qu'un seul trie ou filtre le tableau
    // en place pour corrompre la vue des autres — un bug qui ne se manifeste
    // qu'en présence de deux consommateurs, donc quasi introuvable.
    const copy = (d) => {
        if (d == null || typeof d !== 'object') return d;
        try { return structuredClone(d); }
        catch (e) { try { return JSON.parse(JSON.stringify(d)); } catch (_) { return d; } }
    };

    function getShared(p) {
        const hit = sharedCache.get(p);
        if (hit && (Date.now() - hit.at) < SHARED_TTL) return hit.promise.then(copy);
        const promise = getWithRetry(p);
        sharedCache.set(p, { at: Date.now(), promise });
        // Un échec ne doit pas être resservi pendant 3 s : on le retire aussitôt
        // pour que le prochain appelant retente vraiment.
        promise.catch(() => {
            if (sharedCache.get(p)?.promise === promise) sharedCache.delete(p);
        });
        return promise.then(copy);
    }

    // ── DL-10 : serveur éteint, montrer ce qu'on savait ──────
    // Les lectures personnelles laissent une copie sur l'appareil, reprise
    // quand le serveur ne répond pas (derniers.js). Pas en mode autonome : là,
    // les données vivent déjà sur le téléphone. Aucune route de compte
    // (sessions, jetons, clés, réglages) n'est dans cette liste.
    const A_GARDER = /^\/me\/(favorites|library|progress|history|read-chapters|lists|notes|notes\/stats|bookmarks|mots|tomes|events|ratings|temps-lecture|stats|stats\/[a-z-]+)$/;
    const derniers = () => window.MH.charger('assets/js/derniers.js').then(() => window.MHDerniers);
    let _rangees = false;
    async function avecCopie(p, demande) {
        const compte = _user?.id;
        if (window.INKO_AUTONOME || !window.indexedDB || !A_GARDER.test(p.split('?')[0])) return demande;
        let r;
        try { r = await demande; }
        catch (e) {
            if (!e.network || compte == null || !window.MH?.charger) throw e;
            const c = await derniers().then((d) => d.reprendre(compte, p, readQueue())).catch(() => null);
            if (!c) throw e;
            try { window.dispatchEvent(new CustomEvent('api:copie', { detail: { le: c.le } })); } catch (_) { /* noop */ }
            return c.d;
        }
        if (_user && window.MH?.auRepos) {
            const d = copy(r), id = _user.id;   // les pages retouchent leur réponse
            window.MH.auRepos(() => derniers().then(async (m) => {
                if (_user?.id !== id) return;   // déconnecté entre-temps
                await m.garder(id, p, d);
                if (!_rangees) { _rangees = true; await m.ranger(); }
            }).catch(() => { /* stockage plein ou refusé : rien à reprendre, c'est tout */ }));
        }
        return r;
    }

    const get  = (p)       => avecCopie(p, SHARED_GET.some(re => re.test(p.split('?')[0])) ? getShared(p) : getWithRetry(p));
    const post = (p, body) => request('POST', p, body);
    const put  = (p, body) => request('PUT', p, body);
    const del  = (p)       => request('DELETE', p);
    const jourLocal = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const cheminMot = (m) => `/me/mots/${encodeURIComponent(m.langue)}/${encodeURIComponent(m.mot)}`;

    // ── File offline → online (audit M8) ─────────────────────
    // Seules les écritures de lecture, idempotentes et rejouables sans
    // risque, sont mises en file : progression (PUT écrase), marquage lu
    // (INSERT IGNORE côté serveur). Rejouées dans l'ordre au retour du
    // réseau ; entrées > 7 jours abandonnées ; file bornée à 200.
    const OFFLINE_KEY = 'inko_offline_queue_v1';
    // DAT-20 : réseau coupé, cinq gestes — seuls progression et chapitres lus
    // revenaient. Suivre, retirer, classer, poser un signet ou écrire une
    // note étaient perdus, et l'écran affichait une erreur (le cœur se
    // dé-cochait). Ces écritures sont désormais gardées elles aussi :
    // chacune est rejouable (PUT écrase ; ajout et retrait d'un favori ou
    // d'un signet sont idempotents côté serveur). `resout` : l'appel rend
    // `{ ok: true, enAttente: true }` au lieu d'échouer, pour que l'écran
    // garde le geste au lieu de l'annuler. La progression et les chapitres
    // lus gardent leur comportement d'origine (l'appelant gère déjà l'échec).
    const OFFLINE_OK = [
        { method: 'PUT',    re: /^\/me\/progress\// },
        { method: 'POST',   re: /^\/me\/read-chapters(\/bulk)?$/ },
        { method: 'POST',   re: /^\/me\/favorites$/, resout: true },
        { method: 'DELETE', re: /^\/me\/favorites\/[^/]+$/, resout: true },
        { method: 'PUT',    re: /^\/me\/favorites\/[^/]+\/category$/, resout: true },
        { method: 'PUT',    re: /^\/me\/library\/[^/]+$/, resout: true },
        { method: 'POST',   re: /^\/me\/bookmarks$/, resout: true },
        { method: 'DELETE', re: /^\/me\/bookmarks\/[^/]+\/[^/]+$/, resout: true },
        { method: 'POST',   re: /^\/me\/notes$/, resout: true },
        { method: 'PUT',    re: /^\/me\/notes\/[^/]+$/, resout: true },
        { method: 'DELETE', re: /^\/me\/notes\/[^/]+$/, resout: true },
        { method: 'POST',   re: /^\/me\/mots$/, resout: true },
        // DL-10 : ranger une série dans une liste, ou l'en sortir.
        { method: 'POST',   re: /^\/me\/lists\/\d+\/items$/, resout: true },
        { method: 'DELETE', re: /^\/me\/lists\/\d+\/items\/[^/]+$/, resout: true },
    ];
    function readQueue() {
        try { return JSON.parse(localStorage.getItem(OFFLINE_KEY) || '[]'); }
        catch (e) { return []; }
    }
    function writeQueue(q) {
        try { localStorage.setItem(OFFLINE_KEY, JSON.stringify(q.slice(-200))); }
        catch (e) { window.MH?.err?.('api.js', e); }
    }
    // Œuvre visée par un ajout ou un retrait, d'un favori ou d'une liste : le
    // retrait la porte dans l'adresse, l'ajout dans le corps. Les deux gestes
    // contraires rendent la même clé.
    const viseParAjout = (e) => {
        const m = /^(\/me\/(?:favorites|lists\/\d+\/items))(?:\/([^/]+))?$/.exec(e.path);
        if (!m || !(m[2] ? e.method === 'DELETE' : e.method === 'POST')) return null;
        return m[1] + '|' + (m[2] ? decodeURIComponent(m[2]) : String(e.body?.mangaId ?? ''));
    };
    /** @returns {null|{resout:boolean}} la règle appliquée, ou null si rien n'est gardé */
    function queueOffline(method, path, body) {
        const regle = OFFLINE_OK.find(r => r.method === method && r.re.test(path));
        if (!regle) return null;
        const q = readQueue();
        // DL-10 : une note écrite hors ligne n'a pas encore de numéro. La
        // corriger ou l'effacer change ce qui attend de partir, rien d'autre.
        const enFile = /^\/me\/notes\/attente-(\d+)$/.exec(path);
        if (enFile) {
            writeQueue(q.filter(e => method !== 'DELETE' || String(e.at) !== enFile[1])
                .map(e => (String(e.at) === enFile[1] ? { ...e, body: { ...e.body, ...body } } : e)));
            return { resout: true };
        }
        const entree = { method, path, body, at: Date.now() };
        const cible = viseParAjout(entree);
        // Une seule entrée par adresse écrasée (PUT, DELETE : la dernière
        // gagne) ; pour un favori, le geste contraire encore en attente
        // s'efface — suivre puis retirer hors ligne ne rejoue que le retrait.
        const filtered = q.filter(e => {
            if ((method === 'PUT' || method === 'DELETE') && e.method === method && e.path === path) return false;
            if (cible != null && viseParAjout(e) === cible) return false;
            return true;
        });
        filtered.push(entree);
        writeQueue(filtered);
        // Dès qu'il y a quelque chose à envoyer, on surveille le retour du hub.
        surveillerFile();
        return { resout: !!regle.resout };
    }
    /** Ce que rend un appel gardé pour plus tard — et ce que l'écran en dit. */
    let _dernierAvisFile = 0;
    function enAttente() {
        if (Date.now() - _dernierAvisFile > 8000) {
            _dernierAvisFile = Date.now();
            try { window.MH?.toast?.('Hors ligne : c’est noté, ce sera envoyé au retour du réseau.'); } catch (_) { /* noop */ }
        }
        return { ok: true, enAttente: true };
    }
    let _flushing = false;
    async function flushOfflineQueue() {
        // `navigator.onLine` MENT : il dit « en ligne » dès qu'une interface
        // réseau est active. Sur un téléphone connecté au Wi-Fi mais loin de la
        // maison, il vaut `true` alors que le hub est injoignable — on partait
        // donc vider la file dans le vide.
        //
        // Il reste utile dans un sens : `false` signifie vraiment hors ligne.
        // On garde donc ce court-circuit, et on ajoute le nôtre.
        if (_flushing || !navigator.onLine || (!_token && !_user)) return;   // session par cookie aussi
        if (window.INKO_HORS_LIGNE) return;
        const q = readQueue().filter(e => Date.now() - e.at < 7 * 86400000);
        if (!q.length) { writeQueue([]); return; }
        _flushing = true;
        const remaining = [];
        for (const e of q) {
            try { await request(e.method, e.path, e.body, { sansFile: true }); }
            catch (err) {
                if (err.network) { remaining.push(e); }   // toujours hors-ligne : on garde
                // erreur applicative (4xx/5xx) : on abandonne l'entrée (pas de boucle)
            }
        }
        writeQueue(remaining);
        _flushing = false;
        if (q.length > remaining.length) {
            window.MH?.toast?.(`${q.length - remaining.length} action(s) hors-ligne synchronisée(s)`);
        }
    }
    window.addEventListener('online', () => setTimeout(flushOfflineQueue, 1500));
    setTimeout(flushOfflineQueue, 4000);   // rattrapage au chargement de page

    // ── P2.4 : le hub qui REVIENT ───────────────────────────
    // La file ne se vidait qu'à l'événement `online` et au chargement de page.
    // Or le cas courant n'est ni l'un ni l'autre : on lit dans le train, on
    // rentre, le téléphone rejoint le Wi-Fi de la maison — `online` n'est pas
    // réémis (il n'a jamais été à `false`, le Wi-Fi du train marchait), et
    // aucune page n'est rechargée puisque l'app est déjà ouverte.
    //
    // La progression restait alors en attente jusqu'à la prochaine ouverture,
    // et l'utilisateur retrouvait sa bibliothèque en retard sans comprendre.
    //
    // On repique donc périodiquement, mais SEULEMENT s'il y a quelque chose à
    // envoyer : une app qui interroge le réseau toutes les minutes sans raison
    // est une app qui vide la batterie.
    let _minuteurFile = null;
    function surveillerFile() {
        if (_minuteurFile) return;
        _minuteurFile = setInterval(async () => {
            if (!readQueue().length) { clearInterval(_minuteurFile); _minuteurFile = null; return; }
            if (window.INKO_HORS_LIGNE) {
                // Le hub était injoignable au lancement : on retente une fois
                // de le joindre avant de renoncer pour ce tour.
                try {
                    const r = await fetch(API_BASE + '/health', { cache: 'no-store' });
                    if (r.ok) window.INKO_HORS_LIGNE = false;
                } catch (e) { return; }
            }
            flushOfflineQueue();
        }, 60_000);
    }
    // Démarré seulement quand une écriture est mise en attente : sans file, pas
    // de minuteur du tout. (`queueOffline` l'appelle ; voir plus haut.)
    if (readQueue().length) setTimeout(surveillerFile, 8000);

    // ── Proxy de couvertures ──────────────────────────────────
    // Réécrit vers /api/img (cache serveur + bon Referer + compat Cloudflare)
    // UNIQUEMENT les hôtes lents ou protégés (sources de romans). Les hôtes
    // manga rapides (MangaDex, WeebCentral) chargent en direct via HTTP/2,
    // c'est plus rapide qu'un détour serveur. Les data:/URLs locales passent.
    // « inko.invalid » : une image d'un serveur de la maison, que seul le hub sait traduire (mes-serveurs.js).
    const PROXY_HOSTS = ['inko.invalid', 'chireads.com', 'novelfull.com', 'royalroad.com', 'royalroadcdn.com', 'sushiscan.fr', 'sushiscan.net'];
    function shouldProxy(u) {
        try {
            const h = new URL(u).hostname;
            return PROXY_HOSTS.some(d => h === d || h.endsWith('.' + d));
        } catch (e) { return false; }
    }
    // Identifiant de CET appareil (navigateur ou application), tiré une fois
    // et gardé : le serveur range la position de lecture par appareil. Un
    // téléphone appairé est déjà reconnu par son jeton ; l'identifiant sert
    // aux navigateurs.
    function idAppareil() {
        try {
            let id = localStorage.getItem('inko_appareil');
            if (!id) {
                id = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + '-' + crypto.getRandomValues(new Uint32Array(2)).join(''));
                localStorage.setItem('inko_appareil', id);
            }
            return id;
        } catch (e) { return null; }
    }

    function proxyCover(u) {
        if (!u || typeof u !== 'string') return u;
        // Mode autonome : `API_BASE` désigne un hub qui n'existe pas. Une
        // couverture réécrite vers lui ne chargerait jamais — la grille
        // s'afficherait entièrement grise, ce qui ressemble à un catalogue
        // vide plutôt qu'à une image manquante. On sert donc l'URL d'origine :
        // le proxy existe pour le Referer et le cache du hub, deux choses qui
        // n'ont pas de sens sans hub.
        // Sauf l'image d'un serveur du PC, qu'aucune autre adresse ne sert.
        const duPc = HUB && /^https:\/\/[^/]+\.inko\.invalid\//.test(u);
        if (!duPc && window.INKO_AUTONOME) return u;
        if (u.startsWith('data:') || u.startsWith('/')) return u;
        if (!/^https?:\/\//i.test(u)) return u;
        if (u.indexOf('/api/img?') !== -1) return u; // déjà proxifié
        return shouldProxy(u) ? API_BASE + '/img?u=' + encodeURIComponent(u) : u;
    }
    function mapManga(m) {
        if (m && typeof m === 'object') {
            ['cover', 'coverLarge', 'coverThumb'].forEach(k => { if (m[k]) m[k] = proxyCover(m[k]); });
        }
        return m;
    }
    // Les genres d'une fiche chargée, gardés pour le profil de recommandation
    // (reco-tags.js). Une fiche seulement — pas les listes de résultats : on
    // veut les genres de ce qu'on a OUVERT, et pas cent écritures par page.
    function garderSerie(cle, source, id, valeur) {
        try {
            const c = new Map(Object.entries(JSON.parse(localStorage.getItem(cle) || '{}') || {}));
            const k = `${source || ''}|${id}`;
            c.delete(k);
            c.set(k, valeur);
            localStorage.setItem(cle, JSON.stringify(Object.fromEntries([...c].slice(-400))));
        } catch (e) { /* stockage plein ou bloqué : on s'en passe */ }
    }
    // MBW-11 : une série dont tous les chapitres sont chez l'éditeur (`externes`).
    // On le retient quatorze jours, pour le dire avant d'ouvrir la fiche.
    const VU_AILLEURS = 'inko_chez_editeur', JOUR = 864e5;
    function noterAilleurs(d, source, id) {
        if (d && Array.isArray(d.results) && d.externes !== undefined) garderSerie(VU_AILLEURS, source, id, [d.results.length ? 0 : Number(d.externes) || 0, Math.floor(Date.now() / JOUR)]);
        return d;
    }
    function noterTagsSerie(m, source) {
        if (!m?.id) return m;
        const garder = (cle, valeur) => garderSerie(cle, source, m.id, valeur);
        if (Array.isArray(m.tags) && m.tags.length) garder('inko_tags_series', m.tags.slice(0, 12).map(String));
        // STA-03 : l'auteur, pour le temps de lecture par auteur.
        if (typeof m.author === 'string' && m.author.trim()) garder('inko_auteurs_series', m.author.trim().slice(0, 120));
        return m;
    }
    function mapMangaPage(d) {
        if (d && Array.isArray(d.results)) d.results.forEach(mapManga);
        if (d && Array.isArray(d.groups))  d.groups.forEach(g => (g.items || []).forEach(mapManga));
        return d;
    }

    // ── API publique ──────────────────────────────────────────
    const API = {
        get base()   { return API_BASE; },
        oublierLectures,
        /**
         * Une page telle qu'un AUTRE appareil l'ouvre. Dans l'application,
         * `location` ne mène qu'au téléphone lui-même : le lien part du PC
         * connecté, et sans PC il n'y en a pas (chaîne vide).
         */
        lien(chemin = location.pathname.split('/').pop() + location.search + location.hash) {
            const racine = window.INKO_AUTONOME ? window.INKO_HUB && window.INKO_HUB.replace(/\/*$/, '/') : new URL('.', location.href);
            return racine ? new URL(chemin, racine).href : '';
        },
        // Audit AMEL-79 : la file d'ecritures hors-ligne existait mais restait
        // INVISIBLE. Marquer des chapitres lus sans reseau semblait ne rien
        // faire, et rien ne disait si c'etait finalement parti. Une ecriture
        // en attente qu'on ne voit pas est indistinguable d'une ecriture
        // perdue — l'utilisateur refait le geste, ou renonce.
        offlineQueue() {
            return readQueue().map(e => ({
                method: e.method, path: e.path, at: e.at,
                // Le chemin brut ne parle pas : on en tire ce que l'action VEUT dire.
                label: /read-chapters/.test(e.path) ? 'Chapitre marque lu'
                    : /progress/.test(e.path) ? 'Progression de lecture'
                        : /favorites/.test(e.path) ? 'Favori'
                            : /library/.test(e.path) ? 'Statut de suivi'
                                : /ratings/.test(e.path) ? 'Note'
                                    : e.path,
            }));
        },
        flushOffline() { return flushOfflineQueue(); },
        get user()   { return _user; },
        get token()  { return _token; },
        isLoggedIn() { return !!_user; },

        // Audit PERF-02 : /health était appelé par deux `fetch()` bruts dans
        // global.js (bandeau de mise à jour, bandeau de repli base) qui
        // court-circuitaient api.js — donc ni réessai, ni mise en commun.
        // Exposé ici, il bénéficie du cache partagé et n'est plus demandé
        // qu'une fois par chargement.
        health: () => get('/health'),
        // Sante de l'instance (audit AMEL-116) : /health repond par oui/non,
        // celui-ci dit depuis quand, avec quoi, et si les sauvegardes tournent.
        instance: () => get('/instance'),
        reparerInstance: () => request('POST', '/instance/reparer', {}, { timeout: 90000 }),
        // API-08 : les dernières lignes du journal du hub (administrateur).
        journalHub: ({ n = 100, niveau = 'debug' } = {}) =>
            get(`/instance/journal?n=${encodeURIComponent(n)}&niveau=${encodeURIComponent(niveau)}`),
        // HUB-09 : les plantages du hub, gardés sur sa machine (administrateur).
        plantagesHub: () => get('/instance/plantages'),
        effacerPlantagesHub: () => request('DELETE', '/instance/plantages'),
        // CNF-06 : les hôtes que le hub contacte, et l'interrupteur par hôte (administrateur).
        sorties: () => get('/instance/sorties'),
        couperHote: (hote, coupe) => put('/instance/sorties/' + encodeURIComponent(hote), { coupe: !!coupe }),
        // CNF-07 : proxy, réseau par source et DNS chiffré (administrateur).
        ficheEdition: (titre) => get('/fiche/edition?titre=' + encodeURIComponent(titre || '')),   // FIC-11
        /** Ce qui monte et ce qui commence, et les œuvres adaptées d'une saison (DEC-10). */
        tendances: (genre) => avecListes(get('/tendances' + (genre ? '?genre=' + encodeURIComponent(genre) : '')), 'montent', 'nouvelles'),
        parcours: () => avecListes(get('/parcours'), 'parcours'),
        parcoursCouvertures: (id) => get(`/parcours/${encodeURIComponent(id)}/couvertures`),
        tendancesSaison: (saison, annee) => avecListes(get(`/tendances/saison?saison=${encodeURIComponent(saison)}&annee=${encodeURIComponent(annee)}`), 'oeuvres'),
        /** Des fiches possibles pour un livre importé (FMT-09) : { propositions, muets }. */
        ficheProposees: (titre, livre) => get(`/fiche/propositions?titre=${encodeURIComponent(titre || '')}${livre ? '&livre=1' : ''}`),
        ficheProposeeDetail: (service, id) => get(`/fiche/propositions/detail?service=${encodeURIComponent(service)}&id=${encodeURIComponent(id)}`),
        // ROM-16 : les moteurs du hub ; les trois derniers pour l'administrateur.
        moteurs: {
            ouverts: () => get('/moteurs'), traduire: (d) => post('/traduire', d), lire: (d) => request('POST', '/lire-texte', d, { sansFile: true, timeout: 60000 }), lister: () => get('/instance/moteurs').then((r) => r.moteurs),
            regler: (type, d) => put('/instance/moteurs/' + type, d), retirer: (type) => del('/instance/moteurs/' + type),
        },
        // DEC-11 : chercher par l'histoire.
        sens: { etat: () => get('/recherche-sens'), chercher: (q) => post('/recherche-sens', { q }), preparer: () => post('/instance/recherche-sens', {}), arreter: () => post('/instance/recherche-sens', { arreter: true }) },
        ficheCouvertures: ({ source, id, titre }) => get(`/fiche/couvertures?source=${encodeURIComponent(source || '')}&id=${encodeURIComponent(id || '')}&titre=${encodeURIComponent(titre || '')}`),   // FIC-12
        reseau: () => get('/instance/reseau'),
        enregistrerReseau: (r) => put('/instance/reseau', r),

        // ── Auth ──
        auth: {
            async register({ username, email, password, invitation }) {
                const r = await post('/auth/register', { username, email, password, ...(invitation ? { invitation } : {}) });
                _user = r.user; _token = r.token; persist();
                profilOuvert();
                return r;
            },
            async login({ email, password, code }) {
                // CPT-12 : `code`, si la double authentification est active.
                const r = await post('/auth/login', { email, password, ...(code ? { code: String(code) } : {}) });
                _user = r.user; _token = r.token; persist();
                profilOuvert();
                return r;
            },
            providers() { return get('/auth/providers'); },
            // CPT-05 : faut-il une invitation, et celle du lien vaut-elle encore ?
            inscriptions(invitation) { return get('/auth/inscriptions' + (invitation ? '?invitation=' + encodeURIComponent(invitation) : '')); },
            // Sessions actives, revocables une a une (audit AMEL-69)
            sessions()            { return get('/auth/sessions'); },
            revokeSession(id)     { return del('/auth/sessions/' + encodeURIComponent(id)); },
            revokeOthers()        { return del('/auth/sessions/others'); },
            connexions()          { return get('/auth/connexions'); },   // CPT-16
            // Force du mot de passe, evaluee par le MEME code que la
            // validation serveur (audit AMEL-70) : un indicateur qui a sa
            // propre regle finit par contredire celle qui decide vraiment.
            passwordStrength(password, meta = {}) {
                return post('/auth/password-strength', { password, ...meta });
            },
            // CPT-13 : la clé d'accès remplace l'adresse, le mot de passe et le code.
            cleOptions() { return post('/auth/cle-acces/options', {}); },
            async cleEntrer(reponse) {
                const r = await post('/auth/cle-acces', reponse);
                _user = r.user; _token = r.token; persist();
                profilOuvert();
                return r;
            },
            // CPT-17 : le fournisseur d'identité du foyer.
            oidcDepart(retour) { return post('/auth/oidc/depart', retour ? { retour } : {}); },
            async oidcTerminer(code) {
                const r = await post('/auth/oidc/terminer', code ? { code } : {});
                if (r.user) { _user = r.user; _token = r.token; persist(); profilOuvert(); }
                return r;
            },
            async google(credential) {
                const r = await post('/auth/google', { credential });
                _user = r.user; _token = r.token; persist();
                profilOuvert();
                return r;
            },
            googleConfig()            { return get('/auth/google-config'); },
            setGoogleConfig(clientId) { return put('/auth/google-config', { clientId }); },
            async logout() {
                try { await post('/auth/logout'); } catch (e) { window.MH?.err?.('api.js', e); }
                _user = null; _token = null;
                clearLocalUserData();   // vie privée : purge les données locales du compte
                oublierLectures();
                persist();
                try { sessionStorage.removeItem('inko_profil_ok'); } catch (e) { /* noop */ }
                await API.profils.liste().catch(() => { /* hors ligne : le compte reste estimé */ });
                // P3.5 : le widget d'écran d'accueil fait partie des données
                // du compte. Sans cette remise à zéro, l'écran d'accueil
                // continuerait d'annoncer la série d'un compte quitté — à la
                // vue de quiconque regarde le téléphone.
                window.INKO_NATIF?.widgets?.oublier();
            },
            async me() {
                try {
                    const r = await get('/auth/me');
                    _user = r.user; persist();
                    return r.user;
                } catch (e) { return null; }
            },
            // Mode local (façon Mihon) : session automatique sur le compte
            // propriétaire, aucun écran de connexion.
            async local() {
                const r = await post('/auth/local');
                _user = r.user; _token = r.token; persist();
                return r;
            },
            async requestReset(email)   { return post('/auth/forgot', { email }); },
            async resetPassword(payload){ return post('/auth/reset',  payload); },
            async changePassword(payload) {
                const r = await put('/auth/password', payload);
                // L'ancien jeton vient d'être révoqué avec toutes les sessions.
                if (r && r.token) { _token = r.token; persist(); }
                return r;
            },
            async updateProfile(payload) {
                const r = await put('/auth/profile', payload);
                if (r.user) { _user = r.user; persist(); }
                return r;
            },
            // CPT-14 : photo de profil (adresse data: déjà recadrée), ou retour à la lettre.
            async definirPhoto(image) {
                const r = await put('/me/photo', { image });
                if (r.user) { _user = { ..._user, photo: r.user.photo }; persist(); }
                return r;
            },
            async retirerPhoto() {
                const r = await del('/me/photo');
                if (_user) { _user = { ..._user, photo: null }; persist(); }
                return r;
            },
            async deleteAccount(password) {
                const r = await post('/auth/delete', { password });
                _user = null; _token = null; persist();
                return r;
            },
            /** L'image à montrer : une adresse du hub, ou la photo gardée sur le téléphone. */
            photoDe: (photo) => (/^data:image\//.test(photo) ? photo : API_BASE + photo),
            validateEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email || ''); },
        },

        // ── CPT-08 : profils ouverts sur cet appareil (« Qui lit ? ») ──
        // Sans cookie (application, autre origine), les jetons garés vivent
        // ici, à côté du jeton actif, et voyagent dans le corps des requêtes.
        profils: {
            async liste()      { return avecListes(profilsAppel('/auth/profils'), 'profils'); },
            async garder() {
                const r = await profilsAppel('/auth/profils/garder');
                _user = null; _token = null;
                clearLocalUserData({ garder: GARDES_APPAREIL });
                persist();
                try { sessionStorage.removeItem('inko_profil_ok'); } catch (e) { /* noop */ }
                window.INKO_NATIF?.widgets?.oublier();
                return r;
            },
            async choisir(id, code) {
                const avant = _user && _user.id;
                const r = await profilsAppel('/auth/profils/choisir', code ? { id, code } : { id });
                if (r.local) return r;   // sans PC : profils-seul.js a déjà tout rangé
                if (avant !== r.user.id) {
                    clearLocalUserData({ garder: GARDES_APPAREIL });
                    window.INKO_NATIF?.widgets?.oublier();
                }
                _user = r.user; _token = r.token; persist();
                profilOuvert({ rafraichir: false });
                return r;
            },
            async oublier(id, code) { return profilsAppel('/auth/profils/oublier', code ? { id, code } : { id }); },
            /** { n, demander } : ce que l'appareil sait sans appeler le serveur. */
            local() { return lireProfils(); },
            demander(oui) { ecrireProfils({ demander: !!oui }); },
        },

        // ── Sources (extensions installées) ──
        sources: {
            // Normalise la reponse : le hub rend un tableau, mais une
            // version anterieure du moteur embarque rendait
            // `{ sources, current }`. Un appelant qui recoit l'objet plante
            // sur `.filter`. Le contrat est fixe ICI, une fois, plutot que
            // reverifie dans chacune des six pages qui appellent.
            list: () => get('/sources').then(r =>
                Array.isArray(r) ? r : (Array.isArray(r?.sources) ? r.sources : [])),
            uninstall:  (id) => post('/extensions/' + encodeURIComponent(id) + '/uninstall'),
            reinstall:  (id) => post('/extensions/' + encodeURIComponent(id) + '/reinstall'),
            uninstalled:()   => get('/extensions/uninstalled'),
            // SRC-04 : réglages propres à une source.
            reglages:          (id) => get('/extensions/' + encodeURIComponent(id) + '/reglages'),
            enregistrerReglages: (id, v) => put('/extensions/' + encodeURIComponent(id) + '/reglages', v),
            // Titres de Gutenberg gardés sur le hub (FEA-10).
            catalogue:            () => get('/catalogue-local'),
            telechargerCatalogue: () => post('/catalogue-local'),
            supprimerCatalogue:   () => del('/catalogue-local'),
            // Source active : préférence locale, défaut = WeebCentral
            // (pages des titres populaires lisibles, contrairement à MangaDex
            //  qui en licencie beaucoup en externalUrl). Modifiable via /sources.
            get current() {
                let choisie = _sourceDeLaPage;
                try { choisie = choisie || localStorage.getItem('mh_source'); } catch (e) { /* stockage refusé */ }

                // ── Mode autonome : la source doit être interrogeable ──
                //
                // Sans hub, seules les sources EMBARQUÉES répondent. Le défaut
                // historique (`weebcentral`) lit des pages web, que son site
                // refuse souvent à un téléphone : sans choix, c'est MangaDex.
                // Rendu tel quel, chaque appel partait vers
                // `/sources/weebcentral/…`, que le téléphone ne sait pas
                // servir — et TOUTE l'application échouait avec « Aucun
                // ordinateur connecté », y compris le catalogue.
                //
                // Mesuré : `API.mangas.popular()` rejetait alors qu'un moteur
                // MangaDex fonctionnel était chargé juste à côté.
                //
                // On corrige ICI plutôt que dans le routeur : là-bas, servir
                // MangaDex pour une demande WeebCentral rendrait les données
                // d'un AUTRE catalogue sous l'identifiant demandé — le défaut
                // exact que l'audit a relevé sous BUG-01.
                const moteur = window.INKO_SOURCES_EMBARQUEES;
                // MOB-15 : la source d'une série ouverte ne change pas en route, et
                // une source que seul le PC a reste la sienne tant qu'il répond.
                // La remplacer cherchait la série sur MangaDex.
                if (window.INKO_AUTONOME && moteur && !(choisie && (moteur.connait(choisie) || choisie === new URLSearchParams(location.search).get('source')
                    || (window.INKO_HUB && !window.INKO_HORS_LIGNE)))) {
                    return moteur.defaut.id;
                }
                return choisie || 'weebcentral';
            },
            /** La source d'une fiche ou d'un chapitre ouvert : elle vaut pour cette page, sans
             *  remplacer celle choisie au catalogue. @param {string} id */
            pourLaPage(id) { _sourceDeLaPage = id || null; },
            set current(id) {
                _sourceDeLaPage = null;
                try {
                    if (id) localStorage.setItem('mh_source', id);
                    else    localStorage.removeItem('mh_source');
                    window.dispatchEvent(new CustomEvent('source:change', { detail: { id } }));
                } catch (e) { window.MH?.err?.('api.js', e); }
            },
            // Mises à jour des extensions (modèle Mihon)
            checkUpdates: ()      => get('/extensions/updates'),
            /** SRC-03 : le journal des versions d'une extension. */
            versions:     (id)    => get('/extensions/' + encodeURIComponent(id) + '/versions'),
            update:       (ids)   => post('/extensions/update', { ids: ids || null }),
            // SRC-02 : dépôts d'extensions tiers (administrateur)
            depots:        ()                  => get('/extensions/depots'),
            depotApercu:   (url)               => post('/extensions/depots/apercu', { url }),
            depotAjouter:  (url, empreinteCle) => post('/extensions/depots', { url, empreinteCle }),
            depotRetirer:  (url)               => post('/extensions/depots/retirer', { url }),
            // SRC-12 : Komga, Kavita, Suwayomi (administrateur)
            serveurs:         ()  => get('/instance/serveurs').then((r) => r.serveurs || []),
            serveurEssayer:   (s) => post('/instance/serveurs/essai', s),
            serveurAjouter:   (s) => post('/instance/serveurs', s),
            serveurRetirer:   (id) => del('/instance/serveurs/' + encodeURIComponent(id)),
            // SRC-13 : les extensions Mihon, par Suwayomi (administrateur)
            moteurMihon:       ()               => get('/instance/moteur-mihon'),
            moteurMihonAction: (action)         => post('/instance/moteur-mihon', { action }),
            extensionsDe:      (id, frais)      => request('GET', '/instance/serveurs/' + encodeURIComponent(id) + '/extensions' + (frais ? '?frais=1' : ''), null, { timeout: 200000 }),
            extensionsAgir:    (id, ids, action, langues) => request('POST', '/instance/serveurs/' + encodeURIComponent(id) + '/extensions', { ids, action, langues }, { timeout: 200000, sansFile: true }),
            extensionsDepot:   (id, url, retirer) => request('POST', '/instance/serveurs/' + encodeURIComponent(id) + '/depots', { url, retirer: !!retirer }, { timeout: 200000, sansFile: true }),
            // Test de connectivité d'une source + santé globale
            test:         (id)    => get('/extensions/' + encodeURIComponent(id) + '/test'),
            // Essayer une source sur UNE serie, sans l'activer : la chaine
            // complete, etape par etape. `test` ne dit que « ca repond ».
            bacASable:    (id, requete = '') =>
                post('/extensions/' + encodeURIComponent(id) + '/bac-a-sable', { requete }),
            // Journal des derniers appels d'une source (audit AMEL-68)
            log:          (id, limit = 20) =>
                get('/extensions/' + encodeURIComponent(id) + '/log?limit=' + limit),
            // Audit AMEL-66 : `defaultSource()` codait en dur weebcentral puis
            // sushiscan. L'ordre de preference est une habitude de lecture,
            // propre a chacun — il vit donc chez le client, qui l'applique au
            // choix de la source initiale et a l'ordre affiche.
            get order() {
                try { return JSON.parse(localStorage.getItem('mh_source_order') || '[]'); }
                catch (e) { return []; }
            },
            set order(ids) {
                try { localStorage.setItem('mh_source_order', JSON.stringify(ids || [])); }
                catch (e) { window.MH?.err?.('api.js', e); }
            },
            // Trie une liste de sources selon la preference, les inconnues a la
            // suite dans leur ordre d'origine : installer une extension ne doit
            // pas la faire disparaitre au fond parce qu'elle n'est pas classee.
            sortByPreference(list) {
                const ord = API.sources.order;
                if (!ord.length) return list;
                const rang = new Map(ord.map((id, i) => [id, i]));
                return [...list].sort((a, b) =>
                    (rang.has(a.id) ? rang.get(a.id) : 1e9) - (rang.has(b.id) ? rang.get(b.id) : 1e9));
            },
            /** Chapitres à lire chez l'éditeur quand Inko n'en a aucun ; 0 s'il en a ; null si on ne sait pas. */
            ailleurs(source, id) {
                try {
                    const [n, jour] = JSON.parse(localStorage.getItem(VU_AILLEURS) || '{}')[`${source}|${id}`] || [];
                    return jour > Date.now() / JOUR - 14 ? n : null;
                } catch (e) { return null; }
            },
            health:       ()      => avecListes(get('/extensions/health')),
            // SRC-11 : le contrôle quotidien, et le relancer (administrateur).
            controle:       ()    => get('/extensions/controle'),
            controleLancer: ()    => post('/extensions/controle', {}),
        },

        // ── Mangas (public, route automatiquement selon la source courante) ──
        mangas: {
            // BIB-09 : posé par sources-liees.js sur la fiche et les lecteurs ; les
            // autres sources de la série y complètent ou remplacent la sienne.
            _relais: null,
            _qs(params)        {
                // Les tableaux deviennent des clés répétées (?status=a&status=b),
                // ce qui permet de combiner plusieurs valeurs d'un même filtre.
                const sp = new URLSearchParams();
                Object.entries(params || {}).forEach(([k, v]) => {
                    if (Array.isArray(v)) v.forEach(x => { if (x != null && x !== '') sp.append(k, x); });
                    else if (v != null && v !== '') sp.append(k, v);
                });
                const s = sp.toString(); return s ? '?' + s : '';
            },
            _prefix()          { const id = API.sources.current; return id ? `/sources/${encodeURIComponent(id)}` : ''; },
            search:   (params = {}) => get(API.mangas._prefix() + '/mangas/search'  + API.mangas._qs(params)).then(mapMangaPage),
            // limit : 12 par défaut (aperçu), plus généreux sur recherche.html (audit N38)
            searchAll:(q, limit = 12, { fond = false } = {}) => get('/search-all?q=' + encodeURIComponent(q || '') + '&limit=' + limit + (fond ? '&prio=low' : '')).then(mapMangaPage),
            popular:  (params = {}) => get(API.mangas._prefix() + '/mangas/popular' + API.mangas._qs(params)).then(mapMangaPage),
            latest:   (params = {}) => get(API.mangas._prefix() + '/mangas/latest'  + API.mangas._qs(params)).then(mapMangaPage),
            // Variantes ciblant une source précise (catalogue « Toutes les sources »)
            popularFor:(source, params = {}) => get('/sources/' + encodeURIComponent(source) + '/mangas/popular' + API.mangas._qs(params)).then(mapMangaPage),
            searchFor: (source, params = {}) => get('/sources/' + encodeURIComponent(source) + '/mangas/search'  + API.mangas._qs(params)).then(mapMangaPage),
            tags:     ()            => get(API.mangas._prefix() + '/mangas/tags'),
            // `source` optionnel : sans lui on interroge la source COURANTE, ce
            // qui est faux dès qu'on résout une œuvre lue ailleurs (stats,
            // historique). Omis, le comportement d'origine est conservé.
            get:      (id, source)  => {
                const d = get((source ? '/sources/' + encodeURIComponent(source) : API.mangas._prefix())
                    + `/mangas/${encodeURIComponent(id)}`).then(mapManga).then(m => noterTagsSerie(m, source || API.sources.current));
                return source || !API.mangas._relais ? d : API.mangas._relais.fiche(d, API.sources.current, id);
            },
            // BUG-01 : sans `source`, l'URL partait SANS préfixe et le serveur
            // appliquait la source courante. Mesuré pendant l'audit : 14
            // requêtes avec un identifiant étranger à la source appelée, dont
            // `/api/sources/weebcentral/mangas/2701` — 2701 est l'identifiant
            // de Moby Dick chez Project Gutenberg. Le serveur répondait 200
            // avec une fiche VIDE (BUG-02), donc rien ne signalait la faute :
            // un roman ouvrait le lecteur d'images, d'où la « page blanche ».
            //
            // On refuse désormais d'envoyer la requête. Ne rien afficher est
            // honnête ; afficher l'œuvre d'un autre catalogue ne l'est pas.
            // Les six appelants passent tous par `allSettled` ou un `catch`.
            getFrom:  (source, id)  => (source
                ? get(`/sources/${encodeURIComponent(source)}/mangas/${encodeURIComponent(id)}`).then(mapManga).then(m => noterTagsSerie(m, source))
                : Promise.reject(new Error(`source inconnue pour « ${id} » — requête non envoyée (BUG-01)`))),
            chapters: (id, params={}) => {
                const src = API.sources.current;
                const d = get(API.mangas._prefix() + `/mangas/${encodeURIComponent(id)}/chapters` + API.mangas._qs(params)).then((r) => noterAilleurs(r, src, id));
                return API.mangas._relais ? API.mangas._relais.chapitres(d, API.sources.current, id, params) : d;
            },
            // Même défaut que `getFrom`, mêmes conséquences : demander les
            // chapitres d'une série à un catalogue qui ne la contient pas.
            chaptersFor: (source, id, params={}) => (source
                ? get(`/sources/${encodeURIComponent(source)}/mangas/${encodeURIComponent(id)}/chapters` + API.mangas._qs(params)).then((r) => noterAilleurs(r, source, id))
                : Promise.reject(new Error(`source inconnue pour « ${id} » — requête non envoyée (BUG-01)`))),
            // BIB-09 : « @weebcentral~01J… » se demande à WeebCentral, quelle que soit la source de la série.
            _chapitre: (chapterId)  => {
                const m = /^@([\w-]+)~([\s\S]+)$/.exec(String(chapterId));
                return (m ? '/sources/' + encodeURIComponent(m[1]) : API.mangas._prefix()) + '/chapters/' + encodeURIComponent(m ? m[2] : chapterId);
            },
            pages:    (chapterId)   => get(API.mangas._chapitre(chapterId) + '/pages'),
            // Les pages d'un chapitre chez une source PRÉCISE (comparaison de
            // traductions : deux sources ouvertes en même temps).
            pagesFor: (source, chapterId) => (source
                ? get(`/sources/${encodeURIComponent(source)}/chapters/${encodeURIComponent(chapterId)}/pages`)
                : Promise.reject(new Error(`source inconnue pour « ${chapterId} » — requête non envoyée (BUG-01)`))),
            text:     (chapterId)   => get(API.mangas._chapitre(chapterId) + '/text'),
        },

        // ── User data (auth required) ──
        me: {
            /** @returns {Promise<Favori[]>} */
            favorites:        ()           => get('/me/favorites').then(a => {
                (a || []).forEach(f => {
                    if (f.cover) f.cover = proxyCover(f.cover);
                    if (!f.perso) return;
                    // BIB-07/08 : on affiche la fiche personnelle ; le titre de la
                    // source reste à portée, c'est lui que les sources connaissent.
                    if (f.perso.cover) f.perso.cover = proxyCover(f.perso.cover);
                    f.titreSource = f.title; f.coverSource = f.cover;
                    f.title = f.perso.title || f.title;
                    f.cover = f.perso.cover || f.cover;
                });
                // Rafraîchit le miroir hors-ligne à CHAQUE fetch (audit DF3 :
                // sinon inko_lib_mirror reste périmé après ajout/suppression).
                try { window.Storage?.cacheLibrary?.(a); } catch (e) { window.MH?.err?.('api.js', e); }
                return a;
            }),
            addFavorite:      (mangaId, meta = {}) => post('/me/favorites', {
                mangaId,
                source: meta.source || API.sources.current || 'mangadex',
                title:  meta.title || null,
                cover:  meta.cover || null,
            }),
            removeFavorite:   (mangaId)    => del('/me/favorites/' + encodeURIComponent(mangaId)),
            // Retrait en lot : atomique et annulable (corbeille de 30 jours,
            // audit DAT-03). `confirmer` redit le nombre attendu. La sauvegarde
            // préalable peut prendre du temps sur une grosse instance.
            removeFavorites:  (mangaIds)   => request('POST', '/me/favorites/bulk-remove',
                { mangaIds, confirmer: new Set(mangaIds.map(String)).size }, { timeout: 120000 }),
            corbeille:        ()           => get('/me/favorites/corbeille'),
            restaurerCorbeille: (corps)    => post('/me/favorites/corbeille/restaurer', corps),
            // Complète le titre ou la couverture MANQUANTS d'un favori (COV-02).
            completerFavori:  (mangaId, fiche) => put('/me/favorites/' + encodeURIComponent(mangaId) + '/meta', fiche),
            definirPerso:     (mangaId, fiche) => put('/me/favorites/' + encodeURIComponent(mangaId) + '/perso', fiche).then(r => {
                if (r?.perso?.cover) r.perso.cover = proxyCover(r.perso.cover);
                return r;
            }),
            // BIB-09 : la même série sur d'autres sources ; remplace la liste.
            definirSources:   (mangaId, sources) => put('/me/favorites/' + encodeURIComponent(mangaId) + '/sources', { sources }),
            reparerCouvertures: (mangaIds) => request('POST', '/me/favorites/reparer-couvertures', { mangaIds }, { timeout: 90000 }),
            // BIB-15 : une saga, ses séries dans l'ordre ; une liste vide la défait.
            definirSaga:      (nom, series, ancien) => put('/me/sagas', { nom, series, ...(ancien ? { ancien } : {}) }),
            // BIB-17 : la collection papier.
            tomes:            ()           => get('/me/tomes').then((l) => l.map((s) => ({ ...s, cover: proxyCover(s.cover) }))),
            tomesSerie:       (mangaId)    => get('/me/tomes/' + encodeURIComponent(mangaId)),
            modifierTomes:    (mangaId, d) => put('/me/tomes/' + encodeURIComponent(mangaId), d),
            setCategory:      (mangaId, payload) => put('/me/favorites/' + encodeURIComponent(mangaId) + '/category', payload),
            // BIB-20 : archiver (true) ou rendre (false) une série.
            archiverFavori:   (mangaId, archive) => put('/me/favorites/' + encodeURIComponent(mangaId) + '/archive', { archive: !!archive }),
            // BIB-21 : un rappel par série, { jours } ou { chapitres }.
            // SOC-04 : recommander une série à un membre du foyer.
            // DEC-08 : une recherche enregistrée a des nouveautés.
            alerteRecherche:  (payload)    => post('/me/recherches/alerte', payload),
            relancerRecherches: ()         => post('/me/recherches/relancer', {}),
            foyer:            ()           => get('/me/foyer'),
            activiteFoyer:    ()           => get('/me/foyer/activite'),   // SOC-06
            // SOC-09 : les clubs de lecture. Une étape se nomme par le chapitre où elle finit.
            clubs:            ()           => get('/me/clubs'),
            club:             (id)         => get(`/me/clubs/${id}`),
            creerClub:        (payload)    => post('/me/clubs', payload),
            changerClub:      (id, payload) => put(`/me/clubs/${id}`, payload),
            supprimerClub:    (id)         => del(`/me/clubs/${id}`),
            repondreClub:     (id, accepte) => post(`/me/clubs/${id}/reponse`, { accepte }),
            situerClub:       (id, chapitre) => put(`/me/clubs/${id}/position`, { chapitre }),
            quitterClub:      (id)         => del(`/me/clubs/${id}/membres/moi`),
            motsDuClub:       (id, au, quandMeme) => get(`/me/clubs/${id}/etapes/${au}/messages${quandMeme ? '?quandMeme=1' : ''}`),
            ecrireAuClub:     (id, au, texte) => post(`/me/clubs/${id}/etapes/${au}/messages`, { texte }),
            effacerMotDuClub: (id, mot)    => del(`/me/clubs/${id}/messages/${mot}`),
            reactions:        (q)          => get('/me/reactions?' + new URLSearchParams(q)),   // SOC-07
            reagir:           (payload)    => put('/me/reactions', payload),
            // STA-10 : les mots gardés en lisant. `jour` : la date du lecteur, pas celle du serveur.
            mots:             ()           => get('/me/mots'),
            garderMot:        (payload)    => post('/me/mots', { jour: jourLocal(), ...payload }),
            definirMot:       (m, definition) => put(cheminMot(m), { definition }),
            revoirMot:        (m, reponse) => post(cheminMot(m) + '/revoir', { reponse, jour: jourLocal() }),
            retirerMot:       (m)          => del(cheminMot(m)),
            recommander:      (payload)    => post('/me/recommandations', payload),
            definirRappel:    (mangaId, choix) => put('/me/favorites/' + encodeURIComponent(mangaId) + '/rappel', choix),
            retirerRappel:    (mangaId) => del('/me/favorites/' + encodeURIComponent(mangaId) + '/rappel'),
            // opts : string (lang, rétro-compat) ou { lang, scope: 'active'|'all', manga }
            updates: (opts) => {
                const o = typeof opts === 'string' ? { lang: opts } : (opts || {});
                const sp = new URLSearchParams();
                if (o.lang)  sp.set('lang', o.lang);
                if (o.scope) sp.set('scope', o.scope);
                if (o.manga) sp.set('manga', o.manga);
                const qs = sp.toString();
                // Timeout long (3 min) : un scan de bibliothèque interroge toutes
                // les sources de scraping (SushiScan/Cloudflare…) et dépasse
                // facilement le défaut de 30 s → ne plus afficher « serveur trop
                // long » alors que le scan travaille encore.
                return request('GET', '/me/updates' + (qs ? '?' + qs : ''), null, { timeout: 180000 }).then(d => {
                    (d && d.updates  || []).forEach(u => { if (u.cover) u.cover = proxyCover(u.cover); });
                    (d && d.failures || []).forEach(u => { if (u.cover) u.cover = proxyCover(u.cover); });
                    return d;
                });
            },

            // Scan complet en tâche de fond : lance (ou rejoint) le scan serveur,
            // relit l'avancement chaque seconde et rend le même format que
            // updates(). `onProgress({ faits, total })` alimente la barre.
            scanUpdates: async (opts = {}, onProgress) => {
                const corps = { lang: opts.lang || 'fr,en', scope: opts.scope || 'active', force: !!opts.force };
                let job = await request('POST', '/me/updates/scan', corps);
                const debut = Date.now();
                // ── L'attente recule au lieu de marteler ──
                //
                // L'intervalle etait fixe a une seconde. Mesure sur un
                // chargement d'accueil : le scan dure 26 s, et ces 26
                // interrogations representaient 26 des 63 requetes de la page
                // — presque la moitie, pour une seule barre de progression.
                //
                // Les premieres restent rapprochees : un scan court doit
                // rendre la main tout de suite. Au-dela, l'attente croit
                // jusqu'a cinq secondes, parce qu'une barre qui avance par
                // paliers de cinq secondes sur une minute de travail se lit
                // exactement aussi bien, et coute trois fois moins.
                const ATTENTE_MIN = 1000, ATTENTE_MAX = 5000, CROISSANCE = 1.4;
                let attente = ATTENTE_MIN;
                while (job && job.etat === 'en_cours') {
                    try { onProgress?.({ faits: job.faits || 0, total: job.total || 0 }); } catch (e) { /* UI fautive */ }
                    if (Date.now() - debut > 15 * 60 * 1000) throw new Error('La vérification prend trop de temps');
                    await new Promise(r => setTimeout(r, attente));
                    attente = Math.min(ATTENTE_MAX, Math.round(attente * CROISSANCE));
                    job = await request('GET', '/me/updates/scan');
                }
                if (job?.erreur) throw new Error(job.erreur);
                (job && job.updates  || []).forEach(u => { if (u.cover) u.cover = proxyCover(u.cover); });
                (job && job.failures || []).forEach(u => { if (u.cover) u.cover = proxyCover(u.cover); });
                return job || { updates: [], failures: [] };
            },

            // UPD-07 : arrêter le scan en cours (les séries déjà en vol finissent).
            annulerScan:      ()           => request('DELETE', '/me/updates/scan'),
            renameCategory:   (from, to)   => request('POST', '/me/categories/rename', { from, to }),
            deleteCategory:   (name)       => request('POST', '/me/categories/delete', { name }),
            setCategoryBulk:  (mangaIds, category) => request('POST', '/me/favorites/category-bulk', { mangaIds, category }),
            // FEA-21 : ajoute et retire des étiquettes sur une sélection.
            etiquettes:       (mangaIds, ajouter = [], retirer = []) => request('POST', '/me/favorites/etiquettes', { mangaIds, ajouter, retirer }),

            library:          ()           => get('/me/library'),
            setLibrary:       (mangaId, status, rating) =>
                put('/me/library/' + encodeURIComponent(mangaId), { status, rating }),

            progress:         ()           => get('/me/progress'),
            // keepalive : survivent à une navigation immédiate (audit N52/N53)
            // `clientAt` : instant où la lecture a REELLEMENT eu lieu (audit
            // AMEL-29). Sans lui, une écriture rejouée depuis la file hors-ligne
            // arriverait horodatée à son envoi et écraserait une lecture plus
            // récente faite entre-temps sur un autre appareil.
            setProgress:      (mangaId, payload) =>
                request('PUT', '/me/progress/' + encodeURIComponent(mangaId),
                    { source: API.sources.current, clientAt: new Date().toISOString(), appareil: idAppareil(), ...payload },
                    { keepalive: true }),
            // Où en est chaque appareil sur cette série (le PC, le téléphone…).
            progressAppareils: (mangaId)   => get('/me/progress/' + encodeURIComponent(mangaId) + '/appareils?appareil=' + encodeURIComponent(idAppareil() || '')),
            removeProgress:   (mangaId)    => del('/me/progress/' + encodeURIComponent(mangaId)),
            // Audit AMEL-28 : positions precedentes d'une serie.
            progressHistory:  (mangaId)    => get('/me/progress/' + encodeURIComponent(mangaId) + '/history'),

            readChapters:     ()           => get('/me/read-chapters'),
            markChapter:      (payload)    => request('POST', '/me/read-chapters', payload, { keepalive: true }),
            // UXD-28 : l'écran a déjà changé quand la demande part ; quitter la
            // page ne doit pas l'annuler. Au-delà de 64 Ko, le navigateur refuse
            // `keepalive` : les très grands lots partent normalement.
            markChaptersBulk: (mangaId, chapters, le) => request('POST', '/me/read-chapters/bulk', { mangaId, chapters, le }, { keepalive: chapters.length < 300 }),
            // Audit AMEL-40 : annulation d'un marquage en masse.
            unmarkChaptersBulk: (mangaId, chapterIds) => request('POST', '/me/read-chapters/unmark-bulk', { mangaId, chapterIds }, { keepalive: chapterIds.length < 300 }),

            // ── Journal de lecture (notes personnelles) ──
            notes:            (opts = {})  => {
                                                // Pagination (audit J2) : offset/limit cumulables avec manga/q
                                                const qs = [];
                                                if (opts.manga)  qs.push('manga='  + encodeURIComponent(opts.manga));
                                                if (opts.q)      qs.push('q='      + encodeURIComponent(opts.q));
                                                if (opts.limit)  qs.push('limit='  + opts.limit);
                                                if (opts.offset) qs.push('offset=' + opts.offset);
                                                return get('/me/notes' + (qs.length ? '?' + qs.join('&') : ''))
                                                    .then(r => { (r.notes || []).forEach(n => { if (n.cover) n.cover = proxyCover(n.cover); }); return r; });
                                              },
            notesStats:       ()           => get('/me/notes/stats'),
            journalActivite:  (jours = 60) => get('/me/journal/activite?jours=' + jours),
            // STA-07 : le journal dans un dossier du hub ou dans Readwise.
            journalAilleurs:  ()           => get('/me/journal/ailleurs'),
            journalRelier:    (type, v)    => put('/me/journal/ailleurs/' + type, type === 'dossier' ? { chemin: v } : { jeton: v, adresse: location.origin }),
            journalEnvoyer:   (type)       => post('/me/journal/ailleurs/' + type + '/envoyer', {}),
            journalDelier:    (type)       => del('/me/journal/ailleurs/' + type),
            imageNote:        (id)         => get('/me/notes/' + encodeURIComponent(id) + '/image'),   // STA-08
            addNote:          (payload)    => post('/me/notes', payload),
            updateNote:       (id, payload) => put('/me/notes/' + encodeURIComponent(id), payload),
            removeNote:       (id)         => del('/me/notes/' + encodeURIComponent(id)),

            lists:            ()           => get('/me/lists').then(a => { (a || []).forEach(l => {
                // Règle « source active » : les sources désactivées sont un
                // réglage de CET appareil, que le serveur ignore. Appliquée ici,
                // elle vaut pour toutes les pages qui affichent la liste.
                if (l.rules?.sourceActive && Array.isArray(l.items) && window.MH?.isSourceEnabled) {
                    l.items = l.items.filter(it => !it.source || window.MH.isSourceEnabled(it.source));
                }
                if (Array.isArray(l.covers)) l.covers = l.covers.map(proxyCover);
                if (Array.isArray(l.items))  l.items.forEach(it => { if (it.cover) it.cover = proxyCover(it.cover); });
            }); return a; }),
            /** Celles où l'on peut ranger une série : ni intelligente, ni en lecture seule (SOC-05). */
            listesARemplir:   ()           => API.me.lists().then((l) => l.filter((x) => !x.smart && x.role !== 'lire')),
            createList:       (data)       => post('/me/lists', data),
            apercuListe:      (rules)      => post('/me/lists/apercu', { rules }).then((r) => (r?.items || [])
                .filter((it) => !rules.sourceActive || !it.source || !window.MH?.isSourceEnabled || window.MH.isSourceEnabled(it.source))
                .map((it) => ({ ...it, cover: it.cover ? proxyCover(it.cover) : it.cover }))),
            copierListes:     (depuis, name) => post('/me/lists/copier', { depuis, name }),
            updateList:       (id, data)   => put('/me/lists/' + id, data),
            deleteList:       (id)         => del('/me/lists/' + id),
            addToList:        (id, mangaId, meta = {}) => post(`/me/lists/${id}/items`, {
                mangaId,
                source: meta.source || API.sources.current || null,
                title:  meta.title  || null,
                cover:  meta.cover  || null,
            }),
            removeFromList:   (id, mangaId)=> del(`/me/lists/${id}/items/${encodeURIComponent(mangaId)}`),
            // Audit AMEL-37 : ordre persisté des éléments d'une liste.
            reorderList:      (id, mangaIds)=> put(`/me/lists/${id}/order`, { mangaIds }),
            // SOC-05 : qui peut la voir, qui peut la remplir. `membres` : [{ id, ecrire }]
            membresDeListe:   (id, membres) => put(`/me/lists/${id}/membres`, { membres }),
            quitterListe:     (id)          => del(`/me/lists/${id}/membres/moi`),

            // Audit AMEL-41 : signets sortis du blob de reglages.
            bookmarks:        ()           => get('/me/bookmarks'),
            addBookmark:      (b)          => post('/me/bookmarks', b),
            removeBookmark:   (mangaId, chapterId) =>
                del(`/me/bookmarks/${encodeURIComponent(mangaId)}/${encodeURIComponent(chapterId)}`),

            events:           (limit=200)  => get('/me/events?limit=' + limit),
            stats:            ()           => get('/me/stats'),
            // Temps de lecture : envoyé par tranches depuis le lecteur.
            // `keepalive` pour que la dernière tranche survive à la fermeture
            // de la page — c'est justement celle qu'on perdait.
            // STA-03 : `serie` ({ mangaId, source }) range aussi la tranche par série.
            ajouterTempsLecture: (secondes, serie) =>
                request('POST', '/me/temps-lecture', { secondes, ...(serie?.mangaId ? { mangaId: String(serie.mangaId), source: serie.source || '' } : {}) }, { keepalive: true }).catch(() => {}),
            tempsLecture:     (jours = 30) => get('/me/temps-lecture?jours=' + jours),
            // FEA-28 : l'accès OPDS des liseuses (jeton dédié, montré une fois)
            opds:             ()           => get('/me/opds'),
            creerOpds:        ()           => request('POST', '/me/opds', {}),
            reglerOpds:       (b)          => request('PUT', '/me/opds', b),
            revoquerOpds:     ()           => del('/me/opds'),
            kobos: () => get('/me/kobo'), ajouterKobo: (nom) => request('POST', '/me/kobo', { nom }), retirerKobo: (id) => del('/me/kobo/' + id),   // INT-05
            // MAJ-06 : flux RSS et agenda ICS à jeton.
            flux:             ()           => get('/me/flux'),
            creerFlux:        ()           => request('POST', '/me/flux', {}),
            revoquerFlux:     ()           => del('/me/flux'),
            // INT-03 : jetons d'API personnels
            jetonsApi:        ()           => get('/me/api-tokens'),
            creerJetonApi:    (corps)      => request('POST', '/me/api-tokens', corps),
            revoquerJetonApi: (id)         => del('/me/api-tokens/' + encodeURIComponent(id)),
            // SAU-09 : l'autre hub. Une première synchronisation peut durer.
            synchroHubs:      ()           => get('/me/synchro/lien'),
            synchroRelier:    (corps)      => request('POST', '/me/synchro/lien', corps, { sansFile: true, timeout: 600000 }),
            synchroPasser:    (force)      => request('POST', '/me/synchro/lien/passage', { force: !!force }, { sansFile: true, timeout: 600000 }),
            synchroOublier:   ()           => del('/me/synchro/lien'),
            // Répartition des lectures par source et par mois (audit AMEL-57)
            statsPeriode:     (du, au)     => get('/me/stats/periode?du=' + du + '&au=' + au),
            distribution:     (months = 12) => get('/me/stats/distribution?months=' + months),
            vitesse:          ()           => get('/me/stats/vitesse'),   // STA-06
            tempsSeries:      ()           => get('/me/stats/temps-series'),   // STA-03
            // CPT-12 : double authentification (TOTP) et codes de secours.
            doubleAuth:            ()     => get('/me/2fa'),
            doubleAuthPreparer:    ()     => post('/me/2fa/preparer', {}),
            doubleAuthActiver:     (code) => post('/me/2fa/activer', { code }),
            doubleAuthSecours:     (code) => post('/me/2fa/secours', { code }),
            doubleAuthDesactiver:  (code) => post('/me/2fa/desactiver', { code }),
            // CPT-17 : mon compte chez le fournisseur d'identité, et son réglage (administrateur).
// CPT-15 : la limite du jour ; `noter` est refusé (429) au-delà.
            telechargements:     ()         => get('/me/telechargements'),
            noterTelechargement: (chapitre) => post('/me/telechargements', { chapitre }),
            oidc:        ()          => get('/me/oidc'),
            oidcLier:    (motDePasse) => post('/me/oidc/lier', motDePasse ? { motDePasse } : {}),
            oidcDelier:  ()          => del('/me/oidc'),
            oidcHub:     ()          => get('/app/oidc'),
            oidcRegler:  (c)         => put('/app/oidc', c),
            oidcArreter: ()          => del('/app/oidc'),
            // CPT-13 : clés d'accès.
            clesAcces:   ()          => get('/me/cles-acces'),
            cleOptions:  (motDePasse) => post('/me/cles-acces/options', motDePasse ? { motDePasse } : {}),
            cleAjouter:  (cle)       => post('/me/cles-acces', cle),
            cleRenommer: (id, nom)   => put('/me/cles-acces/' + encodeURIComponent(id), { nom }),
            cleRetirer:  (id)        => del('/me/cles-acces/' + encodeURIComponent(id)),

            // Ratings
            myRatings:        ()           => get('/me/ratings'),
            // FIC-14 : début, fin et relectures d'une série.
            datesLecture:     (mangaId)    => get('/me/dates-lecture/' + encodeURIComponent(mangaId)),
            setDatesLecture:  (mangaId, d) => put('/me/dates-lecture/' + encodeURIComponent(mangaId), d),
            deleteDatesLecture: (mangaId)  => del('/me/dates-lecture/' + encodeURIComponent(mangaId)),

            // Settings synchronisés
            settings:         lireReglages,
            // Les écritures de réglages partent dans l'ordre, une à la fois :
            // deux envois simultanés pouvaient arriver à l'envers, et le
            // serveur gardait alors l'avant-dernier état.
            saveSettings(data) {
                for (const [k, v] of Object.entries(data)) _ecrits.set(k, { v, t: Date.now() });
                noterAttente({ ...attente(), ...data });
                return envoyerReglages(data);
            },

            // Liens AniList — sortis du blob de réglages (audit PERF-09) :
            // ils pesaient 7 348 des 8 188 octets rechargés à CHAQUE page.
            anilistLinks:     ()           => get('/me/anilist-links'),
            saveAnilistLinks: (data)       => put('/me/anilist-links', data),

            // Données
            exportData:       ()           => get('/me/export'),
            importData(data) {
                if (data?.donnees && !window.INKO_AUTONOME) return Promise.reject(new Error('Cette copie vient d’un téléphone. Relie ce téléphone à ton PC : tout y passera.'));
                return post('/me/import', data);
            },
            bilanDemenagement: ()          => get('/me/demenagement/bilan'),   // SAU-07
            clearHistory:     (days)      => post('/me/clear-history', days ? { days } : {}).then((r) => { oublierLectures(); return r; }),
            // Historique : ciblé plutôt que tout-ou-rien (audit AMEL-112/113).
            // `chapterId` omis => toute la série.
            historique: (params = {}) => avecListes(get('/me/history' + API.mangas._qs(params)), 'lectures'),
            deleteHistoryEntry: (mangaId, chapterId) =>
                del('/me/history/' + encodeURIComponent(mangaId)
                    + (chapterId ? '?chapterId=' + encodeURIComponent(chapterId) : '')),
            historyExportUrl: (format = 'json') => API.base + '/me/history/export?format=' + encodeURIComponent(format),
            // Sauvegardes nocturnes : lister, previsualiser, restaurer SON
            // compte (audit AMEL-73). Le script CLI existait deja mais suppose
            // un acces shell au serveur.
            backups:          ()          => get('/me/backups'),
            backupCreer:      ()          => request('POST', '/me/backups', {}, { timeout: 120000, sansFile: true }),
            backupVerifier:   (file)      => request('POST', '/me/backups/' + encodeURIComponent(file) + '/verifier', {}, { timeout: 180000, sansFile: true }),   // SAU-11
            backupPreview:    (file, passphrase) =>
                post('/me/backups/' + encodeURIComponent(file) + '/preview', { passphrase }),
            backupRestore:    (file, passphrase) =>
                post('/me/backups/' + encodeURIComponent(file) + '/restore', { passphrase }),
            backupRevenir:    (file, passphrase) =>   // SAU-08
                request('POST', '/me/backups/' + encodeURIComponent(file) + '/revenir', { passphrase }, { timeout: 120000, sansFile: true }),
            // HUB-07 : où sont les données (administrateur).
            emplacements:      ()    => get('/app/emplacements'),
            disqueChiffre:     ()    => get('/app/emplacements/chiffrement'),
            emplacementOuvrir: (cle) => request('POST', '/app/emplacements/' + encodeURIComponent(cle) + '/ouvrir', {}, { sansFile: true }),
            // INT-08 : ce que Discord montre de la lecture (administrateur).
            discord:           ()  => get('/app/discord'),
            discordRegler:     (c) => request('PUT', '/app/discord', c, { sansFile: true }),
            discordEssayer:    ()  => request('POST', '/app/discord/essai', {}, { timeout: 20000, sansFile: true }),
            // FEA-05 : copie chiffrée sur un WebDAV (administrateur).
            distante:          ()  => get('/app/sauvegarde-distante'),
            distanteRegler:    (c) => put('/app/sauvegarde-distante', c),
            distanteOublier:   ()  => del('/app/sauvegarde-distante'),
            distanteCopier:    ()  => request('POST', '/app/sauvegarde-distante/copier', {}, { timeout: 200000, sansFile: true }),
            distanteRecuperer: ()  => request('POST', '/app/sauvegarde-distante/recuperer', {}, { timeout: 200000, sansFile: true }),
        },

        // PAGE-18 : une liste publique, la suivre, la signaler.
        listes: {
            lire:     (id)           => avecListes(get('/lists/' + encodeURIComponent(id)), 'items'),
            signaler: (id, raison)   => post('/lists/' + encodeURIComponent(id) + '/signaler', raison ? { raison } : {}),
            suivies:  ()             => avecListes(get('/me/listes-suivies')),
            suivre:   (id)           => put('/me/listes-suivies/' + encodeURIComponent(id), {}),
            nePlusSuivre: (id)       => del('/me/listes-suivies/' + encodeURIComponent(id)),
        },
        comments: {
            // Paginé par fil (audit N51) : renvoie { items, total, hasMore }
            // `chapterId` filtre le fil sur un chapitre précis (audit AMEL-52)
            list:   (mangaId, { limit = 50, offset = 0, chapterId = null } = {}) =>
                get('/comments/' + encodeURIComponent(mangaId) + `?limit=${limit}&offset=${offset}`
                    + (chapterId ? '&chapterId=' + encodeURIComponent(chapterId) : '')),
            add:    (mangaId, payload)=> post('/comments/' + encodeURIComponent(mangaId), payload),
            reply:  (mangaId, parentId, text, opts = {}) =>
                post('/comments/' + encodeURIComponent(mangaId),
                    { text, parentId, spoiler: !!opts.spoiler, visibility: opts.visibility }),
            report: (commentId, reason) => post('/comments/' + commentId + '/report', { reason }),
            remove: (commentId)       => del('/comments/' + commentId),
            recent: (limit = 6)       => get('/comments-recent?limit=' + limit),
        },

        // ── Notifications in-app + Web Push ──
        // INT-06 : envoyer un livre à sa liseuse par courriel.
        liseuse: {
            etat:   ()             => get('/me/liseuse'),
            import: (id, adresse)  => post('/me/liseuse/import/' + encodeURIComponent(id), { adresse }),
            async envoyer(fichier, { adresse, titre }) {
                const fd = new FormData();
                fd.append('adresse', adresse); fd.append('titre', titre); fd.append('fichier', fichier, 'livre.epub');
                const r = await fetch(API_BASE + '/me/liseuse', { method: 'POST', credentials: 'include', headers: _token ? { Authorization: 'Bearer ' + _token } : {}, body: fd });
                if (!r.ok) { const d = await r.json().catch(() => ({})); throw Object.assign(new Error(d.error || 'Envoi impossible.'), { status: r.status, code: d.code, data: d }); }
                return r.json();
            },
        },
        notifications: {
            list:      (limit = 30, offset = 0) => get('/me/notifications?limit=' + limit + (offset ? '&offset=' + offset : '')),
            unread:    ()           => get('/me/notifications/unread'),
            markRead:  (id)         => post('/me/notifications/' + id + '/read'),
            markAll:   ()           => post('/me/notifications/read-all'),
            effacer:   (portee)     => del('/me/notifications?portee=' + portee),
            // MAJ-07 : reporter (revient non lue après 1, 3, 24 ou 168 h), archiver.
            archives:  (limit = 100, offset = 0) => get('/me/notifications?archives=1&limit=' + limit + (offset ? '&offset=' + offset : '')),
            reporter:  (id, heures) => post('/me/notifications/' + id + '/reporter', { heures }),
            archiver:  (id, archive)=> put('/me/notifications/' + id + '/archive', { archive: !!archive }),
            subscribe: (sub)        => post('/me/push/subscribe', sub),
            vapid:     ()           => get('/push/vapid'),
            // MAJ-05 : recevoir aussi par courriel, Discord, Telegram…
            canaux:       ()          => get('/me/notif-canaux'),
            canalAjouter: (c)         => post('/me/notif-canaux', c),
            canalEssai:   (id)        => post('/me/notif-canaux/' + id + '/essai'),
            canalRegler:  (id, actif) => put('/me/notif-canaux/' + id, { actif: !!actif }),
            canalRetirer: (id)        => del('/me/notif-canaux/' + id),
            // Fréquence de scan et séries surveillées (audit AMEL-54)
            prefs:     ()           => get('/me/notif-prefs'),
            /** Une fréquence seule, ou { everyHours, calme, resume } (MAJ-02). */
            setPrefs:  (p) => put('/me/notif-prefs', typeof p === 'object' ? { ...p, fuseau: Intl.DateTimeFormat().resolvedOptions().timeZone } : { everyHours: p }),
            /** true, false, ou 'groupee' : annoncée dans le résumé du jour (MAJ-03). */
            watch:     (mangaId, on)=> put('/me/notif-watch/' + encodeURIComponent(mangaId), { notify: on === 'groupee' ? on : !!on }),
        },

        // ── Import local (EPUB / CBZ / CBR) ──
        local: {
            list:    ()   => get('/library/local'),
            remove:  (id) => del('/library/local/' + id),
            modifier: (id, fiche) => put('/library/local/' + encodeURIComponent(id), fiche),   // FMT-05
            fileUrl: (id) => API_BASE + '/library/local/' + encodeURIComponent(id) + '/file',
            /** Le fichier entier, d'où qu'il vienne : de cet appareil (mode autonome) ou du hub. */
            async contenu(id) {
                if (window.INKO_AUTONOME && window.INKO_FICHIERS_LOCAUX) return new Blob([await window.INKO_FICHIERS_LOCAUX.contenu(id)]);
                const r = await fetch(this.fileUrl(id), { credentials: 'include', headers: _token ? { Authorization: 'Bearer ' + _token } : {} });
                if (!r.ok) throw Object.assign(new Error('Fichier introuvable sur le hub'), { status: r.status });
                return r.blob();
            },
            /** Où s'ouvre un fichier : un livre audio s'écoute, le reste se lit (FMT-08). */
            lien:    (id, type) => (/^(m4b|mp3)$/.test(type) ? `ecouter.html?id=${encodeURIComponent(id)}` : `localreader.html?id=${encodeURIComponent(id)}&type=${encodeURIComponent(type || '')}`),
            /** Un livre audio : durée, chapitres et adresse d'écoute (FMT-08). */
            audio:   (id) => get('/library/local/' + encodeURIComponent(id) + '/audio'),
            /** La dernière position venue de KOReader, convertie (INT-02). */
            koreader: (id) => get('/library/local/' + encodeURIComponent(id) + '/koreader'),
            // `meta` accepte une chaîne (titre seul, forme historique) ou un
            // objet { title, cover }. Audit AMEL-25 : la vignette est extraite
            // du fichier par le client et voyage avec le téléversement.
            /** Un livre désigné par son adresse : le hub va le chercher, on en fait un fichier. */
            async depuisAdresse(adresse, dire) {
                // Sans PC, le téléphone va chercher le fichier lui-même (MBM-16).
                if (window.INKO_AUTONOME && (!window.INKO_HUB || window.INKO_HORS_LIGNE)) return window.MH.charger('assets/js/import-adresse-seul.js').then(() => window.InkoImportAdresse.prendre(adresse, dire));
                const r = await fetch(API_BASE + '/library/import/adresse', {
                    method: 'POST', credentials: 'include',
                    headers: { 'Content-Type': 'application/json', ...(_token ? { Authorization: 'Bearer ' + _token } : {}) },
                    body: JSON.stringify({ adresse }),
                });
                if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).error || 'Téléchargement impossible.'), { status: r.status });
                return new File([await r.blob()], decodeURIComponent(r.headers.get('X-Nom-Fichier') || 'livre.epub'));
            },
            async upload(file, meta, onProgress) {
                // Mode autonome : le fichier reste ICI. Le téléversement
                // XHR ci-dessous vise le hub, qui n'existe pas — et son
                // `onProgress` ferait défiler une barre vers un échec.
                if (window.INKO_AUTONOME && window.INKO_FICHIERS_LOCAUX) {
                    const m = typeof meta === 'string' ? { title: meta } : (meta || {});
                    const r = await window.INKO_FICHIERS_LOCAUX.ajouter(file, m);
                    // La barre passe d'un coup à 100 % : l'écriture est
                    // locale et quasi instantanée, feindre une progression
                    // serait un mensonge d'interface.
                    try { onProgress?.(100); } catch (e) { /* rappel fautif */ }
                    return r;
                }

                const { title, cover, meta: infos } = typeof meta === 'string' ? { title: meta } : (meta || {});
                const fd = new FormData();
                fd.append('file', file);
                if (title) fd.append('title', title);
                if (cover) fd.append('cover', cover);
                // FMT-03 : série, numéro, auteurs, genres lus dans le fichier.
                if (infos && Object.keys(infos).length) fd.append('meta', JSON.stringify(infos));
                // XHR pour la progression d'upload (fetch ne l'expose pas simplement)
                return new Promise((resolve, reject) => {
                    const xhr = new XMLHttpRequest();
                    xhr.open('POST', API_BASE + '/library/import/local');
                    if (_token) xhr.setRequestHeader('Authorization', 'Bearer ' + _token);
                    xhr.upload.onprogress = (e) => { if (onProgress && e.lengthComputable) onProgress(e.loaded / e.total); };
                    xhr.onload = () => {
                        try {
                            const data = JSON.parse(xhr.responseText || '{}');
                            xhr.status >= 200 && xhr.status < 300 ? resolve(data) : reject(new Error(data.error || 'Échec de l\'import'));
                        } catch (e) { reject(new Error('Réponse invalide')); }
                    };
                    xhr.onerror = () => reject(new Error('Erreur réseau'));
                    xhr.send(fd);
                });
            },
        },

        // ── Profil public ──
        users: {
            // `preview` force le point de vue d'un inconnu, même sur son propre
            // profil (audit AMEL-62) : c'est le serveur qui recalcule, pas le
            // client qui masque — un aperçu reconstitué finirait par mentir.
            profile: (username, { preview = false } = {}) =>
                get('/users/profile/' + encodeURIComponent(username) + (preview ? '?as=public' : '')).then(p => {
                if (p && p.avatar && /^https?:\/\//.test(p.avatar)) p.avatar = proxyCover(p.avatar);
                return p;
            }),
        },

        // ── Administration & modération (role=admin) ──
        admin: {
            stats:         ()              => get('/admin/stats'),
            users:         (q = '')        => get('/admin/users' + (q ? '?q=' + encodeURIComponent(q) : '')),
            setRole:       (id, role)      => put('/admin/users/' + id + '/role', { role }),
            setBan:        (id, banned)    => put('/admin/users/' + id + '/ban', { banned }),
            reports:       (status = 'open') => get('/admin/reports?status=' + encodeURIComponent(status)),
            resolveReport: (id, action)    => post('/admin/reports/' + id + '/resolve', { action }),
            // CPT-05 : mode d'inscription et liens d'invitation.
            inscriptions:      ()          => get('/admin/inscriptions'),
            reglerInscriptions: (mode)     => put('/admin/inscriptions', { mode }),
            inviter:           (d = {})    => post('/admin/invitations', d),
            retirerInvitation: (id)        => del('/admin/invitations/' + encodeURIComponent(id)),
            // CPT-11 : profil enfant d'un compte.
            parental:        (id)          => get('/admin/users/' + id + '/parental'),
            reglerParental:  (id, reglage) => put('/admin/users/' + id + '/parental', reglage),
            retirerParental: (id)          => del('/admin/users/' + id + '/parental'),
            // CPT-15 : quota d'imports et sources permises d'un compte.
            quotas:          (id)          => get('/admin/users/' + id + '/quotas'),
            reglerQuotas:    (id, limites) => put('/admin/users/' + id + '/quotas', limites),
            retirerQuotas:   (id)          => del('/admin/users/' + id + '/quotas'),
        },
        // FMT-02 : dossiers du hub indexés sans copie (administrateur, depuis le hub).
        dossiers: {
            liste:    ()       => get('/admin/dossiers'),
            ajouter:  (chemin) => post('/admin/dossiers', { chemin }),
            analyser: (id)     => post('/admin/dossiers/' + encodeURIComponent(id) + '/analyser', {}),
            retirer:  (id)     => del('/admin/dossiers/' + encodeURIComponent(id)),
        },
        /** CPT-11 : les limites du profil connecté ({ actif:false } sans contrôle parental). */
        parental: () => get('/me/parental'),

        ratings: {
            get:    (mangaId)          => get('/ratings/' + encodeURIComponent(mangaId)),
            set:    (mangaId, payload) => put('/ratings/' + encodeURIComponent(mangaId), payload),
            remove: (mangaId)          => del('/ratings/' + encodeURIComponent(mangaId)),
        },

        // ── Proxy d'image (couvertures, vignettes) ──
        img: proxyCover,

        // ── Artwork officiel (AniList) ──
        art: {
            get:     (title) => get('/artwork?title=' + encodeURIComponent(title || '')),
            similar: (title) => get('/anilist/similar?title=' + encodeURIComponent(title || '')),
        },

        // ── AniList (config OAuth) ──
        // SUI-01 à SUI-05 : services de suivi. Les jetons restent sur le hub.
        suivi: {
            liste:        ()                  => avecListes(get('/me/suivi'), 'services'),
            connecter:    (svc, champs)       => post('/me/suivi/' + encodeURIComponent(svc) + '/connecter', champs),
            autoriser:    (svc, redirection, app) => post('/me/suivi/' + encodeURIComponent(svc) + '/autoriser', { redirection, app }),
            retour:       (etat, code)        => post('/me/suivi/retour', { etat, code }),
            deconnecter:  (svc)               => del('/me/suivi/' + encodeURIComponent(svc)),
            chercher:     (svc, titre)        => get('/me/suivi/' + encodeURIComponent(svc) + '/chercher?titre=' + encodeURIComponent(titre)),
            liens:        (mangaId, source)   => get('/me/suivi/liens' + (mangaId ? '?mangaId=' + encodeURIComponent(mangaId) + '&source=' + encodeURIComponent(source || '') : '')),
            lier:         (svc, lien)         => put('/me/suivi/' + encodeURIComponent(svc) + '/lien', lien),
            lire:         (svc, id)           => get('/me/suivi/' + encodeURIComponent(svc) + '/entree/' + encodeURIComponent(id)),
            ecrire:       (svc, id, entree)   => put('/me/suivi/' + encodeURIComponent(svc) + '/entree/' + encodeURIComponent(id), { entree }),
            proposer:     (svc, series)       => post('/me/suivi/' + encodeURIComponent(svc) + '/proposer', { series }),
            lierEnLot:    (svc, liens)        => post('/me/suivi/' + encodeURIComponent(svc) + '/liens', { liens }),
            ecarts:       (svc)               => get('/me/suivi/' + encodeURIComponent(svc) + '/ecarts'),
            listeDistante:(svc)               => get('/me/suivi/' + encodeURIComponent(svc) + '/liste'),
            envois:       ()                  => get('/me/suivi/envois'),
            rejouer:      (quoi)              => post('/me/suivi/envois/rejouer', quoi || {}),
            retirerEnvoi: (id)                => del('/me/suivi/envois/' + encodeURIComponent(id)),
            envoyer:      (svc, series)       => post('/me/suivi/' + encodeURIComponent(svc) + '/envoyer', { series }),
            regler:       (svc, auto)         => put('/me/suivi/' + encodeURIComponent(svc) + '/auto', { auto }),
            config:       ()                  => get('/suivi/config'),
            poserConfig:  (svc, c)            => put('/suivi/config/' + encodeURIComponent(svc), c),
        },
        anilist: {
            config()           { return get('/anilist/config'); },
            setConfig(clientId) { return put('/anilist/config', { clientId }); },
        },

        // ── Appairage d'appareils (audit VIII.5.1) ──
        // Le téléphone n'utilise PAS `pair` depuis ici : il l'appelle avant
        // d'avoir la moindre session, depuis son propre écran d'appairage.
        // Ces trois-là sont les gestes du PC.
        devices: {
            emettreCode() { return post('/devices/pair-code', {}); },
            lister()      { return get('/devices'); },
            revoquer(id)  { return del('/devices/' + encodeURIComponent(id)); },
            // P2.5 : le jeton de notification de CET appareil.
            enregistrerJetonPush(token, plateforme = 'android') {
                return post('/devices/push-token', { token, plateforme });
            },
            retirerJetonPush() { return del('/devices/push-token'); },
        },

        // ── P3.1 : la télécommande ──
        // Le FLUX ne passe pas par ici : `EventSource` ne sait pas porter
        // d'en-tête, il s'authentifie par cookie (voir telecommande.js).
        // Seules les commandes, qui sont des POST, ont besoin du client.
        remote: {
            commander(action, valeur) { return post('/me/remote', { action, valeur }); },
            ecrans()                  { return get('/me/remote/ecrans'); },
        },

        // ── SOC-08 : lire à deux ──
        // `attendre` reste ouverte jusqu'au prochain changement, 25 s au plus.
        aDeux: {
            ouvrir:    (lieu)       => request('POST', '/me/a-deux', lieu, { sansFile: true }),
            rejoindre: (code)       => request('POST', '/me/a-deux/' + encodeURIComponent(code) + '/rejoindre', {}, { sansFile: true }),
            attendre:  (code, moi, v) => request('GET', '/me/a-deux/' + encodeURIComponent(code) + '?moi=' + encodeURIComponent(moi) + '&v=' + v, null, { timeout: 40000 }),
            aller:     (code, d)    => request('PUT', '/me/a-deux/' + encodeURIComponent(code), d, { sansFile: true }),
            quitter:   (code, moi)  => request('DELETE', '/me/a-deux/' + encodeURIComponent(code) + '?moi=' + encodeURIComponent(moi), undefined, { sansFile: true }),
        },

        // ── Migration entre sources (audit XIII.1) ──
        // Trois sources ne répondent plus et 13 séries en dépendent. Ces
        // appels ne passent PAS par le cache partagé : `candidats` interroge
        // toutes les autres sources en direct, et servir un résultat de la
        // minute précédente ferait proposer une source qui vient de revenir —
        // ou l'inverse.
        migrate: {
            candidats(source, mangaId, titre) {
                const qs = new URLSearchParams({ source: source || '', mangaId: mangaId || '' });
                if (titre) qs.set('titre', titre);
                return get('/me/migrate/candidats?' + qs.toString());
            },
            lancer(corps)  { return post('/me/migrate', corps); },
            annuler(id)    { return post(`/me/migrate/${encodeURIComponent(id)}/annuler`, {}); },
            annulables()   { return get('/me/migrate'); },
        },

    };

    window.API = API;

    // ── Démarrage : session locale automatique (mode Mihon) ─────
    // Plus d'écran de connexion : si aucune session n'est stockée, on en
    // obtient une auprès du serveur (compte propriétaire). `API.ready` permet
    // aux pages d'attendre la toute première authentification.
    API.ready = (async () => {
        if (_token) {
            // Réconciliation avec le compte propriétaire : une session en
            // cache peut pointer un AUTRE compte que celui résolu côté
            // serveur (ex. correction du propriétaire en base) — l'utilisateur
            // croirait alors sa bibliothèque disparue. On revalide, et si le
            // compte a changé on adopte la bonne session puis on recharge.
            try {
                const before = _user?.id;
                const r = await API.auth.local();
                if (r?.user?.id && before && r.user.id !== before) {
                    try { window.dispatchEvent(new CustomEvent('auth:change', { detail: { user: _user } })); } catch (e) { window.MH?.err?.('api.js', e); }
                    setTimeout(() => window.location.reload(), 80);
                }
            } catch (e) {
                // Mode local désactivé (multi-comptes) : session existante conservée
                API.auth.me().catch(() => { /* géré dans request() */ });
            }
            return true;
        }
        try {
            await API.auth.local();
            try { window.dispatchEvent(new CustomEvent('auth:change', { detail: { user: _user } })); } catch (e) { window.MH?.err?.('api.js', e); }
            return true;
        } catch (e) {
            // Téléphone sans PC (ou PC éteint avant la première session) : les
            // données personnelles vivent sur l'appareil (`moi-local.js`), et
            // c'est lui, la session. Sans cela `isLoggedIn()` restait faux :
            // « Connecte-toi pour ajouter des favoris », bibliothèque annoncée
            // vide — tout le magasin local était inatteignable. Rien n'est
            // retenu : au prochain chargement, un PC appairé reprend la main.
            if (window.INKO_AUTONOME && window.INKO_MOI_LOCAL) {
                _user = window.INKO_MOI_LOCAL.personne();
                try { window.dispatchEvent(new CustomEvent('auth:change', { detail: { user: _user } })); } catch (err) { window.MH?.err?.('api.js', err); }
                return true;
            }
            // FON-03 / OPS-08 : la connexion automatique est refusée (instance à
            // plusieurs comptes, ou appareil qui n'est pas l'ordinateur) et il
            // n'y a pas de session. On mène à l'écran de connexion, plutôt que
            // de laisser chaque page dire « connexion requise » sans issue.
            // Pas en mode autonome (aucun hub par conception), ni depuis les
            // pages qui se lisent sans compte.
            if (e && e.status === 403 && !window.INKO_AUTONOME) {
                // Le jeton n'est pas gardé dans la page (SEC-06) : une session
                // ouverte vit dans le cookie. On la demande avant de conclure.
                if (await API.auth.me()) return true;
                const page = (location.pathname.split('/').pop() || '').toLowerCase();
                if (!/^(connexion|confidentialite|offline|index|u|profils)\.html$/.test(page)) {
                    // CPT-08 : d'autres profils restent ouverts sur l'appareil.
                    const autres = (lireProfils().n || 0) > 0;
                    location.replace((autres ? 'profils.html' : 'connexion.html') + '?retour=' + encodeURIComponent(page + location.search));
                }
            }
            return false;   // serveur down / mode local désactivé
        }
    })();
    API.ready.finally(() => { _sessionPrete = true; });
    // CPT-08 : « Qui lit ? » à l'ouverture, quand plusieurs profils sont
    // ouverts sur l'appareil. Une fois par session : naviguer ne redemande pas.
    if (typeof document !== 'undefined') {
        const p = lireProfils();
        let ok = true;
        try { ok = !!sessionStorage.getItem('inko_profil_ok'); } catch (e) { /* noop */ }
        const page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
        if (!ok && (p.n || 0) > 1 && !p.local && p.demander !== false
            && !/^(connexion|confidentialite|offline|index|u|profils|404|bienvenue|localreader)\.html$/.test(page)) {
            location.replace('profils.html?retour=' + encodeURIComponent(page + location.search));
        }
    }
    // CPT-09 : « Code oublié » sur l'écran du verrou. La sortie passe par la
    // déconnexion : retirer le verrou sans elle laisserait la bibliothèque à
    // qui a oublié — ou n'a jamais su — le code. `logout` efface la session
    // de cet appareil même hors ligne.
    if (typeof document !== 'undefined') {
        document.addEventListener('inko:verrou-oubli', async (e) => {
            e.preventDefault();
            try { await window.API.auth.logout(); } catch (er) { /* session locale effacée quand même */ }
            try { localStorage.removeItem('inko_verrou'); sessionStorage.removeItem('inko_verrou_ok'); sessionStorage.removeItem('inko_cachees_ok'); } catch (er) { /* noop */ }
            location.replace('connexion.html');
        });
    }
})();
