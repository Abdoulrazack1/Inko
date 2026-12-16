// ============================================================
// MangaDex — extension Inko (modèle Mihon)
// ============================================================
// Wrap l'API publique MangaDex (https://api.mangadex.org).
// Le backend ne stocke aucune image : tout transite par les URLs
// MangaDex@Home (équivalent client de Tachiyomi/Paperback).
// ============================================================
const axios = require('axios');

const BASE        = 'https://api.mangadex.org';
const COVERS_BASE = 'https://uploads.mangadex.org/covers';
// L'API MangaDex EXIGE un User-Agent identifiant le client (règle officielle) :
// un UA de navigateur générique est rejeté par un 400 HTML. Version reprise de
// l'app quand elle est connue (audit : l'ancienne valeur figée dérivait).
const UA          = `Inko/${process.env.APP_VERSION || '2.2'} (+https://github.com/Abdoulrazack1/Inko)`;

// ── Cache mémoire avec TTL ──
const cache = new Map();
function getCache(k)        { const e = cache.get(k); if (!e) return null; if (e.expires < Date.now()) { cache.delete(k); return null; } return e.value; }
function setCache(k, v, ms = 60_000) { cache.set(k, { value: v, expires: Date.now() + ms }); }

const http = axios.create({
    baseURL: BASE,
    timeout: 15_000,
    headers: { 'User-Agent': UA },
});

async function call(path, params = {}, ttlMs = 60_000) {
    const key = `${path}?${JSON.stringify(params)}`;
    const cached = getCache(key);
    if (cached) return cached;
    // Rate-limit (audit F.15) : un seul réessai après Retry-After (borné 10 s)
    // sur 429/503, et un message lisible plutôt qu'une erreur axios brute.
    let data;
    try {
        ({ data } = await http.get(path, { params }));
    } catch (e) {
        const st = e.response?.status;
        if (st !== 429 && st !== 503) throw e;
        const wait = Math.min(parseInt(e.response.headers?.['retry-after'], 10) || 2, 10) * 1000;
        await new Promise(r => setTimeout(r, wait));
        try {
            ({ data } = await http.get(path, { params }));
        } catch (e2) {
            const st2 = e2.response?.status;
            if (st2 === 429 || st2 === 503) throw new Error('MangaDex limite temporairement les requêtes — réessaie dans un instant');
            throw e2;
        }
    }
    setCache(key, data, ttlMs);
    return data;
}

// ── Mappers ──
function pickTitle(t) {
    if (!t) return '';
    return t.en || t.fr || t['ja-ro'] || t.ja || Object.values(t)[0] || '';
}
function relsByType(rels, type) { return (rels || []).filter(r => r.type === type); }
function coverFile(rels)        { const c = relsByType(rels, 'cover_art')[0]; return c?.attributes?.fileName || null; }
function authorName(rels)       { const a = relsByType(rels, 'author')[0] || relsByType(rels, 'artist')[0]; return a?.attributes?.name || ''; }

function mapManga(m) {
    const a = m.attributes || {};
    const cover = coverFile(m.relationships);
    return {
        id:           m.id,
        title:        pickTitle(a.title),
        titleAlt:     pickTitle(a.altTitles?.[0]),
        author:       authorName(m.relationships),
        description:  pickTitle(a.description) || '',
        status:       a.status,
        year:         a.year,
        contentRating: a.contentRating,
        demographic:  a.publicationDemographic,
        tags:         (a.tags || []).map(t => pickTitle(t.attributes?.name)).filter(Boolean),
        cover:        cover ? `${COVERS_BASE}/${m.id}/${cover}.512.jpg` : null,
        coverLarge:   cover ? `${COVERS_BASE}/${m.id}/${cover}` : null,
        coverThumb:   cover ? `${COVERS_BASE}/${m.id}/${cover}.256.jpg` : null,
        rating:       a.rating,
        lastChapter:  a.lastChapter,
        langs:        a.availableTranslatedLanguages || [],
    };
}

/** Les équipes de traduction d'un chapitre (FIC-03), par leur nom. */
function equipes(c) {
    return (c.relationships || [])
        .filter((r) => r.type === 'scanlation_group' && r.attributes?.name)
        .map((r) => String(r.attributes.name).trim()).filter(Boolean);
}

function mapChapter(c) {
    const a = c.attributes || {};
    const eq = equipes(c);
    return {
        id:           c.id,
        chapter:      a.chapter ? parseFloat(a.chapter) : null,
        volume:       a.volume,
        title:        a.title || null,
        lang:         a.translatedLanguage,
        pages:        a.pages || 0,
        publishedAt:  a.publishAt || a.publishedAt,
        externalUrl:  a.externalUrl || null,
        scanlator:    eq.length ? eq.join(' & ') : null,
    };
}

