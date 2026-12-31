// ============================================================
// Internet Archive — extension Inko (type 'manga' : lecture en images)
// ============================================================
// Les livres numérisés par les grandes bibliothèques et confiés à
// l'Internet Archive, par ses API publiques, sans clé :
//   - listes et recherche : /advancedsearch.php
//   - fiche               : /metadata/<id>
//   - pages               : /download/<id>/page/n<index>_w<largeur>.jpg
//
// Le site héberge aussi des dépôts d'internautes et des livres à emprunter.
// On n'y touche pas : seules les collections de bibliothèques, pour des livres
// parus avant 1931, donc dans le domaine public aux États-Unis où ils sont
// servis. La fiche revérifie les deux avant d'ouvrir quoi que ce soit.
//
// IDs : œuvre = identifiant de l'Archive ; un livre est servi par tranches de
// 50 pages, chapitre = "<identifiant>:<première>-<dernière>".
// ============================================================
'use strict';
const axios = require('axios');

const BASE = 'https://archive.org';
const PER = 24, TRANCHE = 50, DERNIERE_ANNEE = 1930;
const COLLECTIONS = ['americana', 'europeanlibraries', 'toronto'];
const LANGUES = { fr: ['fre', 'French'], en: ['eng', 'English'], es: ['spa', 'Spanish'], de: ['ger', 'German'], it: ['ita', 'Italian'] };
const MOT_ECARTE = /\berotic|pornograph/i;
const ID = /^[A-Za-z0-9][\w.-]{2,99}$/;

const http = axios.create({
    baseURL: BASE, timeout: 25_000, responseType: 'text', validateStatus: () => true, transformResponse: [(d) => d],
    // Le site refuse un logiciel qui ne dit pas son nom.
    headers: { 'User-Agent': 'Inko/2.9 (lecteur libre, auto-heberge)', Accept: 'application/json' },
});

let file = Promise.resolve();
const cache = new Map();
function demander(url, ttl = 3600_000) {
    const vu = cache.get(url);
    if (vu && vu.exp > Date.now()) return Promise.resolve(vu.val);
    const tour = file.then(async () => {
        let r;
        try { r = await http.get(url); } catch (e) { r = e.response; if (!r) throw e; }   // le téléphone lève sur un refus
        if (r.status === 429) throw new Error('Internet Archive limite les demandes : réessaie dans une minute');
        if (r.status !== 200) throw new Error(`Internet Archive indisponible (HTTP ${r.status})`);
        let val;
        try { val = typeof r.data === 'string' ? JSON.parse(r.data) : r.data; } catch (e) { throw new Error('Internet Archive a rendu une réponse illisible'); }
        if (cache.size > 80) cache.delete(cache.keys().next().value);
        cache.set(url, { val, exp: Date.now() + ttl });
        return val;
    });
    file = tour.catch(() => {});
    return tour;
}

const liste = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]).map((x) => String(x).trim()).filter(Boolean);
const an = (v) => +(/\d{4}/.exec(liste(v)[0] || '') || [])[0] || null;
const page = (id, n, largeur) => `${BASE}/download/${id}/page/${n}_w${largeur}.jpg`;

function carte(d) {
    const sujets = liste(d.subject).flatMap((s) => s.split(/\s*;\s*/)).filter(Boolean);
    if (!ID.test(d.identifier || '') || !liste(d.title)[0] || [...sujets, ...liste(d.title)].some((s) => MOT_ECARTE.test(s))) return null;
    const langue = liste(d.language).map((l) => Object.keys(LANGUES).find((k) => LANGUES[k].some((x) => x.toLowerCase() === l.toLowerCase()))).filter(Boolean);
    return {
        id: d.identifier, title: liste(d.title)[0].slice(0, 250), titleAlt: '',
        // « Verne, Jules, 1828-1905 » : les dates n'ont pas leur place dans le nom.
        author: liste(d.creator).map((c) => c.replace(/,?\s*\(?\d{4}\??-(?:\d{4})?\)?\.?$/, '')).slice(0, 3).join(' ; '),
        description: [liste(d.publisher)[0], an(d.date)].filter(Boolean).join(', '),
        status: 'completed', year: an(d.date), demographic: null, tags: [...new Set(sujets)].slice(0, 8),
        cover: page(d.identifier, 'cover', 400), coverLarge: page(d.identifier, 'cover', 800), coverThumb: page(d.identifier, 'cover', 200),
        contentRating: 'safe', langs: [...new Set(langue)],
    };
}

async function chercher(filtre, tri, { limit, offset } = {}) {
    const n = Math.min(50, Math.max(1, +limit || PER)), debut = Math.max(0, +offset || 0);
    const q = ['mediatype:texts', `collection:(${COLLECTIONS.join(' OR ')})`, `date:[1000-01-01 TO ${DERNIERE_ANNEE}-12-31]`,
        '-access-restricted-item:true', '-subject:(erotica OR "erotic literature" OR pornography)', filtre].filter(Boolean).join(' AND ');
    const p = new URLSearchParams({ q, rows: String(n), page: String(Math.floor(debut / n) + 1), output: 'json' });
    for (const f of ['identifier', 'title', 'creator', 'date', 'language', 'subject', 'publisher']) p.append('fl[]', f);
    if (tri) p.append('sort[]', tri);
    const d = await demander('/advancedsearch.php?' + p);
    if (!d.response) throw new Error('Internet Archive a refusé la recherche');
    // Au-delà de 10 000 résultats, le site refuse d'aller plus loin.
    return { total: Math.min(10_000, d.response.numFound || 0), results: (d.response.docs || []).map(carte).filter(Boolean) };
}

