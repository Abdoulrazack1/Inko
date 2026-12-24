// Komga comme source (SRC-12). API : https://komga.org/docs/openapi/komga-api
'use strict';

const STATUTS = { ONGOING: 'ongoing', ENDED: 'completed', HIATUS: 'hiatus', ABANDONED: 'cancelled' };
const AFFICHABLES = /^image\/(jpeg|png|webp|gif|avif)$/;

function entetes(s) {
    if (s.utilisateur) return { Authorization: 'Basic ' + Buffer.from(`${s.utilisateur}:${s.secret}`).toString('base64') };
    return { 'X-API-Key': s.secret };
}

async function essayer(c) {
    const d = await c.json('/api/v1/series/latest', { params: { page: 0, size: 1 } });
    if (!Array.isArray(d.content)) throw c.erreur('Cette adresse n’est pas celle d’un serveur Komga.', 502);
    return { series: d.totalElements || 0 };
}

function sources(c) {
    const { serveur: s } = c;
    const carte = (x) => {
        const m = x.metadata || {}, l = x.booksMetadata || {};
        const cover = c.image(`/api/v1/series/${encodeURIComponent(x.id)}/thumbnail`);
        const auteurs = (l.authors || []).filter((a) => /writer|penciller|author/i.test(a.role || '')).map((a) => a.name);
        return {
            id: c.idSerie(x.id), title: m.title || x.name, titleAlt: (m.alternateTitles && m.alternateTitles[0] && m.alternateTitles[0].title) || '',
            author: [...new Set(auteurs)].join(', '), description: m.summary || l.summary || '',
            status: STATUTS[m.status] || null, year: +String(l.releaseDate || '').slice(0, 4) || null, demographic: null,
            tags: [...new Set([...(m.genres || []), ...(m.tags || [])])],
            cover, coverLarge: cover, coverThumb: cover,
            contentRating: m.ageRating == null ? undefined : m.ageRating >= 18 ? 'erotica' : m.ageRating >= 16 ? 'suggestive' : 'safe',
            lastChapter: x.booksCount ? String(x.booksCount) : null, langs: m.language ? [m.language.slice(0, 2)] : [],
        };
    };
    const page = (/** @type {any} */ { limit, offset } = {}) => {
        const size = Math.min(100, Math.max(1, +limit || 24));
        return { page: Math.floor(Math.max(0, +offset || 0) / size), size };
    };
    const rendre = (d, adulte) => ({
        total: d.totalElements || 0,
        results: (d.content || []).map(carte).filter((m) => adulte || m.contentRating !== 'erotica'),
    });
    const adulte = (v) => ['1', 'all', 'only', true].includes(v);
    async function lister(opts, q) {
        const params = { ...page(opts), sort: 'metadata.titleSort,asc' };
        const r = await c.demander('/api/v1/series/list', { method: 'POST', params, data: q ? { fullTextSearch: q } : {} });
        // Avant la version 1.19, la même liste se demandait en GET.
        const d = r.status === 404 || r.status === 405 ? await c.json('/api/v1/series', { params: { ...params, ...(q ? { search: q } : {}) } }) : r.data;
        if (r.status === 401 || r.status === 403) throw c.erreur(`${s.nom} refuse la clé ou le mot de passe.`, 502);
        if (!d || !Array.isArray(d.content)) throw c.erreur(`${s.nom} a répondu par une erreur (${r.status}).`, 502);
        return d;
    }
    return [{
        id: s.id, name: s.nom, lang: 'multi', description: 'Ton serveur Komga.', sorts: ['alpha', 'latest'],
        async popular(o = {}) { return rendre(await lister(o), adulte(o.adult)); },
        async latest(o = {}) { return rendre(await c.json('/api/v1/series/latest', { params: page(o) }), adulte(o.adult)); },
        async search(/** @type {any} */ { q, filters = {}, ...o } = {}) {
            if (!String(q || '').trim() && filters.sort === 'latest') return this.latest({ ...o, adult: filters.adult });
            return rendre(await lister(o, String(q || '').trim()), adulte(filters.adult));
        },
        async getManga(id) { return carte(await c.json(`/api/v1/series/${c.lireSerie(id)}`)); },
        async getChapters(id) {
            const serie = c.lireSerie(id), livres = [];
            for (let p = 0; p < 20; p++) {
                const d = await c.json(`/api/v1/series/${serie}/books`, { params: { page: p, size: 500, sort: 'metadata.numberSort,asc' } });
                livres.push(...(d.content || []));
                if (d.last !== false) break;
            }
            const results = livres
                // Un EPUB n'a pas de planches ; un livre en cours d'analyse n'en a pas encore.
                .filter((b) => b.media && b.media.pagesCount > 0 && !(b.media.mediaProfile === 'EPUB' && !b.media.epubDivinaCompatible))
                .map((b) => {
                    const m = b.metadata || {};
                    return { id: b.id, chapter: m.numberSort ?? b.number, volume: null, title: m.title || b.name, lang: '', pages: b.media.pagesCount, publishedAt: m.releaseDate || b.created || null };
                });
            return { total: results.length, results };
        },
        async getPages(id) {
            const livre = encodeURIComponent(String(id));
            const pages = await c.json(`/api/v1/books/${livre}/pages`);
            return { pages: pages.map((p, i) => ({ page: i + 1, url: c.image(`/api/v1/books/${livre}/pages/${p.number}${AFFICHABLES.test(p.mediaType) ? '' : '?convert=jpeg'}`) })) };
        },
    }];
}

module.exports = { nom: 'Komga', cleRequise: true, entetes, essayer, sources };
