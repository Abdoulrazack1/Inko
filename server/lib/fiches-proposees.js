// ============================================================
// lib/fiches-proposees.js — retrouver la fiche d'un livre importé (FMT-09)
// ------------------------------------------------------------
// Un fichier porte rarement son auteur, son résumé et sa couverture. AniList,
// MangaUpdates et Open Library les connaissent, sans compte ni clé. Le hub ne
// leur envoie que le titre, et seulement quand la personne appuie sur
// « Trouver la fiche ».
//
// Rien n'est appliqué ici : on rend des propositions, la personne choisit.
// C'est pourquoi un titre seulement ressemblant est admis, contrairement à
// lib/edition.js, où personne ne relit.
// ============================================================
'use strict';
const C = require('./suivi/commun');
const CP = require('./controle-parental');
const { norme } = require('./edition');
const BoundedCache = require('./bounded-cache');

const cache = new BoundedCache({ max: 300, ttl: 24 * 3600 * 1000 });
const PAR_SERVICE = 8, MAX = 14;
const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#039': "'" };

/** Du texte, d'où qu'il vienne : sans balise, entité ni marque de mise en forme. */
function brut(v, max = 2000) {
    const s = v && typeof v === 'object' ? v.value : v;
    if (typeof s !== 'string') return '';
    return s.replace(/<br\s*\/?>\s*/gi, '\n')
        .split('<').map((bout, i) => (i ? bout.slice(bout.indexOf('>') + 1) : bout)).join('')
        .replace(/&(#?\w{2,5});/g, (tout, nom) => ENTITES[nom.toLowerCase()] || tout)
        .replace(/\*\*|__/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}
const annee = (v) => { const n = Number(String(v || '').slice(0, 4)); return n >= 1500 && n <= 2100 ? n : null; };
const noms = (l, max) => [...new Map((l || []).map((x) => brut(x, 120)).filter(Boolean).map((x) => [norme(x), x])).values()].slice(0, max);
const image = (u, hote) => (typeof u === 'string' && u.startsWith(`https://${hote}`) && u.length < 400 ? u : null);

const SERVICES = {
    anilist: {
        nom: 'AniList',
        async chercher(titre, requete) {
            const r = await requete({
                methode: 'POST', url: 'https://graphql.anilist.co',
                corps: {
                    query: `query ($s: String, $n: Int) { Page(perPage: $n) { media(search: $s, type: MANGA, sort: SEARCH_MATCH) {
                        id siteUrl format isAdult genres synonyms description(asHtml: false) title { romaji english native }
                        startDate { year } coverImage { extraLarge large } staff(perPage: 6, sort: RELEVANCE) { edges { role node { name { full } } } } } } }`,
                    variables: { s: titre, n: PAR_SERVICE },
                },
            }, 'AniList');
            return (((r || {}).data || {}).Page || {}).media?.map((m) => {
                const t = m.title || {}, c = m.coverImage || {};
                return {
                    id: String(m.id), titre: brut(t.english || t.romaji || t.native, 300), titres: noms([t.english, t.romaji, t.native, ...(m.synonyms || [])], 20),
                    auteurs: noms(((m.staff || {}).edges || []).filter((e) => /^(?:story|art|original)/i.test(e.role || '')).map((e) => e.node && e.node.name && e.node.name.full), 6),
                    annee: annee((m.startDate || {}).year), genres: noms(m.genres, 10), resume: brut(m.description),
                    couverture: image(c.extraLarge || c.large, 's4.anilist.co/'), site: `https://anilist.co/manga/${Number(m.id)}`,
                    roman: m.format === 'NOVEL', adulte: Boolean(m.isAdult), complete: true,
                };
            }) || [];
        },
    },
    mangaupdates: {
        nom: 'MangaUpdates',
        fiche: (s) => ({
            id: String(s.series_id), titre: brut(s.title, 300), titres: noms([s.title, ...(s.associated || []).map((a) => a && a.title)], 20),
            auteurs: noms((s.authors || []).map((a) => a && a.name), 6), annee: annee(s.year),
            genres: noms((s.genres || []).map((g) => g && g.genre), 10), resume: brut(s.description),
            editeur: brut(((s.publishers || []).find((p) => p && p.type === 'Original') || {}).publisher_name, 200) || null,
            couverture: image(s.image && s.image.url && (s.image.url.original || s.image.url.thumb), 'cdn.mangaupdates.com/'),
            site: /^https:\/\/www\.mangaupdates\.com\//.test(s.url || '') ? s.url : null,
            roman: /novel/i.test(s.type || ''), adulte: false, complete: Boolean(s.authors),
        }),
        async chercher(titre, requete) {
            const r = await requete({ methode: 'POST', url: 'https://api.mangaupdates.com/v1/series/search', corps: { search: titre, perpage: PAR_SERVICE } }, 'MangaUpdates');
            return ((r && r.results) || []).map((x) => x && x.record).filter((x) => x && x.series_id).map(this.fiche);
        },
        async detail(id, requete) {
            if (!/^\d{1,16}$/.test(id)) return null;
            const s = await requete({ url: `https://api.mangaupdates.com/v1/series/${id}`, absentNul: true }, 'MangaUpdates');
            return s && s.series_id ? this.fiche(s) : null;
        },
    },
    openlibrary: {
        nom: 'Open Library',
        fiche(d) {
            // La recherche donne l'œuvre ; `editions` porte l'exemplaire qui répond le mieux, souvent dans la langue demandée.
            const ed = ((d.editions || {}).docs || [])[0] || {};
            const couv = Number(ed.cover_i || d.cover_i);
            return {
                id: String(d.key || '').replace('/works/', ''), titre: brut(ed.title || d.title, 300), titres: noms([ed.title, d.title], 4),
                auteurs: noms(d.author_name, 6), annee: annee(d.first_publish_year),
                genres: noms((d.subject || []).filter((s) => typeof s === 'string' && s.length < 26 && !/[:=\d]/.test(s)), 6), resume: '',
                couverture: couv > 0 ? `https://covers.openlibrary.org/b/id/${couv}-L.jpg` : null,
                site: `https://openlibrary.org${d.key}`, roman: true, adulte: false, complete: false,
            };
        },
        async chercher(titre, requete) {
            const r = await requete({ url: 'https://openlibrary.org/search.json', params: {
                q: titre, limit: PAR_SERVICE, lang: 'fr', fields: 'key,title,author_name,first_publish_year,cover_i,subject,editions,editions.title,editions.cover_i',
            } }, 'Open Library');
            return ((r && r.docs) || []).filter((d) => d && /^\/works\/OL\d{1,12}W$/.test(d.key)).map(this.fiche);
        },
        async detail(id, requete) {
            if (!/^OL\d{1,12}W$/.test(id)) return null;
            const d = await requete({ url: `https://openlibrary.org/works/${id}.json`, absentNul: true }, 'Open Library');
            return d ? { id, resume: brut(d.description), complete: true } : null;
        },
    },
};

/** L'ordre des services : un livre d'abord chez les bibliothécaires, une BD chez les lecteurs de mangas. */
const ordre = (livre) => (livre ? ['openlibrary', 'anilist', 'mangaupdates'] : ['anilist', 'mangaupdates', 'openlibrary']);

/** Le bon titre devant, puis le bon genre d'ouvrage ; une œuvre connue de deux services n'est montrée qu'une fois. */
function ranger(listes, titre, livre) {
    const voulu = norme(titre), vus = new Set(), sortie = [];
    for (const [service, fiches] of listes) {
        for (const f of fiches) {
            const cles = f.titres.map(norme);
            if (!f.titre || (service !== 'openlibrary' && cles.some((c) => vus.has(c)))) continue;
            sortie.push({ ...f, service, source: SERVICES[service].nom, exact: cles.includes(voulu) });
        }
        // Deux livres du même titre peuvent être de deux auteurs : seul un autre service fait doublon.
        for (const f of fiches) if (service !== 'openlibrary') f.titres.forEach((t) => vus.add(norme(t)));
    }
    const rang = (f) => (f.exact ? 0 : 2) + (f.roman === livre ? 0 : 1);
    return sortie.sort((a, b) => rang(a) - rang(b)).slice(0, MAX);
}

async function chercher(titre, { livre = false } = {}, requete = C.requete) {
    const cle = `${livre ? 'livre' : 'bd'} ${norme(titre)}`;
    const connu = cache.get(cle);
    if (connu) return connu;
    const choix = ordre(livre);
    const rendus = await Promise.allSettled(choix.map((s) => SERVICES[s].chercher(titre, requete)));
    const muets = choix.filter((s, i) => rendus[i].status === 'rejected').map((s) => SERVICES[s].nom);
    const propositions = ranger(choix.map((s, i) => [s, rendus[i].status === 'fulfilled' ? rendus[i].value : []]), titre, livre);
    const reponse = { propositions, muets };
    if (!muets.length) cache.set(cle, reponse);      // une panne se redemande
    return reponse;
}

const permise = (regle, f) => CP.oeuvrePermise(regle, { contentRating: f.adulte ? 'adult' : '', tags: f.genres || [] });
const muet = (res, texte) => res.status(502).json({ error: texte, code: 'FICHES_INDISPONIBLES' });

// GET /api/fiche/propositions?titre=…&livre=1 — { propositions, muets }
async function servir(req, res) {
    const titre = String(req.query.titre || '').trim().slice(0, 200);
    if (!norme(titre)) return res.status(400).json({ error: 'titre requis' });
    const r = await chercher(titre, { livre: req.query.livre === '1' });
    if (r.muets.length === Object.keys(SERVICES).length) return muet(res, 'Aucun des trois services ne répond pour le moment.');
    const regle = await CP.de(req.user.id);
    res.json({ propositions: r.propositions.filter((f) => permise(regle, f)), muets: r.muets });
}

// GET /api/fiche/propositions/detail?service=…&id=… — ce que la recherche ne disait pas (auteurs, résumé)
async function servirDetail(req, res) {
    const s = Object.hasOwn(SERVICES, String(req.query.service)) ? SERVICES[req.query.service] : null;
    if (!s || !s.detail) return res.status(400).json({ error: 'service inconnu' });
    try {
        const f = await s.detail(String(req.query.id || ''), C.requete);
        if (!f || !permise(await CP.de(req.user.id), f)) return res.status(404).json({ error: 'Fiche introuvable' });
        res.json({ fiche: f });
    } catch (e) { muet(res, `${s.nom} ne répond pas pour le moment.`); }
}

module.exports = { chercher, ranger, brut, servir, servirDetail, SERVICES, _cache: cache };