/** Les informations d'un livre, ou une erreur s'il n'est pas de ceux qu'on propose. */
async function livre(id) {
    if (!ID.test(String(id))) throw new Error('Livre introuvable sur Internet Archive');
    const { metadata: m, files } = await demander('/metadata/' + id, 86400_000);
    if (!m) throw new Error('Livre introuvable sur Internet Archive');
    const annee = an(m.date);
    const permis = liste(m.collection).some((c) => COLLECTIONS.includes(c)) && annee && annee <= DERNIERE_ANNEE && String(m['access-restricted-item']) !== 'true';
    const fiche = permis && carte(m);
    if (!fiche) throw new Error('Cette œuvre n’est pas proposée par Inko');
    return { fiche, pages: Math.min(5000, +m.imagecount || 0), files: Array.isArray(files) ? files : [] };
}

// Les formats que l'Archive tire de chaque livre, tels qu'elle les nomme.
const FORMATS = { EPUB: 'epub', 'Text PDF': 'pdf', 'Image Container PDF': 'pdf', 'Comic Book ZIP': 'cbz' };

module.exports = {
    id: 'internet-archive',
    name: 'Internet Archive',
    lang: 'multi',
    baseUrl: BASE,
    nsfw: false,
    version: '1.1.0',
    unit: 'chapter',
    type: 'manga',
    description: 'Des livres d’avant 1931, numérisés par de grandes bibliothèques : romans, contes illustrés, récits de voyage, surtout en anglais et en français. À lire page par page. Gratuit et légal.',
    capabilities: ['popular', 'latest', 'search', 'manga', 'chapters', 'pages', 'files'],
    searchBy: ['title', 'author', 'subject'],
    filters: [],
    cacheTtl: 86400,

    settings: [{
        key: 'langue', type: 'select', label: 'Langue des livres', default: 'fr,en',
        options: [
            { value: 'fr,en', label: 'Français et anglais' }, { value: 'fr', label: 'Français' }, { value: 'en', label: 'Anglais' },
            { value: 'es', label: 'Espagnol' }, { value: 'de', label: 'Allemand' }, { value: 'it', label: 'Italien' }, { value: 'toutes', label: 'Toutes les langues' },
        ],
    }],
    _reglages: { langue: 'fr,en' },
    configure(valeurs) { this._reglages = { ...this._reglages, ...(valeurs || {}) }; },
    _langue() {
        const codes = String(this._reglages.langue).split(',').flatMap((l) => LANGUES[l] || []);
        return codes.length ? `language:(${codes.join(' OR ')})` : '';
    },

    async popular(opts) { return chercher(this._langue(), 'downloads desc', opts); },
    async latest(opts) { return chercher(this._langue(), 'publicdate desc', opts); },
    async search(/** @type {any} */ { q, by, limit, offset } = {}) {
        const mots = String(q || '').replace(/[^\p{L}\p{N}' -]/gu, ' ').replace(/(^|\s)-+/g, ' ').split(/\s+/).filter((m) => m && !/^(AND|OR|NOT|TO)$/.test(m)).slice(0, 12);
        if (!mots.length) return this.popular({ limit, offset });
        // Dans le titre ou chez l'auteur : le texte intégral noierait le livre cherché.
        const champ = { title: 'title', author: 'creator', subject: 'subject' }[by];
        const criteres = mots.map((m) => (champ ? `${champ}:"${m}"` : `(title:"${m}" OR creator:"${m}")`));
        return chercher([...criteres, this._langue()].filter(Boolean).join(' AND '), 'downloads desc', { limit, offset });
    },

    async getManga(id) { return (await livre(id)).fiche; },

    async getFiles(id) {
        const { files } = await livre(id), vus = new Map();
        for (const f of files) {
            const format = FORMATS[f.format];
            if (!format || vus.has(format) || String(f.private) === 'true' || !f.name) continue;
            const url = `${BASE}/download/${id}/${String(f.name).split('/').map(encodeURIComponent).join('/')}`;
            vus.set(format, { id: format, format, url, size: +f.size || undefined, droits: 'domaine-public' });
        }
        return { files: [...vus.values()] };
    },

    async getChapters(id) {
        const { fiche, pages } = await livre(id);
        const results = [];
        for (let a = 1; a <= pages; a += TRANCHE) {
            const b = Math.min(pages, a + TRANCHE - 1);
            results.push({ id: `${id}:${a}-${b}`, chapter: results.length + 1, volume: null, title: pages <= TRANCHE ? 'Le livre entier' : `Pages ${a} à ${b}`, lang: fiche.langs[0] || '', pages: b - a + 1, publishedAt: null });
        }
        return { total: results.length, results };
    },

    async getPages(chapterId) {
        const m = /^(.+):(\d{1,4})-(\d{1,4})$/.exec(String(chapterId));
        if (!m) throw new Error('Pages introuvables sur Internet Archive');
        await livre(m[1]);
        const a = +m[2], b = Math.min(+m[3], a + TRANCHE - 1);
        // Le site compte ses pages à partir de zéro.
        return { pages: Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => ({ page: i + 1, url: page(m[1], 'n' + (a + i - 1), 1200), urlSaver: page(m[1], 'n' + (a + i - 1), 700) })) };
    },
};
