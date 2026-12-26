// lib/komga-dto.js — les réponses telles qu'une application Komga les attend (INT-10)
// ------------------------------------------------------------
// Komga décrit une bibliothèque en « séries » et « livres ». Ici une série est
// une série, un livre est un chapitre. Rien n'est gardé : les identifiants
// portent en eux la source et l'œuvre, pour qu'une adresse ouverte hier
// marche encore après un redémarrage.
//
// Tous les champs marqués « required » dans la documentation de Komga sont
// présents, même vides : une application qui les lit sans précaution
// s'arrêterait sur la première série.
// Référence : https://komga.org/docs/openapi/komga-api
'use strict';

const BIBLIOTHEQUE = 'inko';
const TAILLE_MAX = 500;

// ── Identifiants ──
const coder = (parties) => Buffer.from(JSON.stringify(parties)).toString('base64url');
/** Les `n` morceaux d'un identifiant, ou `null` s'il n'est pas de nous. */
function decoder(id, n) {
    if (!/^[\w-]{4,1200}$/.test(String(id || ''))) return null;
    try {
        const p = JSON.parse(Buffer.from(String(id), 'base64url').toString('utf8'));
        return Array.isArray(p) && p.length === n && p.every((x) => typeof x === 'string' && x && x.length <= 400) ? p : null;
    } catch (e) { return null; }
}

// ── Petites conversions ──
const nombre = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
/** Une date ISO sans millisecondes ; à défaut l'époque : ces champs sont obligatoires. */
function date(...valeurs) {
    for (const v of valeurs) {
        const d = v ? new Date(v) : null;
        if (d && !Number.isNaN(d.getTime())) return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
    }
    return '1970-01-01T00:00:00Z';
}
const jour = (v) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString().slice(0, 10) : null);
const verrous = (...noms) => Object.fromEntries(noms.map((n) => [n + 'Lock', false]));
/** @type {[RegExp, string][]} */
const PARUTION = [[/complet|termin|ended|finished|fini/i, 'ENDED'], [/hiatus|pause/i, 'HIATUS'], [/cancel|annul|abandon|drop|discontinu/i, 'ABANDONED']];
const parution = (s) => (PARUTION.find(([m]) => m.test(String(s || ''))) || [])[1] || 'ONGOING';

