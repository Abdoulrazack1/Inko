// ============================================================
// Wikisource en anglais — extension Inko (type 'book', domaine public)
// ============================================================
// Même moteur que l'extension « wikisource », pour en.wikisource.org : les
// œuvres relues par des bénévoles et marquées « Ready for export ».
// Tout passe par l'API officielle (api.php), sans clé ni lecture de page web.
//   - en avant  : les œuvres les plus consultées du moment, puis les récentes
//   - recherche : moteur du site, limité aux œuvres relues
//   - sommaire  : les sous-pages citées par la page de l'œuvre
// Un logiciel sans adresse de contact a droit à une dizaine de requêtes par
// minute : ouvrir une œuvre en coûte trois, lire un chapitre une seule.
//
// IDs : œuvre = numéro de page ; chapitre = "<œuvre>:<page>". Un numéro
// survit au renommage d'une page, et reste sous les 191 caractères de la base.
// ============================================================
'use strict';
const axios = require('axios');

let cheerio = null;
try { cheerio = require('cheerio'); }
catch (e) { console.warn('[wikisource-en] cheerio manquant — `cd server && npm install cheerio`'); }

const BASE = 'https://en.wikisource.org';
const PER = 24;
// Les pages qui décrivent les livres numérisés.
const INDEX = { espace: '106', prefixe: 'Index:' };
const RELU = 'Category:Ready for export';
// Écartées partout, d'après le nom de leurs catégories : listes, recherche,
// fiche et lecture.
const ECARTEES = ['Erotica', 'Erotic literature', 'Erotic fiction', 'Erotic novels', 'Erotic poetry', 'Pornography']
    .map((c) => 'Category:' + c);
const MOT_ECARTE = /\berotic|pornograph|p(?:a|e|ae)dophil/i;

const http = axios.create({
    baseURL: BASE,
    timeout: 20_000,
    // Wikimedia demande un nom de logiciel honnête, pas celui d'un navigateur.
    headers: { 'User-Agent': 'Inko/2.9 (lecteur libre, auto-heberge)', Accept: 'application/json' },
    responseType: 'text',
    validateStatus: () => true,
    transformResponse: [(d) => d],
});

// Wikimedia demande des requêtes l'une après l'autre, et répond 429 sinon :
// on fait la queue, et on respecte le délai annoncé avant de réessayer.
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let file = Promise.resolve();
function demander(url) {
    const tour = file.then(async () => {
        for (let essai = 1; ; essai++) {
            const r = await http.get(url);
            if (r.status === 200) return r.data;
            const passager = r.status === 429 || r.status >= 500;
            const attente = Math.max(1, +(r.headers && r.headers['retry-after']) || essai * 2);
            if (!passager || essai === 3 || attente > 10) {
                throw new Error(r.status === 429 ? 'Wikisource limite les demandes : réessaie dans une minute' : `Wikisource indisponible (HTTP ${r.status})`);
            }
            await pause(attente * 1000);
        }
    });
    file = tour.catch(() => {});
    return tour;
}

const cache = new Map();
async function api(params, ttl = 3600_000) {
    const url = '/w/api.php?' + new URLSearchParams({ format: 'json', formatversion: 2, ...params });
    const vu = cache.get(url);
    if (vu && vu.exp > Date.now()) return vu.val;
    const val = JSON.parse(await demander(url));
    if (val.error) throw new Error(/missing|nosuch/.test(val.error.code) ? 'Page introuvable sur Wikisource' : 'Wikisource : ' + val.error.info);
    if (cache.size > 60) cache.delete(cache.keys().next().value);
    cache.set(url, { val, exp: Date.now() + ttl });
    return val;
}

