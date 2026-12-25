// ============================================================
// lib/source-health.js — Santé des extensions (audit §7.3 rec 3)
// ------------------------------------------------------------
// Journalise en mémoire, par source : dernière requête réussie, dernier
// échec + message, nombre d'échecs consécutifs. Permet à l'admin de repérer
// une source cassée (site qui a changé de structure, Cloudflare…) avant que
// les utilisateurs ne tombent dessus. En mémoire seulement : remis à zéro au
// redémarrage — suffisant pour un premier diagnostic, pas de migration DB.
// ============================================================
const health = new Map(); // id → { okAt, failAt, error, oks, fails, streak, videAt, vides }
// SRC-06 : les mêmes événements, comptés par heure et gardés trente jours.
const historique = require('./sante-historique');

function entry(id) {
    if (!health.has(id)) health.set(id, { okAt: null, failAt: null, error: null, oks: 0, fails: 0, streak: 0, videAt: null, vides: 0, videsDeSuite: 0 });
    return health.get(id);
}

function recordOk(id) {
    if (!id) return;
    const h = entry(id);
    h.okAt = Date.now(); h.oks++; h.streak = 0; h.error = null;
    historique.noter(id, 'ok');
}

// ── BUG-06 / SRC-02 : la panne qui répond 200 ──────────────
// Une source dont le site a changé de balisage ne lève AUCUNE erreur : elle
// analyse une page qu'elle ne comprend plus et rend une liste vide. Pour
// `recordOk`, tout va bien. C'est ainsi que novelbin est restée « saine » ici
// pendant que le job hebdomadaire la déclarait morte depuis quatre semaines.
//
// Une liste de catalogue vide n'est pas un résultat : `popular` et `latest`
// n'ont pas de critère à ne pas satisfaire. On la compte donc à part — ni
// succès, ni erreur, parce que ce n'en est ni l'un ni l'autre, et que
// l'écraser dans l'une des deux catégories est exactement ce qui a rendu la
// panne invisible.
function recordVide(id) {
    if (!id) return;
    const h = entry(id);
    h.videAt = Date.now(); h.vides++; h.videsDeSuite++;
    historique.noter(id, 'vide');
}

/** Une liste de catalogue remplie : la source rend de nouveau quelque chose. */
function recordRemplie(id) { if (id) entry(id).videsDeSuite = 0; }

function recordFail(id, err) {
    // Une source qui répond, mais refuse CES mots-là, n'est pas en panne.
    if (!id || err?.code === 'RECHERCHE_REFUSEE') return;
    const h = entry(id);
    h.failAt = Date.now(); h.fails++; h.streak++;
    h.error = String((err && err.message) || err || 'erreur inconnue').slice(0, 300);
    historique.noter(id, 'echec', h.error);
}

// Instrumente un appel de source : enregistre succès/échec puis relaie.
//
// Les tests de bout en bout (audit QUAL-03) ont mis en évidence un défaut de
// signalisation : quand un site scrapé nous limite ou tombe, l'erreur remontait
// sans `status` et le gestionnaire global la traduisait en **HTTP 500**. Le
// navigateur, les journaux et toute supervision concluaient donc « le serveur
// Inko est en panne » alors qu'un site TIERS était indisponible. La base
// injoignable bénéficiait déjà d'un 503 explicite ; les sources, non.
//
// On marque donc l'erreur avant de la relayer :
//   · 504 quand le site nous fait attendre ou nous limite (réessayer a du sens)
//   · 502 pour toute autre défaillance amont
// Une erreur qui porte déjà un `status` (validation, 404 de source…) n'est pas
// touchée : elle vient de notre logique, pas du réseau.
const UPSTREAM_SLOW = /limit|timeout|délai dépassé|delai depasse|429|503|trop de requ/i;

// EXT-11 : une source en panne faisait attendre CHAQUE appel jusqu'au délai
// complet — la page de la série, la recherche, les mises à jour, l'une
// après l'autre. Disjoncteur : après SEUIL_PAUSE échecs d'affilée, la source
// est mise au repos REPOS_MS ; ses appels échouent tout de suite, avec un
// message qui la nomme et dit quand elle sera réessayée (code
// SOURCE_EN_PAUSE, que l'interface peut traiter en proposant une autre
// source). Passé le repos, un seul appel passe : il décide de la suite.
// Le test manuel (« Essayer ») n'est jamais bloqué.
const SEUIL_PAUSE = parseInt(process.env.SOURCE_PAUSE_SEUIL || '4', 10);
const REPOS_MS = parseInt(process.env.SOURCE_PAUSE_MS || '60000', 10);
function enPause(id) {
    const h = health.get(id);
    if (!h || h.streak < SEUIL_PAUSE || !h.failAt) return 0;
    const reste = h.failAt + REPOS_MS - Date.now();
    return reste > 0 ? reste : 0;
}

const OEUVRE = new Set(['fiche', 'chapitres', 'pages', 'texte']);
const PERIME = /\bHTTP (404|410)\b|^(Document|Livre|Œuvre|Page|Chapitre) introuvable|^Identifiant de chapitre invalide/i;

