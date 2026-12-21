// ============================================================
// lib/edition.js — titres, auteurs, éditeurs et magazine d'une œuvre (FIC-11)
// ------------------------------------------------------------
// Les sources donnent au mieux un auteur. MangaUpdates connaît le reste, sans
// compte. Le hub ne lui envoie que le titre, seulement quand la personne ouvre
// cette partie de la fiche, et garde la réponse une journée.
//
// Une œuvre n'est rendue que si l'un de ses titres est EXACTEMENT celui
// demandé : l'éditeur d'une autre série serait pire que rien.
// ============================================================
'use strict';
const C = require('./suivi/commun');
const BoundedCache = require('./bounded-cache');

const BASE = 'https://api.mangaupdates.com/v1';
const cache = new BoundedCache({ max: 500, ttl: 24 * 3600 * 1000 });
const ESSAIS = 3;

/** Titre comparable : sans casse, accents, ponctuation ni entités HTML. */
const norme = (t) => String(t || '').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const texte = (t) => String(t || '').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim().slice(0, 200);
const uniques = (l) => [...new Map(l.map(texte).filter(Boolean).map((x) => [norme(x), x])).values()];

/** Réduit la réponse de MangaUpdates à ce que la fiche montre. */
function lire(s) {
    const noms = (l, type) => uniques((l || []).filter((x) => x && (!type || x.type === type)).map((x) => x.name || x.publication_name || x.publisher_name));
    return {
        titres: uniques([s.title, ...(s.associated || []).map((a) => a && a.title)]).slice(0, 30),
        auteurs: noms(s.authors, 'Author'), dessinateurs: noms(s.authors, 'Artist'),
        editeurs: noms(s.publishers, 'Original'), editeursTraduits: noms(s.publishers, 'English'),
        magazines: noms(s.publications),
        site: /^https:\/\/www\.mangaupdates\.com\//.test(s.url || '') ? s.url : null,
    };
}

async function chercher(titre, requete = C.requete) {
    const voulu = norme(titre);
    if (!voulu) return null;
    const connu = cache.get(voulu);
    if (connu) return connu.fiche;
    const req = (o) => requete({ ...o, url: BASE + o.url, entetes: {} }, 'MangaUpdates');
    const r = await req({ methode: 'POST', url: '/series/search', corps: { search: String(titre).slice(0, 200), perpage: 5 } });
    const candidats = ((r && r.results) || []).filter((x) => x && x.record && x.record.series_id)
        // Celui dont le titre trouvé est déjà le bon passe devant.
        .sort((a, b) => (norme(b.hit_title) === voulu) - (norme(a.hit_title) === voulu)).slice(0, ESSAIS);
    let fiche = null;
    for (const c of candidats) {
        const s = await req({ url: '/series/' + encodeURIComponent(c.record.series_id), absentNul: true });
        const f = s && lire(s);
        if (f && f.titres.some((t) => norme(t) === voulu)) { fiche = f; break; }
    }
    cache.set(voulu, { fiche });
    return fiche;
}

// GET /api/fiche/edition?titre=… — { fiche } ou { fiche: null }
async function servir(req, res) {
    const titre = String(req.query.titre || '').trim();
    if (!titre) return res.status(400).json({ error: 'titre requis' });
    try { res.json({ fiche: await chercher(titre) }); }
    catch (e) { res.status(502).json({ error: 'MangaUpdates ne répond pas pour le moment.', code: 'EDITION_INDISPONIBLE' }); }
}

module.exports = { chercher, lire, norme, servir, _cache: cache };
