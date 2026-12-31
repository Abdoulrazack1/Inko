// ============================================================
// manga.controller.js — Relais vers les extensions
// ============================================================
// En modèle Mihon : le core ne sait RIEN d'une source en particulier.
// Le controller délègue à la source identifiée par `?source=<id>`
// (ou à la source par défaut si pas précisée — rétro-compat).
// ============================================================
const extensions = require('../extensions/loader');
const health     = require('../lib/source-health');
const listesCache = require('../lib/listes-cache');
const BoundedCache = require('../lib/bounded-cache');
const { planifier, prioDe } = require('../lib/ordonnanceur');
const catalogueLocal = require('../lib/catalogue-local');
const C = require('../lib/du-site')('assets/js/recherche-champs.js');
const Suivi = require('../lib/suivi/commun');

// Tout appel à une source passe par l'ordonnanceur (voir lib/ordonnanceur.js) :
// le lecteur n'attend plus derrière une rafale de recherches de fond.
// Toute reponse d'extension passe par ici, et par ici SEULEMENT : c'est donc
// le seul endroit ou la verifier. Une forme inconnue laisse passer, pour que
// ce garde-fou ne devienne jamais un obstacle a l'ajout d'une capacite.
const { valider } = require('../lib/formes-extensions');
const couverture = require('../lib/couverture-champs');
const viaFile = (src, prio, fn, forme) =>
    planifier(src.id, prio, fn).then((r) => {
        const valide = valider(forme, src.id, r);
        // Echantillonne APRES validation : on ne tire aucune statistique
        // d'une reponse dont on vient de dire qu'elle est mal formee.
        couverture.noter(src.id, forme, valide);
        return valide;
    });

// ── Cache de relais (audit AMEL-64 / PERF-03) ────────────────
// getOne() et getChapters() étaient de purs relais : chaque appel déclenchait
// un scrape du site distant. Une seule ouverture de /profil.html provoquait
// ainsi 201 requêtes sortantes vers weebcentral.com — lenteur, et surtout
// risque réel de bannissement d'IP. Les fiches d'œuvres changent lentement :
// un TTL court suffit à écraser les rafales sans jamais servir de contenu
// vraiment périmé. Bornes ajustables par variables d'environnement.
const META_TTL  = parseInt(process.env.SOURCE_META_TTL_MS  || String(15 * 60 * 1000), 10);  // fiches : 15 min
const CHAP_TTL  = parseInt(process.env.SOURCE_CHAP_TTL_MS  || String(5  * 60 * 1000), 10);  // chapitres : 5 min
const metaCache = new BoundedCache({ max: 800, ttl: META_TTL });
const chapCache = new BoundedCache({ max: 400, ttl: CHAP_TTL });
// Recherches : la fiche série vérifie ses recommandations, la recherche du
// header et la page de recherche repassent souvent les mêmes titres.
const SEARCH_TTL  = parseInt(process.env.SOURCE_SEARCH_TTL_MS || String(10 * 60 * 1000), 10);
const searchCache = new BoundedCache({ max: 600, ttl: SEARCH_TTL });

// ── Ce qu'on accepte de demander a une extension ──────────
//
// `limit` et `offset` partaient BRUTS de la chaine de requete jusqu'a
// l'extension. Deux consequences, et la seconde est la plus genante :
//
//   · on relayait « limit=100000 » a un site scrape, c'est-a-dire qu'on lui
//     demandait de travailler sans mesure en notre nom ;
//   · la cle de cache contenait cette valeur brute. « limit=1 », « limit=2 »,
//     « limit=3 »… creaient chacune leur entree : six cents requetes suffisent
//     a evincer tout le cache de recherche depuis le reseau local, et quatre
//     cents celui des chapitres.
//
// Les valeurs sont donc bornees AVANT de servir de cle, si bien que
// « limit=99999 » et « limit=50 » partagent la meme entree.
//
// 50 pour une recherche : c'est deja le plafond que `searchAll` applique de
// son cote. 2000 pour des chapitres : une serie longue en compte plus de
// mille (One Piece : 1 192), le plafond ne doit donc pas la tronquer — il ne
// sert qu'a refuser l'absurde.
const LIMITE_RECHERCHE = 50;
const LIMITE_CHAPITRES = 2000;
const borner = (v, defaut, max) => {
    const n = parseInt(v, 10);
    if (!Number.isFinite(n)) return defaut;
    return Math.min(Math.max(n, 1), max);
};
const bornerOffset = (v) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) && n > 0 ? Math.min(n, 100000) : 0;
};

