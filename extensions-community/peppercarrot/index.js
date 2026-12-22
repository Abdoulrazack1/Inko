// ============================================================
// Pepper&Carrot — extension Inko (type 'manga', licence libre)
// ============================================================
// Le webcomic de David Revoy, publié sous licence Creative Commons
// Attribution 4.0 et traduit dans une soixantaine de langues. L'auteur
// documente un index à destination des applications :
//   https://www.peppercarrot.com/en/documentation/130_API.html
//   - épisodes : /0_sources/episodes.json (nom, nombre de pages, langues)
//   - pages    : /0_sources/<épisode>/<définition>/<langue>_…_E<nn>P<pp>.jpg
//
// Les pages vont de 0 (le titre) à `total_pages`, puis vient la page de
// crédits : elle nomme l'auteur et les traducteurs, la licence demande de la
// montrer, on la garde donc.
//
// IDs : l'œuvre est unique (« pepper-et-carrot ») ; un épisode est
// "<langue>:<nom>", par exemple "fr:ep01_Potion-of-Flight".
// ============================================================
'use strict';
const axios = require('axios');

const BASE = 'https://www.peppercarrot.com';
const SOURCES = BASE + '/0_sources';
const OEUVRE = 'pepper-et-carrot';
// Les noms de langue de l'auteur : « cn » et non « zh ».
const LANGUES = [
    ['fr', 'Français'], ['en', 'Anglais'], ['es', 'Espagnol'], ['de', 'Allemand'], ['it', 'Italien'],
    ['pt', 'Portugais'], ['nl', 'Néerlandais'], ['pl', 'Polonais'], ['ru', 'Russe'], ['ja', 'Japonais'], ['cn', 'Chinois'],
];

const http = axios.create({
    timeout: 20_000,
    headers: { 'User-Agent': 'Inko/2.9 (lecteur libre, auto-heberge)' },
    validateStatus: () => true,
});

const EPISODE = /^ep(\d+)_([A-Za-z0-9-]+)$/;
let index = null;
/** Les épisodes, du premier au dernier. */
async function episodes() {
    if (index && index.exp > Date.now()) return index.val;
    const r = await http.get(SOURCES + '/episodes.json');
    // Sur le téléphone, le client HTTP rend toujours du texte.
    const liste = typeof r.data === 'string' && r.status === 200 ? JSON.parse(r.data) : r.data;
    if (r.status !== 200 || !Array.isArray(liste)) throw new Error(`Pepper&Carrot indisponible (HTTP ${r.status})`);
    const val = liste
        .map((e) => ({ nom: String((e && e.name) || ''), pages: Number(e && e.total_pages) || 0, langues: (e && e.translated_languages) || [] }))
        // Un nom inattendu entrerait tel quel dans une adresse : on l'écarte.
        .filter((e) => EPISODE.test(e.nom) && e.pages > 0 && Array.isArray(e.langues))
        .sort((a, b) => numero(a.nom) - numero(b.nom));
    if (!val.length) throw new Error('Pepper&Carrot : aucun épisode dans l’index');
    index = { val, exp: Date.now() + 6 * 3600_000 };
    return val;
}

const numero = (nom) => +EPISODE.exec(nom)[1];
const deux = (n) => String(n).padStart(2, '0');
const fichier = (nom, langue, definition, page, ext = 'jpg') =>
    `${SOURCES}/${nom}/${definition}/${langue}_Pepper-and-Carrot_by-David-Revoy_E${deux(numero(nom))}${page == null ? '' : 'P' + deux(page)}.${ext}`;

/** La langue demandée si l'épisode y est traduit ; sinon l'anglais, l'original. */
const langueDe = (episode, voulue) => (episode.langues.includes(voulue) ? voulue : 'en');

/** Quelques planches sont animées et l'index ne dit pas lesquelles. */
const formats = new Map();
async function formatDe(nom, langue, page) {
    const url = fichier(nom, langue, 'low-res', page);
    if (!formats.has(url)) {
        let statut = 0;
        try { statut = (await http.head(url)).status; }
        catch (e) { statut = (e.response && e.response.status) || 0; }   // le téléphone lève sur un 404
        if (statut !== 200 && statut !== 404) return 'jpg';
        formats.set(url, statut === 404 ? 'gif' : 'jpg');
    }
    return formats.get(url);
}

