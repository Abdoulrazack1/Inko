// ============================================================
// komga.controller.js — INT-10 : Inko vu comme un serveur Komga
// ------------------------------------------------------------
// Mihon, Komikku et d'autres applications savent lire un serveur Komga. Avec
// l'adresse `…/api/komga`, elles trouvent la bibliothèque d'Inko, lisent ses
// chapitres page par page, et y gardent leur position.
//
// Ce qui est montré : les séries en images de la bibliothèque, non archivées.
// Un roman n'a pas de planches : il se lit par OPDS (opds-lecture.controller.js).
//
// L'identification est celle des liseuses : le nom du compte et le jeton dédié,
// qui n'ouvre que ces lectures. Les limites du profil s'appliquent, par les
// mêmes fonctions que le catalogue OPDS (lib/opds-catalogue.js).
//
// Rien ne se modifie ici, sauf la lecture : la page en cours et les chapitres
// lus, si « Garder ma page » est allumé dans Paramètres.
// ============================================================
'use strict';
const { pool } = require('../config/db');
const C = require('../lib/opds-catalogue');
const D = require('../lib/komga-dto');
const Lecture = require('./opds-lecture.controller');
const extensions = require('../extensions/loader');
const fichePerso = require('../lib/fiche-perso');
const { ecrire } = require('../lib/opds-progression');
const { marquerPlusieurs, marquerLu } = require('./compte/progression');

const APPAREIL = { id: 'komga', nom: 'Application Komga' };

class Refus extends Error {
    constructor(statut, message) { super(message); this.status = statut; this.opds = true; }
}
const route = (fn) => async (req, res, next) => {
    try { await fn(req, res); }
    catch (e) {
        if (!e.opds) return next(e);
        if (res.headersSent) return res.destroy();
        res.status(e.status).set('Cache-Control', 'no-store').json({ status: e.status, error: e.message, message: e.message, violations: [] });
    }
};
const rendre = (res, x) => res.set('Cache-Control', 'private, no-store').json(x);

function cle(id, n) {
    const p = D.decoder(id, n);
    if (!p) throw new Refus(404, 'Cette adresse ne désigne rien dans Inko.');
    return p;
}
const enListe = (v) => (v == null ? [] : Array.isArray(v) ? v : String(v).split(',')).map(String).filter(Boolean);
const simplifier = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ── Les séries de la bibliothèque ──

/** Toute la bibliothèque en images, telle que ce profil peut l'ouvrir. Aucune source n'est interrogée. */
async function toutes(user) {
    const [lus] = await pool.query('SELECT manga_id, COUNT(*) AS n, MAX(read_at) AS quand, SUM(chapter_id = (SELECT p.chapter_id FROM progress p WHERE p.user_id = r.user_id AND p.manga_id = r.manga_id)) AS courant FROM read_chapters r WHERE user_id = ? GROUP BY manga_id', [user.id]);
    const parSerie = new Map(lus.map((l) => [l.manga_id, l]));
    return (await C.toutes(user)).filter((f) => { const s = extensions.get(f.source); return s && !C.estTexte(s); }).map((f) => {
        const l = parSerie.get(f.manga_id) || { n: 0, courant: 0 }, /** @type {any} */ perso = fichePerso.lire(f.perso) || {};
        return {
            ligne: f,
            dto: D.serie({
                source: f.source, id: f.manga_id, titre: C.titreDe(f), auteur: perso.author, resume: perso.description, genres: perso.tags, lus: Number(l.n), nonLus: f.unread_count,
                enCours: !!f.chapter_id && !Number(l.courant), ajoutee: f.added_at, maj: f.latest_at,
            }),
        };
    });
}

