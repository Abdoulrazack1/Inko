// ============================================================
// lib/parcours.js — des classiques à lire dans l'ordre (DEC-13)
// ------------------------------------------------------------
// Les parcours sont écrits à la main (web/assets/parcours.json) : le hub ne
// fait que les filtrer pour un profil enfant et aller chercher les
// couvertures. AniList ne reçoit que des titres de cette liste, jamais un titre
// de la bibliothèque ; la réponse sert à tout le foyer et se garde une semaine.
// ============================================================
'use strict';
const C = require('./suivi/commun');
const CP = require('./controle-parental');
const BoundedCache = require('./bounded-cache');
const duSite = require('./du-site');
const PARCOURS = duSite('assets/parcours.json');

const cache = new BoundedCache({ max: 40, ttl: 7 * 86400 * 1000 });
const MINIMUM = 3;   // en dessous, ce n'est plus un parcours

/** Ce que ce profil peut voir : une œuvre pour public averti disparaît d'un profil enfant. */
function permis(regle) {
    return PARCOURS.map((p) => ({ ...p, oeuvres: p.oeuvres.filter((o) => CP.oeuvrePermise(regle, { contentRating: o.note || '' })) }))
        .filter((p) => p.oeuvres.length >= MINIMUM);
}

/** Une demande pour tout le parcours. L'année départage les homonymes (« Monster », « Real »). */
function demande(oeuvres) {
    const variables = {}, types = [], corps = [];
    oeuvres.forEach((o, i) => {
        variables['q' + i] = o.q || o.titre;
        types.push(`$q${i}: String`);
        corps.push(`o${i}: Page(perPage: 1) { media(type: MANGA, search: $q${i}, ${o.roman ? 'format: NOVEL' : 'format_not: NOVEL'}, startDate_greater: ${o.an - 2}1231, startDate_lesser: ${o.an + 2}0101, sort: POPULARITY_DESC) { coverImage { extraLarge large } } }`);
    });
    return { query: `query (${types.join(', ')}) { ${corps.join(' ')} }`, variables };
}

async function couvertures(id, requete = C.requete) {
    const connu = cache.get(id);
    if (connu) return connu;
    const { oeuvres } = /** @type {any} */ (PARCOURS.find((p) => p.id === id));
    const r = await requete({ methode: 'POST', url: 'https://graphql.anilist.co', corps: demande(oeuvres) }, 'AniList');
    if (!r || !r.data) throw new C.ErreurSuivi('DISTANT', 'AniList n’a pas répondu comme prévu.');
    const out = {};
    oeuvres.forEach((o, i) => {
        const c = (((r.data['o' + i] || {}).media || [])[0] || {}).coverImage || {}, u = c.extraLarge || c.large;
        if (typeof u === 'string' && u.startsWith('https://s4.anilist.co/')) out[o.cle] = u;
    });
    cache.set(id, out);
    return out;
}

// GET /api/parcours — { parcours }
async function servir(req, res) {
    res.json({ parcours: permis(await CP.de(req.user.id)) });
}

// GET /api/parcours/:id/couvertures — { couvertures: { cle: adresse } }
async function servirCouvertures(req, res) {
    const p = permis(await CP.de(req.user.id)).find((x) => x.id === req.params.id);
    if (!p) return res.status(404).json({ error: 'Parcours inconnu' });
    try {
        const toutes = await couvertures(p.id);
        res.json({ couvertures: Object.fromEntries(p.oeuvres.filter((o) => toutes[o.cle]).map((o) => [o.cle, toutes[o.cle]])) });
    } catch (e) { res.status(e.status >= 500 ? e.status : 502).json({ error: 'AniList ne répond pas pour le moment.', code: 'COUVERTURES_INDISPONIBLES' }); }
}

module.exports = { PARCOURS, permis, demande, couvertures, servir, servirCouvertures, _cache: cache };
