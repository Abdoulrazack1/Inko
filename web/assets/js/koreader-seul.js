// ============================================================
// koreader-seul.js — reprendre sa page entre une liseuse et ce téléphone (MOB-35)
// ------------------------------------------------------------
// Avec un PC, Inko EST le serveur de synchronisation de KOReader
// (server/controllers/koreader.controller.js). Seul, le téléphone ne peut pas
// en être un : il éteint son écran et change de réseau. Il fait donc comme une
// liseuse de plus, et parle au serveur où les autres se retrouvent déjà : celui
// de KOReader, le sien, ou un Inko sur PC.
//
// Protocole kosync : le livre y est une empreinte, jamais un titre. Le mot de
// passe n'est pas gardé, seulement le MD5 que le protocole envoie, dans une clé
// à part que l'export de la bibliothèque n'emporte pas.
// ============================================================
(function () {
    'use strict';
    const K = window.InkoKoreader;
    const CLE = 'inko_koreader', DELAI = 10000, ATTENTE = 4000, PATIENCE = 5000;
    const SERVEUR = 'https://sync.koreader.rocks';

    function lire() { try { return JSON.parse(localStorage.getItem(CLE) || 'null'); } catch (e) { return null; } }
    const erreur = (message, status) => Object.assign(new Error(message), { status, expose: true });

    // ── Le serveur ─────────────────────────────────────────────
    /** Un réseau à soi : là, et là seulement, le nom et la clé peuvent partir en clair. */
    const chezSoi = (h) => /^(?:(?:10|127)\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d+\.\d+$/.test(h) || /\.(?:local|lan|home|internal)$/.test(h) || !/[.:]/.test(h);
    function adresse(texte) {
        const t = String(texte || '').trim() || SERVEUR;
        let u;
        try { u = new URL(/^[a-z]+:\/\//i.test(t) ? t : (chezSoi(t.split(/[:/]/)[0]) ? 'http://' : 'https://') + t); } catch (e) { throw erreur('Cette adresse de serveur n’est pas valide.', 400); }
        if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw erreur('Cette adresse de serveur n’est pas valide.', 400);
        if (u.protocol === 'http:' && !chezSoi(u.hostname)) throw erreur('Hors de chez toi, le serveur doit commencer par https://.', 400);
        return (u.origin + u.pathname).replace(/\/+$/, '');
    }

    async function appeler(c, method, chemin, corps, identifie = true) {
        // CNF-08 : en mode strict, le téléphone ne contacte personne lui-même.
        if (window.MH?.modeStrict?.()) throw erreur('Mode strict : ce téléphone ne contacte pas ce serveur.', 409);
        const Http = window.Capacitor?.Plugins?.CapacitorHttp, url = c.serveur + chemin;
        const headers = { Accept: 'application/vnd.koreader.v1+json', ...(corps ? { 'Content-Type': 'application/json' } : {}), ...(identifie ? { 'x-auth-user': c.nom, 'x-auth-key': c.cle } : {}) };
        let r;
        try {
            // Une redirection emporterait la clé ailleurs : on ne la suit pas.
            if (Http) r = await Http.request({ url, method, headers: { ...headers, 'User-Agent': 'Inko' }, data: corps, disableRedirects: true, connectTimeout: DELAI, readTimeout: DELAI });
            else {
                const brut = await fetch(url, { method, headers, body: corps && JSON.stringify(corps), redirect: 'manual' });
                r = { status: brut.status, data: await brut.text() };
            }
        } catch (e) { throw erreur('Le serveur ne répond pas. Vérifie son adresse et ta connexion.', 502); }
        let data = r.data;
        if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { data = null; } }
        if (r.status >= 200 && r.status < 300 && data && typeof data === 'object') return data;
        if (r.status === 401) throw erreur('Nom ou mot de passe refusé.', 401);
        throw erreur(r.status === 402 ? 'Ce nom est déjà pris sur ce serveur.' : r.status === 429 ? 'Le serveur demande d’attendre un peu.' : 'Ce serveur ne parle pas la synchronisation de KOReader.', r.status);
    }

    // ── Le compte ──────────────────────────────────────────────
    async function connecter({ serveur = '', nom = '', motDePasse = '', creer = false }) {
        const c = { serveur: adresse(serveur), nom: String(nom).trim(), cle: K.md5Texte(motDePasse) };
        if (!c.nom || !motDePasse) throw erreur('Il faut un nom et un mot de passe.', 400);
        // Un en-tête HTTP ne porte que de l'ASCII : KOReader échouerait aussi.
        if (!/^[\x21-\x7e]{1,191}$/.test(c.nom)) throw erreur('Le nom ne peut avoir ni accent ni espace.', 400);
        if (creer) await appeler(c, 'POST', '/users/create', { username: c.nom, password: c.cle }, false);
        await appeler(c, 'GET', '/users/auth');
        const appareil = Array.from(crypto.getRandomValues(new Uint8Array(16)), (o) => o.toString(16).padStart(2, '0')).join('').toUpperCase();
        localStorage.setItem(CLE, JSON.stringify({ ...c, appareil }));
        return etat();
    }
    /** Ce que les Paramètres montrent : jamais la clé. */
    function etat() {
        const c = lire();
        return c ? { nom: c.nom, serveur: c.serveur, hote: c.serveur.replace(/^https?:\/\//, ''), refuse: !!c.refuse } : null;
    }
    const retirer = () => localStorage.removeItem(CLE);
    function noterRefus(refuse) {
        const c = lire();
        if (c && !!c.refuse !== refuse) localStorage.setItem(CLE, JSON.stringify({ ...c, refuse }));
    }

    // ── Un livre ───────────────────────────────────────────────
    const livres = new Map();   // id → { type, noteeIci (la position d'ici), docs, depart, relu, dernier, devance }
    async function empreintes(id) {
        const f = await window.INKO_FICHIERS_LOCAUX.blob(id), morceaux = [];
        for (const pos of K.echantillons(f.size)) {
            const m = f.slice(pos, pos + 1024);
            morceaux.push(new Uint8Array(await new Response(m).arrayBuffer()));
        }
        const tout = new Uint8Array(morceaux.reduce((n, m) => n + m.length, 0));
        morceaux.reduce((ou, m) => { tout.set(m, ou); return ou + m.length; }, 0);
        // Par défaut KOReader reconnaît le contenu ; au choix, le nom du fichier.
        return [K.md5Octets(tout), ...(f.name ? [K.md5Texte(K.nomSeul(f.name))] : [])];
    }
    async function interroger(c, livre) {
        const lues = await Promise.all(livre.docs.map((d) => appeler(c, 'GET', '/syncs/progress/' + d).then((r) => ({ d, r }))));
        noterRefus(false);
        return lues.filter(({ r }) => r.progress && r.device_id !== c.appareil)
            .sort((a, b) => Number(b.r.timestamp || 0) - Number(a.r.timestamp || 0))[0] || null;
    }

    /** La dernière position venue d'ailleurs, comme GET /library/local/:id/koreader sur un PC. */
    async function position(id, type, noteeIci) {
        const c = lire(), rien = { position: null };
        if (!c || !['epub', 'cbz', 'pdf'].includes(type)) return rien;
        const livre = { type, noteeIci, docs: await empreintes(id), depart: noteeIci()?.at || 0, relu: false, dernier: '' };
        livres.set(id, livre);
        let lue;
        try {
            // Un serveur lent ne retient pas l'ouverture du livre : `envoyer` redemandera.
            lue = await Promise.race([interroger(c, livre), new Promise((ok) => { setTimeout(() => ok(undefined), PATIENCE); })]);
        } catch (e) { if (e.status === 401) noterRefus(true); throw e; }
        if (lue === undefined) return rien;
        livre.relu = true;
        const p = lue && K.depuisKoreader(lue.r.progress, type);
        if (!p) return rien;
        livre.dernier = K.versKoreader(p)?.progress || '';
        if (lue.d !== livre.docs[0]) livre.docs.reverse();   // l'autre liseuse suit le nom : on répond de même
        return { position: { ...p, at: Number(lue.r.timestamp || 0) * 1000 }, appareil: String(lue.r.device || '').slice(0, 60) };
    }

    let minuterie = 0;
    async function envoyer(id) {
        const c = lire(), livre = livres.get(id);
        if (!c || !livre || livre.devance) return;
        // Ouvert sans réseau : la liseuse a peut-être lu plus loin entre-temps.
        // On regarde avant d'écrire, et on ne recouvre pas plus récent que nous.
        if (!livre.relu) {
            const lue = await interroger(c, livre);
            if (lue && Number(lue.r.timestamp || 0) * 1000 > livre.depart) { livre.devance = true; return; }
            livre.relu = true;
        }
        const v = K.versKoreader(livre.noteeIci());
        if (!v || v.progress === livre.dernier) return;
        await appeler(c, 'PUT', '/syncs/progress', { document: livre.docs[0], ...v, device: 'Inko', device_id: c.appareil });
        livre.dernier = v.progress;
    }
    const partir = (id) => { clearTimeout(minuterie); return envoyer(id).catch((e) => { if (e.status === 401) noterRefus(true); }); };
    /** Une page a tourné : dix pages d'affilée n'envoient qu'une fois. */
    function noter(id) { clearTimeout(minuterie); minuterie = window.setTimeout(() => partir(id), ATTENTE); }

    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') for (const id of livres.keys()) partir(id); });
    window.addEventListener('online', () => { for (const id of livres.keys()) noter(id); });

    window.InkoKoreaderSeul = { SERVEUR, adresse, connecter, etat, retirer, position, noter, envoyer };
})();