// Déduplication des requêtes simultanées : 24 onglets qui demandent la même
// fiche en même temps ne doivent produire qu'UN scrape (même principe que le
// proxy d'images).
const inflight = new Map();
// Audit AMEL-64 : le TTL etait global. Or les sources n'ont pas le meme
// rythme : Gutenberg publie des livres du domaine public — leur fiche ne
// changera plus jamais — la ou un scan suivi peut sortir un chapitre dans
// l'heure. Un TTL unique force donc a choisir entre re-scraper pour rien et
// servir du perime. Une extension peut declarer `cacheTtl` (en secondes) dans
// son manifeste ; sinon le defaut global s'applique.
function ttlDe(src, defaut) {
    const v = Number(src && src.cacheTtl);
    if (!Number.isFinite(v) || v <= 0) return defaut;
    // Borne haute : une extension ne doit pas pouvoir figer une fiche pour
    // toujours, ni court-circuiter le cache avec un TTL d'une milliseconde.
    return Math.min(Math.max(Math.round(v * 1000), 10 * 1000), 24 * 3600 * 1000);
}

async function cached(cache, key, produce, ttl) {
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    if (inflight.has(key)) return inflight.get(key);
    const p = (async () => {
        try {
            const v = await produce();
            cache.set(key, v, ttl);
            return v;
        } finally { inflight.delete(key); }
    })();
    inflight.set(key, p);
    return p;
}

function resolveSource(req) {
    const sid = req.query.source || req.params.sourceId;
    const src = sid ? extensions.get(sid) : extensions.defaultSource();
    if (!src) {
        const err = new Error(sid
            ? `Source inconnue : ${sid}`
            : 'Aucune extension installée. Va dans Sources pour en installer une.');
        err.status = 404;
        throw err;
    }
    return src;
}

function supports(src, capability) {
    if (!src.capabilities) return true; // pas déclaré → on tente
    return src.capabilities.includes(capability);
}

function notSupported(res, src, what) {
    res.status(501).json({ error: `Source "${src.name}" ne supporte pas ${what}` });
}

// ── List sources ──
async function listSources(_req, res) {
    res.json(extensions.manifest());
}

// ── Mangas ──
// SRC-02 : une liste de catalogue VIDE est un signal, pas un résultat.
// `popular` et `latest` n'ont aucun critère à ne pas satisfaire — s'ils ne
// rendent rien, c'est que la source ne répond plus comme avant. Sans cette
// note, `health.track` enregistre un succès (aucune exception n'a été levée)
// et la panne reste invisible côté serveur comme côté écran.
function noterSiVide(id, resultat) {
    if (resultat && Array.isArray(resultat.results)) {
        if (resultat.results.length) health.recordRemplie(id); else health.recordVide(id);
    }
    return resultat;
}

