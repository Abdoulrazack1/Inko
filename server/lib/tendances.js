// ============================================================
// lib/tendances.js — ce qui arrive en anime, ce qui monte, ce qui commence (DEC-10)
// ------------------------------------------------------------
// Une page « Tendances » n'a de sens que si elle parle de choses à LIRE. Pour
// chaque anime de la saison tiré d'un manga ou d'un roman, on rend donc
// l'œuvre d'origine, avec la date de son adaptation.
//
// AniList, sans compte : le hub n'envoie aucun titre de la bibliothèque, juste
// une saison. La réponse sert à tout le foyer et se garde six heures.
// ============================================================
'use strict';
const C = require('./suivi/commun');
const CP = require('./controle-parental');
const BoundedCache = require('./bounded-cache');
const { brut } = require('./fiches-proposees');

const SAISONS = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
const GENRES = { manga: { pays: 'JP' }, manhwa: { pays: 'KR' }, manhua: { pays: 'CN' }, roman: { format: 'NOVEL' } };
const cache = new BoundedCache({ max: 60, ttl: 6 * 3600 * 1000 });
const NOUVEAU_JOURS = 180;

/** La saison d'une date : janvier ouvre l'hiver, octobre l'automne. */
const saisonDe = (d) => ({ saison: SAISONS[Math.floor(d.getUTCMonth() / 3)], annee: d.getUTCFullYear() });

const CHAMPS = 'id siteUrl isAdult format status chapters averageScore genres title { romaji english native } synonyms startDate { year month day } coverImage { extraLarge large }';
const REQUETE_SAISON = `query ($saison: MediaSeason, $annee: Int) { Page(perPage: 50) { media(type: ANIME, season: $saison, seasonYear: $annee, isAdult: false, sort: POPULARITY_DESC) {
    id format startDate { year month day } nextAiringEpisode { episode airingAt } relations { edges { relationType(version: 2) node { type ${CHAMPS} } } } } } }`;
const requeteListe = (o) => `query ($depuis: FuzzyDateInt) {
    montent: Page(perPage: 20) { media(type: MANGA, sort: TRENDING_DESC, isAdult: false${o}) { ${CHAMPS} } }
    nouvelles: Page(perPage: 24) { media(type: MANGA, sort: POPULARITY_DESC, startDate_greater: $depuis, isAdult: false${o}) { ${CHAMPS} } } }`;

const jour = (d) => (d && d.year && d.month && d.day ? `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}` : null);

/** Une œuvre à lire, réduite à ce que la page montre. */
function oeuvre(m) {
    const t = m.title || {}, c = m.coverImage || {}, u = c.extraLarge || c.large;
    const titres = [...new Set([t.english, t.romaji, t.native, ...(m.synonyms || [])].map((x) => brut(x, 200)).filter(Boolean))].slice(0, 12);
    return {
        id: Number(m.id), titre: titres[0] || '', titres,
        couverture: typeof u === 'string' && u.startsWith('https://s4.anilist.co/') ? u : null,
        annee: (m.startDate && m.startDate.year) || null, debut: jour(m.startDate),
        note: Number(m.averageScore) > 0 ? Math.round(m.averageScore) / 10 : null, chapitres: m.chapters || null,
        genres: (m.genres || []).map((g) => brut(g, 40)).slice(0, 3), roman: m.format === 'NOVEL', termine: m.status === 'FINISHED',
        adulte: Boolean(m.isAdult),
    };
}

/** Les œuvres adaptées : l'original de chaque anime, une seule fois, la première diffusion d'abord citée. */
function adaptations(animes) {
    const vues = new Map();
    for (const a of animes || []) {
        const liens = ((a.relations || {}).edges || []).filter((e) => e && e.node && e.node.type === 'MANGA');
        const e = liens.find((x) => x.relationType === 'SOURCE') || liens.find((x) => x.relationType === 'ADAPTATION');
        if (!e || vues.has(e.node.id)) continue;
        const p = a.nextAiringEpisode;
        vues.set(e.node.id, { ...oeuvre(e.node), anime: { debut: jour(a.startDate), episode: p ? p.episode : null, le: p ? new Date(p.airingAt * 1000).toISOString() : null, film: a.format === 'MOVIE' } });
    }
    return [...vues.values()].filter((o) => o.titre);
}

async function memo(cle, faire) {
    const connu = cache.get(cle);
    if (connu) return connu;
    const v = await faire();
    cache.set(cle, v);
    return v;
}
async function interroger(query, variables, requete) {
    const r = await requete({ methode: 'POST', url: 'https://graphql.anilist.co', corps: { query, variables } }, 'AniList');
    if (!r || !r.data) throw new C.ErreurSuivi('DISTANT', 'AniList n’a pas répondu comme prévu.');
    return r.data;
}

const deLaSaison = (saison, annee, requete = C.requete) => memo(`saison ${saison} ${annee}`, async () =>
    adaptations(((await interroger(REQUETE_SAISON, { saison, annee }, requete)).Page || {}).media));

const listes = (genre, maintenant = new Date(), requete = C.requete) => memo(`listes ${genre || 'tout'}`, async () => {
    const g = GENRES[genre] || {}, d = new Date(maintenant.getTime() - NOUVEAU_JOURS * 864e5);
    const filtre = g.format ? `, format: ${g.format}` : g.pays ? `, countryOfOrigin: "${g.pays}", format_not: NOVEL` : '';
    const r = await interroger(requeteListe(filtre), { depuis: Number(d.toISOString().slice(0, 10).replace(/-/g, '')) }, requete);
    const lire = (p) => ((p || {}).media || []).map(oeuvre).filter((o) => o.titre);
    return { montent: lire(r.montent), nouvelles: lire(r.nouvelles) };
});

const permises = (regle, l) => l.filter((o) => CP.oeuvrePermise(regle, { contentRating: o.adulte ? 'adult' : '', tags: o.genres }));
const refuser = (res, e) => res.status(e.status >= 500 ? e.status : 502).json({ error: 'AniList ne répond pas pour le moment.', code: 'TENDANCES_INDISPONIBLES' });

// GET /api/tendances/saison?saison=WINTER&annee=2027 — { saison, annee, oeuvres }
async function servirSaison(req, res) {
    const ici = saisonDe(new Date());
    const saison = SAISONS.includes(req.query.saison) ? req.query.saison : ici.saison;
    const annee = /^\d{4}$/.test(String(req.query.annee || '')) ? Number(req.query.annee) : ici.annee;
    if (annee < 1990 || annee > ici.annee + 2) return res.status(400).json({ error: 'Année hors du calendrier.' });
    try { res.json({ saison, annee, oeuvres: permises(await CP.de(req.user.id), await deLaSaison(saison, annee)) }); } catch (e) { refuser(res, e); }
}

// GET /api/tendances?genre=manga|manhwa|manhua|roman — { montent, nouvelles }
async function servir(req, res) {
    const genre = Object.hasOwn(GENRES, String(req.query.genre)) ? req.query.genre : '';
    try {
        const [regle, l] = [await CP.de(req.user.id), await listes(genre)];
        res.json({ montent: permises(regle, l.montent), nouvelles: permises(regle, l.nouvelles) });
    } catch (e) { refuser(res, e); }
}

module.exports = { saisonDe, adaptations, oeuvre, deLaSaison, listes, servir, servirSaison, SAISONS, _cache: cache };
