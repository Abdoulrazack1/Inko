// Suwayomi comme source (SRC-12) : le serveur qui fait tourner les extensions
// de Mihon. Chacune des sources qui y sont installées devient une source
// d'Inko, avec en plus la bibliothèque du serveur. API : /api/graphql
'use strict';

const STATUTS = { ONGOING: 'ongoing', COMPLETED: 'completed', PUBLISHING_FINISHED: 'completed', ON_HIATUS: 'hiatus', CANCELLED: 'cancelled' };
const CHAMPS = 'id title thumbnailUrl';
const LENT = 90_000;   // Suwayomi interroge lui-même un site avant de répondre
const FRAIS = 10 * 60_000, PAGES_MAX = 60;

const entetes = (s) => (s.utilisateur ? { Authorization: 'Basic ' + Buffer.from(`${s.utilisateur}:${s.secret}`).toString('base64') } : {});

// « Exception while fetching data (/champ) : motif », puis toute la pile Java.
const motif = (m) => String(m || 'erreur').replace(/^Exception while fetching data \([^)]*\) : /, '').split(/\r?\n| java\.|\s+at [\w$.]+\(/)[0] || 'erreur';

async function graphql(c, query, variables, delai = LENT) {
    const d = await c.json('/api/graphql', { method: 'POST', data: { query, variables }, delai });
    if (d.errors && d.errors.length) throw c.erreur(`${c.serveur.nom} : ${motif(d.errors[0].message).replace(/\s+/g, ' ').slice(0, 160)}`, 502);
    if (!d.data) throw c.erreur('Cette adresse n’est pas celle d’un serveur Suwayomi.', 502);
    return d.data;
}

/** Suwayomi rend les descriptions en Markdown, Inko les affiche en texte : le gras et les liens perdent leurs marques. */
const sansMarques = (t) => t.replace(/\[([^\]\n]+)\]\(https?:\/\/[^)\s]+\)/g, '$1').replace(/\*\*([^*\n]+)\*\*/g, '$1');

const NOEUDS = 'id displayName lang isNsfw supportsLatest';
async function essayer(c) {
    // SRC-13 : l'extension d'origine et la classe du contenu, depuis Suwayomi 2.3.
    const d = await graphql(c, `query { sources { nodes { ${NOEUDS} contentWarning extension { pkgName } } } }`)
        .catch((e) => { if (e.status !== 502 || /injoignable|refuse|redirige|adresse/.test(e.message)) throw e; return graphql(c, `query { sources { nodes { ${NOEUDS} } } }`); });
    const sources = ((d.sources && d.sources.nodes) || []).filter((x) => /^-?\d{1,20}$/.test(x.id) && String(x.id) !== '0')
        .map((x) => ({
            id: String(x.id), nom: String(x.displayName).slice(0, 80), lang: x.lang === 'all' ? 'multi' : String(x.lang).slice(0, 8),
            nsfw: x.contentWarning ? x.contentWarning === 'NSFW' : !!x.isNsfw, ...(x.contentWarning === 'MIXED' ? { mixte: true } : {}), recents: x.supportsLatest !== false,
            ...(x.extension ? { ext: x.extension.pkgName } : {}),
        }))
        .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    return { sources };
}

/**
 * Suwayomi pagine à la taille du site d'origine (20, 24, 60…), Inko demande des
 * tranches fixes : on garde les pages reçues, et on y découpe les tranches.
 */
function decoupeur(c, sourceId) {
    const listes = new Map();   // type + recherche → { items, page, suite, exp, file }
    return Object.assign(tranche, { vider: () => listes.clear() });
    function tranche(type, q, /** @type {any} */ { limit, offset } = {}) {
        const cle = type + ' ' + q;
        let l = listes.get(cle);
        if (!l || l.exp < Date.now()) {
            l = { items: [], page: 0, suite: true, exp: Date.now() + FRAIS, file: Promise.resolve() };
            if (listes.size > 30) listes.delete(listes.keys().next().value);
            listes.set(cle, l);
        }
        const debut = Math.max(0, +offset || 0), fin = debut + Math.min(100, Math.max(1, +limit || 24));
        const tour = l.file.then(async () => {
            while (l.items.length < fin && l.suite && l.page < PAGES_MAX) {
                const { fetchSourceManga: r } = await graphql(c,
                    `mutation ($input: FetchSourceMangaInput!) { fetchSourceManga(input: $input) { hasNextPage mangas { ${CHAMPS} } } }`,
                    { input: { source: sourceId, type, page: l.page + 1, ...(q ? { query: q } : {}) } });
                l.page++;
                const deja = new Set(l.items.map((m) => m.id));
                const neufs = ((r && r.mangas) || []).filter((m) => !deja.has(m.id));
                l.items.push(...neufs);
                l.suite = !!(r && r.hasNextPage) && neufs.length > 0;
            }
            return { total: l.items.length + (l.suite ? 1 : 0), items: l.items.slice(debut, fin) };
        });
        l.file = tour.catch(() => {});
        return tour;
    }
}

