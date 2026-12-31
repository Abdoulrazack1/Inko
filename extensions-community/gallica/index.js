// ============================================================
// Gallica — extension Inko (type 'manga' : lecture en images)
// ============================================================
// La bibliothèque numérique de la BnF, par ses API ouvertes, sans clé :
//   https://api.bnf.fr/fr/catalogue-des-api-de-gallica
//   - listes et recherche : SRU, réponses en XML (10 demandes par minute)
//   - fiche               : OAIRecord (Dublin Core)
//   - pages               : Pagination, puis les images IIIF (100 par minute)
//
// Seuls les livres et albums marqués libres de droits (« fayes ») sont
// demandés, et la fiche revérifie la mention du document. La BnF demande de
// citer « Source gallica.bnf.fr / BnF » : c'est écrit dans chaque fiche.
//
// IDs : œuvre = numéro ARK (« bpt6k5738219s ») ; un livre est servi par
// tranches de 50 vues, chapitre = "<ark>:<première>-<dernière>".
// ============================================================
'use strict';
const axios = require('axios');

const API = 'https://openapi.bnf.fr';
const PER = 24, TRANCHE = 50;
const ARK = /ark:\/12148\/(b(?:pt|tv|d)[0-9a-z]{4,30})(?![0-9a-z])/;
const RAYONS = {
    bd: 'dc.subject any "bandes dessinées"',
    litterature: 'dewey any "8"',
    tout: '',
};
const ECARTES = 'dc.subject any "érotique érotisme pornographie"';
const MOT_ECARTE = /[ée]roti|pornograph/i;

const http = axios.create({
    baseURL: API, timeout: 25_000, responseType: 'text', validateStatus: () => true, transformResponse: [(d) => d],
    headers: { 'User-Agent': 'Inko/2.9 (lecteur libre, auto-heberge)', Accept: 'application/xml' },
});

// Une demande à la fois : les quotas se comptent à la minute.
let file = Promise.resolve();
const cache = new Map();
function demander(chemin, params, ttl = 3600_000) {
    const url = chemin + '?' + new URLSearchParams(params);
    const vu = cache.get(url);
    if (vu && vu.exp > Date.now()) return Promise.resolve(vu.val);
    const tour = file.then(async () => {
        let r;
        try { r = await http.get(url); } catch (e) { r = e.response; if (!r) throw e; }   // le téléphone lève sur un refus
        if (r.status === 429) throw new Error('Gallica limite les demandes : réessaie dans une minute');
        if (r.status === 404) throw new Error('Document introuvable sur Gallica');
        if (r.status !== 200) throw Object.assign(new Error(`Gallica indisponible (HTTP ${r.status})`), { statut: r.status });
        if (cache.size > 80) cache.delete(cache.keys().next().value);
        cache.set(url, { val: String(r.data), exp: Date.now() + ttl });
        return String(r.data);
    });
    file = tour.catch(() => {});
    return tour;
}

// ── XML : des champs simples, sans dépendre des préfixes ────
const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const texte = (s) => s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos));/gi, (_, d, x, n) => (n ? ENTITES[n.toLowerCase()] : String.fromCodePoint(d ? +d : parseInt(x, 16))))
    .replace(/\s+/g, ' ').trim();
