// Kavita comme source (SRC-12). API : https://www.kavitareader.com/docs/api/
'use strict';
const cheerio = require('cheerio');

const STATUTS = ['ongoing', 'hiatus', 'completed', 'cancelled', 'completed'];
const EPUB = 3;
const SANS_NUMERO = 100000;   // Kavita range ainsi les hors-séries et les tomes sans chapitre

// La clé ouvre une session ; elle est redemandée quand elle expire.
const sessions = new Map();   // id du serveur → { jeton, cle }
const entetes = (s) => {
    const v = sessions.get(s.id);
    return v && v.cle === s.secret + s.url ? { Authorization: 'Bearer ' + v.jeton } : {};
};
async function ouvrir(c) {
    const s = c.serveur;
    sessions.delete(s.id);
    const d = await c.json('/api/Plugin/authenticate', { method: 'POST', params: { apiKey: s.secret, pluginName: 'Inko' } });
    if (!d.token) throw c.erreur('Cette adresse n’est pas celle d’un serveur Kavita.', 502);
    sessions.set(s.id, { jeton: d.token, cle: s.secret + s.url });
}
async function appeler(c, chemin, o) {
    if (!entetes(c.serveur).Authorization) await ouvrir(c);
    const r = await c.demander(chemin, o);
    if (r.status === 401) { await ouvrir(c); return { donnees: await c.json(chemin, o), entetes: {} }; }
    if (r.status < 200 || r.status >= 300 || r.data === null || typeof r.data !== 'object') throw c.erreur(`${c.serveur.nom} a répondu par une erreur (${r.status}).`, r.status === 404 ? 404 : 502);
    return { donnees: r.data, entetes: r.headers || {} };
}
const json = async (c, chemin, o) => (await appeler(c, chemin, o)).donnees;

/** Kavita veut la clé dans l'adresse de ses images : elle n'y est mise qu'ici. */
const cheminImage = (s, chemin) => chemin + '&apiKey=' + encodeURIComponent(s.secret);

async function essayer(c) {
    await ouvrir(c);
    const d = await json(c, '/api/Library/libraries');
    return { bibliotheques: Array.isArray(d) ? d.length : 0 };
}

const FILTRE = { id: 0, name: '', statements: [], combination: 1, limitTo: 0, sortOptions: { sortField: 1, isAscending: true } };

function sources(c) {
    const { serveur: s } = c;
    const noms = (l) => (l || []).map((x) => x.title || x.name).filter(Boolean);
    const carte = (x, m = {}) => {
        const id = x.id ?? x.seriesId;
        const cover = c.image(`/api/image/series-cover?seriesId=${+id}`);
        return {
            id: c.idSerie(id), title: x.localizedName || x.name, titleAlt: x.originalName && x.originalName !== x.name ? x.originalName : '',
            author: noms(m.writers).join(', '), description: cheerio.load(String(m.summary || '')).text().replace(/\s+/g, ' ').trim(),
            status: STATUTS[m.publicationStatus] || null, year: m.releaseYear > 0 ? m.releaseYear : null, demographic: null,
            tags: [...new Set([...noms(m.genres), ...noms(m.tags)])], cover, coverLarge: cover, coverThumb: cover,
            langs: m.language ? [m.language.slice(0, 2)] : [],
        };
    };
    async function lister(chemin, /** @type {any} */ { limit, offset } = {}) {
        const taille = Math.min(100, Math.max(1, +limit || 24));
        const numero = Math.floor(Math.max(0, +offset || 0) / taille) + 1;
        const { donnees, entetes: h } = await appeler(c, chemin, { method: 'POST', params: { pageNumber: numero, pageSize: taille }, data: FILTRE });
        const liste = Array.isArray(donnees) ? donnees : [];
        let total = (numero - 1) * taille + liste.length + (liste.length === taille ? 1 : 0);
        try { total = JSON.parse(h.pagination).totalItems ?? total; } catch (e) { /* en-tête absent : estimation */ }
        return { total, results: liste.map((x) => carte(x)) };
    }
    return [{
        id: s.id, name: s.nom, lang: 'multi', description: 'Ton serveur Kavita.', sorts: ['alpha', 'latest'],
        async popular(o) { return lister('/api/Series/all-v2', o); },
        async latest(o) { return lister('/api/Series/recently-added-v2', o); },
        async search(/** @type {any} */ { q, limit, offset, filters = {} } = {}) {
            if (!String(q || '').trim()) return filters.sort === 'latest' ? this.latest({ limit, offset }) : this.popular({ limit, offset });
            const d = await json(c, '/api/Search/search', { params: { queryString: String(q).trim().slice(0, 200) } });
            const tout = (d.series || []).map((x) => carte(x)), debut = Math.max(0, +offset || 0);
            return { total: tout.length, results: tout.slice(debut, debut + (+limit || 24)) };
        },
        async getManga(id) {
            const n = c.lireSerie(id);
            const [x, m] = await Promise.all([json(c, `/api/Series/${n}`), json(c, '/api/Series/metadata', { params: { seriesId: n } }).catch(() => ({}))]);
            return carte(x, m);
        },
        async getChapters(id) {
            const volumes = await json(c, '/api/Series/volumes', { params: { seriesId: c.lireSerie(id) } });
            const results = [];
            for (const v of Array.isArray(volumes) ? volumes : []) {
                const tome = v.minNumber > 0 && v.minNumber < SANS_NUMERO ? v.minNumber : null;
                for (const ch of v.chapters || []) {
                    if (!(ch.pages > 0) || (ch.files || []).some((f) => f.format === EPUB)) continue;
                    const n = ch.minNumber ?? parseFloat(ch.range);
                    const numero = Math.abs(n) < SANS_NUMERO && !ch.isSpecial ? n : tome;
                    results.push({
                        id: String(ch.id), chapter: numero ?? null, volume: tome == null ? null : String(tome),
                        title: ch.titleName || (numero == null ? ch.title || ch.range : tome != null && Math.abs(n) >= SANS_NUMERO ? `Tome ${tome}` : null),
                        lang: '', pages: ch.pages, publishedAt: ch.releaseDate && !/^0001/.test(ch.releaseDate) ? ch.releaseDate : ch.created || null,
                    });
                }
            }
            results.sort((a, b) => (a.chapter ?? 1e9) - (b.chapter ?? 1e9));
            // Le contrat veut un numéro : un hors-série se range après le dernier.
            let suite = Math.floor(Math.max(0, ...results.map((r) => r.chapter ?? 0)));
            for (const r of results) if (r.chapter == null) r.chapter = ++suite;
            return { total: results.length, results };
        },
        async getPages(id) {
            const n = +id || 0;
            const d = await json(c, '/api/Reader/chapter-info', { params: { chapterId: n } });
            return { pages: Array.from({ length: d.pages || 0 }, (_, i) => ({ page: i + 1, url: c.image(`/api/Reader/image?chapterId=${n}&page=${i}&extractPdf=true`) })) };
        },
    }];
}

module.exports = { nom: 'Kavita', cleRequise: true, entetes, cheminImage, essayer, sources };