// ── Source export ──
module.exports = {
    id:          'mangadex',
    name:        'MangaDex',
    lang:        'multi',
    baseUrl:     BASE,
    nsfw:        false,
    version:     '1.4.0',
    unit:      'chapter',
    description: 'Source officielle MangaDex API (scanlations communautaires, 80 000+ titres)',
    capabilities: ['popular', 'latest', 'search', 'manga', 'chapters', 'pages', 'tags'],
    // Filtres REELLEMENT honores par cette source. Meme principe que `sorts`
    // (audit BUG-06) : l'interface n'affiche pas un controle qui ne ferait
    // rien. `year` et `contentRating` etaient d'ailleurs deja acceptes ici
    // sans qu'aucune interface ne les propose.
    // `year` est une annee EXACTE, pas un intervalle : c'est ce que l'API
    // accepte, et annoncer une fourchette qu'elle ne sait pas traiter
    // reviendrait a proposer un filtre qui ment.
    filters: ['status', 'demographic', 'tags', 'excludedTags', 'year', 'contentRating', 'lang'],

    // SRC-04 : réglages propres à cette source. Le hub les valide, les garde
    // et les rend par `configure` ; l'extension ne lit rien sur le disque.
    settings: [
        { key: 'langues', type: 'select', label: 'Langues des chapitres', default: '',
          help: 'Remplace, pour MangaDex seulement, les langues choisies dans les réglages de lecture.',
          options: [
              { value: '', label: 'Comme les réglages de lecture' },
              { value: 'fr', label: 'Français' },
              { value: 'en', label: 'Anglais' },
              { value: 'fr,en', label: 'Français, puis anglais' },
              { value: 'es,es-la', label: 'Espagnol' },
              { value: 'pt-br', label: 'Portugais (Brésil)' },
          ] },
        { key: 'qualite', type: 'select', label: 'Qualité des images', default: 'data',
          help: 'Les images allégées de MangaDex pèsent environ trois fois moins.',
          options: [
              { value: 'data', label: 'Originale' },
              { value: 'data-saver', label: 'Allégée' },
          ] },
    ],
    _reglages: { langues: '', qualite: 'data' },
    configure(valeurs) {
        this._reglages = { ...this._reglages, ...(valeurs || {}) };
    },

    // UUIDs MangaDex des tags adultes à masquer hors espace +18
    _ADULT_TAGS: [
        '9ab53f92-3eed-4e9b-903a-917c86035ee3', // Ecchi
        '5920b825-4181-4a17-beeb-9918b0ff7a30', // Boys' Love (optionnel — sensible)
    ],
    _ECCHI: '9ab53f92-3eed-4e9b-903a-917c86035ee3',

    // Niveau de contenu selon le flag adult :
    //   adult absent / '0'   → SFW (safe, suggestive) + Ecchi exclu
    //   adult === 'only'     → +18 uniquement  (erotica, pornographic)
    //   adult === '1'/'all'  → tout
    _ratings(adult) {
        if (adult === 'only')             return ['erotica', 'pornographic'];
        if (adult === '1' || adult === 'all' || adult === true) return ['safe', 'suggestive', 'erotica', 'pornographic'];
        return ['safe', 'suggestive'];
    },
    _isAdult(adult) { return adult === 'only' || adult === '1' || adult === 'all' || adult === true; },

    async popular({ limit = 20, offset = 0, adult } = {}) {
        const params = {
            limit: Math.min(+limit || 20, 100),
            offset: +offset || 0,
            'includes[]': ['cover_art', 'author', 'artist'],
            'order[followedCount]': 'desc',
            'contentRating[]': this._ratings(adult),
        };
        if (!this._isAdult(adult)) params['excludedTags[]'] = [this._ECCHI];
        if (adult === 'only')      params['includedTags[]'] = [this._ECCHI], delete params['excludedTags[]'];
        const data = await call('/manga', params, 600_000);
        return { total: data.total, results: (data.data || []).map(mapManga) };
    },

    async latest({ limit = 20, offset = 0, adult } = {}) {
        const params = {
            limit: Math.min(+limit || 20, 100),
            offset: +offset || 0,
            'includes[]': ['cover_art', 'author', 'artist'],
            'order[latestUploadedChapter]': 'desc',
            'contentRating[]': this._ratings(adult),
        };
        if (!this._isAdult(adult)) params['excludedTags[]'] = [this._ECCHI];
        const data = await call('/manga', params, 300_000);
        return { total: data.total, results: (data.data || []).map(mapManga) };
    },

    // Tri UI (normalisé) → paramètre d'ordre MangaDex
    _SORT: {
        popularity: { 'order[followedCount]': 'desc' },
        latest:     { 'order[latestUploadedChapter]': 'desc' },
        rating:     { 'order[rating]': 'desc' },
        alpha:      { 'order[title]': 'asc' },
        added:      { 'order[createdAt]': 'desc' },
        year:       { 'order[year]': 'desc' },
    },

    async search({ q, limit = 20, offset = 0, filters = {} } = {}) {
        const params = {
            limit: Math.min(+limit || 20, 100),
            offset: +offset || 0,
            'includes[]': ['cover_art', 'author', 'artist'],
            ...(this._SORT[filters.sort] || { 'order[followedCount]': 'desc' }),
            'contentRating[]': filters.contentRating || this._ratings(filters.adult),
        };
        if (q) params.title = q;
        const arr = (v) => v == null ? [] : (Array.isArray(v) ? v : [v]);
        const dem = arr(filters.demographic); if (dem.length) params['publicationDemographic[]'] = dem;
        const st  = arr(filters.status);      if (st.length)  params['status[]']                = st;
        if (filters.year)        params.year                       = filters.year;
        // Langue de traduction disponible : c'est la question qu'on se pose
        // vraiment devant un catalogue international — « est-ce lisible dans
        // ma langue ? ». MangaDex l'expose, personne ne la demandait.
        const langs = arr(filters.lang || filters['lang[]']).filter(Boolean);
        if (langs.length) params['availableTranslatedLanguage[]'] = langs;
        const inc = arr(filters.includedTags || filters['includedTags[]']);
        if (inc.length) params['includedTags[]'] = inc;

        // Audit AMEL-05 : exclusion de genres. MangaDex la gère nativement,
        // donc le filtrage se fait EN AMONT — la page revient déjà complète,
        // sans le trou qu'un retrait après coup laisserait.
        // Attention : `excludedTags[]` servait déjà à masquer l'Ecchi hors
        // +18. Écraser le tableau ferait réapparaître du contenu adulte au
        // premier genre exclu par l'utilisateur ; on CUMULE.
        // MangaDex n'accepte que des UUID de tags. Un NOM (« Action ») lui fait
        // renvoyer zéro résultat, sans erreur — un catalogue vide et aucune
        // explication. L'interface envoie bien des UUID (loadTags les fournit),
        // mais on ne laisse pas ce piège au prochain appelant : ce qui n'est
        // pas un UUID n'est pas transmis, et le filtrage générique du
        // contrôleur (par nom de tag) s'en charge après coup.
        const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const exc = arr(filters.excludedTags || filters['excludedTags[]']).filter(t => UUID.test(String(t)));
        const exclusions = new Set(exc);
        if (!this._isAdult(filters.adult)) exclusions.add(this._ECCHI);
        if (exclusions.size) params['excludedTags[]'] = [...exclusions];

        const data = await call('/manga', params, 120_000);
        return { total: data.total, results: (data.data || []).map(mapManga) };
    },

    async getManga(id) {
        const data = await call(`/manga/${id}`, {
            'includes[]': ['cover_art', 'author', 'artist'],
        }, 300_000);
        return mapManga(data.data);
    },

    async getChapters(mangaId, { lang, limit } = {}) {
        // Le feed est paginé à 500 entrées max : on boucle jusqu'au bout pour
        // ne JAMAIS tronquer les longues séries (One Piece ≈ 1100 chapitres,
        // multipliés par le nombre de langues demandées).
        // `limit` explicite (ex : check de MAJ) → plafonne le nombre d'entrées lues.
        const cap = +limit > 0 ? Math.min(+limit, 8000) : 8000;
        const baseParams = {
            'order[chapter]': 'desc',
            'translatedLanguage[]': (this._reglages.langues || lang || 'fr,en').split(','),
            'contentRating[]': ['safe', 'suggestive', 'erotica'],
            includeFutureUpdates: 0,
            // FIC-03 : le nom des équipes, pour pouvoir en préférer une.
            'includes[]': ['scanlation_group'],
        };
        let offset = 0, total = Infinity;
        const entries = [];
        while (offset < total && offset < cap) {
            const pageSize = Math.min(500, cap - offset);
            const data = await call(`/manga/${mangaId}/feed`, { ...baseParams, limit: pageSize, offset }, 60_000);
            total = data.total ?? 0;
            const batch = data.data || [];
            entries.push(...batch);
            if (!batch.length) break;
            offset += batch.length;
        }

        // ── Les chapitres qu'on met de cote, et pourquoi ──
        //
        // MangaDex n'heberge pas tout ce qu'il reference. Pour les series
        // des gros editeurs, il pointe vers le lecteur officiel par un
        // `externalUrl` : on ne peut pas en servir les pages, donc on les
        // ecarte. C'est juste, et c'etait SILENCIEUX.
        //
        // Mesure du 9 novembre, One Piece en anglais : le flux rend 17
        // chapitres, dont SEIZE avec un `externalUrl` vers MangaPlus. La
        // fiche affichait donc « 1 chapitre » pour la serie la plus connue
        // du catalogue, sans un mot — et on en conclut que l'application
        // est cassee, pas que l'editeur publie ailleurs.
        //
        // On compte donc ce qu'on ecarte et on le remonte. L'interface
        // peut le dire ; au minimum, le chiffre existe quelque part.
        //
        // Un même numéro existe souvent en plusieurs versions (langues,
        // équipes). On en garde une par numéro — la liste reste une liste de
        // chapitres — et les autres voyagent dans `versions` (FIC-03) : la
        // fiche peut alors préférer une équipe sans redemander la source.
        const byNum = new Map();
        const versions = new Map();
        let externes = 0;
        entries.forEach(c => {
            const m = mapChapter(c);
            if (m.chapter === null) return;
            if (m.externalUrl) { externes++; return; }
            const v = { id: m.id, lang: m.lang, scanlator: m.scanlator, pages: m.pages, publishedAt: m.publishedAt, title: m.title };
            if (!versions.has(m.chapter)) versions.set(m.chapter, []);
            versions.get(m.chapter).push(v);
            const cur = byNum.get(m.chapter);
            const score = (x) => x.lang === 'fr' ? 2 : x.lang === 'en' ? 1 : 0;
            if (!cur || score(m) > score(cur)) byNum.set(m.chapter, m);
        });
        const results = [...byNum.values()].sort((a, b) => b.chapter - a.chapter);
        for (const r of results) {
            const v = versions.get(r.chapter);
            if (v && v.length > 1) r.versions = v;
        }
        return { total: results.length, results, externes };
    },

    async getPages(chapterId) {
        // `at-home/server` rend 404 pour un chapitre que le flux annonce
        // pourtant lisible. Mesure du 9 novembre : le chapitre 1191 de One
        // Piece se declare `isUnavailable: false`, `pages: 14`, sans
        // `externalUrl` — et son serveur de pages rend 404. Les
        // metadonnees de MangaDex et son serveur ne disent pas la meme
        // chose, et nous n'avons aucun moyen de le prevoir avant de
        // demander.
        //
        // Ce qu'on peut faire, c'est ne pas remonter « Request failed with
        // status code 404 » : ca se lit comme un bug de l'application.
        let data;
        try {
            data = await call(`/at-home/server/${chapterId}`, {}, 5 * 60_000);
        } catch (e) {
            if (e && e.response && e.response.status === 404) {
                throw new Error('MangaDex ne sert plus les pages de ce chapitre '
                    + '(il est reference, mais son serveur d’images ne le connait pas).');
            }
            throw e;
        }
        const baseUrl   = data.baseUrl;
        const hash      = data.chapter?.hash;
        const dataPages = data.chapter?.data || [];
        const dataSaver = data.chapter?.dataSaver || [];
        // SRC-04 : « Allégée » sert les images data-saver même à un lecteur
        // réglé sur la qualité originale ; l'original reste derrière.
        const allegee = this._reglages.qualite === 'data-saver';
        return {
            baseUrl,
            hash,
            pages: dataPages.map((file, i) => {
                const original = `${baseUrl}/data/${hash}/${file}`;
                const leger = dataSaver[i] ? `${baseUrl}/data-saver/${hash}/${dataSaver[i]}` : null;
                return { page: i + 1, url: allegee && leger ? leger : original, urlSaver: leger };
            }),
        };
    },

    async getTags() {
        const data = await call('/manga/tag', {}, 24 * 3600_000);
        return (data.data || []).map(t => ({
            id: t.id,
            name: pickTitle(t.attributes?.name),
            group: t.attributes?.group,
        })).sort((a, b) => a.name.localeCompare(b.name));
    },
};
