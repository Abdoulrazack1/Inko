// lib/opds-catalogue.js — ce qu'une liseuse trouve dans Inko (INT-01)
// ------------------------------------------------------------
// Les rayons du catalogue : À reprendre, Nouveautés, Ma bibliothèque, Mes
// listes, Mes fichiers, une série, un chapitre, une recherche. Chaque fonction
// rend un rayon tel que le décrit `lib/opds-flux.js`, qui l'écrit ensuite en
// OPDS 1.2 ou 2.0.
//
// Parcourir la bibliothèque ne demande rien aux sources : tout vient de la
// base. Une source n'est interrogée qu'en ouvrant une série ou un chapitre,
// par les mêmes caches et la même file que le lecteur.
'use strict';
const { pool } = require('../config/db');
const extensions = require('../extensions/loader');
const Manga = require('../controllers/manga.controller');
const { ficheDe, chapitresDe } = Manga;
const CP = require('./controle-parental');
const { restrictions } = require('../middleware/parental');
const fichePerso = require('./fiche-perso');
const sourcesLiees = require('./sources-liees');
const { listeDe } = require('./formes-extensions');
const BoundedCache = require('./bounded-cache');

const PAR_PAGE = 50;
const LANGUES = 'fr,en';   // la langue de lecture vit dans l'appareil : on prend celle des notifications
const MIME = { epub: 'application/epub+zip', cbz: 'application/vnd.comicbook+zip', pdf: 'application/pdf' };
const STATUTS = [['reading', 'En cours'], ['planned', 'À lire'], ['completed', 'Terminées'], ['paused', 'En pause'], ['dropped', 'Abandonnées']];
const ORDRES = {
    titre: ['Par titre', "COALESCE(f.title, f.manga_id)"],
    ajout: ['Ajoutées récemment', 'f.added_at DESC, f.manga_id'],
    lecture: ['Lues récemment', 'p.updated_at DESC, f.added_at DESC, f.manga_id'],
};

class ErreurOpds extends Error {
    constructor(statut, message) { super(message); this.status = statut; this.opds = true; }
}
const e = encodeURIComponent;
const chemins = {
    rayon: (nom) => `/rayon/${nom}`,
    liste: (id) => `/liste/${id}`,
    serie: (source, id) => `/serie/${e(source)}/${e(id)}`,
    chapitre: (source, serie, id) => `/chapitre/${e(source)}/${e(serie)}/${e(id)}`,
    couverture: (source, serie) => `/couverture/${e(source)}/${e(serie)}`,
};
const RACINE = { chemin: '/', titre: 'Inko' };
const estTexte = (src) => src.type === 'novel' || src.type === 'book';
const pluriel = (n, un, des) => `${n} ${n > 1 ? des : un}`;
const nombre = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const page = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 1 ? Math.min(n, 10000) : 1; };

// ── Ce que ce compte a le droit d'ouvrir ──

/** La source si elle existe et que ce compte peut la lire ; lève sinon. */
async function sourcePermise(user, sid) {
    const c = await restrictions(user);
    if (c && !CP.ouvert(c)) throw new ErreurOpds(403, CP.messageFerme(c));
    const src = extensions.get(sid);
    if (!src) throw new ErreurOpds(404, 'Cette source n’est plus installée.');
    if (!CP.sourcePermise(c, src)) throw new ErreurOpds(403, 'Cette source n’est pas ouverte sur ce profil.');
    return { src, c };
}

// ── La bibliothèque, depuis la base ──

const SELECTION = `SELECT f.manga_id, f.source, f.title, f.perso, f.status, f.unread_count, f.last_chapter, f.latest_at, f.added_at, f.liees,
        (f.cover IS NOT NULL OR f.perso LIKE '%"cover"%') AS image,
        p.chapter_id, p.chapter_number, p.page, p.total_pages, p.source AS lue_sur, p.updated_at AS lue_le
   FROM favorites f LEFT JOIN progress p ON p.user_id = f.user_id AND p.manga_id = f.manga_id`;

const titreDe = (f) => (fichePerso.lire(f.perso) || {}).title || f.title || f.manga_id;