/** « Candide/Garnier 1877 » est une édition : « Candide (Garnier 1877) ». */
const titreLisible = (t) => t.replace(/\/([^/]+)$/, ' ($1)').replace(/\//g, ' — ');
/** Une œuvre, ou l'une de ses éditions datées ; pas un tome ni un chapitre. */
const estUneOeuvre = (t) => !t.includes('/') || /\b1[4-9]\d\d\b|\b20\d\d\b/.test(t.slice(t.lastIndexOf('/')));

// L'image d'une page est parfois le logo d'un éditeur ou une vidéo : pas une couverture.
const vraieImage = (p) => (p.thumbnail && !/logo|\.(?:svg|webm|ogv)/i.test(p.thumbnail.source) ? p.thumbnail.source : '');
/** La couverture tirée du livre numérisé, par numéro de page. */
const couvertures = new Map();

function carte(p) {
    const cover = vraieImage(p) || couvertures.get(p.pageid) || '';
    return {
        id: String(p.pageid), title: titreLisible(p.title), titleAlt: '', author: '',
        description: (p.terms && p.terms.description && p.terms.description[0]) || '',
        status: 'completed', year: null, demographic: null, tags: [],
        cover, coverLarge: cover, coverThumb: cover,
        contentRating: 'safe',
        langs: ['en'],
    };
}

// Les mêmes compléments pour toute liste : relue ? écartée ? vignette ? résumé ?
const DETAILS = {
    prop: 'categories|pageterms|pageimages', clcategories: [RELU, ...ECARTEES].join('|'), cllimit: '500',
    wbptterms: 'description', piprop: 'thumbnail', pithumbsize: '400', pilimit: '50',
};
const estEcartee = (p) => (p.categories || []).some((c) => ECARTEES.includes(c.title) || MOT_ECARTE.test(c.title));
const relues = (pages) => (pages || [])
    .filter((p) => !p.missing && estUneOeuvre(p.title) && !estEcartee(p) && (p.categories || []).some((c) => c.title === RELU))
    .sort((a, b) => (a.index || 0) - (b.index || 0));

/**
 * Peu d'œuvres ont une image, mais presque toutes viennent d'un livre numérisé :
 * sa page « Index: » dit laquelle de ses pages sert de couverture. Trois demandes
 * pour toute une liste ; sans réponse, Inko dessine la couverture lui-même.
 */
async function couvrir(pages) {
    const sans = pages.filter((p) => !vraieImage(p) && !couvertures.has(p.pageid)).slice(0, 50);
    if (!sans.length) return pages;
    try {
        const lire = async (/** @type {Record<string, string>} */ params) => { const d = await api({ action: 'query', ...params }, 86400_000); return (d.query && d.query.pages) || []; };
        const livres = new Map();   // fichier → numéros des œuvres
        for (const p of await lire({ pageids: sans.map((x) => x.pageid).join('|'), prop: 'templates', tlnamespace: INDEX.espace, tllimit: '500' })) {
            const t = (p.templates || []).map((x) => x.title).find((x) => /\.(?:djvu|pdf)$/i.test(x));
            if (t) { const f = t.slice(t.indexOf(':') + 1); livres.set(f, [...(livres.get(f) || []), p.pageid]); }
        }
        if (livres.size) {
            const de = (prefixe) => [...livres.keys()].map((f) => prefixe + f).join('|');
            const choix = new Map((await lire({ titles: de(INDEX.prefixe), prop: 'revisions', rvprop: 'content', rvslots: 'main' })).map((p) => [
                p.title.slice(p.title.indexOf(':') + 1), +(/\|\s*Image\s*=\s*(\d+)/.exec((p.revisions && p.revisions[0].slots.main.content) || '') || [])[1] || 1]));
            for (const p of await lire({ titles: de('File:'), prop: 'imageinfo', iiprop: 'url', iiurlwidth: '400' })) {
                const f = p.title.slice(p.title.indexOf(':') + 1), url = p.imageinfo && p.imageinfo[0].thumburl;
                if (url) for (const id of livres.get(f) || []) couvertures.set(id, url.split('?')[0].replace('/page1-', `/page${choix.get(f) || 1}-`));
            }
        }
        // Cherchée et pas trouvée : inutile de la redemander à chaque liste.
        for (const p of sans) if (!couvertures.has(p.pageid)) couvertures.set(p.pageid, '');
        while (couvertures.size > 3000) couvertures.delete(couvertures.keys().next().value);
    } catch (e) { /* une couverture est un plus : la liste passe sans elle */ }
    return pages;
}

async function plusLues() {
    // Le générateur donne les fiches sans leur rang ; la liste donne le rang.
    const d = await api({ action: 'query', generator: 'mostviewed', gpvimlimit: '500', list: 'mostviewed', pvimlimit: '500', ...DETAILS });
    const rang = new Map(((d.query && d.query.mostviewed) || []).map((p, i) => [p.title, i]));
    return relues(d.query && d.query.pages).sort((a, b) => (rang.get(a.title) ?? 999) - (rang.get(b.title) ?? 999));
}
async function recentes() {
    const d = await api({ action: 'query', list: 'categorymembers', cmtitle: RELU, cmnamespace: '0', cmsort: 'timestamp', cmdir: 'desc', cmlimit: '500' });
    return ((d.query && d.query.categorymembers) || []).filter((p) => estUneOeuvre(p.title));
}
/** Complète une tranche de pages dont on ne connaît que le numéro. */
async function completer(pages) {
    if (!pages.length) return [];
    const d = await api({ action: 'query', pageids: pages.map((p) => p.pageid).join('|'), ...DETAILS });
    const par = new Map(((d.query && d.query.pages) || []).map((p) => [p.pageid, p]));
    // Sans fiche, on ne sait pas si l'œuvre est écartée : on ne la montre pas.
    return (await couvrir(pages.map((p) => par.get(p.pageid)).filter((p) => p && !estEcartee(p)))).map(carte);
}
/** La fiche d'une œuvre, ou une erreur si elle est écartée. */
async function oeuvrePermise(id) {
    // Une seule page : on lit toutes ses catégories, pas seulement celles de la liste.
    const { clcategories, ...tout } = DETAILS;
    const d = await api({ action: 'query', pageids: String(+id || 0), ...tout }, 86400_000);
    const p = d.query && d.query.pages && d.query.pages[0];
    if (!p || p.missing) throw new Error('Œuvre introuvable sur Wikisource');
    if (estEcartee(p)) throw new Error('Cette œuvre n’est pas proposée par Inko');
    return p;
}
const bornes = ({ limit, offset } = {}) => [Math.max(0, +offset || 0), Math.min(50, Math.max(1, +limit || PER))];

const charger = (html) => {
    if (!cheerio) throw new Error('cheerio manquant côté serveur');
    return cheerio.load(html);
};
const lirePage = async (pageid) => (await api({ action: 'parse', pageid: String(pageid), prop: 'text' }, 86400_000)).parse;

/** Toutes les sous-pages d'une œuvre, titre → numéro. */
async function sousPages(titre) {
    const ids = new Map();
    let suite = {};
    for (let n = 0; n < 4 && suite; n++) {
        const d = await api({ action: 'query', list: 'allpages', apprefix: titre + '/', apnamespace: '0', aplimit: '500', ...suite }, 86400_000);
        for (const p of (d.query && d.query.allpages) || []) ids.set(p.title, p.pageid);
        suite = d.continue || null;
    }
    return ids;
}

/** Le sommaire d'une page, dans l'ordre où elle cite ses sous-pages. */
async function sommaire(pageid, racine, ids, profondeur = 0) {
    const page = await lirePage(pageid);
    ids = ids || await sousPages(page.title);
    racine = racine || page.title + '/';
    if (!ids.size) return [];
    const $ = charger(page.text);
    $('.ws-noexport').remove();
    const vus = new Map();
    $('a[href^="/wiki/"]').each((_, a) => {
        const titre = $(a).attr('title');
        const texte = $(a).text().replace(/\s+/g, ' ').trim();
        if (titre !== page.title && ids.has(titre) && (!vus.has(titre) || texte.length > vus.get(titre).length)) vus.set(titre, texte);
    });
    const tous = [...ids.keys()];
    const cites = [...vus.keys()];
    // « Tome 1/Livre 1 » n'est qu'une table quand « Tome 1/Livre 1/01 » est cité.
    const feuilles = cites.filter((t) => !cites.some((x) => x.startsWith(t + '/')));
    const parties = [];
    for (const t of feuilles) {
        // Un roman qui ne cite que ses tomes : on ouvre chacun d'eux.
        if (profondeur === 0 && feuilles.length <= 4 && tous.some((x) => x.startsWith(t + '/'))) {
            const dedans = await sommaire(ids.get(t), racine, ids, 1);
            if (dedans.length) { parties.push(...dedans); continue; }
        }
        const segments = t.slice(racine.length).split('/');
        const texte = vus.get(t);
        if (/\p{L}{2}/u.test(texte)) segments[segments.length - 1] = texte;
        parties.push({ pageid: ids.get(t), titre: segments.join(' · ').slice(0, 180) });
    }
    return parties;
}

const GARDES = new Set(['p', 'br', 'em', 'i', 'b', 'strong', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'ul', 'ol', 'li', 'sup', 'sub', 'table', 'tbody', 'tr', 'td', 'th', 'dl', 'dt', 'dd', 'center', 'small', 'img']);
/** Le texte seul : ni navigation, ni style, ni lien, ni numéro de page. */
function nettoyer(html) {
    const $ = charger(html);
    $('.ws-noexport, .licenseContainer, .licensetpl, .noprint, .mw-editsection, .pagenum, .ws-pagenum, style, script, link, meta, .mw-cite-backlink').remove();
    const corps = $('.mw-parser-output').first();
    corps.find('*').toArray().reverse().forEach((el) => {
        const n = $(el);
        const nom = el.tagName.toLowerCase();
        if (!GARDES.has(nom)) { n.replaceWith(n.contents()); return; }
        const src = nom === 'img' ? n.attr('src') : null;
        const alt = nom === 'img' ? n.attr('alt') || '' : null;
        for (const a of Object.keys(el.attribs)) n.removeAttr(a);
        if (nom === 'img') {
            if (src && /^\/\/[a-z]+\.wikimedia\.org\//.test(src)) n.attr('src', 'https:' + src).attr('alt', alt); else n.remove();
        }
    });
    // Les commentaires sont retirés comme nœuds, avant la sérialisation : aucun
    // filtrage du HTML par expression régulière, donc rien à reconstituer.
    corps.find('*').addBack().contents().filter((_, n) => n.type === 'comment').remove();
    return (corps.html() || '').replace(/<p>(?:\s|&nbsp;|<br>)*<\/p>/g, '').replace(/\n{2,}/g, '\n').trim();
}

module.exports = {
    id: 'wikisource-en',
    name: 'Wikisource (anglais)',
    lang: 'en',
    baseUrl: BASE,
    nsfw: false,
    version: '1.0.0',
    unit: 'chapter',
    type: 'book',
    description: 'La bibliothèque libre de Wikimedia, en anglais : romans, nouvelles, essais et poèmes du domaine public, relus par des bénévoles et découpés en chapitres. Gratuit et légal.',
    capabilities: ['popular', 'latest', 'search', 'manga', 'chapters', 'text'],
    cacheTtl: 86400,

    async popular(opts) {
        const [debut, n] = bornes(opts);
        const lues = await plusLues().catch(() => []);
        if (debut + n <= lues.length) return { total: 500, results: (await couvrir(lues.slice(debut, debut + n))).map(carte) };
        const deja = new Set(lues.map((p) => p.pageid));
        const tout = [...lues, ...(await recentes()).filter((p) => !deja.has(p.pageid))];
        return { total: tout.length, results: await completer(tout.slice(debut, debut + n)) };
    },

    async latest(opts) {
        const [debut, n] = bornes(opts);
        const tout = await recentes();
        return { total: tout.length, results: await completer(tout.slice(debut, debut + n)) };
    },

    async search({ q, ...opts } = {}) {
        if (!q || !String(q).trim()) return this.popular(opts);
        const [debut, n] = bornes(opts);
        const d = await api({
            action: 'query', generator: 'search', gsrnamespace: '0', gsrlimit: String(n), gsroffset: String(debut), gsrinfo: 'totalhits',
            // Les guillemets et les opérateurs du moteur n'ont pas à venir du champ.
            gsrsearch: `${String(q).replace(/["\\:~*?]/g, ' ').trim().slice(0, 200)} incategory:"Ready for export"`, ...DETAILS,
        }, 600_000);
        const results = (await couvrir(relues(d.query && d.query.pages))).map(carte);
        return { total: (d.query && d.query.searchinfo && d.query.searchinfo.totalhits) || debut + results.length, results };
    },

    async getManga(id) {
        const p = await oeuvrePermise(id);
        const page = await lirePage(p.pageid);
        await couvrir([p]);
        const $ = charger(page.text);
        // L'en-tête du site anglais range ces informations dans des éléments « ws-… ».
        const champ = (nom, ws) => $(`#ws-${ws}, [itemprop="${nom}"]`).first().text().replace(/\s+/g, ' ').trim();
        const date = /\d{4}/.exec(champ('datePublished', 'year'));
        const fiche = carte(p);
        const editeur = champ('publisher', 'publisher');
        return {
            ...fiche,
            author: champ('author', 'author'),
            year: date ? +date[0] : null,
            description: [fiche.description, [editeur, date && date[0]].filter(Boolean).join(', ')].filter(Boolean).join('\n\n'),
        };
    },

    async getChapters(id) {
        const oeuvre = (await oeuvrePermise(id)).pageid;
        let parties = await sommaire(oeuvre);
        if (!parties.length) parties = [{ pageid: oeuvre, titre: 'Texte complet' }];
        else if (parties.length <= 3) {
            // Parfois seule la notice est à part, et l'œuvre est sur sa page.
            const propre = charger(nettoyer((await lirePage(oeuvre)).text)).text().length;
            if (propre > 8000) parties.push({ pageid: oeuvre, titre: 'Texte complet' });
        }
        return {
            total: parties.length,
            results: parties.map((p, i) => ({ id: `${oeuvre}:${p.pageid}`, chapter: i + 1, volume: null, title: p.titre, lang: 'en', pages: 0, publishedAt: null })),
        };
    },

    async getPages() { throw new Error('Wikisource est une source de livres : utiliser getText()'); },

    async getText(chapterId) {
        const [oeuvre, partie] = String(chapterId).split(':');
        const racine = await oeuvrePermise(oeuvre);
        const page = await lirePage(+partie || 0);
        // Le chapitre doit appartenir à l'œuvre vérifiée.
        if (page.title !== racine.title && !page.title.startsWith(racine.title + '/')) throw new Error('Chapitre étranger à cette œuvre');
        const content = nettoyer(page.text);
        if (!content) throw new Error('Texte introuvable sur cette page');
        return { title: page.title.split('/').pop(), content };
    },
};