async function track(id, fn, etiquette, { forcer = false } = {}) {
    const reste = forcer ? 0 : enPause(id);
    if (reste) {
        const h = health.get(id);
        const e = new Error(`La source « ${id} » ne répond plus (${h.streak} échecs d’affilée) : nouvel essai dans ${Math.ceil(reste / 1000)} s. Une autre source peut proposer cette œuvre.`);
        e.status = 503; e.upstream = id; e.code = 'SOURCE_EN_PAUSE'; e.retryAfter = Math.ceil(reste / 1000);
        throw e;
    }
    // La durée fait partie du diagnostic (audit AMEL-68) : une source qui
    // répond en 12 s n'est pas « en panne » mais explique à elle seule une
    // page qui rame — et les compteurs agrégés ne la distinguent pas d'une
    // source saine.
    const t0 = Date.now();
    try {
        const r = await fn();
        recordOk(id);
        noter(id, { at: Date.now(), ms: Date.now() - t0, ok: true, op: etiquette || null });
        return r;
    } catch (e) {
        // Un lien périmé (404, 410) dit que CETTE œuvre n'est plus là, pas que le
        // site est tombé : quatre d'affilée mettaient la source au repos pour
        // tout le monde. Une liste ou une recherche introuvable reste une panne.
        const perime = OEUVRE.has(etiquette) && (e?.status === 404 || e?.status === 410 || PERIME.test(String(e?.message || '')));
        if (!perime) recordFail(id, e);
        if (perime && !e.status) { e.status = 404; e.upstream = id; }
        if (e && !e.status) {
            e.status = UPSTREAM_SLOW.test(String(e.message || '')) ? 504 : 502;
            e.upstream = id || true;
        }
        noter(id, {
            at: Date.now(), ms: Date.now() - t0, ok: false, op: etiquette || null,
            status: e?.status || null,
            error: String((e && e.message) || e || 'erreur inconnue').slice(0, 200),
        });
        throw e;
    }
}

// Test de connectivité léger : première capacité disponible, limit 1.
async function test(src) {
    if (!src) throw new Error('source inconnue');
    const caps = src.capabilities || [];
    let method, args;
    if (caps.includes('popular') || typeof src.popular === 'function') { method = 'popular'; args = { limit: 1 }; }
    else if (caps.includes('latest') || typeof src.latest === 'function') { method = 'latest'; args = { limit: 1 }; }
    else { method = 'search'; args = { q: 'a', limit: 1 }; }
    const t0 = Date.now();
    const r = await track(src.id, () => src[method](args), 'test', { forcer: true });
    const count = (r && (r.total ?? (Array.isArray(r.results) ? r.results.length : 0))) || 0;
    return { method, count, ms: Date.now() - t0 };
}

// ── Journal par source (audit AMEL-68) ──────────────────────
// Quand une source casse, l'utilisateur voyait « Erreur » et rien d'autre :
// impossible de distinguer « le site est tombé », « il nous limite », « il a
// changé de structure » ou « c'est ma connexion ». Les compteurs agrégés
// (oks/fails/streak) ne le disent pas non plus — ils ne gardent QUE le
// dernier message, écrasé au prochain échec.
//
// On garde donc les derniers appels, avec leur durée et leur issue. En mémoire
// et borné : c'est un outil de diagnostic immédiat, pas un historique — le
// persister demanderait une table et une rétention pour une donnée qui ne vaut
// que dans les minutes qui suivent la panne.
const JOURNAL_MAX = 40;
const journal = new Map();   // id → [{ at, ms, ok, error }]

function noter(id, ligne) {
    if (!id) return;
    const l = journal.get(id) || [];
    l.unshift(ligne);
    if (l.length > JOURNAL_MAX) l.length = JOURNAL_MAX;
    journal.set(id, l);
}

function journalDe(id, limite = JOURNAL_MAX) {
    return (journal.get(id) || []).slice(0, limite);
}

// Latence et taux d'échec, mesurés sur les dernières requêtes réelles (le
// journal) : l'état « Opérationnelle » ne dit pas qu'une source met quatre
// secondes à répondre, ni qu'une requête sur cinq échoue sans faire tomber
// la série d'échecs consécutifs à trois.
function mesures(id) {
    const l = journal.get(id) || [];
    if (!l.length) return { requetes: 0, latenceMs: null, tauxEchec: null };
    const ok = l.filter(x => x.ok).map(x => x.ms).sort((a, b) => a - b);
    return {
        requetes: l.length,
        latenceMs: ok.length ? ok[Math.floor(ok.length / 2)] : null,   // médiane : un appel bloqué ne fausse pas tout
        tauxEchec: Math.round((l.filter(x => !x.ok).length / l.length) * 100),
    };
}
function snapshot() {
    // EXT-12 : `pauseMs` — la source est mise de côté (EXT-11) ; la page Sources
    // dit quand elle sera réessayée, au lieu d'un « Ne répond plus » sans issue.
    return [...health.entries()].map(([id, h]) => ({ id, ...h, ...mesures(id), pauseMs: enPause(id) }));
}

module.exports = { recordOk, recordFail, recordVide, recordRemplie, track, test, snapshot, journalDe, mesures, enPause, JOURNAL_MAX, SEUIL_PAUSE, REPOS_MS };