const quand = (v) => (v ? new Date(v).getTime() : 0);
const TRIS = {
    'metadata.titleSort': (a, b) => a.dto.metadata.titleSort.localeCompare(b.dto.metadata.titleSort, 'fr', { numeric: true }),
    created: (a, b) => a.dto.created.localeCompare(b.dto.created),
    // La sortie du dernier chapitre ; une série qui n'en a pas de connue passe après.
    lastModified: (a, b) => quand(a.ligne.latest_at) - quand(b.ligne.latest_at),
    booksCount: (a, b) => a.dto.booksCount - b.dto.booksCount,
    readDate: (a, b) => quand(a.ligne.lue_le) - quand(b.ligne.lue_le),
};
Object.assign(TRIS, { name: TRIS['metadata.titleSort'], createdDate: TRIS.created, lastModifiedDate: TRIS.lastModified, fileLastModified: TRIS.lastModified, 'readProgress.readDate': TRIS.readDate });

/** Trie selon `sort=propriété,desc` (répétable) ; par titre à défaut, comme Komga. */
function trier(series, sort) {
    const demandes = (Array.isArray(sort) ? sort : sort ? [sort] : []).map((s) => String(s).split(',')).filter(([p]) => Object.hasOwn(TRIS, p));
    if (!demandes.length) demandes.push(['metadata.titleSort']);
    return [...series].sort((a, b) => demandes.reduce((r, [p, sens]) => r || TRIS[p](a, b) * (sens === 'desc' ? -1 : 1), 0) || TRIS.name(a, b));
}

async function dansCollections(user, ids) {
    const n = ids.filter((i) => /^\d{1,10}$/.test(i));
    if (!n.length) return new Set();
    const [l] = await pool.query('SELECT i.manga_id FROM list_items i JOIN lists l ON l.id = i.list_id WHERE l.user_id = ? AND l.id IN (?)', [user.id, n]);
    return new Set(l.map((x) => x.manga_id));
}

async function chercher(user, q, /** @type {any} */ { texte, condition } = {}) {
    let s = await toutes(user);
    const mots = simplifier(texte || q.search).split(/\s+/).filter(Boolean);
    if (mots.length) s = s.filter((x) => { const t = simplifier(x.dto.name + ' ' + (x.ligne.title || '') + ' ' + x.dto.booksMetadata.authors.map((a) => a.name).join(' ')); return mots.every((m) => t.includes(m)); });
    const lib = enListe(q.library_id), lecture = enListe(q.read_status), statut = enListe(q.status), listes = enListe(q.collection_id);
    if (lib.length && !lib.includes(D.BIBLIOTHEQUE)) return [];
    if (lecture.length) s = s.filter((x) => lecture.includes(D.etatSerie(x.dto)));
    if (statut.length) s = s.filter((x) => statut.includes(x.dto.metadata.status));
    if (listes.length) { const dedans = await dansCollections(user, listes); s = s.filter((x) => dedans.has(x.ligne.manga_id)); }
    if (condition) {
        s = s.filter((x) => D.convient(condition, { libraryId: x.dto.libraryId, readStatus: D.etatSerie(x.dto), status: x.dto.metadata.status, deleted: false, oneShot: false }));
    }
    return s;
}

const repondreSeries = (req, res, s, sort) => rendre(res, D.page(trier(s, sort).map((x) => x.dto), { ...req.query, sort }));
const series = route(async (req, res) => repondreSeries(req, res, await chercher(req.user, req.query), req.query.sort));
const chercherSeries = route(async (req, res) => {
    const corps = req.body || {};
    repondreSeries(req, res, await chercher(req.user, {}, { texte: corps.fullTextSearch, condition: corps.condition }), req.query.sort);
});
const recentes = (sort) => route(async (req, res) => repondreSeries(req, res, await chercher(req.user, req.query), sort));

/** Une série et sa fiche complète : ici, la source est interrogée (par le cache du lecteur). */
async function lireSerie(user, id) {
    const [source, serie] = cle(id, 2);
    const l = await C.lireSerie(user, source, serie);
    if (C.estTexte(l.src)) throw new Refus(404, 'Un roman se lit par OPDS, pas ici.');
    return { ...l, source, id: serie };
}