const champs = (xml, nom) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${nom}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nom}>`, 'g'))].map((m) => texte(m[1])).filter(Boolean);

/** « Hergé (1907-1983). Auteur du texte » → « Hergé ». */
const auteur = (s) => s.replace(/\s*\([^)]*\d{4}[^)]*\).*$/, '').replace(/\.\s*(Auteur|Illustrat|Éditeur|Dessinat).*$/i, '').trim();
const vue = (ark, n, largeur) => `${API}/image/iiif/gallica/1.0.0/image/v3/ark:/12148/${ark}/f${n}/full/${largeur},/0/default.jpg`;

function carte(xml) {
    const ark = (champs(xml, 'identifier').map((i) => ARK.exec(i)).find(Boolean) || [])[1];
    const titre = champs(xml, 'title')[0];
    if (!ark || !titre) return null;
    const sujets = champs(xml, 'subject');
    if (sujets.some((s) => MOT_ECARTE.test(s))) return null;
    const an = /\d{4}/.exec(champs(xml, 'date')[0] || '');
    const image = `${API}/image/gallica/1.0.0/ark:/12148/${ark}`;
    return {
        id: ark, title: titre.split(' / ')[0].slice(0, 250), titleAlt: '',
        author: [...new Set(champs(xml, 'creator').map(auteur))].slice(0, 3).join(', '),
        description: [
            champs(xml, 'description').slice(0, 3).join('\n'),
            [champs(xml, 'publisher')[0], an && an[0]].filter(Boolean).join(', '),
            'Source gallica.bnf.fr / BnF',
        ].filter(Boolean).join('\n\n'),
        status: 'completed', year: an ? +an[0] : null, demographic: null,
        tags: [...new Set(sujets.map((s) => s.split(' -- ')[0]))].slice(0, 8),
        cover: image + '.medres', coverLarge: image + '.highres', coverThumb: image + '.lowres',
        contentRating: 'safe', langs: [...new Set(champs(xml, 'language').map((l) => ({ fre: 'fr', 'français': 'fr', eng: 'en', ger: 'de', spa: 'es', ita: 'it', jpn: 'ja' }[l.toLowerCase()])).filter(Boolean))],
    };
}

async function chercher(filtre, tri, { limit, offset } = {}) {
    const n = Math.min(50, Math.max(1, +limit || PER)), debut = Math.max(0, +offset || 0);
    const cql = ['dc.type any "monographie"', 'access any "fayes"', filtre].filter(Boolean).map((x) => `(${x})`).join(' and ');
    const xml = await demander('/recherche/sru/gallica/1.0.0/sru', {
        operation: 'searchRetrieve', collapsing: 'false', startRecord: String(debut + 1), maximumRecords: String(n),
        query: `${cql} not (${ECARTES})${tri ? ` sortby ${tri}` : ''}`,
    });
    const notices = [...xml.matchAll(/<(?:\w+:)?record>([\s\S]*?)<\/(?:\w+:)?record>/g)].map((m) => carte(m[1])).filter(Boolean);
    return { total: +(champs(xml, 'numberOfRecords')[0]) || notices.length, results: notices };
}

const arkDe = (id) => { if (!/^b(?:pt|tv|d)[0-9a-z]{4,30}$/.test(String(id))) throw new Error('Document introuvable sur Gallica'); return String(id); };

module.exports = {
    id: 'gallica',
    name: 'Gallica',
    lang: 'fr',
    baseUrl: 'https://gallica.bnf.fr',
    imageHosts: ['openapi.bnf.fr'],
    nsfw: false,
    version: '1.1.0',
    unit: 'chapter',
    type: 'manga',
    description: 'La bibliothèque numérique de la BnF : bandes dessinées anciennes, albums illustrés et livres du domaine public, page par page, comme à la bibliothèque. Gratuit et légal.',
    capabilities: ['popular', 'latest', 'search', 'manga', 'chapters', 'pages'],
    searchBy: ['title', 'author', 'subject'],
    filters: [],
    cacheTtl: 86400,

    settings: [{
        key: 'rayon', type: 'select', label: 'Rayon mis en avant', default: 'bd',
        help: 'Ce que montre le catalogue sans recherche. La recherche couvre toujours tous les livres.',
        options: [{ value: 'bd', label: 'Bandes dessinées' }, { value: 'litterature', label: 'Littérature' }, { value: 'tout', label: 'Tous les livres' }],
    }],
    _reglages: { rayon: 'bd' },
    configure(valeurs) { this._reglages = { ...this._reglages, ...(valeurs || {}) }; },
    _rayon() { return RAYONS[this._reglages.rayon] ?? RAYONS.bd; },

    async popular(opts) { return chercher(this._rayon(), '', opts); },
    async latest(opts) { return chercher(this._rayon(), 'indexationdate/sort.descending', opts); },
    async search(/** @type {any} */ { q, by, limit, offset } = {}) {
        // Les guillemets et les opérateurs du moteur n'ont pas à venir du champ.
        const mots = String(q || '').replace(/["\\()=<>/]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
        if (!mots) return this.popular({ limit, offset });
        try { return await chercher(`${{ title: 'dc.title', author: 'dc.creator', subject: 'dc.subject' }[by] || 'metadata'} all "${mots}"`, '', { limit, offset }); }
        catch (e) {
            // Certaines associations de mots reçoivent un 400, alors que chacun passe
            // seul (« Série datée ») : le service répond, il n'est pas en panne.
            if (e.statut !== 400) throw e;
            throw Object.assign(new Error('Gallica refuse cette recherche : essaie avec d’autres mots'), { status: 422, code: 'RECHERCHE_REFUSEE' });
        }
    },

    async getManga(id) {
        const ark = arkDe(id);
        const xml = await demander('/document/oaidc/gallica/1.0.0/OAIRecord', { ark: 'ark:/12148/' + ark }, 86400_000);
        const droits = champs(xml, 'rights');
        if (droits.length && !droits.some((d) => /domaine public|public domain/i.test(d))) throw new Error('Ce document n’est pas libre de droits');
        const fiche = carte(xml);
        if (!fiche) throw new Error('Cette œuvre n’est pas proposée par Inko');
        return { ...fiche, id: ark };
    },

    async getChapters(id) {
        const ark = arkDe(id);
        await this.getManga(ark);   // ce que la fiche refuse ne s'ouvre pas non plus par ici
        const xml = await demander('/document/pagination/gallica/1.0.0/Pagination', { ark: 'ark:/12148/' + ark }, 86400_000);
        const vues = Math.min(5000, +(champs(xml, 'nbVueImages')[0]) || champs(xml, 'ordre').length);
        const results = [];
        for (let a = 1; a <= vues; a += TRANCHE) {
            const b = Math.min(vues, a + TRANCHE - 1);
            results.push({ id: `${ark}:${a}-${b}`, chapter: results.length + 1, volume: null, title: vues <= TRANCHE ? 'Le livre entier' : `Pages ${a} à ${b}`, lang: 'fr', pages: b - a + 1, publishedAt: null });
        }
        return { total: results.length, results };
    },

    async getPages(chapterId) {
        const m = /^([0-9a-z]+):(\d{1,4})-(\d{1,4})$/.exec(String(chapterId));
        if (!m) throw new Error('Pages introuvables sur Gallica');
        const ark = arkDe(m[1]), a = +m[2], b = Math.min(+m[3], a + TRANCHE - 1);
        await this.getManga(ark);
        return { pages: Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => ({ page: i + 1, url: vue(ark, a + i, 1200), urlSaver: vue(ark, a + i, 700) })) };
    },
};