// API-03 : les listes de catalogue passent par lib/listes-cache.js — la
// dernière liste connue est servie tout de suite et rafraîchie derrière.
// `X-Inko-Cache` dit laquelle on a reçue (HIT, STALE, MISS) et `Age` son âge.
async function liste(req, res, next, genre, capacite, etiquette) {
    try {
        const src = resolveSource(req);
        if (!supports(src, capacite)) return notSupported(res, src, capacite);
        const prio = prioDe(req);
        const r = await listesCache.servir(listesCache.cleDe(src.id, genre, req.query), () =>
            health.track(src.id, () => viaFile(src, prio, () => src[capacite](req.query), 'liste'), etiquette)
                .then(v => noterSiVide(src.id, v)), { frais: ttlDe(src, listesCache.FRAIS_MS) });
        res.set('X-Inko-Cache', r.etat);
        if (r.ageMs) res.set('Age', String(Math.floor(r.ageMs / 1000)));
        res.json(r.valeur);
    } catch (e) { next(e); }
}
const popular = (req, res, next) => liste(req, res, next, 'populaires', 'popular', 'populaires');
const latest = (req, res, next) => liste(req, res, next, 'nouveautes', 'latest', 'nouveautes');

// Audit AMEL-05 : exclusion de genres. Le catalogue n'offrait que l'inclusion,
// alors que l'exclusion est le besoin réel quand on filtre (« du shonen, mais
// pas d'ecchi »).
//
// Le filtre est appliqué ICI, une fois, pour les neuf sources, plutôt que
// réécrit dans chaque extension. MangaDex sait exclure en amont et le fait
// (voir son index.js) ; ce passage devient alors sans effet pour elle, ce qui
// est exactement le comportement voulu — on ne retire pas deux fois.
//
// Contrepartie assumée, la même que pour tout filtrage après coup : sur une
// source sans exclusion native, une page peut rendre moins d'éléments que la
// limite demandée. On préfère ça à un filtre qui ne s'appliquerait qu'aux
// sources chanceuses, ou à un troisième aller-retour pour combler le déficit.
function appliquerExclusions(resultat, exclus) {
    if (!exclus.length || !resultat || !Array.isArray(resultat.results)) return resultat;
    const bas = exclus.map(t => String(t).toLowerCase());
    const rejete = (m) => (m.tags || []).some(t => bas.includes(String(t).toLowerCase()));
    const gardes = resultat.results.filter(m => !rejete(m));
    if (gardes.length === resultat.results.length) return resultat;   // rien à retirer
    return { ...resultat, results: gardes, filteredOut: resultat.results.length - gardes.length };
}

const listeDe = (v) => v == null ? [] : (Array.isArray(v) ? v : [v]);

// Un ISBN ne change jamais de livre ; une réponse vide, elle, peut se remplir.
const isbnCache = new BoundedCache({ max: 500, ttl: 24 * 3600 * 1000 });
/** Le titre et les auteurs d'un ISBN. Open Library muet : une erreur, pas « aucun résultat ». */
const livreIsbn = (numero) => cached(isbnCache, 'i:' + numero, () =>
    C.livreDe(numero, (url) => Suivi.requete({ url, delai: 10_000 }, 'Open Library')).catch((e) => {
        throw Object.assign(new Error('Open Library ne répond pas : impossible de savoir quel livre porte cet ISBN.'), { status: 502, expose: true, cause: e });
    }));
/** Une recherche dans une source, par le critère `by` s'il y en a un (voir recherche-champs.js). */
const interroger = (src, by, prio, /** @type {any} */ { q, limit, offset, filters }) => C.chercher({
    by, q, source: src, livre: livreIsbn,
    lancer: (mots, critere) => viaFile(src, prio, () => src.search({ q: mots, limit, ...(offset === undefined ? {} : { offset }), ...(filters ? { filters } : {}), ...(critere ? { by: critere } : {}) }), 'liste'),
});

