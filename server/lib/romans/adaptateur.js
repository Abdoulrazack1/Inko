// ============================================================
// lib/romans/adaptateur.js — une extension LNReader, vue comme une source Inko (SRC-14)
// ------------------------------------------------------------
// Tourne DANS le processus isolé (lib/isolement/enfant.js). LNReader désigne
// une œuvre et un chapitre par le chemin de leur page, et numérote les pages
// de ses listes ; Inko veut des identifiants courts et des tranches.
// ============================================================
'use strict';
const fs = require('fs');
const cheerio = require('cheerio');
const { demander } = require('./bibliotheques');

const FRAIS = 10 * 60_000, PAGES_MAX = 60, ID_MAX = 191;   // VARCHAR(191) côté base
const BUDGET_MS = Math.max(500, (Number(process.env.EXT_DUREE_MS) || 45_000) * 0.7);
const erreur = (message, status) => Object.assign(new Error(message), { status });

// ── Identifiants ────────────────────────────────────────────
// Le chemin, en base64url : rien à retenir d'un démarrage à l'autre. Un titre
// arabe ou thaï en %xx triplerait de longueur : il est gardé décodé, à
// condition de se réécrire à l'identique (lettre b ou c, selon la casse des %xx).
const minuscules = (s) => s.replace(/%[0-9A-F]{2}/g, (x) => x.toLowerCase());
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');
function versId(chemin) {
    const c = String(chemin || '');
    if (!c) return null;
    let id = 'a' + b64(c);
    try {
        const clair = decodeURI(c), refait = encodeURI(clair);
        const lettre = refait === c ? 'b' : minuscules(refait) === c ? 'c' : '';
        if (lettre && clair !== c) id = lettre + b64(clair);
    } catch (e) { /* %xx mal formé : gardé tel quel */ }
    return id.length <= ID_MAX ? id : null;
}
function versChemin(id) {
    const m = /^([abc])([A-Za-z0-9_-]+)$/.exec(String(id));
    if (!m) throw erreur('Introuvable dans cette source.', 404);
    const s = Buffer.from(m[2], 'base64url').toString('utf8');
    return m[1] === 'a' ? s : m[1] === 'b' ? encodeURI(s) : minuscules(encodeURI(s));
}

// ── Petites lectures ────────────────────────────────────────
const propre = (s) => String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim();
// Ce texte vient d'un site : rien de ce qui s'exécute n'arrive au lecteur.
const ACTIVES = 'script, style, link, meta, base, iframe, frame, object, embed, applet, form, svg, math, template, noscript, video, audio';
const sur = (nom, v) => !/^(on|style$|srcset$|srcdoc$)/i.test(nom)
    && !(/^(href|src|action|formaction|xlink:href|poster|background)$/i.test(nom) && /^(javascript|data|vbscript):/i.test([...String(v)].filter((c) => c.charCodeAt(0) > 32).join('')));
const STATUTS = { Ongoing: 'ongoing', Completed: 'completed', 'Publishing Finished': 'completed', Cancelled: 'cancelled', 'On Hiatus': 'hiatus', Inactive: 'hiatus' };
const POUR_ADULTES = /\b(adult|smut|hentai|erotica?|r-?18|18\+|adulte|érotique)\b/i;
function numero(ch, rang) {
    if (ch.chapterNumber !== null && ch.chapterNumber !== undefined && ch.chapterNumber !== '' && Number.isFinite(Number(ch.chapterNumber))) return Number(ch.chapterNumber);
    const m = /(?:chap(?:itre|ter|\.)?|\bch\.?|épisode|episode|глава|capítulo|bölüm|الفصل|第)\s*[-:#]?\s*(\d+(?:[.,]\d+)?)/i.exec(propre(ch.name));
    return m ? Number(m[1].replace(',', '.')) : rang + 1;
}
function date(v) {
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) || d.getFullYear() < 1990 ? null : d.toISOString();
}

/**
 * @param {any} plugin l'extension LNReader
 * @param {{ id: string, nom: string, langue: string, site: string, version: string }} infos
 */
