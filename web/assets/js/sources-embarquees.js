// ============================================================
// sources-embarquees.js — le téléphone interroge les sources LUI-MÊME
// ------------------------------------------------------------
// Jusqu'ici le téléphone ne savait rien faire seul : le hub scrapait, il
// affichait. Sans ordinateur allumé, l'application s'ouvrait sur un catalogue
// vide. Ce module lui donne une source qu'il peut interroger directement.
//
// ── Pourquoi ça n'était pas possible avant ──────────────────
//
// Deux obstacles, et un seul était réel.
//
// Le premier, le vrai : **CORS**. Un `fetch()` depuis le WebView part avec
// l'origine `http://localhost`, et `api.mangadex.org` ne l'autorise pas — la
// requête est refusée par le navigateur avant même de partir. C'est ce qui
// rendait le scraping côté téléphone « impossible ».
//
// Or Capacitor fournit `CapacitorHttp` : la requête est faite par le code
// NATIF, hors du moteur web. Il n'y a donc pas d'origine, donc pas de CORS.
// L'obstacle n'existe que dans le navigateur.
//
// Le second, supposé : « il faudrait réécrire les extensions ». Vrai pour
// celles qui scrapent du HTML (elles dépendent de cheerio), faux pour
// MangaDex — c'est une API JSON. D'où le choix de commencer par elle : elle
// donne un catalogue complet, une recherche et des pages, sans une ligne
// d'analyse HTML.
//
// ── Ce que ce module N'EST PAS ──────────────────────────────
//
// Ce n'est pas un remplacement du hub. Le hub reste supérieur : il a toutes
// les sources, il mutualise le cache, il ne montre qu'une adresse IP aux
// sites, et il synchronise entre appareils. Ce module est le SOCLE — ce qui
// rend l'application utilisable seule, pas ce qui rend le hub inutile.
//
// ── Les formes de données sont celles du serveur, à l'identique ──
//
// Chaque page (`accueil.js`, `serie.js`, `chapitre.js`…) lit des champs
// précis : `results[]`, `id`, `title`, `coverThumb`… Rendre autre chose ici
// obligerait à écrire un second affichage, qui divergerait. Les fonctions de
// normalisation ci-dessous reproduisent donc EXACTEMENT celles de
// `extensions-community/mangadex/index.js`.
(function () {
    'use strict';

    const BASE = 'https://api.mangadex.org';
    const COVERS = 'https://uploads.mangadex.org/covers';

    // MangaDex limite à 5 requêtes/seconde par IP. Un cache court évite de
    // s'en approcher en naviguant, et rend le retour arrière instantané.
    const cache = new Map();
    const MAX_CACHE = 120;

    function duCache(cle) {
        const e = cache.get(cle);
        if (!e) return null;
        if (e.expire < Date.now()) { cache.delete(cle); return null; }
        return e.valeur;
    }
    function auCache(cle, valeur, ms) {
        // Plafond : sans lui, une session de navigation longue ferait grossir
        // la carte indéfiniment. On évince le plus ancien inséré.
        if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
        cache.set(cle, { valeur, expire: Date.now() + ms });
    }

    /**
     * Un appel HTTP qui traverse CORS, parce qu'il ne passe pas par le
     * navigateur.
     *
     * `CapacitorHttp` est absent hors de l'app native (site, bureau) : on
     * retombe alors sur `fetch`, qui marchera partout où l'origine est
     * autorisée — c'est le cas en développement derrière le hub.
     */
    async function appel(chemin, params = {}, ttl = 60000) {
        // CNF-08 : sans hub, c'est le téléphone qui contacterait la source.
        if (window.MH?.modeStrict?.()) {
            const e = new Error('Mode strict : sans PC connecté, le téléphone ne contacte pas les sources lui-même. Connecte un PC, ou désactive le mode strict.');
            e.code = 'MODE_STRICT';
            throw e;
        }
        const sp = new URLSearchParams();
        for (const [k, v] of Object.entries(params)) {
            if (Array.isArray(v)) v.forEach((x) => { if (x != null && x !== '') sp.append(k, x); });
            else if (v != null && v !== '') sp.append(k, v);
        }
        const url = BASE + chemin + (sp.toString() ? '?' + sp : '');

        const enCache = duCache(url);
        if (enCache) return enCache;

        const Http = window.Capacitor?.Plugins?.CapacitorHttp;
        let data;
        if (Http) {
            const r = await Http.request({
                url,
                method: 'GET',
                headers: { Accept: 'application/json' },
                connectTimeout: 20000,
                readTimeout: 20000,
            });
            // Le greffon natif rend le corps DÉJÀ analysé quand le type est
            // JSON, et une chaîne sinon. Traiter les deux évite un plantage
            // sur une réponse d'erreur en HTML (page de maintenance, portail
            // Wi-Fi captif).
            if (r.status >= 400) throw erreurLisible(r.status, r.headers?.['Retry-After'] || r.headers?.['retry-after']);
            data = typeof r.data === 'string' ? lireJson(r.data) : r.data;
        } else {
            const r = await fetch(url, { headers: { Accept: 'application/json' } });
            if (!r.ok) throw erreurLisible(r.status, r.headers?.get?.('Retry-After'));
            data = lireJson(await r.text());
        }
        auCache(url, data, ttl);
        return data;
    }

    // MOB-13 : une page HTML (vérification anti-robot, portail Wi-Fi captif,
    // maintenance) arrivait jusqu'à JSON.parse, et l'écran affichait
    // « Unexpected token '<' … is not valid JSON ». On le dit en clair.
    function lireJson(texte) {
        try { return JSON.parse(texte); } catch (e) {
            const err = new Error(/^\s*</.test(String(texte || ''))
                ? 'MangaDex a renvoyé une page au lieu de données : vérification anti-robot, ou réseau Wi-Fi qui demande une connexion. Réessaie plus tard, ou depuis un autre réseau.'
                : 'MangaDex a renvoyé une réponse illisible.');
            err.network = true;
            throw err;
        }
    }

    // Un code HTTP brut ne dit rien à qui lit un manga. Ces messages-là sont
    // ce que l'utilisateur verra si la source refuse.
    function erreurLisible(statut, apres = null) {
        const e = new Error(
            statut === 429 ? 'MangaDex limite les requêtes — patiente quelques secondes.'
                : statut === 503 ? 'MangaDex est momentanément indisponible.'
                    : statut === 404 ? 'Introuvable sur MangaDex.'
                        : `MangaDex a répondu ${statut}.`);
        e.network = true; e.statut = statut; e.retryAfter = +(apres || 0) || 0;
        return e;
    }

    // ── Normalisation : copie conforme du serveur ───────────
    const titre = (t) => !t ? '' : (t.en || t.fr || t['ja-ro'] || t.ja || Object.values(t)[0] || '');
    const relsDe = (rels, type) => (rels || []).filter((r) => r.type === type);
    const fichierCouv = (rels) => relsDe(rels, 'cover_art')[0]?.attributes?.fileName || null;
    const auteur = (rels) => (relsDe(rels, 'author')[0] || relsDe(rels, 'artist')[0])?.attributes?.name || '';

    function versManga(m) {
        const a = m.attributes || {};
        const couv = fichierCouv(m.relationships);
        return {
            id: m.id,
            title: titre(a.title),
            titleAlt: titre(a.altTitles?.[0]),
            author: auteur(m.relationships),
            description: titre(a.description) || '',
            status: a.status,
            year: a.year,
            contentRating: a.contentRating,
            demographic: a.publicationDemographic,
            tags: (a.tags || []).map((t) => titre(t.attributes?.name)).filter(Boolean),
            cover: couv ? `${COVERS}/${m.id}/${couv}.512.jpg` : null,
            coverLarge: couv ? `${COVERS}/${m.id}/${couv}` : null,
            coverThumb: couv ? `${COVERS}/${m.id}/${couv}.256.jpg` : null,
            rating: a.rating,
            lastChapter: a.lastChapter,
            langs: a.availableTranslatedLanguages || [],
        };
    }

    function versChapitre(c) {
        const a = c.attributes || {};
        const equipes = (c.relationships || []).filter((r) => r.type === 'scanlation_group').map((r) => String(r.attributes?.name || '').trim()).filter(Boolean);
        return {
            id: c.id,
            chapter: a.chapter ? parseFloat(a.chapter) : null,
            volume: a.volume,
            title: a.title || null,
            lang: a.translatedLanguage,
            pages: a.pages || 0,
            publishedAt: a.publishAt || a.publishedAt,
            externalUrl: a.externalUrl || null,
            scanlator: equipes.join(' & ') || null,
        };
    }

    const INCLUS = ['cover_art', 'author', 'artist'];
    const RATINGS = ['safe', 'suggestive'];

    const mangadex = {
        id: 'mangadex',
        name: 'MangaDex',
        lang: 'multi',
        unit: 'chapter',
        type: 'manga', contenu: 'mixte', baseUrl: 'https://mangadex.org',
        description: 'Interrogée directement par le téléphone, sans ordinateur.',
        // Annoncé comme le hub l'annonce : sans `search`, les pages croyaient
        // que MangaDex ne savait pas chercher, et l'écartaient.
        capabilities: ['popular', 'latest', 'search', 'manga', 'chapters', 'pages', 'tags'],
        sorts: ['popularity', 'latest'], filters: [],

        async popular({ limit = 20, offset = 0 } = {}) {
            const d = await appel('/manga', {
                limit: Math.min(+limit || 20, 100), offset: +offset || 0,
                'includes[]': INCLUS, 'order[followedCount]': 'desc', 'contentRating[]': RATINGS,
            }, 600000);
            return { total: d.total, results: (d.data || []).map(versManga) };
        },

        async latest({ limit = 20, offset = 0 } = {}) {
            const d = await appel('/manga', {
                limit: Math.min(+limit || 20, 100), offset: +offset || 0,
                'includes[]': INCLUS, 'order[latestUploadedChapter]': 'desc', 'contentRating[]': RATINGS,
            }, 300000);
            return { total: d.total, results: (d.data || []).map(versManga) };
        },

        async search(/** @type {any} */ { q, title, limit = 20, offset = 0 } = {}) {
            const recherche = q || title || '';
            const d = await appel('/manga', {
                title: recherche,
                limit: Math.min(+limit || 20, 100), offset: +offset || 0,
                'includes[]': INCLUS, 'contentRating[]': RATINGS,
                'order[relevance]': 'desc',
            }, 120000);
            return { total: d.total, results: (d.data || []).map(versManga) };
        },

        async get(id) {
            const d = await appel(`/manga/${encodeURIComponent(id)}`, { 'includes[]': INCLUS }, 600000);
            return versManga(d.data);
        },

        async chapters(mangaId, { lang = 'fr,en' } = {}) {
            // MangaDex pagine par 500 au maximum. Une série longue en compte
            // plus : on boucle, sinon la fin du catalogue manque en silence —
            // et c'est précisément la partie qu'on veut lire quand on revient.
            const langues = String(lang).split(',').map((s) => s.trim()).filter(Boolean);
            const out = [];
            let offset = 0;
            for (let tour = 0; tour < 10; tour++) {
                const d = await appel(`/manga/${encodeURIComponent(mangaId)}/feed`, {
                    limit: 500, offset,
                    'translatedLanguage[]': langues,
                    'order[chapter]': 'asc',
                    'contentRating[]': RATINGS,
                    includeExternalUrl: 0,
                    // Dès qu'un de ces filtres est donné, MangaDex ajoute les
                    // chapitres sans page réservés à l'éditeur (datés de 2037) :
                    // Inko les ouvrait à la place des vrais.
                    includeEmptyPages: 0, includeFuturePublishAt: 0,
                    'includes[]': ['scanlation_group'],   // FIC-03, comme le hub
                }, 60000);
                const lot = (d.data || []).map(versChapitre);
                out.push(...lot);
                offset += 500;
                if (out.length >= (d.total || 0) || !lot.length) break;
            }
            // `results`, comme le hub et les neuf extensions de référence :
            // c'est la seule clé que lisent serie.js, chapitre.js et lecture.js.
            // `{ chapters }` ouvrait une série MangaDex sans aucun chapitre.
            // MBW-11 : aucun ici, mais peut-être chez l'éditeur ; le hub le dit aussi.
            let externes = 0;
            if (!out.length) {
                const d = await appel(`/manga/${encodeURIComponent(mangaId)}/feed`, { limit: 1, 'translatedLanguage[]': langues, 'contentRating[]': RATINGS, includeExternalUrl: 1 }, 60000);
                externes = Number(d.total) || 0;
            }
            return { total: out.length, results: out, externes };
        },

        async pages(chapterId) {
            const d = await appel(`/at-home/server/${encodeURIComponent(chapterId)}`, {}, 300000);
            const hash = d.chapter?.hash;
            const fichiers = d.chapter?.data || [];
            const legers = d.chapter?.dataSaver || [];
            return {
                baseUrl: d.baseUrl,
                hash,
                pages: fichiers.map((f, i) => ({
                    page: i + 1,
                    url: `${d.baseUrl}/data/${hash}/${f}`,
                    urlSaver: legers[i] ? `${d.baseUrl}/data-saver/${hash}/${legers[i]}` : null,
                })),
            };
        },

        async tags() {
            const d = await appel('/manga/tag', {}, 24 * 3600000);
            // Un tableau, comme le hub : catalogue.js traite la réponse en
            // tableau, et `{ tags }` empêchait ses filtres de se dessiner.
            return (d.data || []).map((t) => ({ id: t.id, name: titre(t.attributes?.name) }));
        },
    };

    // ── Les extensions du hub, executees ici ────────────────
    //
    // `mangadex` ci-dessus est ecrite pour ce module : c'est une API JSON, et
    // la reimplementer coutait moins que de charger un fichier pour ca. Les
    // AUTRES sources scrapent du HTML — leurs fichiers sont ceux du hub, joues
    // par `extensions-navigateur.js`. Une reecriture en donnerait deux
    // versions, qui divergeraient au premier changement de mise en page.
    const parId = new Map([['mangadex', mangadex]]);
    const liste = [mangadex];

    /**
     * Adapte le contrat d'une extension a celui qu'attend `api.js`.
     *
     * Les extensions exposent `getManga` / `getChapters` / `getPages` ; le
     * routeur appelle `get` / `chapters` / `pages`. Traduire ICI evite de
     * toucher aux extensions — c'est tout l'interet de les partager.
     */
    function adapter(ext) {
        return {
            ...ext,
            popular: (p) => ext.popular(p),
            latest: (p) => (ext.latest ? ext.latest(p) : ext.popular(p)),
            search: (p) => ext.search({ filters: {}, ...p, q: p.q || p.title || '' }),
            get: (id) => ext.getManga(id),
            chapters: (id, p) => ext.getChapters(id, p).then(
                (r) => (Array.isArray(r) ? { total: r.length, results: r } : r)),
            pages: (id) => ext.getPages(id),
            text: ext.getText && ((id) => ext.getText(id)),
            files: ext.getFiles && ((id) => ext.getFiles(id)),
            // Le hub rend [] pour une source sans getTags : même chose ici.
            tags: () => (ext.getTags ? ext.getTags() : Promise.resolve([])),
        };
    }

    /**
     * Une source telle que le hub l'annonce (manifest() de server/extensions/loader.js).
     * Sans `type`, un roman s'ouvrait dans le lecteur d'images ; sans `contenu`,
     * l'espace +18 ne savait pas quoi montrer.
     */
    const MIXTES = ['mangadex', 'sushiscan'];
    const fiche = (s) => ({
        id: s.id, name: s.name, lang: s.lang, baseUrl: s.baseUrl || '', embarquee: true,
        adresse: null, depot: null, serveur: null, isolee: false, hotes: null,
        nsfw: !!s.nsfw, contenu: s.contenu || (s.nsfw ? 'adulte' : MIXTES.includes(s.id) ? 'mixte' : 'sur'),
        version: s.version || '', type: s.type || 'manga', unit: s.unit === 'volume' ? 'volume' : 'chapter',
        description: s.description || '', capabilities: s.capabilities || [],
        sorts: Array.isArray(s.sorts) ? s.sorts : null, filters: Array.isArray(s.filters) ? s.filters : null,
        searchBy: Array.isArray(s.searchBy) ? s.searchBy : [], subjectLang: s.subjectLang || null,
        imageHosts: Array.isArray(s.imageHosts) ? s.imageHosts : [], cacheTtl: Number(s.cacheTtl) || null,
    });

    /** SHA-256 d'un texte, avec l'API du navigateur. */
    async function empreinte(texte) {
        const octets = new TextEncoder().encode(texte);
        const buf = await crypto.subtle.digest('SHA-256', octets);
        return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }

    /**
     * Charge les extensions embarquees dans le paquet.
     *
     * ⚠ L'empreinte est verifiee AVANT execution, comme le fait le serveur
     * (audit S-2). C'est du code qui parle au reseau : l'executer sans
     * controle reviendrait a faire confiance a tout ce qui a pu atterrir dans
     * le paquet. Une empreinte qui ne correspond pas = extension ignoree, et
     * on le DIT plutot que de la charger « au cas ou ».
     */
    async function chargerExtensions() {
        const moteur = window.INKO_EXTENSIONS;
        if (!moteur) return { chargees: 0, refusees: [] };

        let empreintes = {};
        try {
            const r = await fetch('extensions/hashes.json');
            if (r.ok) empreintes = await r.json();
        } catch (e) {
            // Sans le fichier d'empreintes, on ne charge RIEN : mieux vaut le
            // seul MangaDex que du code non verifie.
            window.MH?.err?.('sources-embarquees.js', e);
            return { chargees: 0, refusees: ['(empreintes introuvables)'] };
        }

        const refusees = [];
        let n = 0;
        // Lues et verifiees ensemble : chaque page attend la liste entiere.
        const lues = await Promise.all(Object.keys(empreintes).filter((id) => !parId.has(id)).map(async (id) => {
            try {
                const r = await fetch(`extensions/${id}/index.js`);
                if (!r.ok) return { id, refus: 'absente' };
                const source = await r.text();
                const vue = await empreinte(source);
                return vue !== empreintes[id] ? { id, refus: 'empreinte' } : { id, source };
            } catch (e) { return { id, refus: e.message || 'erreur' }; }
        }));
        for (const { id, source, refus } of lues) {
            if (refus) { refusees.push(`${id} (${refus})`); continue; }
            try {
                const ext = adapter(moteur.charger(id, source));
                parId.set(id, ext);
                liste.push(ext);
                n++;
            } catch (e) {
                refusees.push(id + ' (' + (e.message || 'erreur') + ')');
            }
        }
        if (refusees.length) console.warn('[inko-sources] extensions ecartees :', refusees.join(', '));
        return { chargees: n, refusees };
    }

    // ── Attendre le chargement ───────────────────────────────
    //
    // Une page demande ses sources des son ouverture, bien avant que les
    // extensions soient lues : elle recevait MangaDex seule, et n'en demandait
    // jamais d'autre. Tout ce qui depend d'une extension attend donc `pret`.
    //
    // Les identifiants du paquet, poses sur la balise par build-mobile-www.js,
    // disent sans attendre si une source choisie en fait partie.
    let fini, charge = false;
    const pret = new Promise((ok) => { fini = () => { charge = true; ok(); }; });
    const paquet = (document.querySelector('script[data-extensions]')?.getAttribute('data-extensions') || '').split(',').filter(Boolean);
    const connait = (id) => parId.has(id) || (!charge && (paquet.includes(id) || !!window.INKO_MIHON?.attendue(id) || !!window.INKO_ROMANS?.attendue(id)));
    async function trouver(id) {
        if (!parId.has(id) && !charge) await pret;
        return parId.get(id) || null;
    }

    // ── L'aiguillage ─────────────────────────────────────────
    //
    // Il se fait sur le CHEMIN plutot que sur chaque methode de `API.mangas` :
    // ces methodes construisent deja l'URL, et les dupliquer ferait deux
    // definitions a maintenir, celle du hub et celle du telephone.
    const DELAI_PARTOUT = 15000;
    const liste1 = (v) => v.flatMap((x) => String(x).split(',')).filter(Boolean);

    /** Comme le hub : ce qu'une source ne sait pas exclure elle-meme est retire apres coup. */
    function sansExclus(r, exclus) {
        if (!exclus.length || !Array.isArray(r?.results)) return r;
        const bas = exclus.map((t) => t.toLowerCase());
        return { ...r, results: r.results.filter((m) => !(m.tags || []).some((t) => bas.includes(String(t).toLowerCase()))) };
    }

    /**
     * Une panne de source, dite comme le hub la dit : le nom du site, un code
     * que l'ecran reconnait, une phrase. Sans ca, l'ecran montrait
     * « Requête refusée (403) », ou « Impossible de joindre le serveur » a
     * quelqu'un qui n'en a pas.
     */
    const MACHINE = /Failed to fetch|NetworkError|Unable to resolve|HTTP \d|\(\d{3}\)|Command failed|JSON|Unexpected token|time ?out|is not a function|undefined|null|https?:/i;
    function panne(e, s) {
        if (e?.status || e?.code === 'MODE_STRICT') return e;
        const brut = String(e?.message || ''), st = e?.statut || e?.response?.status || +(/\bHTTP (\d{3})\b/.exec(brut)?.[1] || 0);
        const dire = (status, texte) => Object.assign(new Error(texte), { status, sourceNom: s.name, cause: e });
        if (navigator.onLine === false) return Object.assign(new Error('Tes chapitres téléchargés restent lisibles.'), { horsLigne: true, sourceNom: s.name });
        if (st === 404) return dire(404, `Introuvable sur ${s.name}.`);
        if (st === 429) {
            const apres = +(e?.retryAfter || e?.response?.headers?.['retry-after'] || 0) || 0;
            return Object.assign(dire(429, 'Le site reçoit trop de demandes pour le moment.'), { retryAfter: apres });
        }
        if (st === 401 || st === 403) return dire(502, 'Le site refuse l’accès depuis ce téléphone pour le moment.');
        if (/JSON|Unexpected token/.test(brut)) return dire(502, 'Le site a renvoyé une réponse illisible.');
        return dire(502, brut && !MACHINE.test(brut) ? brut : 'Le site est injoignable pour l’instant.');
    }

    /** Un ISBN, traduit en titre et auteur par Open Library : comme le hub, une seule fois par numéro. */
    const livres = new Map();
    function livreIsbn(numero) {
        if (window.MH?.modeStrict?.()) return Promise.reject(Object.assign(new Error('Mode strict : sans PC, ce téléphone ne cherche pas un ISBN.'), { code: 'MODE_STRICT' }));
        if (!livres.has(numero)) {
            const p = window.MHChamps.livreDe(numero, async (url) => {
                const Http = window.Capacitor?.Plugins?.CapacitorHttp;
                const r = Http ? await Http.request({ url, method: 'GET', headers: { Accept: 'application/json' }, connectTimeout: 10000, readTimeout: 10000 }) : await fetch(url).then(async (x) => ({ status: x.status, data: await x.json() }));
                if (r.status >= 400) throw new Error('refus');
                return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
            }).catch(() => { livres.delete(numero); throw Object.assign(new Error('Open Library ne répond pas : impossible de savoir quel livre porte cet ISBN.'), { status: 502 }); });
            livres.set(numero, p);
        }
        return livres.get(numero);
    }
    /** Chercher dans une source, par titre, auteur, ISBN ou catégorie quand c'est demandé. */
    const interroger = (s, by, o) => (!by && !/(\d[\s-]?){9}/.test(o.q) ? s.search(o) : window.MH.charger('assets/js/recherche-champs.js').then(() => window.MHChamps.chercher({
        by, q: o.q, source: s, livre: livreIsbn, lancer: (q, critere) => s.search({ ...o, q, ...(critere ? { by: critere } : {}) }),
    })));

    /** « Rechercher partout » : toutes les sources du telephone, aux memes formes que le hub. */
    async function partout(q, limit, by) {
        if (!q.trim()) return { query: '', groups: [] };
        await pret;
        const groups = await Promise.all(liste.filter((s) => s.capabilities.includes('search')).map(async (s) => {
            const base = { source: s.id, sourceName: s.name, lang: s.lang || '' };
            let t;
            try {
                const r = await Promise.race([interroger(s, by, { q: q.trim(), limit, offset: 0 }),
                    new Promise((_, non) => { t = setTimeout(() => non(new Error('Cette source met trop de temps à répondre.')), DELAI_PARTOUT); })]);
                return { ...base, items: (r.results || []).slice(0, limit), total: r.total };
            } catch (e) { return { ...base, items: [], error: panne(e, s).message }; } finally { clearTimeout(t); }
        }));
        return { query: q.trim(), groups };
    }

    /** SRC-13 : les sources des extensions Mihon, qui vont et viennent (mihon-telephone.js). */
    function poser(prefixe, neuves) {
        for (let i = liste.length - 1; i >= 0; i--) if (liste[i].id.startsWith(prefixe)) parId.delete(liste.splice(i, 1)[0].id);
        for (const s of neuves) { parId.set(s.id, s); liste.push(s); }
    }

    /**
     * La reponse du telephone a cet appel, ou `undefined` s'il ne sait pas repondre seul.
     * `auPc` pose la meme question au PC appaire, quand il repond : ses sources a lui
     * (extensions Mihon, serveurs de la maison) s'ajoutent a celles du telephone.
     */
    // La fiche et ses chapitres, gardés pour le jour sans réseau : une série
    // téléchargée ne montrait plus que « Pas de connexion internet ».
    const RESERVE = 'inko-fiches', FICHES_MAX = 150;
    const estFiche = (quoi, suite) => quoi === 'mangas' && !['popular', 'latest', 'search', 'tags'].includes(suite) && /^[^/]+(\/chapters)?$/.test(suite);
    const cleFiche = (s, suite, p) => `${location.origin}/_inko_fiche_/${encodeURIComponent(s.id)}/${suite}?lang=${p.get('lang') || ''}`;
    async function garder(cle, id, r) {
        if (!window.caches || !r || window.MH?.isIncognito?.(id)) return;
        const c = await caches.open(RESERVE);
        await c.delete(cle);   // remise en fin de file
        await c.put(cle, new Response(JSON.stringify(r)));
        const cles = await c.keys();
        for (const vieille of cles.slice(0, Math.max(0, cles.length - FICHES_MAX))) await c.delete(vieille);
    }
    const gardee = async (cle) => (window.caches ? (await (await caches.open(RESERVE)).match(cle))?.json() : null);

    async function repondre(path, auPc) {
        const duPc = async () => {
            if (!auPc) return null;
            try { return await auPc(); } catch (e) { return null; }   // PC eteint : le telephone suffit
        };
        const [chemin, requete] = String(path).split('?');
        const p = new URLSearchParams(requete || ''), nombre = (k, d) => (p.get(k) ? +p.get(k) : d);

        // Un TABLEAU, comme le hub : les pages font `.filter` et `.find` dessus.
        if (chemin === '/sources') {
            const [r] = await Promise.all([duPc(), pret]);
            return [...liste.map(fiche), ...(Array.isArray(r) ? r.filter((s) => !parId.has(s.id)) : [])];
        }
        if (chemin === '/search-all') {
            const [ici, r] = await Promise.all([partout(p.get('q') || '', nombre('limit', 12), p.get('by') || ''), duPc()]);
            return { ...ici, groups: [...ici.groups, ...((r && r.groups) || []).filter((g) => !parId.has(g.source))] };
        }

        // `/sources/<id>/mangas/...` ou `/mangas/...` (source courante).
        const m = /^\/(?:sources\/([^/]+)\/)?(mangas|chapters)(?:\/(.*))?$/.exec(chemin);
        if (!m) return undefined;
        const [, id, quoi, suite = ''] = m, s = await trouver(decodeURIComponent(id || 'mangadex'));
        if (!s) return undefined;                 // source qui exige le hub
        const cle = estFiche(quoi, suite) && cleFiche(s, suite, p);
        try {
            const r = await demander(s, quoi, suite, p, nombre);
            if (cle) garder(cle, decodeURIComponent(suite.split('/')[0]), r).catch((e) => window.MH?.err?.('sources-embarquees.js', e));
            return r;
        } catch (e) {
            const vue = cle && navigator.onLine === false ? await gardee(cle).catch(() => null) : null;
            if (vue) return vue;
            throw panne(e, s);
        }
    }

    function demander(s, quoi, suite, p, nombre) {
        if (quoi === 'chapters') {
            const c = /^([^/]+)\/(pages|text)$/.exec(suite);
            const lire = c && (c[2] === 'text' ? s.text : s.pages);
            return lire ? lire(decodeURIComponent(c[1])) : undefined;
        }
        const filters = Object.fromEntries([...p].filter(([k]) => !['q', 'title', 'limit', 'offset', 'prio', 'by'].includes(k)));
        const exclus = liste1([...p.getAll('excludedTags'), ...p.getAll('excludedTags[]')]);
        const page = { limit: nombre('limit', 20), offset: nombre('offset', 0) };
        if (suite === 'popular') return s.popular({ ...filters, ...page });
        if (suite === 'latest') return s.latest({ ...filters, ...page });
        if (suite === 'search') return interroger(s, p.get('by') || '', { q: p.get('q') || p.get('title') || '', ...page, filters }).then((r) => sansExclus(r, exclus));
        if (suite === 'tags') return s.tags();
        const f = /^([^/]+)\/files$/.exec(suite);
        if (f) return s.files ? s.files(decodeURIComponent(f[1])) : { files: [] };
        const d = /^([^/]+)(\/chapters)?$/.exec(suite);
        if (!d) return undefined;
        return d[2] ? s.chapters(decodeURIComponent(d[1]), { lang: p.get('lang') || 'fr,en' }) : s.get(decodeURIComponent(d[1]));
    }

    window.INKO_SOURCES_EMBARQUEES = {
        disponible: true,
        get liste() { return liste.slice(); },
        parId: (id) => parId.get(id) || null,
        defaut: mangadex,
        pret, connait, repondre, fiche, poser,
        chargerExtensions,
        adapter,                // exposé pour les tests
        _empreinte: empreinte,
        _cache: cache,
    };

    // ── Le declenchement ne doit PAS dependre de l'ordre des balises ──
    //
    // Premiere version : `if (window.INKO_EXTENSIONS) chargerExtensions()`.
    // Ce fichier etait injecte AVANT l'adaptateur : le test etait donc
    // toujours faux, aucune extension n'a jamais ete chargee sur l'appareil,
    // et la page des sources restait vide. Rien ne le signalait — ni erreur,
    // ni trace : le `if` echouait, simplement.
    //
    // On attend donc que le document soit pret, moment ou TOUS les scripts de
    // la page sont evalues, quel que soit leur ordre.
    function demarrer() {
        if (!window.INKO_EXTENSIONS) {
            // L'adaptateur est absent du paquet : MangaDex fonctionne seule,
            // mais il faut le DIRE plutot que de laisser croire a huit sources
            // silencieusement disparues.
            console.warn('[inko-sources] adaptateur d’extensions absent — seule MangaDex est disponible');
            fini();
            return;
        }
        chargerExtensions()
            .then((r) => console.log('[inko-sources] extensions chargees : ' + r.chargees
                + (r.refusees.length ? ' · ecartees : ' + r.refusees.join(', ') : '')))
            .then(() => window.INKO_ROMANS?.brancher())   // M46 : lues sur place, avant celles qui passent par le module natif
            .then(() => window.INKO_MIHON?.brancher())
            .catch((e) => window.MH?.err?.('sources-embarquees.js', e))
            .then(fini);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer);
    else demarrer();
})();