function sources(c) {
    const { serveur: s } = c;
    const carte = (m) => {
        const cover = m.thumbnailUrl ? c.image(m.thumbnailUrl) : null;
        return {
            id: c.idSerie(m.id), title: m.title, titleAlt: '', author: [...new Set([m.author, m.artist].filter(Boolean))].join(', '),
            description: sansMarques(m.description || ''), status: STATUTS[m.status] || null, year: null, demographic: null, tags: m.genre || [],
            cover, coverLarge: cover, coverThumb: cover, langs: [],
        };
    };
    const FICHE = `${CHAMPS} author artist description status genre`;
    const lecture = {
        async getManga(id) {
            const n = +c.lireSerie(id);
            // Une série vue dans une liste n'a que son titre : on la fait compléter.
            const neuve = await graphql(c, `mutation ($id: Int!) { fetchManga(input: { id: $id }) { manga { ${FICHE} } } }`, { id: n }).then((d) => d.fetchManga && d.fetchManga.manga).catch(() => null);
            const m = neuve || (await graphql(c, `query ($id: Int!) { manga(id: $id) { ${FICHE} } }`, { id: n })).manga;
            if (!m) throw c.erreur(`Série introuvable sur ${s.nom}.`, 404);
            return carte(m);
        },
        async getChapters(id) {
            const d = await graphql(c, 'mutation ($id: Int!) { fetchChapters(input: { mangaId: $id }) { chapters { id name chapterNumber scanlator uploadDate pageCount } } }', { id: +c.lireSerie(id) })
                // Suwayomi traite une série sans chapitre comme une panne : ce n'en est pas une.
                .catch((e) => { if (/No chapters found/.test(e.message)) return {}; throw e; });
            const results = ((d.fetchChapters && d.fetchChapters.chapters) || []).map((x) => ({
                id: String(x.id), chapter: x.chapterNumber >= 0 ? x.chapterNumber : 0, volume: null, title: x.name, lang: '',
                pages: x.pageCount > 0 ? x.pageCount : 0, scanlator: x.scanlator || null, publishedAt: +x.uploadDate > 0 ? new Date(+x.uploadDate).toISOString() : null,
            }));
            return { total: results.length, results };
        },
        async getPages(id) {
            const d = await graphql(c, 'mutation ($id: Int!) { fetchChapterPages(input: { chapterId: $id }) { pages } }', { id: +id || 0 });
            return { pages: ((d.fetchChapterPages && d.fetchChapterPages.pages) || []).map((p, i) => ({ page: i + 1, url: c.image(p) })) };
        },
    };
    async function bibliotheque(/** @type {any} */ { limit, offset } = {}, q = '') {
        const { mangas } = await graphql(c,
            `query ($n: Int!, $d: Int!, $f: MangaFilterInput) { mangas(condition: { inLibrary: true }, filter: $f, orderBy: TITLE, first: $n, offset: $d) { totalCount nodes { ${CHAMPS} } } }`,
            { n: Math.min(100, +limit || 24), d: Math.max(0, +offset || 0), f: q ? { title: { includesInsensitive: q } } : null });
        return { total: mangas.totalCount, results: mangas.nodes.map(carte) };
    }
    const biblio = {
        id: s.id, name: s.nom, lang: 'multi', description: 'La bibliothèque de ton serveur Suwayomi.', sorts: ['alpha'], ...lecture,
        popular: (o) => bibliotheque(o), latest: (o) => bibliotheque(o), search: (/** @type {any} */ { q, ...o } = {}) => bibliotheque(o, String(q || '').trim()),
    };
    // Le moteur du hub n'a pas de bibliothèque à lui : celle d'Inko la remplace.
    return [...(s.interne ? [] : [biblio]), ...(s.sources || []).map((x) => {
        const tranche = decoupeur(c, x.id);
        const rendre = async (type, q, o) => { const r = await tranche(type, q, o); return { total: r.total, results: r.items.map(carte) }; };
        return {
            id: `${s.id}-${x.id}`, name: x.nom, lang: x.lang, nsfw: x.nsfw, ...(x.mixte ? { contenu: 'mixte' } : {}),
            description: s.interne ? 'Par les extensions Mihon.' : `Par ton serveur ${s.nom}.`,
            sorts: x.recents ? ['popularity', 'latest'] : ['popularity'], ...lecture, reglagesPropres: require('./suwayomi-reglages').reglages(c, x.id, tranche.vider),
            popular: (o) => rendre('POPULAR', '', o),
            latest: (o) => rendre(x.recents ? 'LATEST' : 'POPULAR', '', o),
            search: (/** @type {any} */ { q, filters = {}, ...o } = {}) => (String(q || '').trim()
                ? rendre('SEARCH', String(q).trim(), o)
                : rendre(filters.sort === 'latest' && x.recents ? 'LATEST' : 'POPULAR', '', o)),
        };
    })];
}

module.exports = { nom: 'Suwayomi', cleRequise: false, entetes, essayer, sources, graphql };