function adapter(plugin, infos) {
    const absolue = (u) => { try { return u ? new URL(String(u), infos.site).href : ''; } catch (e) { return ''; } };
    const carte = (x) => {
        const id = x && versId(x.path), title = propre(x && x.name);
        if (!id || !title) return null;
        const cover = absolue(x.cover);
        return { id, title, titleAlt: '', author: '', description: '', status: null, tags: [], cover, coverLarge: cover, coverThumb: cover, langs: [infos.langue] };
    };

    // LNReader rend des pages de taille inconnue ; Inko demande des tranches.
    const listes = new Map();
    function tranche(cle, page, /** @type {any} */ { limit, offset } = {}) {
        let l = listes.get(cle);
        if (!l || l.exp < Date.now()) {
            l = { oeuvres: [], vues: new Set(), lues: 0, fini: false, exp: Date.now() + FRAIS, file: Promise.resolve() };
            if (listes.size >= 20) listes.delete(listes.keys().next().value);
            listes.set(cle, l);
        }
        const debut = Math.max(0, Number(offset) || 0), fin = debut + Math.min(100, Math.max(1, Number(limit) || 24));
        const tour = l.file.then(async () => {
            while (l.oeuvres.length < fin && !l.fini && l.lues < PAGES_MAX) {
                const recues = await page(l.lues + 1);
                l.lues++;
                // Certains sites resservent la dernière page à l'infini : rien de neuf, c'est la fin.
                const neuves = (Array.isArray(recues) ? recues : []).map(carte).filter((m) => m && !l.vues.has(m.id) && l.vues.add(m.id));
                l.oeuvres.push(...neuves);
                if (!neuves.length) l.fini = true;
            }
            const suite = !l.fini && l.lues < PAGES_MAX;
            return { total: l.oeuvres.length + (suite ? 1 : 0), results: l.oeuvres.slice(debut, fin) };
        });
        l.file = tour.catch(() => {});
        return tour;
    }
    // L'extension modifie parfois ce qu'on lui passe : une copie à chaque appel.
    const filtres = () => (plugin.filters ? structuredClone(plugin.filters) : undefined);
    const parcourir = (recents, o) => tranche(recents ? 'recents' : 'populaires', (n) => plugin.popularNovels(n, { showLatestNovels: recents, filters: filtres() }), o);

    // ── La fiche porte les chapitres : lue une fois pour les deux ──
    const fiches = new Map();
    async function fiche(chemin) {
        const la = fiches.get(chemin);
        if (la && la.exp > Date.now()) return la;
        const f = await plugin.parseNovel(chemin);
        if (!f || typeof f !== 'object' || !propre(f.name)) throw erreur('Ce roman ne se lit pas sur ce site.', 502);
        const neuve = { f, pages: new Map(), exp: Date.now() + 120_000 };
        if (fiches.size >= 30) fiches.delete(fiches.keys().next().value);
        fiches.set(chemin, neuve);
        return neuve;
    }
    async function chapitres(chemin) {
        const x = await fiche(chemin), total = Math.min(2000, Number(x.f.totalPages) || 0);
        const premiers = Array.isArray(x.f.chapters) ? x.f.chapters : [];
        if (typeof plugin.parsePage !== 'function' || total < 1) return premiers;
        // La première page est souvent déjà dans la fiche.
        if (premiers.length) x.pages.set(1, premiers);
        const manquent = [];
        for (let n = 1; n <= total; n++) if (!x.pages.has(n)) manquent.push(n);
        const limite = Date.now() + BUDGET_MS;
        let panne = null;
        await Promise.all([1, 2, 3].map(async () => {
            while (manquent.length && !panne && Date.now() < limite) {
                const n = manquent.shift();
                try { const p = await plugin.parsePage(chemin, String(n)); x.pages.set(n, (p && p.chapters) || []); }
                catch (e) { panne = e; }
            }
        }));
        if (panne) throw panne;
        // Les pages déjà lues sont gardées : une liste coupée passerait pour complète.
        if (x.pages.size < total) { x.exp = Date.now() + FRAIS; throw erreur(`Ce roman a beaucoup de chapitres : ${x.pages.size} pages lues sur ${total}. Réessaie pour lire la suite.`, 503); }
        return Array.from({ length: total }, (_, i) => x.pages.get(i + 1)).flat();
    }

    return {
        id: infos.id, name: infos.nom, version: infos.version, lang: infos.langue, baseUrl: infos.site,
        async popular(o) { return parcourir(false, o); },
        async latest(o) { return parcourir(true, o); },
        async search(o = {}) {
            const q = propre(o.q);
            return q ? tranche('q ' + q.toLowerCase(), (n) => plugin.searchNovels(q, n), o) : parcourir(false, o);
        },
        async getManga(id) {
            const { f } = await fiche(versChemin(id)), cover = absolue(f.cover);
            const tags = propre(f.genres).split(/\s*,\s*/).filter(Boolean).slice(0, 30);
            return {
                id, title: propre(f.name), titleAlt: '', author: propre(f.author), description: String(f.summary || '').trim(),
                status: STATUTS[f.status] || null, tags, cover, coverLarge: cover, coverThumb: cover, langs: [infos.langue],
                ...(tags.some((t) => POUR_ADULTES.test(t)) ? { contentRating: 'erotica' } : {}),
            };
        },
        async getChapters(id, o = {}) {
            const vus = new Set();
            const tous = (await chapitres(versChemin(id))).map((c, i) => ({
                id: c && versId(c.path), chapter: c && numero(c, i), volume: null, title: propre(c && c.name) || null, lang: infos.langue, pages: 0, publishedAt: date(c && c.releaseTime),
            })).filter((c) => c.id && !vus.has(c.id) && vus.add(c.id)).reverse();   // le dernier paru d'abord, comme les autres sources
            const debut = Math.max(0, Number(o.offset) || 0);
            return { total: tous.length, results: o.limit ? tous.slice(debut, debut + Number(o.limit)) : tous.slice(debut) };
        },
        async getText(id) {
            const content = String(await plugin.parseChapter(versChemin(id)) || '');
            const $ = cheerio.load(content);
            $(ACTIVES).remove();
            if (!$('img').length && !$.root().text().trim()) throw erreur('Ce chapitre est vide sur le site.', 502);
            $('*').each((_, el) => { for (const n of Object.keys(el.attribs || {})) if (!sur(n, el.attribs[n])) delete el.attribs[n]; });
            $('img[src]').each((_, el) => { el.attribs.src = absolue(el.attribs.src) || el.attribs.src; });
            return { title: null, content: $('body').html() || '' };
        },
    };
}

/** Appelé par enfant.js à la place du `require` d'une extension Inko. */
function charger(fichier, infos) {
    const module = { exports: /** @type {any} */ ({}) };
    new Function('module', 'exports', 'require', fs.readFileSync(fichier, 'utf8'))(module, module.exports, demander);
    const plugin = module.exports.default || module.exports;
    for (const m of ['popularNovels', 'searchNovels', 'parseNovel', 'parseChapter']) {
        if (!plugin || typeof plugin[m] !== 'function') throw new Error(`Ce fichier n’est pas une extension LNReader (« ${m} » manque).`);
    }
    return adapter(plugin, infos);
}

module.exports = charger;
module.exports._internes = { versId, versChemin, numero, adapter };