const uneSerie = route(async (req, res) => {
    const l = await lireSerie(req.user, req.params.id), m = l.fiche || {}, { livres } = await lireLivres(req.user, l);
    const lus = livres.filter((x) => D.etatLecture(x) === 'READ').length, enCours = livres.some((x) => D.etatLecture(x) === 'IN_PROGRESS');
    rendre(res, D.serie({
        source: l.source, id: l.id, titre: l.serie.titre, auteur: l.serie.auteur, resume: l.serie.resume, statut: m.status, langue: l.src.lang === 'multi' ? '' : l.src.lang,
        genres: (Array.isArray(m.tags) ? m.tags : []).map((t) => (typeof t === 'string' ? t : t && t.name)).filter(Boolean).slice(0, 40),
        adulte: /^(erotica|pornographic|adult)/i.test(m.contentRating || ''), lus, nonLus: livres.length - lus, enCours, ajoutee: l.favori && l.favori.added_at, maj: l.favori && l.favori.latest_at,
    }));
});

const couvertureSerie = route(async (req, res) => { const [source, id] = cle(req.params.id, 2); await Lecture.envoyerCouverture(req, res, source, id); });
const couvertureLivre = route(async (req, res) => { const [source, id] = cle(req.params.id, 3); await Lecture.envoyerCouverture(req, res, source, id); });

// ── Les livres : les chapitres ──

async function lireLivres(user, l) {
    const tous = await C.lireChapitres(l.src, l.id, l.favori);
    const [lignes] = await pool.query('SELECT chapter_id, read_at FROM read_chapters WHERE user_id = ? AND manga_id = ?', [user.id, l.id]);
    const lus = new Map(lignes.map((x) => [x.chapter_id, x.read_at])), p = l.position;
    return {
        tous,
        livres: tous.map((c, rang) => {
            const ici = p && p.chapter_id === c.id, lu = lus.has(c.id);
            return D.livre({ source: l.source, serie: l.id, titreSerie: l.serie.titre, chapitre: ici && p.total_pages && !c.pages ? { ...c, pages: p.total_pages } : c, nom: C.nomChapitre(l.src, c), rang, lu, page: ici && !lu ? p.page || 1 : null, luLe: lu ? lus.get(c.id) : ici ? p.lue_le : null });
        }),
    };
}

/** Le rang d'un livre se trie du premier au dernier ; `sort=metadata.numberSort,desc` le retourne. */
function ranger(livres, q) {
    const etats = enListe(q.read_status), voulus = etats.length ? livres.filter((x) => etats.includes(D.etatLecture(x))) : livres;
    const [[prop, sens] = []] = (Array.isArray(q.sort) ? q.sort : q.sort ? [q.sort] : []).map((s) => String(s).split(','));
    return prop && sens === 'desc' ? [...voulus].reverse() : voulus;
}
const livresDeSerie = route(async (req, res) => {
    const { livres } = await lireLivres(req.user, await lireSerie(req.user, req.params.id));
    rendre(res, D.page(ranger(livres, req.query), req.query));
});

/** La série citée dans une condition, où qu'elle soit. */
function serieDemandee(c) {
    if (!c || typeof c !== 'object') return null;
    if (c.seriesId && c.seriesId.operator === 'is') return c.seriesId.value;
    for (const x of [].concat(c.allOf || [], c.anyOf || [])) { const s = serieDemandee(x); if (s) return s; }
    return null;
}
// Lister « tous les livres » demanderait chaque série à sa source : seule la
// liste d'une série est servie, c'est la seule qu'une application ouvre.
const chercherLivres = route(async (req, res) => {
    const condition = (req.body || {}).condition, id = serieDemandee(condition);
    if (!id) return rendre(res, D.page([], req.query));
    const { livres } = await lireLivres(req.user, await lireSerie(req.user, id));
    rendre(res, D.page(ranger(livres.filter((x) => D.convient(condition, { seriesId: x.seriesId, libraryId: x.libraryId, readStatus: D.etatLecture(x), deleted: false, mediaStatus: 'READY', mediaProfile: 'DIVINA', oneShot: false })), req.query), req.query));
});