/** Une série de la bibliothèque, comme un dossier à ouvrir. */
function dossierSerie(f, resume) {
    return {
        id: `urn:inko:serie:${e(f.source)}:${e(f.manga_id)}`, titre: titreDe(f), resume, maj: f.latest_at || f.lue_le || f.added_at, lectures: true,
        dossier: chemins.serie(f.source, f.manga_id), image: f.image ? chemins.couverture(f.source, f.manga_id) : null, nombre: f.unread_count || null,
    };
}
function resumeDe(f) {
    const n = nombre(f.chapter_number);
    return [(STATUTS.find(([s]) => s === f.status) || [])[1], n != null && `lu jusqu’au ${n}`, f.unread_count > 0 && `${f.unread_count} à lire`].filter(Boolean).join(' · ') || null;
}
/** Ne garde que ce que le profil peut ouvrir : montrer une série refusée ne servirait qu'à agacer. */
async function visibles(user, lignes) {
    const c = await restrictions(user);
    return c ? lignes.filter((f) => CP.sourcePermise(c, extensions.get(f.source))) : lignes;
}

/** Toutes les séries non archivées que ce profil peut ouvrir (INT-10). */
async function toutes(user) {
    const [lignes] = await pool.query(`${SELECTION} WHERE f.user_id = ? AND f.archived_at IS NULL`, [user.id]);
    return visibles(user, lignes);
}

async function racine(user) {
    const [[n]] = await pool.query(
        `SELECT (SELECT COUNT(*) FROM favorites WHERE user_id = u.id AND archived_at IS NULL) AS series,
                (SELECT COUNT(*) FROM favorites WHERE user_id = u.id AND archived_at IS NULL AND unread_count > 0) AS neuves,
                (SELECT COUNT(*) FROM favorites f JOIN progress p ON p.user_id = f.user_id AND p.manga_id = f.manga_id WHERE f.user_id = u.id AND f.archived_at IS NULL AND p.chapter_id IS NOT NULL) AS commencees,
                (SELECT COUNT(*) FROM lists WHERE user_id = u.id AND rules IS NULL) AS listes,
                (SELECT COUNT(*) FROM local_imports WHERE user_id = u.id AND type IN ('epub', 'cbz', 'pdf')) AS fichiers
           FROM users u WHERE u.id = ?`, [user.id]);
    const rayon = (nom, titre, nb, un, des, plus = {}) => ({ id: `urn:inko:rayon:${nom}`, titre, dossier: chemins.rayon(nom), nombre: nb, resume: nb ? pluriel(nb, un, des) : 'Rien pour l’instant', ...plus });
    return {
        id: `urn:inko:opds:${Number(user.id)}`, titre: `Inko, la bibliothèque de ${user.username}`, chemin: '/', maj: Date.now(),
        entrees: [
            rayon('reprendre', 'À reprendre', n.commencees, 'lecture en cours', 'lectures en cours', { lectures: true }),
            rayon('nouveautes', 'Nouveautés', n.neuves, 'série a de nouveaux chapitres', 'séries ont de nouveaux chapitres', { rel: 'http://opds-spec.org/sort/new' }),
            rayon('bibliotheque', 'Ma bibliothèque', n.series, 'série', 'séries', { rel: 'http://opds-spec.org/shelf' }),
            ...(n.listes ? [rayon('listes', 'Mes listes', n.listes, 'liste', 'listes')] : []),
            rayon('fichiers', 'Mes fichiers', n.fichiers, 'fichier importé', 'fichiers importés', { lectures: true }),
        ],
    };
}

async function reprendre(user) {
    const [lignes] = await pool.query(`${SELECTION} WHERE f.user_id = ? AND f.archived_at IS NULL AND p.chapter_id IS NOT NULL ORDER BY p.updated_at DESC LIMIT ?`, [user.id, PAR_PAGE]);
    const vues = await visibles(user, lignes);
    return {
        id: 'urn:inko:rayon:reprendre', titre: 'À reprendre', chemin: chemins.rayon('reprendre'), parent: RACINE, maj: vues[0] && vues[0].lue_le,
        entrees: vues.map((f) => {
            const src = extensions.get(f.source), n = nombre(f.chapter_number);
            const fini = f.total_pages && f.page >= f.total_pages;
            // Un chapitre fini, une série complétée ailleurs, un nombre de pages
            // inconnu : la fiche de la série sait quoi proposer.
            if (!src || estTexte(src) || fini || !f.total_pages || !f.chapter_id || f.chapter_id.startsWith('@') || (f.lue_sur && f.lue_sur !== f.source)) {
                return dossierSerie(f, n == null ? null : `${fini ? 'Chapitre' : 'En cours : chapitre'} ${n}${fini ? ' terminé' : ''}`);
            }
            return {
                ...lectureDe({ src, serie: { id: f.manga_id, titre: titreDe(f), image: f.image }, chapitre: { id: f.chapter_id, chapter: f.chapter_number, pages: f.total_pages }, position: f }),
                resume: `Page ${f.page} sur ${f.total_pages}`, maj: f.lue_le,
            };
        }),
    };
}