async function search(req, res, next) {
    try {
        const src = resolveSource(req);
        if (!supports(src, 'search')) return notSupported(res, src, 'search');
        const { q, limit: limiteBrute, offset: offsetBrut, by: voulu, ...rest } = req.query;
        const by = C.critereDe(voulu, q);
        const exclus = listeDe(rest.excludedTags || rest['excludedTags[]']);
        delete rest.prio;
        // Bornees AVANT la cle : sans quoi chaque valeur distincte creerait
        // son entree de cache.
        const limit = borner(limiteBrute, 12, LIMITE_RECHERCHE);
        const offset = bornerOffset(offsetBrut);
        // Le catalogue gardé sur place (FEA-10) répond sans réseau.
        const local = by ? null : catalogueLocal.chercher(src.id, { q, limit, offset });
        if (local) return res.json(appliquerExclusions(local, exclus));
        const k = `s:${src.id}:${JSON.stringify({ q, limit, offset, rest, ...(by ? { by } : {}) })}`;
        const r = await cached(searchCache, k,
            () => health.track(src.id, () => interroger(src, by, prioDe(req), { q, limit, offset, filters: rest }), 'recherche'),
            SEARCH_TTL);
        res.json(appliquerExclusions(r, exclus));
    } catch (e) { next(e); }
}

/** `q` cherché dans TOUTES les sources installées : un groupe par source, même en panne. */
function chercherPartout({ q, limit = 12, prio = 'normale', by: voulu = '' }) {
    q = q.trim();
    const by = C.critereDe(voulu, q);
    return Promise.all(extensions.getAll().filter(s => supports(s, 'search')).map(async s => {
        const base = { source: s.id, sourceName: s.name, lang: s.lang || '' };
        const local = by ? null : catalogueLocal.chercher(s.id, { q, limit });
        if (local) return { ...base, items: local.results, total: local.total };
        let timer = null;   // nettoyé quoi qu'il arrive (audit B5 : timer qui traînait 15 s)
        try {
            const r = await Promise.race([
                cached(searchCache, `s:${s.id}:${JSON.stringify({ q, limit: String(limit), ...(by ? { by } : {}) })}`,
                    () => interroger(s, by, prio, { q, limit: +limit }), SEARCH_TTL),
                new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('délai dépassé')), 15000); }),
            ]);
            health.recordOk(s.id);
            return { ...base, items: (r.results || []).slice(0, +limit), total: r.total };
        } catch (e) {
            health.recordFail(s.id, e);
            return { ...base, items: [], error: require('../lib/message-public').messagePublic(e, 'recherche').message };   // SEC-05
        } finally {
            clearTimeout(timer);
        }
    }));
}

// Recherche agrégée sur TOUTES les sources installées (façon Mihon)
async function searchAll(req, res, next) {
    try {
        const { q } = req.query;
        // Plafond paramétrable (audit N38) : 12 par défaut (aperçu header),
        // jusqu'à 50 pour la page de recherche dédiée.
        const limit = Math.min(Math.max(parseInt(req.query.limit || '12', 10) || 12, 1), 50);
        if (!q || !q.trim()) return res.json({ query: '', groups: [] });
        res.json({ query: q.trim(), groups: await chercherPartout({ q, limit, prio: prioDe(req), by: String(req.query.by || '') }) });
    } catch (e) { next(e); }
}

// Les mêmes lectures, sans requête HTTP : le catalogue des liseuses (INT-01)
// partage ainsi les caches, la file et la santé des sources du lecteur.
const ficheDe = (src, id, prio = 'haute') => cached(metaCache, `m:${src.id}:${id}`,
    () => health.track(src.id, () => viaFile(src, prio, () => src.getManga(id), 'fiche'), 'fiche'),
    ttlDe(src, META_TTL));

const chapitresDe = (src, id, demande = {}, prio = 'haute') => cached(chapCache,
    // La langue et la pagination font partie de la clé : deux vues
    // différentes du même manga ne doivent pas se servir mutuellement.
    // SRC-04 : les réglages de la source (ses langues, par exemple)
    // changent la liste ; ils en font donc partie aussi.
    `c:${src.id}:${id}:${demande.lang || ''}:${demande.limit ?? ''}:${demande.offset || 0}:${require('../lib/reglages-sources').empreinte(src)}`,
    () => health.track(src.id, () => viaFile(src, prio, () => src.getChapters(id, demande), 'chapitres'), 'chapitres'),
    ttlDe(src, CHAP_TTL));