module.exports = {
    id: 'peppercarrot',
    name: 'Pepper&Carrot',
    lang: 'multi',
    baseUrl: BASE,
    nsfw: false,
    version: '1.0.0',
    unit: 'chapter',
    type: 'manga',
    description: 'Le webcomic de David Revoy : une jeune sorcière, son chat et beaucoup de potions. Licence libre, traduit en français, en anglais et dans des dizaines d’autres langues. Gratuit et légal.',
    capabilities: ['popular', 'latest', 'search', 'manga', 'chapters', 'pages'],

    settings: [
        { key: 'langue', type: 'select', label: 'Langue des épisodes', default: 'fr',
          help: 'Un épisode qui n’est pas encore traduit s’ouvre en anglais.',
          options: LANGUES.map(([value, label]) => ({ value, label })) },
        { key: 'qualite', type: 'select', label: 'Qualité des images', default: 'low-res',
          help: 'La haute définition est faite pour l’impression : plusieurs mégaoctets par page.',
          options: [{ value: 'low-res', label: 'Normale' }, { value: 'hi-res', label: 'Haute définition' }] },
    ],
    _reglages: { langue: 'fr', qualite: 'low-res' },
    configure(valeurs) { this._reglages = { ...this._reglages, ...(valeurs || {}) }; },

    async getManga(id) {
        if (id !== OEUVRE) throw new Error('Œuvre introuvable sur Pepper&Carrot');
        const tous = await episodes();
        const couverture = (e, definition) => fichier(e.nom, langueDe(e, this._reglages.langue), definition, null);
        return {
            id: OEUVRE, title: 'Pepper&Carrot', titleAlt: 'Pepper et Carrot', author: 'David Revoy',
            description: 'Pepper est une jeune sorcière d’Hereva, un monde de magie, de potions et de concours. '
                + 'Elle a du talent, peu de patience, et un chat, Carrot, qui paie souvent les essais ratés.\n\n'
                + 'Pepper&Carrot de David Revoy, licence Creative Commons Attribution 4.0 — www.peppercarrot.com',
            status: 'ongoing', year: 2014, demographic: null, tags: ['Comédie', 'Fantasy', 'Magie'],
            cover: couverture(tous[0], 'low-res'), coverLarge: couverture(tous[0], 'low-res'), coverThumb: couverture(tous[0], 'low-res'),
            contentRating: 'safe', lastChapter: String(numero(tous[tous.length - 1].nom)),
            langs: LANGUES.map(([l]) => l).filter((l) => tous[0].langues.includes(l)),
        };
    },

    async popular({ offset } = {}) {
        return { total: 1, results: +offset > 0 ? [] : [await this.getManga(OEUVRE)] };
    },
    async latest(opts) { return this.popular(opts); },

    async search({ q, offset } = {}) {
        const mots = String(q || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
        const trouve = mots.every((m) => 'pepper and et carrot david revoy peppercarrot webcomic'.includes(m));
        return trouve ? this.popular({ offset }) : { total: 0, results: [] };
    },

    async getChapters(id) {
        if (id !== OEUVRE) throw new Error('Œuvre introuvable sur Pepper&Carrot');
        const tous = await episodes();
        return {
            total: tous.length,
            results: tous.map((e) => {
                const lang = langueDe(e, this._reglages.langue);
                return {
                    id: `${lang}:${e.nom}`, chapter: numero(e.nom), volume: null,
                    // L'index ne donne que le titre anglais, dans le nom du dossier.
                    title: EPISODE.exec(e.nom)[2].replace(/-/g, ' '),
                    lang, pages: e.pages + 2, publishedAt: null,
                };
            }),
        };
    },

    async getPages(chapterId) {
        const [langue, nom] = String(chapterId).split(':');
        const e = (await episodes()).find((x) => x.nom === nom);
        if (!e || !e.langues.includes(langue)) throw new Error('Épisode introuvable sur Pepper&Carrot');
        const numeros = Array.from({ length: e.pages + 2 }, (_, i) => i);
        const exts = await Promise.all(numeros.map((p) => formatDe(nom, langue, p)));
        return {
            pages: numeros.map((p) => {
                const leger = fichier(nom, langue, 'low-res', p, exts[p]);
                return { page: p + 1, url: this._reglages.qualite === 'hi-res' ? fichier(nom, langue, 'hi-res', p, exts[p]) : leger, urlSaver: leger };
            }),
        };
    },

    async getText() { throw new Error('Pepper&Carrot est une bande dessinée : utiliser getPages()'); },
};