async function nouveautes(user, q) {
    const p = page(q.page), ou = 'f.user_id = ? AND f.archived_at IS NULL AND f.unread_count > 0';
    const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM favorites f WHERE ${ou}`, [user.id]);
    const [lignes] = await pool.query(`${SELECTION} WHERE ${ou} ORDER BY f.latest_at DESC, f.manga_id LIMIT ? OFFSET ?`, [user.id, PAR_PAGE, (p - 1) * PAR_PAGE]);
    return {
        id: 'urn:inko:rayon:nouveautes', titre: 'Nouveautés', chemin: chemins.rayon('nouveautes'), parent: RACINE, total, page: p, parPage: PAR_PAGE, maj: lignes[0] && lignes[0].latest_at,
        entrees: (await visibles(user, lignes)).map((f) => dossierSerie(f, `${pluriel(f.unread_count, 'chapitre', 'chapitres')} à lire${nombre(f.last_chapter) != null ? `, jusqu’au ${nombre(f.last_chapter)}` : ''}`)),
    };
}

async function bibliotheque(user, q) {
    const p = page(q.page), statut = STATUTS.some(([s]) => s === q.statut) ? q.statut : null, ordre = Object.hasOwn(ORDRES, String(q.ordre)) ? q.ordre : 'titre';
    const [parStatut] = await pool.query('SELECT status, COUNT(*) AS n FROM favorites WHERE user_id = ? AND archived_at IS NULL GROUP BY status', [user.id]);
    const nb = (s) => (parStatut.find((r) => r.status === s) || { n: 0 }).n, tout = parStatut.reduce((t, r) => t + r.n, 0);
    const [lignes] = await pool.query(
        `${SELECTION} WHERE f.user_id = ? AND f.archived_at IS NULL${statut ? ' AND f.status = ?' : ''} ORDER BY ${ORDRES[ordre][1]} LIMIT ? OFFSET ?`,
        [user.id, ...(statut ? [statut] : []), PAR_PAGE, (p - 1) * PAR_PAGE]);
    return {
        id: 'urn:inko:rayon:bibliotheque', titre: 'Ma bibliothèque', chemin: chemins.rayon('bibliotheque'), parent: RACINE,
        requete: { statut, ordre: ordre === 'titre' ? null : ordre }, total: statut ? nb(statut) : tout, page: p, parPage: PAR_PAGE, maj: Date.now(),
        facettes: [
            { titre: 'Statut', choix: [{ titre: 'Toutes', requete: { statut: null }, actif: !statut, nombre: tout }, ...STATUTS.filter(([s]) => nb(s) || s === statut).map(([s, t]) => ({ titre: t, requete: { statut: s }, actif: s === statut, nombre: nb(s) }))] },
            { titre: 'Ordre', choix: Object.entries(ORDRES).map(([o, [t]]) => ({ titre: t, requete: { ordre: o === 'titre' ? null : o }, actif: o === ordre })) },
        ],
        entrees: (await visibles(user, lignes)).map((f) => dossierSerie(f, resumeDe(f))),
    };
}

async function listes(user) {
    const [lignes] = await pool.query(
        'SELECT l.id, l.name, l.description, l.created_at, COUNT(i.manga_id) AS n FROM lists l LEFT JOIN list_items i ON i.list_id = l.id WHERE l.user_id = ? AND l.rules IS NULL GROUP BY l.id ORDER BY l.name', [user.id]);
    return {
        id: 'urn:inko:rayon:listes', titre: 'Mes listes', chemin: chemins.rayon('listes'), parent: RACINE,
        entrees: lignes.map((l) => ({ id: `urn:inko:liste:${l.id}`, titre: l.name, resume: [pluriel(l.n, 'série', 'séries'), l.description].filter(Boolean).join(' · '), dossier: chemins.liste(l.id), nombre: l.n, maj: l.created_at })),
    };
}

async function liste(user, id, q) {
    const [[l]] = /^\d{1,10}$/.test(String(id)) ? await pool.query('SELECT id, name FROM lists WHERE id = ? AND user_id = ? AND rules IS NULL', [id, user.id]) : [[]];
    if (!l) throw new ErreurOpds(404, 'Cette liste n’existe pas.');
    const p = page(q.page);
    const [[{ total }]] = await pool.query('SELECT COUNT(*) AS total FROM list_items WHERE list_id = ?', [l.id]);
    const [lignes] = await pool.query(
        `SELECT i.manga_id, COALESCE(i.source, f.source) AS source, i.title, f.perso, f.status, f.unread_count, f.latest_at, i.added_at,
                (i.cover IS NOT NULL OR f.cover IS NOT NULL) AS image, p.chapter_number, p.updated_at AS lue_le
           FROM list_items i LEFT JOIN favorites f ON f.user_id = ? AND f.manga_id = i.manga_id
                LEFT JOIN progress p ON p.user_id = ? AND p.manga_id = i.manga_id
          WHERE i.list_id = ? ORDER BY i.position, i.added_at LIMIT ? OFFSET ?`, [user.id, user.id, l.id, PAR_PAGE, (p - 1) * PAR_PAGE]);
    return {
        id: `urn:inko:liste:${l.id}`, titre: l.name, chemin: chemins.liste(l.id), parent: { chemin: chemins.rayon('listes'), titre: 'Mes listes' }, total, page: p, parPage: PAR_PAGE,
        entrees: (await visibles(user, lignes.filter((f) => f.source))).map((f) => dossierSerie(f, resumeDe(f))),
    };
}

// ── Les fichiers importés ──

const lectureFichier = (f) => ({
    id: `urn:inko:local:${Number(f.id)}`, titre: f.title, maj: f.created_at, format: MIME[f.type], image: f.cover ? `/vignette/${Number(f.id)}` : null,
    fichiers: [{ chemin: `/fichier/${Number(f.id)}`, type: MIME[f.type], taille: f.size }],
});
const SELECTION_FICHIERS = "SELECT id, title, type, size, (cover IS NOT NULL) AS cover, created_at FROM local_imports WHERE user_id = ? AND type IN ('epub', 'cbz', 'pdf')";

async function fichiers(user, q) {
    const p = page(q.page);
    const [[{ total }]] = await pool.query("SELECT COUNT(*) AS total FROM local_imports WHERE user_id = ? AND type IN ('epub', 'cbz', 'pdf')", [user.id]);
    const [lignes] = await pool.query(`${SELECTION_FICHIERS} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`, [user.id, PAR_PAGE, (p - 1) * PAR_PAGE]);
    return { id: 'urn:inko:rayon:fichiers', titre: 'Mes fichiers', chemin: chemins.rayon('fichiers'), parent: RACINE, total, page: p, parPage: PAR_PAGE, maj: lignes[0] && lignes[0].created_at, entrees: lignes.map(lectureFichier) };
}

async function recherche(user, q) {
    const mots = String(q.query || q.q || '').trim().slice(0, 100);
    const motif = '%' + mots.replace(/[\\%_]/g, '\\$&') + '%';
    let series = [], locaux = [];
    if (mots) {
        [series] = await pool.query(`${SELECTION} WHERE f.user_id = ? AND (f.title LIKE ? OR f.perso LIKE ?) ORDER BY f.title LIMIT ?`, [user.id, motif, motif, PAR_PAGE]);
        [locaux] = await pool.query(`${SELECTION_FICHIERS} AND title LIKE ? ORDER BY title LIMIT ?`, [user.id, motif, PAR_PAGE]);
    }
    return {
        id: `urn:inko:recherche:${e(mots)}`, titre: mots ? `« ${mots} »` : 'Chercher', chemin: chemins.rayon('recherche'), requete: { query: mots }, parent: RACINE,
        entrees: [...(await visibles(user, series)).map((f) => dossierSerie(f, resumeDe(f))), ...locaux.map(lectureFichier)],
    };
}

// ── Une série et ses chapitres ──

const nomChapitre = (src, c) => {
    const n = nombre(c.chapter), unite = src.unit === 'volume' ? 'Tome' : 'Chapitre';
    return n != null ? `${unite} ${n}` : (c.title || unite);
};

/** Un chapitre, prêt à lire : planches au fil de l'eau et CBZ, ou EPUB pour du texte. */
function lectureDe(/** @type {any} */ { src, serie, chapitre: c, position, lu }) {
    const ici = position && position.chapter_id === c.id, nb = Number(c.pages) || 0, nom = nomChapitre(src, c);
    const adresse = (genre) => `/${genre}/${e(src.id)}/${e(serie.id)}/${e(c.id)}`;
    return {
        id: `urn:inko:chapitre:${e(src.id)}:${e(c.id)}`,
        titre: `${lu ? '✓ ' : ''}${serie.titre} · ${nom}`, auteur: serie.auteur, langue: c.lang || null, maj: c.publishedAt || null, paru: c.publishedAt || null,
        resume: [c.title && c.title !== nom ? c.title : null, lu ? 'Lu' : null, c.scanlator].filter(Boolean).join(' · ') || null,
        serie: serie.titre, numero: nombre(c.chapter), pages: nb || null,
        image: serie.image ? chemins.couverture(src.id, serie.id) : null,
        fichiers: estTexte(src) ? [{ chemin: adresse('epub'), type: MIME.epub }] : [{ chemin: adresse('cbz'), type: MIME.cbz }],
        planches: nb && !estTexte(src) ? {
            chemin: adresse('page'), manifeste: adresse('manifeste'), nombre: nb,
            lue: ici ? Math.min(position.page || 1, nb) : null, lueLe: ici ? position.lue_le || position.updated_at : null,
        } : null,
        suite: chemins.serie(src.id, serie.id),
    };
}

/** La fiche d'une série : la bibliothèque d'abord, sinon la source. Refuse une œuvre fermée à ce profil. */
async function lireSerie(user, sid, id) {
    const { src, c } = await sourcePermise(user, sid);
    const [[f]] = await pool.query(`${SELECTION} WHERE f.user_id = ? AND f.manga_id = ?`, [user.id, id]);
    let m = null;
    try { m = await ficheDe(src, id); } catch (err) { if (!f) throw new ErreurOpds(502, 'La source de cette série ne répond pas.'); }
    if (m && !CP.oeuvrePermise(c, m)) throw new ErreurOpds(403, 'Cette œuvre n’est pas ouverte sur ce profil.');
    const perso = (f && fichePerso.lire(f.perso)) || {};
    const [[position]] = f ? [[f]] : await pool.query('SELECT chapter_id, chapter_number, page, total_pages, updated_at AS lue_le FROM progress WHERE user_id = ? AND manga_id = ?', [user.id, id]);
    return {
        src, fiche: m, favori: f || null, position: position && position.chapter_id ? position : null,
        serie: { id, titre: perso.title || (f && f.title) || (m && m.title) || id, auteur: perso.author || (m && (Array.isArray(m.author) ? m.author.join(', ') : m.author)) || null,
            resume: perso.description || (m && m.description) || null, image: !!((f && f.image) || (m && m.cover)) },
    };
}

/** Avant de servir une planche : un profil classé n'ouvre pas une œuvre refusée, même avec son adresse. */
async function verifierSerie(user, sid, id) {
    const c = await restrictions(user);
    if (c && c.classification !== 'tous') await lireSerie(user, sid, id);
}

/** Les chapitres d'une série, du premier au dernier, un par numéro, complétés par ses sources liées. */
async function lireChapitres(src, id, favori) {
    const de = async (s, sonId) => {
        return listeDe(await chapitresDe(s, sonId, { lang: LANGUES, offset: 0 }));
    };
    const autres = sourcesLiees.lire(favori && favori.liees).map((l) => ({ ...l, src: extensions.get(l.source) }))
        .filter((l) => l.src && (l.src.unit || 'chapter') === (src.unit || 'chapter') && estTexte(l.src) === estTexte(src));
    const [siens, ...reste] = await Promise.allSettled([de(src, id), ...autres.map((l) => de(l.src, l.id))]);
    const liees = reste.map((r, i) => ({ source: autres[i].source, chapitres: r.status === 'fulfilled' ? r.value : [] }));
    if (siens.status === 'rejected' && !liees.some((l) => l.chapitres.length)) throw new ErreurOpds(502, 'La source de cette série ne répond pas.');
    const vus = new Set();
    // Plusieurs équipes, plusieurs langues : la première version de chaque
    // numéro, dans l'ordre de la source. Une liseuse n'a pas de menu pour choisir.
    return sourcesLiees.completer(siens.status === 'fulfilled' ? siens.value : [], liees)
        .map((c, rang) => ({ c, n: nombre(c.chapter), rang }))
        .filter(({ n }) => n == null || (!vus.has(n) && vus.add(n)))
        .sort((a, b) => (a.n ?? Infinity) - (b.n ?? Infinity) || b.rang - a.rang)
        .map(({ c }) => c);
}

/** La source et l'identifiant réels d'un chapitre, qui peut venir d'une source liée (« @source~id »). */
async function origine(user, src, chapitreId) {
    const m = /^@([\w-]{1,64})~(.+)$/s.exec(String(chapitreId));
    return m ? { src: (await sourcePermise(user, m[1])).src, id: m[2] } : { src, id: String(chapitreId) };
}

function dossierChapitre(/** @type {any} */ { src, serie, chapitre: c, lu, rel, titre }) {
    const l = lectureDe({ src, serie, chapitre: c, lu });
    return { id: l.id, titre: titre || l.titre, resume: l.resume, maj: l.maj, image: l.image, rel, lectures: true, dossier: chemins.chapitre(src.id, serie.id, c.id) };
}

async function serie(user, sid, id, q) {
    const { src, favori, position, serie: s } = await lireSerie(user, sid, id);
    const tous = await lireChapitres(src, id, favori);
    const [lus] = await pool.query('SELECT chapter_id FROM read_chapters WHERE user_id = ? AND manga_id = ?', [user.id, id]);
    const deja = new Set(lus.map((l) => l.chapter_id)), envers = q.ordre === 'dernier', p = page(q.page);
    const ranges = envers ? [...tous].reverse() : tous;
    // Le nombre de planches connu, la lecture s'ouvre d'ici ; sinon il faut
    // d'abord l'apprendre de la source, en ouvrant le chapitre.
    const entree = (c) => {
        const o = { src, serie: s, chapitre: c, position, lu: deja.has(c.id) };
        return estTexte(src) || Number(c.pages) > 0 ? lectureDe(o) : dossierChapitre(o);
    };
    const entrees = ranges.slice((p - 1) * PAR_PAGE, p * PAR_PAGE).map(entree);
    // En tête de la première page : là où on en est, sans chercher parmi mille chapitres.
    if (p === 1 && position) {
        const i = tous.findIndex((c) => c.id === position.chapter_id);
        const fini = position.total_pages && position.page >= position.total_pages;
        const c = i < 0 ? null : fini ? tous[i + 1] : tous[i];
        if (c) entrees.unshift(dossierChapitre({ src, serie: s, chapitre: c, titre: `${fini ? 'Continuer' : 'Reprendre'} : ${nomChapitre(src, c)}` }));
        if (c) entrees[0] = { ...entrees[0], id: `${entrees[0].id}:reprise`, resume: fini || estTexte(src) ? null : `Page ${position.page || 1}${position.total_pages ? ` sur ${position.total_pages}` : ''}` };
    }
    return {
        id: `urn:inko:serie:${e(src.id)}:${e(id)}`, titre: s.titre, chemin: chemins.serie(src.id, id), parent: { chemin: chemins.rayon('bibliotheque'), titre: 'Ma bibliothèque' },
        requete: { ordre: envers ? 'dernier' : null }, total: tous.length, page: p, parPage: PAR_PAGE, maj: (favori && favori.latest_at) || (tous.at(-1) || {}).publishedAt,
        facettes: [{ titre: 'Ordre', choix: [{ titre: 'Du premier au dernier', requete: { ordre: null }, actif: !envers }, { titre: 'Du dernier au premier', requete: { ordre: 'dernier' }, actif: envers }] }],
        entrees,
    };
}

// La liste des planches d'un chapitre. Une liseuse les demande une par une :
// sans mémoire, chaque page tournée relancerait la source. Gardée peu de
// temps, car certaines adresses d'images expirent.
const planches = new BoundedCache({ max: 80, ttl: 8 * 60 * 1000 });
async function pagesDe(user, sid, chapitreId, { frais = false } = {}) {
    const { src } = await sourcePermise(user, sid);
    const o = await origine(user, src, chapitreId);
    if (estTexte(o.src)) throw new ErreurOpds(404, 'Ce chapitre est un texte.');
    const cle = `${o.src.id}:${o.id}`;
    if (!frais && planches.get(cle)) return planches.get(cle);
    let r;
    try { r = await Manga.pagesDe(o.src, o.id); } catch (err) { throw new ErreurOpds(502, 'La source ne donne pas les pages de ce chapitre.'); }
    const urls = ((r && r.pages) || []).map((x) => (typeof x === 'string' ? x : x && x.url)).filter(Boolean);
    if (!urls.length) throw new ErreurOpds(502, 'La source ne donne pas les pages de ce chapitre.');
    planches.set(cle, urls);
    return urls;
}

/** Tout ce qu'il faut pour servir un chapitre : sa série, lui-même, ses voisins. */
async function lireChapitre(user, sid, serieId, chapitreId) {
    const l = await lireSerie(user, sid, serieId);
    const tous = await lireChapitres(l.src, serieId, l.favori), i = tous.findIndex((c) => c.id === chapitreId);
    if (i < 0) throw new ErreurOpds(404, 'Ce chapitre n’existe plus chez sa source.');
    return { ...l, chapitre: tous[i], precedent: tous[i - 1] || null, suivant: tous[i + 1] || null };
}

async function chapitre(user, sid, serieId, chapitreId) {
    const l = await lireChapitre(user, sid, serieId, chapitreId), { src, serie: s, position } = l;
    const [[lu]] = await pool.query('SELECT 1 AS oui FROM read_chapters WHERE user_id = ? AND chapter_id = ?', [user.id, chapitreId]);
    const c = estTexte(src) ? l.chapitre : { ...l.chapitre, pages: (await pagesDe(user, sid, chapitreId)).length };
    const voisin = (v, titre) => (v ? [dossierChapitre({ src, serie: s, chapitre: v, titre: `${titre} : ${nomChapitre(src, v)}` })] : []);
    return {
        id: `urn:inko:chapitre:${e(src.id)}:${e(chapitreId)}`, titre: `${s.titre} · ${nomChapitre(src, c)}`, chemin: chemins.chapitre(src.id, serieId, chapitreId),
        parent: { chemin: chemins.serie(src.id, serieId), titre: s.titre }, maj: c.publishedAt,
        entrees: [lectureDe({ src, serie: s, chapitre: c, position, lu: !!lu }), ...voisin(l.suivant, 'Suivant'), ...voisin(l.precedent, 'Précédent')],
    };
}

/** L'adresse de la couverture d'une série : celle choisie, celle gardée, sinon celle de la source. */
async function couvertureDe(user, sid, id) {
    const { src } = await sourcePermise(user, sid);
    const [[f]] = await pool.query('SELECT cover, perso FROM favorites WHERE user_id = ? AND manga_id = ?', [user.id, id]);
    const [[i]] = f && f.cover ? [[]] : await pool.query('SELECT i.cover FROM list_items i JOIN lists l ON l.id = i.list_id WHERE l.user_id = ? AND i.manga_id = ? AND i.cover IS NOT NULL LIMIT 1', [user.id, id]);
    const garde = (f && (fichePerso.lire(f.perso) || {}).cover) || (f && f.cover) || (i && i.cover);
    if (garde) return require('./couverture').brute(garde);
    const m = await ficheDe(src, id).catch(() => null);
    return m && (m.cover || m.coverThumb) ? require('./couverture').brute(m.cover || m.coverThumb) : null;
}

const RAYONS = { reprendre, nouveautes, bibliotheque, listes, fichiers, recherche };

module.exports = { ErreurOpds, RAYONS, toutes, titreDe, racine, liste, serie, chapitre, lireSerie, lireChapitres, lireChapitre, verifierSerie, pagesDe, origine, couvertureDe, nomChapitre, estTexte, MIME };