async function lireLivre(user, id) {
    const [source, serie, chapitre] = cle(id, 3);
    const l = await lireSerie(user, D.coder([source, serie])), { tous, livres } = await lireLivres(user, l);
    const i = tous.findIndex((c) => String(c.id) === chapitre);
    if (i < 0) throw new Refus(404, 'Ce chapitre n’existe plus chez sa source.');
    return { l, source, serie, chapitre: tous[i], livre: livres[i], suivant: livres[i + 1], precedent: livres[i - 1] };
}
const unLivre = route(async (req, res) => {
    const { source, chapitre, livre } = await lireLivre(req.user, req.params.id);
    const nb = (await C.pagesDe(req.user, source, chapitre.id)).length;
    rendre(res, { ...livre, media: { ...livre.media, pagesCount: nb } });
});
const voisin = (sens) => route(async (req, res) => {
    const v = (await lireLivre(req.user, req.params.id))[sens];
    if (!v) throw new Refus(404, 'Il n’y a pas d’autre chapitre.');
    rendre(res, v);
});

const TYPES = { png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };
const pages = route(async (req, res) => {
    const [source, serie, id] = cle(req.params.id, 3);
    await C.verifierSerie(req.user, source, serie);
    const urls = await C.pagesDe(req.user, source, id), chiffres = Math.max(3, String(urls.length).length);
    rendre(res, urls.map((u, i) => {
        const ext = (/\.(png|webp|gif|avif)(?:$|[?#])/i.exec(String(u)) || [])[1], e = ext ? ext.toLowerCase() : 'jpg';
        return { number: i + 1, fileName: `${String(i + 1).padStart(chiffres, '0')}.${e}`, mediaType: TYPES[e] || 'image/jpeg', width: null, height: null, sizeBytes: null, size: '' };
    }));
});
const planche = route(async (req, res) => {
    const [source, serie, id] = cle(req.params.id, 3), n = /^\d{1,5}$/.test(req.params.numero) ? Number(req.params.numero) : -1;
    await Lecture.envoyerPlanche(req, res, { source, serie, id, n: req.query.zero_based === 'true' ? n : n - 1 });
});

// ── La lecture : page en cours, chapitres lus ──

const progresserLivre = route(async (req, res) => {
    const { page: p, completed } = req.body || {};
    if (completed !== true && !(Number.isInteger(p) && p > 0)) throw new Refus(400, 'Une page ou « completed » est attendue.');
    const { source, serie, chapitre: c } = await lireLivre(req.user, req.params.id);
    if (!req.suivre) return res.status(204).end();
    const numero = D.nombre(c.chapter), total = (await C.pagesDe(req.user, source, c.id)).length;
    const page = completed === true ? total : Math.min(p, total);
    // Une position ne va que vers l'avant, comme avec une liseuse OPDS.
    await ecrire({ user: req.user, source, serie, chapitre: c.id, numero, premiere: page - 1, total, appareil: APPAREIL });
    if (completed === true) await marquerLu({ user: req.user, body: {}, headers: {}, appareil: APPAREIL }, { mangaId: serie, chapterId: c.id, chapter: numero });
    res.status(204).end();
});

// Mihon ne suit pas une page mais un numéro : « lu jusqu'au 42 ».
const suiviSerie = route(async (req, res) => {
    const { livres } = await lireLivres(req.user, await lireSerie(req.user, req.params.id));
    const etats = livres.map(D.etatLecture), lus = etats.filter((e) => e === 'READ').length, enCours = etats.filter((e) => e === 'IN_PROGRESS').length;
    const premierNonLu = etats.findIndex((e) => e !== 'READ'), dernier = premierNonLu < 0 ? livres.length - 1 : premierNonLu - 1;
    rendre(res, {
        booksCount: livres.length, booksReadCount: lus, booksUnreadCount: livres.length - lus - enCours, booksInProgressCount: enCours,
        lastReadContinuousNumberSort: dernier < 0 ? 0 : livres[dernier].metadata.numberSort, maxNumberSort: livres.reduce((m, x) => Math.max(m, x.metadata.numberSort), 0),
    });
});
const suivreSerie = route(async (req, res) => {
    const jusqua = (req.body || {}).lastBookNumberSortRead;
    const l = await lireSerie(req.user, req.params.id), { tous, livres } = await lireLivres(req.user, l);
    const neufs = livres.map((x, i) => ({ x, c: tous[i] })).filter(({ x }) => D.etatLecture(x) !== 'READ' && x.metadata.numberSort <= jusqua);
    if (req.suivre && neufs.length) await marquerPlusieurs(req.user.id, l.id, neufs.map(({ c }) => [req.user.id, l.id, String(c.id), D.nombre(c.chapter)]));
    res.status(204).end();
});

// ── Les listes, montrées comme des « collections » ──

async function collections(user) {
    const [l] = await pool.query('SELECT l.id, l.name, l.created_at, i.manga_id FROM lists l LEFT JOIN list_items i ON i.list_id = l.id WHERE l.user_id = ? AND l.rules IS NULL ORDER BY l.name, l.id, i.position', [user.id]);
    const parId = new Map((await toutes(user)).map((x) => [x.ligne.manga_id, x.dto.id])), r = new Map();
    for (const x of l) {
        if (!r.has(x.id)) r.set(x.id, { id: String(x.id), name: x.name, ordered: true, seriesIds: [], createdDate: D.date(x.created_at), lastModifiedDate: D.date(x.created_at), filtered: false });
        if (parId.has(x.manga_id)) r.get(x.id).seriesIds.push(parId.get(x.manga_id));
    }
    return [...r.values()].filter((c) => c.seriesIds.length);
}
const listes = route(async (req, res) => rendre(res, D.page(await collections(req.user), req.query)));
const seriesDeListe = route(async (req, res) => {
    const c = (await collections(req.user)).find((x) => x.id === req.params.id);
    if (!c) throw new Refus(404, 'Cette liste n’existe pas.');
    const s = new Map((await toutes(req.user)).map((x) => [x.dto.id, x.dto]));
    rendre(res, D.page(c.seriesIds.map((i) => s.get(i)), req.query));
});

// ── Ce qu'une application demande en se connectant ──

const moi = route(async (req, res) => rendre(res, {
    id: String(req.user.id), email: req.user.username, roles: ['USER', 'PAGE_STREAMING'], sharedAllLibraries: true, sharedLibrariesIds: [], labelsAllow: [], labelsExclude: [], ageRestriction: null,
}));
const bibliotheques = route(async (req, res) => rendre(res, [D.bibliotheque()]));
const uneBibliotheque = route(async (req, res) => {
    if (req.params.id !== D.BIBLIOTHEQUE) throw new Refus(404, 'Cette bibliothèque n’existe pas.');
    rendre(res, D.bibliotheque());
});
const revendique = (req, res) => rendre(res, { isClaimed: true });
// Les filtres d'une application (genres, éditeurs…) : Inko ne range pas ses
// séries ainsi. Une liste vide les masque, une erreur les ferait échouer.
const vide = (req, res) => rendre(res, []);
const pageVide = (req, res) => rendre(res, D.page([], req.query));

module.exports = {
    series, chercherSeries, nouvelles: recentes('created,desc'), misesAJour: recentes('lastModified,desc'), uneSerie, couvertureSerie, livresDeSerie, chercherLivres, unLivre, suivant: voisin('suivant'), precedent: voisin('precedent'),
    couvertureLivre, pages, planche, progresserLivre, suiviSerie, suivreSerie, listes, seriesDeListe, moi, bibliotheques, uneBibliotheque, revendique, vide, pageVide,
};