/** Un titre rangé sans son article ni ses accents, comme dans une bibliothèque. */
const cleTri = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/^(?:(?:les|le|la|the|an|a|un|une)\s+|l['’]\s*)(?=\S)/, '');

// ── Une série ──
/**
 * @param {any} s `{ source, id, titre, auteur, resume, genres, statut, lus, nonLus, enCours, ajoutee, maj, adulte }`
 */
function serie(s) {
    const lus = s.lus || 0, enCours = s.enCours ? 1 : 0, restants = Math.max(0, (s.nonLus || 0) - enCours), cree = date(s.ajoutee), maj = date(s.maj, s.ajoutee);
    const auteurs = s.auteur ? String(s.auteur).split(/\s*[,;]\s*/).filter(Boolean).map((name) => ({ name, role: 'writer' })) : [];
    return {
        id: coder([s.source, s.id]), libraryId: BIBLIOTHEQUE, name: s.titre, url: '', created: cree, lastModified: maj, fileLastModified: maj,
        booksCount: lus + enCours + restants, booksReadCount: lus, booksUnreadCount: restants, booksInProgressCount: enCours,
        metadata: {
            status: parution(s.statut), title: s.titre, titleSort: cleTri(s.titre), summary: s.resume || '', readingDirection: '', publisher: '', ageRating: s.adulte ? 18 : null,
            language: s.langue || '', genres: s.genres || [], tags: [], totalBookCount: null, sharingLabels: [], links: [], alternateTitles: [], created: cree, lastModified: maj,
            ...verrous('status', 'title', 'titleSort', 'summary', 'readingDirection', 'publisher', 'ageRating', 'language', 'genres', 'tags', 'totalBookCount', 'sharingLabels', 'links', 'alternateTitles'),
        },
        booksMetadata: { authors: auteurs, tags: [], releaseDate: null, summary: '', summaryNumber: '', notableEntities: [], created: cree, lastModified: maj },
        deleted: false, oneshot: false,
    };
}

// ── Un livre : un chapitre ──
/** @param {any} b `{ source, serie, titreSerie, chapitre, nom, rang, auteur, lu, page, luLe }` */
function livre(b) {
    const c = b.chapitre, quand = date(c.publishedAt), n = nombre(c.chapter), pages = Number(c.pages) || 0;
    const titre = c.title && c.title !== b.nom ? c.title : b.nom;
    return {
        id: coder([b.source, b.serie, String(c.id)]), seriesId: coder([b.source, b.serie]), seriesTitle: b.titreSerie, libraryId: BIBLIOTHEQUE,
        name: b.nom, url: '', number: b.rang + 1, created: quand, lastModified: quand, fileLastModified: quand, sizeBytes: 0, size: '', fileHash: '', deleted: false, oneshot: false,
        media: { status: 'READY', mediaType: 'application/zip', pagesCount: pages, comment: '', mediaProfile: 'DIVINA', epubDivinaCompatible: false, epubIsKepub: false },
        metadata: {
            title: titre, summary: '', number: n == null ? String(b.rang + 1) : String(n), numberSort: n == null ? b.rang + 1 : n, releaseDate: jour(c.publishedAt),
            authors: c.scanlator ? [{ name: String(c.scanlator), role: 'translator' }] : [], tags: [], isbn: '', links: [], notableEntities: [], created: quand, lastModified: quand,
            ...verrous('title', 'summary', 'number', 'numberSort', 'releaseDate', 'authors', 'tags', 'isbn', 'links', 'notableEntities'),
        },
        readProgress: b.lu || b.page ? { page: b.page || pages || 1, completed: !!b.lu, readDate: date(b.luLe), created: date(b.luLe), lastModified: date(b.luLe), deviceId: '', deviceName: '' } : null,
    };
}
const etatLecture = (l) => (!l.readProgress ? 'UNREAD' : l.readProgress.completed ? 'READ' : 'IN_PROGRESS');
/** Les états qu'une série porte : commencée sans être finie, elle est « en cours ». */
const etatSerie = (s) => (s.booksInProgressCount || (s.booksReadCount && s.booksUnreadCount) ? 'IN_PROGRESS' : s.booksUnreadCount || !s.booksReadCount ? 'UNREAD' : 'READ');

// ── Une page de résultats ──
const vrai = (v) => v === true || v === 'true';
function page(tout, q = {}) {
    const entier = (v, d) => (/^\d{1,7}$/.test(String(v)) ? Number(v) : d);
    const sans = vrai(q.unpaged), size = sans ? Math.max(1, tout.length) : Math.min(TAILLE_MAX, Math.max(1, entier(q.size, 20))), number = sans ? 0 : entier(q.page, 0);
    const content = tout.slice(number * size, (number + 1) * size), totalPages = Math.ceil(tout.length / size), sort = { empty: !q.sort, sorted: !!q.sort, unsorted: !q.sort };
    return {
        content, pageable: { offset: number * size, pageNumber: number, pageSize: size, paged: !sans, unpaged: sans, sort }, sort, totalElements: tout.length, totalPages,
        size, number, numberOfElements: content.length, first: number === 0, last: number >= totalPages - 1, empty: !content.length,
    };
}

/** Une condition de recherche (`POST …/list`) : `{ allOf: […] }`, `{ readStatus: { operator, value } }`… */
function convient(condition, valeurs) {
    if (!condition || typeof condition !== 'object') return true;
    return Object.entries(condition).every(([cle, c]) => {
        if (cle === 'allOf') return !Array.isArray(c) || c.every((x) => convient(x, valeurs));
        if (cle === 'anyOf') return !Array.isArray(c) || !c.length || c.some((x) => convient(x, valeurs));
        const nom = cle === 'seriesStatus' ? 'status' : cle, a = valeurs[nom], attendu = c && c.value;
        // Un critère qu'Inko ne connaît pas (éditeur, étiquette…) ne retire rien.
        if (a === undefined || !c || attendu == null) return true;
        const oui = Array.isArray(a) ? a.includes(attendu) : String(a) === String(attendu);
        return /^(isNot|isFalse)$/.test(c.operator) ? !oui : oui;
    });
}

const bibliotheque = () => ({
    id: BIBLIOTHEQUE, name: 'Ma bibliothèque', root: '', scanInterval: 'DISABLED', seriesCover: 'FIRST', scanDirectoryExclusions: [], oneshotsDirectory: null, unavailable: false,
    ...Object.fromEntries(['analyzeDimensions', 'convertToCbz', 'emptyTrashAfterScan', 'hashFiles', 'hashKoreader', 'hashPages', 'importBarcodeIsbn', 'importComicInfoBook', 'importComicInfoCollection',
        'importComicInfoReadList', 'importComicInfoSeries', 'importComicInfoSeriesAppendVolume', 'importEpubBook', 'importEpubSeries', 'importLocalArtwork', 'importMylarSeries', 'repairExtensions',
        'scanCbx', 'scanEpub', 'scanForceModifiedTime', 'scanOnStartup', 'scanPdf'].map((c) => [c, false])),
});

module.exports = { BIBLIOTHEQUE, coder, decoder, date, serie, livre, etatLecture, etatSerie, page, convient, bibliotheque, cleTri, parution, nombre };