const pagesDe = (src, id) => health.track(src.id, () => viaFile(src, 'haute', () => src.getPages(id), 'pages'), 'pages');
const texteDe = (src, id) => health.track(src.id, () => viaFile(src, 'haute', () => src.getText(id), 'texte'), 'texte');

async function getOne(req, res, next) {
    try {
        const src = resolveSource(req);
        if (!supports(src, 'manga')) return notSupported(res, src, 'manga');
        res.json(await ficheDe(src, req.params.id, prioDe(req, 'haute')));
    } catch (e) { next(e); }
}

async function chapters(req, res, next) {
    try {
        const src = resolveSource(req);
        if (!supports(src, 'chapters')) return notSupported(res, src, 'chapters');
        const limit = borner(req.query.limit, undefined, LIMITE_CHAPITRES);
        const offset = bornerOffset(req.query.offset);
        // `req.query` partait entier a l'extension. On ne lui transmet que ce
        // qui a ete borne, en gardant le reste tel quel.
        const demande = { ...req.query, offset };
        // Sans nombre lisible, rien : sinon « limit=abc1 », « limit=abc2 »…
        // créeraient chacune leur entrée de cache.
        if (limit !== undefined) demande.limit = limit; else delete demande.limit;
        res.json(await chapitresDe(src, req.params.id, demande, prioDe(req, 'haute')));
    } catch (e) { next(e); }
}

async function pages(req, res, next) {
    try {
        const src = resolveSource(req);
        if (!supports(src, 'pages')) return notSupported(res, src, 'pages');
        res.json(await pagesDe(src, req.params.id));
    } catch (e) { next(e); }
}

// Contenu texte d'un chapitre (sources de romans, type 'novel')
async function text(req, res, next) {
    try {
        const src = resolveSource(req);
        if (!supports(src, 'text') || typeof src.getText !== 'function')
            return notSupported(res, src, 'text');
        res.json(await texteDe(src, req.params.id));
    } catch (e) { next(e); }
}

// ── Fichiers à télécharger (capacité 'files') ──
// La page reçoit ce qu'il faut pour choisir, jamais l'adresse : celle d'un
// catalogue connecté peut porter une clé.
const fichiersDe = (src, id) => cached(metaCache, `f:${src.id}:${id}`,
    () => health.track(src.id, () => viaFile(src, 'haute', () => src.getFiles(id), 'fichiers'), 'fichiers'), ttlDe(src, META_TTL));

async function files(req, res, next) {
    try {
        const src = resolveSource(req);
        if (!(src.capabilities || []).includes('files')) return res.json({ files: [] });
        const { files: liste } = await fichiersDe(src, req.params.id);
        res.json({ files: liste.map(({ id, format, label, size, lang, droits }) => ({ id, format, label: label || '', size: Number(size) || null, lang: lang || '', droits })) });
    } catch (e) { next(e); }
}

async function file(req, res, next) {
    try {
        const src = resolveSource(req);
        if (!(src.capabilities || []).includes('files')) return notSupported(res, src, 'files');
        const f = (await fichiersDe(src, req.params.id)).files.find((x) => x.id === req.params.fileId);
        if (!f) return res.status(404).json({ error: 'Ce fichier n’est plus proposé.' });
        const fiche = await ficheDe(src, req.params.id).catch(() => null);
        await require('../lib/fichiers-source').servir(res, src, req.params.id, f, fiche);
    } catch (e) {
        if (res.headersSent) return res.destroy();
        if (e.expose) return res.status(e.status || 502).json({ error: e.message });
        next(e);
    }
}

async function tags(req, res, next) {
    try {
        const src = resolveSource(req);
        if (typeof src.getTags !== 'function') return res.json([]);
        res.json(await src.getTags());
    } catch (e) { next(e); }
}

module.exports = { listSources, popular, latest, search, searchAll, chercherPartout, getOne, chapters, pages, text, files, file, tags, ficheDe, chapitresDe, pagesDe, texteDe };
