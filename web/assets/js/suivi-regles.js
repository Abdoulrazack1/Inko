// ============================================================
// suivi-regles.js — parler à un service de suivi (SUI-02, MOB-27)
// ------------------------------------------------------------
// En un seul exemplaire : le hub s'en sert (server/lib/suivi), et le téléphone
// sans PC aussi (suivi-seul.js). Il y a ici ce qui ne dépend ni de la base ni
// de la façon de joindre un site : la forme d'une entrée, la lecture d'une
// réponse, les six services, ce qu'il faut envoyer, et ce qui diffère.
//
// Une entrée de suivi a la même forme pour tous les services :
//   { statut, chapitre, volume, note, debut, fin, relectures }
//   · statut : reading | completed | planned | paused | dropped (ceux d'Inko)
//   · note : 0 à 10 (null = pas de note), convertie vers l'échelle du service
//   · debut / fin : 'AAAA-MM-JJ' ou null
// Chaque service ne connaît pas tout : ce qu'il ignore reste null, et
// `capacites` dit quels champs il garde.
// ============================================================
/* global module */
(function (fabrique) {
    const api = fabrique();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else window.InkoSuiviRegles = api;
})(() => {
    'use strict';
    const STATUTS = ['reading', 'completed', 'planned', 'paused', 'dropped'];
    const CHAMPS = ['statut', 'chapitre', 'volume', 'note', 'debut', 'fin', 'relectures'];

    class ErreurSuivi extends Error {
        /** code : RECONNECTER (jeton refusé, 409), IDENTIFIANTS (422), INTROUVABLE, DISTANT (le service ne répond pas), CONFIG, ENTREE */
        constructor(code, message, statut) {
            super(message);
            /** @type {number|undefined} secondes à attendre, quand le service limite les demandes */
            this.attendre = undefined;
            this.code = code; this.status = statut || (code === 'DISTANT' ? 502 : 400);
            // Un 5xx vient du service distant : son message est écrit pour la personne.
            if (this.status >= 500) this.upstream = true;
        }
    }

    /** La réponse d'un service : ses données, ou une erreur écrite pour la personne. */
    function analyser(r, o, nomService) {
        // Jamais 401 vers le navigateur : l'application y lirait « session
        // Inko expirée » et déconnecterait la personne.
        if (r.status === 401 || r.status === 403) {
            throw new ErreurSuivi(o.auth === false ? 'IDENTIFIANTS' : 'RECONNECTER',
                o.auth === false ? `${nomService} a refusé ces identifiants.` : `${nomService} ne reconnaît plus la connexion : reconnecte le compte.`, o.auth === false ? 422 : 409);
        }
        if (r.status === 404 && o.absentNul) return null;
        if (r.status === 429) {
            const e = new ErreurSuivi('DISTANT', `${nomService} limite les requêtes : réessaie dans une minute.`, 503);
            e.attendre = delaiDemande(r.headers);
            throw e;
        }
        if (r.status >= 500) throw new ErreurSuivi('DISTANT', `${nomService} ne répond pas pour l’instant (HTTP ${r.status}).`);
        if (r.status >= 400) {
            const msg = r.data && (r.data.error_description || r.data.message || r.data.error || (r.data.errors && r.data.errors[0] && (r.data.errors[0].detail || r.data.errors[0].title)));
            throw new ErreurSuivi(r.status === 404 ? 'INTROUVABLE' : 'ENTREE', `${nomService} a refusé la demande${msg && typeof msg === 'string' ? ` : ${msg.slice(0, 160)}` : ` (HTTP ${r.status})`}.`, r.status === 404 ? 404 : 422);
        }
        return r.data;
    }

    /** Ce que demande `Retry-After` (secondes ou date), entre 30 s et 1 h ; une minute sans rien. */
    function delaiDemande(entetes) {
        const v = entetes && entetes['retry-after'];
        const s = v == null ? NaN : /^\d+$/.test(String(v).trim()) ? Number(v) : (Date.parse(v) - Date.now()) / 1000;
        return Number.isFinite(s) ? Math.min(3600, Math.max(30, Math.ceil(s))) : 60;
    }

    // ── Conversions ──
    const entier = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null; };
    const nombre = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
    /** Une date du service (ISO, avec ou sans heure, ou {year,month,day}) → 'AAAA-MM-JJ' ou null. */
    function jour(v) {
        if (!v) return null;
        if (typeof v === 'object' && v.year) return `${v.year}-${String(v.month || 1).padStart(2, '0')}-${String(v.day || 1).padStart(2, '0')}`;
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
        return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
    }
    /** Note Inko (0–10) → échelle du service (0–max), arrondie ; 0 ou null = pas de note. */
    const versEchelle = (note, max) => (note == null || !(note > 0) ? null : Math.round(Math.min(10, note) * max / 10));
    const depuisEchelle = (v, max) => { const n = nombre(v); return n == null || n <= 0 ? null : Math.round(n * 100 / max) / 10; };

    /** Une entrée venue d'Inko, nettoyée : champs inconnus retirés, valeurs bornées. */
    function entreeValide(e) {
        const o = {};
        if (!e || typeof e !== 'object') return o;
        if (e.statut !== undefined) {
            if (!STATUTS.includes(e.statut)) throw new ErreurSuivi('ENTREE', 'Statut inconnu.');
            o.statut = e.statut;
        }
        for (const k of ['chapitre', 'volume', 'relectures']) if (e[k] !== undefined) o[k] = e[k] === null || e[k] === '' ? null : entier(e[k]);
        if (e.note !== undefined) { const n = e.note === null || e.note === '' ? null : nombre(e.note); o.note = n == null ? null : Math.max(0, Math.min(10, n)); }
        for (const k of ['debut', 'fin']) if (e[k] !== undefined) o[k] = e[k] === null || e[k] === '' ? null : jour(e[k]);
        return o;
    }

    /** Statut d'un service → statut Inko, par table. */
    const traduire = (table, v, defaut = null) => (v != null && Object.prototype.hasOwnProperty.call(table, v) ? table[v] : defaut);
    const inverser = (table) => Object.fromEntries(Object.entries(table).map(([a, b]) => [b, a]));

    /** Sans l'identifiant de l'application, MyAnimeList et Shikimori n'accordent rien. */
    function exiger(client, nom) {
        if (!client || !client.id) throw new ErreurSuivi('CONFIG', `Il manque l’identifiant de l’application ${nom} : saisis-le dans Paramètres.`, 409);
        return client;
    }

    // MyAnimeList (API v2, OAuth 2 avec PKCE).
    // Pas de clé commune : la personne (l'administrateur, sur un PC) crée une
    // application gratuite et en saisit l'identifiant client.
    function myanimelist(C) {
        const API = 'https://api.myanimelist.net/v2';
        const OAUTH = 'https://myanimelist.net/v1/oauth2';
        const NOM = 'MyAnimeList';
        const STATUTS = { reading: 'reading', completed: 'completed', plan_to_read: 'planned', on_hold: 'paused', dropped: 'dropped' };
        const VERS = C.inverser(STATUTS);
        const CHAMPS = 'status,num_chapters_read,num_volumes_read,score,start_date,finish_date,num_times_reread,is_rereading';

        const req = (o, s) => C.requete({ ...o, url: API + o.url, entetes: { ...(o.entetes || {}), ...(s ? { Authorization: 'Bearer ' + s.jeton } : {}) } }, NOM);
        const formulaire = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]));
        const entree = (l) => ({
            statut: C.traduire(STATUTS, l.status, 'reading'), chapitre: C.entier(l.num_chapters_read), volume: C.entier(l.num_volumes_read),
            note: l.score ? C.nombre(l.score) : null, debut: C.jour(l.start_date), fin: C.jour(l.finish_date), relectures: C.entier(l.num_times_reread),
        });
        function jetons(r) {
            if (!r || !r.access_token) throw new C.ErreurSuivi('IDENTIFIANTS', 'MyAnimeList n’a pas accordé l’accès.');
            return { jeton: r.access_token, rafraichir: r.refresh_token || null, expire: r.expires_in ? Date.now() + r.expires_in * 1000 : null };
        }
        const POST_FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };

        return {
            id: 'myanimelist', nom: NOM, site: 'https://myanimelist.net',
            connexion: 'oauth', pkce: true, secretFacultatif: true,
            capacites: ['statut', 'chapitre', 'volume', 'note', 'debut', 'fin', 'relectures'],
            autoriser({ client, etat, defi, redirection }) {
                const q = new URLSearchParams({ response_type: 'code', client_id: client.id, state: etat, code_challenge: defi, code_challenge_method: 'plain', redirect_uri: redirection });
                return `${OAUTH}/authorize?${q}`;
            },
            async connecter({ code, verificateur, redirection, client }) {
                exiger(client, NOM);
                const t = jetons(await C.requete({ methode: 'POST', url: `${OAUTH}/token`, auth: false, entetes: POST_FORM, corps: formulaire({
                    client_id: client.id, client_secret: client.secret || undefined, grant_type: 'authorization_code', code, code_verifier: verificateur, redirect_uri: redirection,
                }) }, NOM));
                const moi = await req({ url: '/users/@me' }, t);
                return { ...t, compte: { id: String(moi && moi.id || ''), nom: (moi && moi.name) || NOM } };
            },
            async rafraichir(s, { client }) {
                exiger(client, NOM);
                if (!s.rafraichir) throw new C.ErreurSuivi('RECONNECTER', 'MyAnimeList ne reconnaît plus la connexion : reconnecte le compte.', 409);
                return jetons(await C.requete({ methode: 'POST', url: `${OAUTH}/token`, auth: false, entetes: POST_FORM, corps: formulaire({
                    client_id: client.id, client_secret: client.secret || undefined, grant_type: 'refresh_token', refresh_token: s.rafraichir,
                }) }, NOM));
            },
            async chercher(titre, s) {
                const r = await req({ url: '/manga', params: { q: titre.slice(0, 64), limit: 10, fields: 'start_date' } }, s);
                return ((r && r.data) || []).map(x => x.node).filter(Boolean).map(x => ({
                    id: String(x.id), titre: x.title, annee: x.start_date ? Number(String(x.start_date).slice(0, 4)) : null,
                    url: `https://myanimelist.net/manga/${x.id}`, couverture: (x.main_picture && x.main_picture.medium) || null,
                }));
            },
            async lire(s, id) {
                const r = await req({ url: `/manga/${encodeURIComponent(id)}`, params: { fields: 'my_list_status' }, absentNul: true }, s);
                return r && r.my_list_status ? entree(r.my_list_status) : null;
            },
            async ecrire(s, id, e) {
                const f = {};
                if (e.statut !== undefined) f.status = VERS[e.statut];
                if (e.chapitre !== undefined) f.num_chapters_read = e.chapitre ?? 0;
                if (e.volume !== undefined) f.num_volumes_read = e.volume ?? 0;
                if (e.note !== undefined) f.score = e.note == null ? 0 : Math.round(e.note);
                if (e.debut !== undefined) f.start_date = e.debut || '';
                if (e.fin !== undefined) f.finish_date = e.fin || '';
                if (e.relectures !== undefined) f.num_times_reread = e.relectures ?? 0;
                await req({ methode: 'PATCH', url: `/manga/${encodeURIComponent(id)}/my_list_status`, entetes: POST_FORM, corps: formulaire(f) }, s);
            },
            async liste(s) {
                const tout = [];
                let offset = 0;
                for (let i = 0; i < 20; i++) {
                    const r = await req({ url: '/users/@me/mangalist', params: { fields: 'list_status', limit: 1000, offset, nsfw: true } }, s);
                    const l = (r && r.data) || [];
                    for (const x of l) if (x.node) tout.push({ id: String(x.node.id), titre: x.node.title, entree: entree(x.list_status || {}) });
                    if (!(r && r.paging && r.paging.next)) break;
                    offset += l.length;
                }
                return tout;
            },
            STATUTS,
        };
    }

    // Shikimori (OAuth 2, application de la personne). Notes sur 10 ; pas de dates.
    function shikimori(C) {
        const SITE = 'https://shikimori.io';
        const NOM = 'Shikimori';
        const STATUTS = { watching: 'reading', rewatching: 'reading', completed: 'completed', planned: 'planned', on_hold: 'paused', dropped: 'dropped' };
        const VERS = { reading: 'watching', completed: 'completed', planned: 'planned', paused: 'on_hold', dropped: 'dropped' };

        const req = (o, s) => C.requete({ ...o, url: SITE + o.url, entetes: s ? { Authorization: 'Bearer ' + s.jeton } : {} }, NOM);
        const entree = (r) => ({
            statut: C.traduire(STATUTS, r.status, 'reading'), chapitre: C.entier(r.chapters), volume: C.entier(r.volumes),
            note: r.score ? C.nombre(r.score) : null, debut: null, fin: null, relectures: C.entier(r.rewatches),
        });
        function jetons(r) {
            if (!r || !r.access_token) throw new C.ErreurSuivi('IDENTIFIANTS', 'Shikimori n’a pas accordé l’accès.');
            return { jeton: r.access_token, rafraichir: r.refresh_token || null, expire: r.expires_in ? Date.now() + r.expires_in * 1000 : null };
        }

        return {
            id: 'shikimori', nom: NOM, site: SITE,
            connexion: 'oauth', pkce: false,
            capacites: ['statut', 'chapitre', 'volume', 'note', 'relectures'],
            autoriser({ client, etat, redirection }) {
                const q = new URLSearchParams({ client_id: client.id, redirect_uri: redirection, response_type: 'code', scope: 'user_rates', state: etat });
                return `${SITE}/oauth/authorize?${q}`;
            },
            async connecter({ code, redirection, client }) {
                exiger(client, NOM);
                const t = jetons(await C.requete({ methode: 'POST', url: `${SITE}/oauth/token`, auth: false, corps: {
                    grant_type: 'authorization_code', client_id: client.id, client_secret: client.secret, code, redirect_uri: redirection,
                } }, NOM));
                const moi = await req({ url: '/api/users/whoami' }, t);
                if (!moi || !moi.id) throw new C.ErreurSuivi('IDENTIFIANTS', 'Shikimori n’a pas rendu de compte.');
                return { ...t, compte: { id: String(moi.id), nom: moi.nickname || NOM } };
            },
            async rafraichir(s, { client }) {
                exiger(client, NOM);
                if (!s.rafraichir) throw new C.ErreurSuivi('RECONNECTER', 'Shikimori ne reconnaît plus la connexion : reconnecte le compte.', 409);
                return jetons(await C.requete({ methode: 'POST', url: `${SITE}/oauth/token`, auth: false, corps: {
                    grant_type: 'refresh_token', client_id: client.id, client_secret: client.secret, refresh_token: s.rafraichir,
                } }, NOM));
            },
            async chercher(titre) {
                const r = await req({ url: '/api/mangas', params: { search: titre, limit: 10 } });
                return (Array.isArray(r) ? r : []).map(x => ({
                    id: String(x.id), titre: x.name || x.russian || '', annee: x.aired_on ? Number(String(x.aired_on).slice(0, 4)) : null,
                    url: x.url ? SITE + x.url : null, couverture: x.image && x.image.preview ? SITE + x.image.preview : null,
                }));
            },
            async _brute(s, id) {
                const r = await req({ url: '/api/v2/user_rates', params: { user_id: s.compte.id, target_id: id, target_type: 'Manga' } }, s);
                return (Array.isArray(r) && r[0]) || null;
            },
            async lire(s, id) { const r = await this._brute(s, id); return r ? entree(r) : null; },
            async ecrire(s, id, e) {
                const u = {};
                if (e.statut !== undefined) u.status = VERS[e.statut];
                if (e.chapitre !== undefined) u.chapters = e.chapitre ?? 0;
                if (e.volume !== undefined) u.volumes = e.volume ?? 0;
                if (e.note !== undefined) u.score = e.note == null ? 0 : Math.round(e.note);
                if (e.relectures !== undefined) u.rewatches = e.relectures ?? 0;
                const r = await this._brute(s, id);
                if (r) await req({ methode: 'PATCH', url: `/api/v2/user_rates/${encodeURIComponent(r.id)}`, corps: { user_rate: u } }, s);
                else await req({ methode: 'POST', url: '/api/v2/user_rates', corps: { user_rate: { status: 'watching', ...u, user_id: Number(s.compte.id), target_id: Number(id), target_type: 'Manga' } } }, s);
            },
            async liste(s) {
                const r = await req({ url: '/api/v2/user_rates', params: { user_id: s.compte.id, target_type: 'Manga' } }, s);
                const lignes = Array.isArray(r) ? r : [];
                // Les taux ne portent pas le titre : la liste des mangas du compte le donne.
                const titres = {};
                for (let page = 1; page <= 20; page++) {
                    const m = await req({ url: `/api/users/${encodeURIComponent(s.compte.id)}/manga_rates`, params: { limit: 5000, page } }, s).catch(() => []);
                    for (const x of Array.isArray(m) ? m : []) if (x.manga) titres[x.manga.id] = x.manga.name;
                    if (!Array.isArray(m) || m.length < 5000) break;
                }
                return lignes.map(x => ({ id: String(x.target_id), titre: titres[x.target_id] || '', entree: entree(x) }));
            },
            STATUTS,
        };
    }

    // MangaUpdates (API v1, identifiant et mot de passe).
    // Le mot de passe sert une fois, à ouvrir la session ; seul le jeton est gardé.
    function mangaupdates(C) {
        const BASE = 'https://api.mangaupdates.com/v1';
        const NOM = 'MangaUpdates';
        // Listes standard de MangaUpdates : 0 lecture, 1 envies, 2 terminées, 3 abandonnées, 4 en pause.
        const LISTES = { 0: 'reading', 1: 'planned', 2: 'completed', 3: 'dropped', 4: 'paused' };
        const VERS_LISTE = C.inverser(LISTES);

        const req = (o, s) => C.requete({ ...o, url: BASE + o.url, entetes: s ? { Authorization: 'Bearer ' + s.jeton } : {} }, NOM);

        return {
            id: 'mangaupdates', nom: NOM, site: 'https://www.mangaupdates.com',
            connexion: 'motdepasse',
            capacites: ['statut', 'chapitre', 'volume', 'note'],
            async connecter({ identifiant, motDePasse }) {
                if (!identifiant || !motDePasse) throw new C.ErreurSuivi('ENTREE', 'Identifiant et mot de passe MangaUpdates requis.');
                const r = await req({ methode: 'PUT', url: '/account/login', corps: { username: identifiant, password: motDePasse }, auth: false });
                const ctx = r && r.context;
                if (!ctx || !ctx.session_token) throw new C.ErreurSuivi('IDENTIFIANTS', 'MangaUpdates a refusé ces identifiants.');
                return { jeton: ctx.session_token, compte: { id: String(ctx.uid || ''), nom: identifiant } };
            },
            async chercher(titre) {
                const r = await req({ methode: 'POST', url: '/series/search', corps: { search: titre, perpage: 10 } });
                return ((r && r.results) || []).map(x => x.record).filter(Boolean).map(x => ({
                    id: String(x.series_id), titre: x.title, annee: x.year || null, url: x.url || null,
                    couverture: (x.image && x.image.url && x.image.url.thumb) || null,
                }));
            },
            async lire(s, id) {
                const r = await req({ url: `/lists/series/${encodeURIComponent(id)}`, absentNul: true }, s);
                if (!r) return null;
                let note = null;
                const n = await req({ url: `/series/${encodeURIComponent(id)}/rating`, absentNul: true }, s).catch(() => null);
                if (n && n.rating != null) note = C.nombre(n.rating);
                return {
                    statut: C.traduire(LISTES, r.list_id, 'reading'),
                    chapitre: C.entier(r.status && r.status.chapter), volume: C.entier(r.status && r.status.volume),
                    note, debut: null, fin: null, relectures: null,
                };
            },
            async ecrire(s, id, e) {
                const avant = await this.lire(s, id);
                const statut = e.statut || (avant && avant.statut) || 'reading';
                const corps = [{
                    series: { id: Number(id) }, list_id: Number(VERS_LISTE[statut]),
                    status: { chapter: e.chapitre ?? (avant && avant.chapitre) ?? 0, volume: e.volume ?? (avant && avant.volume) ?? 0 },
                }];
                await req({ methode: 'POST', url: avant ? '/lists/series/update' : '/lists/series', corps }, s);
                if (e.note !== undefined) {
                    if (e.note == null) await req({ methode: 'DELETE', url: `/series/${encodeURIComponent(id)}/rating`, absentNul: true }, s);
                    else await req({ methode: 'PUT', url: `/series/${encodeURIComponent(id)}/rating`, corps: { rating: Math.round(e.note * 10) / 10 } }, s);
                }
            },
            async liste(s) {
                const tout = [];
                for (const lid of Object.keys(LISTES)) {
                    for (let page = 1; page <= 20; page++) {
                        const r = await req({ methode: 'POST', url: `/lists/${lid}/search`, corps: { page, perpage: 100 } }, s);
                        const l = (r && r.results) || [];
                        for (const x of l) {
                            const rec = x.record || x;
                            if (!rec.series) continue;
                            tout.push({ id: String(rec.series.id), titre: rec.series.title, entree: {
                                statut: LISTES[lid], chapitre: C.entier(rec.status && rec.status.chapter), volume: C.entier(rec.status && rec.status.volume),
                                note: null, debut: null, fin: null, relectures: null,
                            } });
                        }
                        if (l.length < 100) break;
                    }
                }
                return tout;
            },
            LISTES,
        };
    }

    // Kitsu (JSON:API, connexion par mot de passe OAuth).
    // Kitsu publie lui-même l'identifiant client de ses applications : aucune clé
    // à demander. Le mot de passe ouvre la session ; le jeton se rafraîchit.
    function kitsu(C) {
        const BASE = 'https://kitsu.app/api/edge';
        const JETON = 'https://kitsu.app/api/oauth/token';
        const NOM = 'Kitsu';
        // Valeurs PUBLIQUES, données par la documentation de Kitsu à toute
        // application : elles n'ouvrent rien sans l'identifiant et le mot de passe de
        // la personne. D'où l'exception pour l'analyse de secrets.
        const CLIENT = {
            id: 'dd031b32d2f56c990b1425efe6c42ad847e7fe3ab46bf1299f05ecd856bdb7dd', // gitleaks:allow
            secret: '54d7307928f63414defd96399fc31ba847961ceaecef3a5fd93144e960c0e151', // gitleaks:allow
        };
        const STATUTS = { current: 'reading', completed: 'completed', planned: 'planned', on_hold: 'paused', dropped: 'dropped' };
        const VERS = C.inverser(STATUTS);
        const JSONAPI = { 'Content-Type': 'application/vnd.api+json', Accept: 'application/vnd.api+json' };

        const req = (o, s) => C.requete({ ...o, url: BASE + o.url, entetes: { ...JSONAPI, ...(s ? { Authorization: 'Bearer ' + s.jeton } : {}) } }, NOM);

        function jetons(r) {
            if (!r || !r.access_token) throw new C.ErreurSuivi('IDENTIFIANTS', 'Kitsu a refusé ces identifiants.');
            return { jeton: r.access_token, rafraichir: r.refresh_token || null, expire: r.expires_in ? Date.now() + r.expires_in * 1000 : null };
        }
        const entree = (a) => ({
            statut: C.traduire(STATUTS, a.status, 'reading'),
            chapitre: C.entier(a.progress), volume: C.entier(a.volumesOwned),
            note: C.depuisEchelle(a.ratingTwenty, 20), debut: C.jour(a.startedAt), fin: C.jour(a.finishedAt),
            relectures: C.entier(a.reconsumeCount),
        });

        return {
            id: 'kitsu', nom: NOM, site: 'https://kitsu.app',
            connexion: 'motdepasse',
            capacites: ['statut', 'chapitre', 'volume', 'note', 'debut', 'fin', 'relectures'],
            async connecter({ identifiant, motDePasse }) {
                if (!identifiant || !motDePasse) throw new C.ErreurSuivi('ENTREE', 'Adresse e-mail et mot de passe Kitsu requis.');
                const t = jetons(await C.requete({ methode: 'POST', url: JETON, auth: false, corps: {
                    grant_type: 'password', username: identifiant, password: motDePasse, client_id: CLIENT.id, client_secret: CLIENT.secret,
                } }, NOM));
                const moi = await req({ url: '/users', params: { 'filter[self]': 'true' } }, t);
                const u = moi && moi.data && moi.data[0];
                if (!u) throw new C.ErreurSuivi('IDENTIFIANTS', 'Kitsu n’a pas rendu de compte.');
                return { ...t, compte: { id: String(u.id), nom: (u.attributes && (u.attributes.name || u.attributes.slug)) || identifiant } };
            },
            async rafraichir(s) {
                if (!s.rafraichir) throw new C.ErreurSuivi('RECONNECTER', 'Kitsu ne reconnaît plus la connexion : reconnecte le compte.', 409);
                return jetons(await C.requete({ methode: 'POST', url: JETON, auth: false, corps: {
                    grant_type: 'refresh_token', refresh_token: s.rafraichir, client_id: CLIENT.id, client_secret: CLIENT.secret,
                } }, NOM));
            },
            async chercher(titre) {
                const r = await req({ url: '/manga', params: { 'filter[text]': titre, 'page[limit]': 10 } });
                return ((r && r.data) || []).map(x => ({
                    id: String(x.id), titre: (x.attributes && (x.attributes.canonicalTitle || (x.attributes.titles && x.attributes.titles.en))) || '',
                    annee: x.attributes && x.attributes.startDate ? Number(String(x.attributes.startDate).slice(0, 4)) : null,
                    url: x.attributes && x.attributes.slug ? `https://kitsu.app/manga/${x.attributes.slug}` : null,
                    couverture: (x.attributes && x.attributes.posterImage && x.attributes.posterImage.small) || null,
                }));
            },
            async _brute(s, id) {
                const r = await req({ url: '/library-entries', params: { 'filter[userId]': s.compte.id, 'filter[mangaId]': id, 'filter[kind]': 'manga' } }, s);
                return (r && r.data && r.data[0]) || null;
            },
            async lire(s, id) {
                const x = await this._brute(s, id);
                return x ? entree(x.attributes || {}) : null;
            },
            async ecrire(s, id, e) {
                const x = await this._brute(s, id);
                const a = {};
                if (e.statut !== undefined) a.status = VERS[e.statut];
                if (e.chapitre !== undefined) a.progress = e.chapitre ?? 0;
                if (e.volume !== undefined) a.volumesOwned = e.volume ?? 0;
                if (e.note !== undefined) a.ratingTwenty = C.versEchelle(e.note, 20) && Math.max(2, C.versEchelle(e.note, 20));
                if (e.debut !== undefined) a.startedAt = e.debut ? e.debut + 'T00:00:00.000Z' : null;
                if (e.fin !== undefined) a.finishedAt = e.fin ? e.fin + 'T00:00:00.000Z' : null;
                if (e.relectures !== undefined) a.reconsumeCount = e.relectures ?? 0;
                if (x) {
                    await req({ methode: 'PATCH', url: `/library-entries/${encodeURIComponent(x.id)}`, corps: { data: { id: x.id, type: 'libraryEntries', attributes: a } } }, s);
                } else {
                    if (!a.status) a.status = 'current';
                    await req({ methode: 'POST', url: '/library-entries', corps: { data: { type: 'libraryEntries', attributes: a, relationships: {
                        user: { data: { type: 'users', id: s.compte.id } }, media: { data: { type: 'manga', id: String(id) } },
                    } } } }, s);
                }
            },
            async liste(s) {
                const tout = [];
                let url = '/library-entries';
                let params = { 'filter[userId]': s.compte.id, 'filter[kind]': 'manga', include: 'manga', 'page[limit]': 500 };
                for (let i = 0; i < 40 && url; i++) {
                    const r = await req({ url, params }, s);
                    const titres = Object.fromEntries(((r && r.included) || []).map(m => [m.id, m.attributes && m.attributes.canonicalTitle]));
                    for (const x of (r && r.data) || []) {
                        const mid = x.relationships && x.relationships.manga && x.relationships.manga.data && x.relationships.manga.data.id;
                        if (mid) tout.push({ id: String(mid), titre: titres[mid] || '', entree: entree(x.attributes || {}) });
                    }
                    const suivant = r && r.links && r.links.next;
                    url = suivant && suivant.startsWith(BASE) ? suivant.slice(BASE.length) : null;
                    params = undefined;
                }
                return tout;
            },
            STATUTS,
        };
    }

    // Bangumi (API v0, jeton personnel).
    // Le jeton se crée sur https://next.bgm.tv/demo/access-token ; aucune
    // application à enregistrer. Bangumi range les mangas parmi les livres (type 1).
    function bangumi(C) {
        const BASE = 'https://api.bgm.tv';
        const NOM = 'Bangumi';
        // Collections : 1 envie, 2 terminé, 3 en cours, 4 en pause, 5 abandonné.
        const TYPES = { 1: 'planned', 2: 'completed', 3: 'reading', 4: 'paused', 5: 'dropped' };
        const VERS = C.inverser(TYPES);

        const req = (o, s) => C.requete({ ...o, url: BASE + o.url, entetes: s ? { Authorization: 'Bearer ' + s.jeton } : {} }, NOM);
        const entree = (c) => ({
            statut: C.traduire(TYPES, c.type, 'reading'), chapitre: C.entier(c.ep_status), volume: C.entier(c.vol_status),
            note: c.rate ? C.nombre(c.rate) : null, debut: null, fin: null, relectures: null,
        });

        return {
            id: 'bangumi', nom: NOM, site: 'https://bgm.tv',
            connexion: 'jeton', aideJeton: 'https://next.bgm.tv/demo/access-token',
            capacites: ['statut', 'chapitre', 'volume', 'note'],
            async connecter({ jeton }) {
                if (!jeton) throw new C.ErreurSuivi('ENTREE', 'Colle le jeton créé sur Bangumi.');
                const moi = await C.requete({ url: BASE + '/v0/me', entetes: { Authorization: 'Bearer ' + jeton }, auth: false }, NOM);
                if (!moi || !moi.username) throw new C.ErreurSuivi('IDENTIFIANTS', 'Bangumi n’a pas reconnu ce jeton.');
                return { jeton, compte: { id: String(moi.username), nom: moi.nickname || moi.username } };
            },
            async chercher(titre) {
                const r = await req({ methode: 'POST', url: '/v0/search/subjects', params: { limit: 10 }, corps: { keyword: titre, filter: { type: [1] } } });
                return ((r && r.data) || []).map(x => ({
                    id: String(x.id), titre: x.name_cn || x.name || '', annee: x.date ? Number(String(x.date).slice(0, 4)) : null,
                    url: `https://bgm.tv/subject/${x.id}`, couverture: (x.images && (x.images.small || x.images.common)) || null,
                }));
            },
            async lire(s, id) {
                const c = await req({ url: `/v0/users/${encodeURIComponent(s.compte.id)}/collections/${encodeURIComponent(id)}`, absentNul: true }, s);
                return c ? entree(c) : null;
            },
            async ecrire(s, id, e) {
                const avant = await this.lire(s, id);
                const corps = {};
                if (e.statut !== undefined || !avant) corps.type = Number(VERS[e.statut || 'reading']);
                if (e.note !== undefined) corps.rate = e.note == null ? 0 : Math.round(e.note);
                if (Object.keys(corps).length) await req({ methode: avant ? 'PATCH' : 'POST', url: `/v0/users/-/collections/${encodeURIComponent(id)}`, corps }, s);
                const prog = {};
                if (e.chapitre !== undefined) prog.ep_status = e.chapitre ?? 0;
                if (e.volume !== undefined) prog.vol_status = e.volume ?? 0;
                if (Object.keys(prog).length) await req({ methode: 'PATCH', url: `/v0/users/-/collections/${encodeURIComponent(id)}`, corps: prog }, s);
            },
            async liste(s) {
                const tout = [];
                for (let offset = 0; offset < 5000; offset += 100) {
                    const r = await req({ url: `/v0/users/${encodeURIComponent(s.compte.id)}/collections`, params: { subject_type: 1, limit: 100, offset } }, s);
                    const l = (r && r.data) || [];
                    for (const c of l) tout.push({ id: String(c.subject_id), titre: (c.subject && (c.subject.name_cn || c.subject.name)) || '', entree: entree(c) });
                    if (l.length < 100) break;
                }
                return tout;
            },
            TYPES,
        };
    }

    // MangaBaka (API v1, jeton personnel « mb-… »).
    // Le jeton se crée dans les réglages du compte MangaBaka. Notes sur 100.
    function mangabaka(C) {
        const BASE = 'https://api.mangabaka.org/v1';
        const NOM = 'MangaBaka';
        const ETATS = { reading: 'reading', rereading: 'reading', completed: 'completed', plan_to_read: 'planned', considering: 'planned', planned: 'planned', paused: 'paused', on_hold: 'paused', dropped: 'dropped' };
        // À l'écriture, MangaBaka refuse `planned` et `on_hold` : seulement ceux-ci.
        const VERS = { reading: 'reading', completed: 'completed', planned: 'plan_to_read', paused: 'paused', dropped: 'dropped' };

        const req = (o, s) => C.requete({ ...o, url: BASE + o.url, entetes: s ? { 'x-api-key': s.jeton } : {} }, NOM);
        const donnees = (r) => (r && (r.data !== undefined ? r.data : r)) || null;
        const entree = (x) => ({
            statut: C.traduire(ETATS, x.state, 'reading'), chapitre: C.entier(x.progress_chapter), volume: C.entier(x.progress_volume),
            note: C.depuisEchelle(x.rating, 100), debut: C.jour(x.start_date), fin: C.jour(x.finish_date), relectures: C.entier(x.number_of_rereads),
        });

        return {
            id: 'mangabaka', nom: NOM, site: 'https://mangabaka.org',
            connexion: 'jeton', aideJeton: 'https://mangabaka.org/settings',
            capacites: ['statut', 'chapitre', 'volume', 'note'],
            async connecter({ jeton }) {
                if (!jeton || !/^mb-/.test(jeton)) throw new C.ErreurSuivi('ENTREE', 'Le jeton MangaBaka commence par « mb- ».');
                const moi = donnees(await C.requete({ url: BASE + '/my/profile', entetes: { 'x-api-key': jeton }, auth: false }, NOM));
                if (!moi) throw new C.ErreurSuivi('IDENTIFIANTS', 'MangaBaka n’a pas reconnu ce jeton.');
                return { jeton, compte: { id: String(moi.id || moi.username || ''), nom: moi.username || moi.name || 'MangaBaka' } };
            },
            async chercher(titre) {
                const r = donnees(await req({ url: '/series/search', params: { q: titre, limit: 10 } }));
                return (Array.isArray(r) ? r : []).map(x => ({
                    id: String(x.id), titre: x.title || x.romanized_title || '', annee: x.year || null,
                    url: `https://mangabaka.org/${x.id}`, couverture: (x.cover && (x.cover.small || x.cover.raw && x.cover.raw.url)) || null,
                }));
            },
            async lire(s, id) {
                const x = donnees(await req({ url: `/my/library/${encodeURIComponent(id)}`, absentNul: true }, s));
                return x ? entree(x) : null;
            },
            async ecrire(s, id, e) {
                const corps = {};
                if (e.statut !== undefined) corps.state = VERS[e.statut];
                if (e.chapitre !== undefined) corps.progress_chapter = e.chapitre;
                if (e.volume !== undefined) corps.progress_volume = e.volume;
                if (e.note !== undefined) corps.rating = C.versEchelle(e.note, 100);
                const avant = await this.lire(s, id);
                if (!avant && !corps.state) corps.state = 'reading';
                await req({ methode: avant ? 'PATCH' : 'POST', url: `/my/library/${encodeURIComponent(id)}`, corps }, s);
            },
            async liste(s) {
                const tout = [];
                for (let page = 1; page <= 100; page++) {
                    const r = await req({ url: '/my/library', params: { page, limit: 100 } }, s);
                    for (const x of (donnees(r) || [])) {
                        const sid = x.series_id || (x.series && x.series.id);
                        if (sid) tout.push({ id: String(sid), titre: (x.series && x.series.title) || '', entree: entree(x) });
                    }
                    if (!r || !r.pagination || !r.pagination.next) break;
                }
                return tout;
            },
            ETATS,
        };
    }

    // ── Que faut-il envoyer ? ──
    // Après une panne : 1 min, 5 min, 30 min, 2 h, 6 h, puis deux fois par jour.
    const DELAIS = [60, 300, 1800, 7200, 21600, 43200, 43200];
    const memeNote = (a, b) => Math.round((a ?? 0) * 2) === Math.round((b ?? 0) * 2);
    /**
     * Les champs à écrire, d'après l'état d'Inko et l'entrée du service. Pure.
     * @param {{statut?:string|null, chapitre?:number|null, note?:number|null}} inko
     * @param {object|null} distante  l'entrée du service, ou null s'il n'a pas la série
     * @param {string[]} champs       ce qui a changé dans Inko
     */
    function aEnvoyer(inko, distante, champs, force = false) {
        const d = distante || {}, e = {};
        const veut = (c) => champs.includes(c) && inko[c] != null;
        if (veut('chapitre') && (force ? inko.chapitre !== (d.chapitre ?? 0) : inko.chapitre > (d.chapitre ?? 0))) e.chapitre = inko.chapitre;
        if (veut('note') && !memeNote(inko.note, d.note)) e.note = inko.note;
        if (veut('statut') && inko.statut !== d.statut) e.statut = inko.statut;
        // Lire fait passer « à lire » ou « en pause » en « en cours » ; une série
        // terminée ou abandonnée là-bas ne change que si on le dit dans Inko.
        else if (e.chapitre !== undefined && !['reading', 'completed', 'dropped'].includes(d.statut)) e.statut = inko.statut === 'completed' ? 'completed' : 'reading';
        if (!distante && Object.keys(e).length && !e.statut) e.statut = inko.statut || 'reading';
        return e;
    }

    // ── Reconnaître une série par son titre ──
    const normaliser = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9぀-ヿ一-鿿]+/g, ' ').trim();
    function ressemblance(a, b) {
        const x = normaliser(a), y = normaliser(b);
        if (!x || !y) return 0;
        if (x === y) return 1;
        const paires = (t) => { const m = new Map(); for (let i = 0; i < t.length - 1; i++) { const p = t.slice(i, i + 2); m.set(p, (m.get(p) || 0) + 1); } return m; };
        const px = paires(x), py = paires(y);
        let commun = 0;
        for (const [p, n] of px) commun += Math.min(n, py.get(p) || 0);
        return Math.round((2 * commun / Math.max(1, (x.length - 1) + (y.length - 1))) * 100) / 100;
    }
    const MAX_LOT = 30;
    /**
     * Pour chaque série, la fiche la plus probable : d'abord dans la liste que la
     * personne a déjà sur le service (aucune recherche), sinon par une recherche
     * du titre. `confiance` va de 0 à 1 ; l'interface coche d'office au-dessus de 0,9.
     */
    async function proposer(a, s, series) {
        const lot = (Array.isArray(series) ? series : []).slice(0, MAX_LOT).filter(x => x && x.mangaId && x.titre);
        let distante = [];
        try { distante = await a.liste(s); } catch (e) { if (e.code === 'RECONNECTER') throw e; }
        const rendu = [];
        for (const x of lot) {
            let meilleur = null;
            for (const d of distante) {
                const r = ressemblance(x.titre, d.titre);
                if (!meilleur || r > meilleur.confiance) meilleur = { candidat: { id: d.id, titre: d.titre }, confiance: r, sur: 'liste' };
            }
            if (!meilleur || meilleur.confiance < 0.9) {
                try {
                    const res = await a.chercher(String(x.titre).slice(0, 200), s);
                    for (const c of res.slice(0, 5)) {
                        const r = ressemblance(x.titre, c.titre);
                        if (!meilleur || r > meilleur.confiance) meilleur = { candidat: { id: c.id, titre: c.titre, annee: c.annee || null }, confiance: r, sur: 'recherche' };
                    }
                } catch (e) { if (e.code === 'RECONNECTER') throw e; }
            }
            rendu.push({ mangaId: x.mangaId, source: x.source || '', titre: x.titre, ...(meilleur && meilleur.confiance >= 0.3 ? meilleur : { candidat: null, confiance: 0, sur: null }) });
        }
        return rendu;
    }

    // ── SUI-05 : ce qui diffère entre Inko et un service ──
    const COMPARES = ['statut', 'chapitre', 'note'];
    const egal = (c, a, b) => (c === 'note' ? Math.round((a ?? 0) * 2) === Math.round((b ?? 0) * 2) : (a ?? null) === (b ?? null) || (c === 'chapitre' && (a ?? 0) === (b ?? 0)));
    /**
     * @param {{capacites: string[]}} a  le service
     * @param {object[]} inko           { mangaId, source, titre, entree } par série de la bibliothèque
     * @param {object[]} liens          { manga_id, source, distant_id, distant_titre }
     * @param {object[]} entrees        la liste du service
     */
    function ecarts(a, inko, liens, entrees) {
        const lien = new Map(liens.map(l => [`${l.manga_id}|${l.source}`, l]));
        const distante = new Map(entrees.map(d => [d.id, d]));
        const champs = COMPARES.filter(c => a.capacites.includes(c));
        const lignes = [];
        let nonAssociees = 0, identiques = 0;
        for (const s of inko) {
            const l = lien.get(`${s.mangaId}|${s.source}`) || lien.get(`${s.mangaId}|`);
            if (!l) { nonAssociees++; continue; }
            const d = distante.get(String(l.distant_id));
            const service_ = d ? d.entree : null;
            const differents = champs.filter(c => !service_ || !egal(c, s.entree[c], service_[c]));
            if (!differents.length) { identiques++; continue; }
            lignes.push({ mangaId: s.mangaId, source: s.source, titre: s.titre, distantId: l.distant_id, distantTitre: l.distant_titre,
                absent: !service_, champs: differents, inko: s.entree, service: service_ });
        }
        return { champs, lignes, identiques, nonAssociees };
    }

    /** Les six services, avec la `requete` de celui qui appelle. */
    const services = (requete) => { const C = { requete, ErreurSuivi, entier, nombre, jour, versEchelle, depuisEchelle, traduire, inverser }; return { myanimelist: myanimelist(C), mangaupdates: mangaupdates(C), kitsu: kitsu(C), shikimori: shikimori(C), bangumi: bangumi(C), mangabaka: mangabaka(C) }; };

    return { STATUTS, CHAMPS, ErreurSuivi, analyser, delaiDemande, entier, nombre, jour, versEchelle, depuisEchelle, entreeValide, traduire, inverser, services, DELAIS, aEnvoyer, ressemblance, proposer, ecarts };
});
