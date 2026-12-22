// ============================================================
// lib/couvertures-tomes.js — la couverture de chaque tome (FIC-12)
// ------------------------------------------------------------
// MangaDex garde les couvertures de tous les volumes, par langue. Une série
// lue sur MangaDex les a par son identifiant ; pour une autre source, le hub
// n'envoie que le titre, et seulement quand la personne demande la galerie.
//
// Comme pour l'édition (lib/edition.js), l'œuvre trouvée doit porter EXACTEMENT
// ce titre : les tomes d'une autre série seraient pires que rien. La réponse
// est gardée une journée.
// ============================================================
'use strict';
const C = require('./suivi/commun');
const { norme } = require('./edition');
const BoundedCache = require('./bounded-cache');

const API = 'https://api.mangadex.org', IMAGES = 'https://uploads.mangadex.org/covers';
const cache = new BoundedCache({ max: 500, ttl: 24 * 3600 * 1000 });
const PAGES = 4, PAR_PAGE = 100;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const FICHIER = /^[\w-]{1,80}\.(?:jpe?g|png|webp|gif)$/i;

/** Range par tome ; une seule image par tome et par langue, la dernière mise en ligne. */
function ranger(id, lignes) {
    const vues = new Map();
    for (const { attributes: a } of lignes) {
        if (!a || !FICHIER.test(a.fileName || '')) continue;
        const tome = a.volume == null || a.volume === '' ? null : String(a.volume).slice(0, 12);
        const langue = /^[a-z]{2,3}(?:-[a-z]{2,4})?$/i.test(a.locale || '') ? a.locale.toLowerCase() : 'ja';
        const url = `${IMAGES}/${id}/${a.fileName}`;
        // Sans numéro : des affiches, toutes différentes. Avec : la même couverture, refaite.
        vues.set(tome === null ? url : `${langue} ${tome}`, { tome, langue, url, vignette: `${url}.512.jpg` });
    }
    const rang = (t) => (t === null ? Infinity : Number.isFinite(parseFloat(t)) ? parseFloat(t) : 1e6);
    return [...vues.values()].sort((a, b) => rang(a.tome) - rang(b.tome) || a.langue.localeCompare(b.langue));
}

async function identifiantDe(titre, requete) {
    const voulu = norme(titre);
    if (!voulu) return null;
    const r = await requete({ url: API + '/manga', params: { title: String(titre).slice(0, 200), limit: 10 } }, 'MangaDex');
    const trouve = ((r && r.data) || []).find((m) => m && UUID.test(m.id) && m.attributes
        && [m.attributes.title, ...(m.attributes.altTitles || [])].some((t) => Object.values(t || {}).some((x) => norme(x) === voulu)));
    return trouve ? trouve.id : null;
}

async function chercher({ id, titre }, requete = C.requete) {
    const cle = id ? 'id ' + id : 'titre ' + norme(titre);
    const connu = cache.get(cle);
    if (connu) return connu;
    const oeuvre = id || await identifiantDe(titre, requete);
    const lignes = [];
    for (let p = 0; oeuvre && p < PAGES; p++) {
        const r = await requete({ url: API + '/cover', params: { 'manga[]': oeuvre, limit: PAR_PAGE, offset: p * PAR_PAGE, 'order[createdAt]': 'asc' }, absentNul: true }, 'MangaDex');
        const page = (r && r.data) || [];
        lignes.push(...page);
        if (page.length < PAR_PAGE) break;
    }
    const reponse = { couvertures: oeuvre ? ranger(oeuvre, lignes) : [], site: oeuvre ? `https://mangadex.org/title/${oeuvre}` : null };
    cache.set(cle, reponse);
    return reponse;
}

// GET /api/fiche/couvertures?source=…&id=…&titre=… — { couvertures: [{ tome, langue, url, vignette }], site }
async function servir(req, res) {
    const id = req.query.source === 'mangadex' && UUID.test(String(req.query.id || '')) ? String(req.query.id).toLowerCase() : null;
    const titre = String(req.query.titre || '').trim();
    if (!id && !titre) return res.status(400).json({ error: 'titre requis' });
    try { res.json(await chercher({ id, titre })); }
    catch (e) { res.status(502).json({ error: 'MangaDex ne répond pas pour le moment.', code: 'COUVERTURES_INDISPONIBLES' }); }
}

module.exports = { chercher, ranger, servir, _cache: cache };
