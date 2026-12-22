// ============================================================
// lib/suivi/commun.js — ce que partagent les services de suivi (SUI-02)
// ------------------------------------------------------------
// Une entrée de suivi a la même forme pour tous les services :
//   { statut, chapitre, volume, note, debut, fin, relectures }
//   · statut : reading | completed | planned | paused | dropped (ceux d'Inko)
//   · note : 0 à 10 (null = pas de note), convertie vers l'échelle du service
//   · debut / fin : 'AAAA-MM-JJ' ou null
// Chaque service ne connaît pas tout : ce qu'il ignore reste null, et
// `capacites` dit quels champs il garde.
// ============================================================
'use strict';
const axios = require('axios');
const VERSION = require('../../package.json').version;

const AGENT = `Inko/${VERSION} (+https://github.com/Abdoulrazack1/Inko)`;
const STATUTS = ['reading', 'completed', 'planned', 'paused', 'dropped'];
const CHAMPS = ['statut', 'chapitre', 'volume', 'note', 'debut', 'fin', 'relectures'];

class ErreurSuivi extends Error {
    /** code : RECONNECTER (jeton refusé, 409), IDENTIFIANTS (422), INTROUVABLE, DISTANT (le service ne répond pas), CONFIG, ENTREE */
    constructor(code, message, statut) {
        super(message); this.code = code; this.status = statut || (code === 'DISTANT' ? 502 : 400);
        // Un 5xx vient du service distant : son message est écrit pour la personne.
        if (this.status >= 500) this.upstream = true;
    }
}

/**
 * Une requête vers un service. `http` est remplaçable dans les tests.
 * Un 401/403 devient RECONNECTER ; un 5xx, une coupure ou un délai, DISTANT.
 */
async function requete(o, nomService) {
    try {
        const r = await (requete.http || axios.request)({
            method: o.methode || 'GET', url: o.url, params: o.params, data: o.corps,
            headers: { 'User-Agent': AGENT, Accept: 'application/json', ...(o.entetes || {}) },
            timeout: o.delai || 15000, validateStatus: () => true,
        });
        // Jamais 401 vers le navigateur : l'application y lirait « session
        // Inko expirée » et déconnecterait la personne.
        if (r.status === 401 || r.status === 403) {
            throw new ErreurSuivi(o.auth === false ? 'IDENTIFIANTS' : 'RECONNECTER',
                o.auth === false ? `${nomService} a refusé ces identifiants.` : `${nomService} ne reconnaît plus la connexion : reconnecte le compte.`, o.auth === false ? 422 : 409);
        }
        if (r.status === 404 && o.absentNul) return null;
        if (r.status === 429) {
            const e = new ErreurSuivi('DISTANT', `${nomService} limite les requêtes : réessaie dans une minute.`, 503);
            e.attendre = delaiDemande(r.headers);
            throw e;
        }
        if (r.status >= 500) throw new ErreurSuivi('DISTANT', `${nomService} ne répond pas pour l’instant (HTTP ${r.status}).`);
        if (r.status >= 400) {
            const msg = r.data && (r.data.error_description || r.data.message || r.data.error || (r.data.errors && r.data.errors[0] && (r.data.errors[0].detail || r.data.errors[0].title)));
            throw new ErreurSuivi(r.status === 404 ? 'INTROUVABLE' : 'ENTREE', `${nomService} a refusé la demande${msg && typeof msg === 'string' ? ` : ${msg.slice(0, 160)}` : ` (HTTP ${r.status})`}.`, r.status === 404 ? 404 : 422);
        }
        return r.data;
    } catch (e) {
        if (e instanceof ErreurSuivi) throw e;
        throw new ErreurSuivi('DISTANT', `${nomService} est injoignable depuis le hub.`);
    }
}

/** Ce que demande `Retry-After` (secondes ou date), entre 30 s et 1 h ; une minute sans rien. */
function delaiDemande(entetes) {
    const v = entetes && entetes['retry-after'];
    const s = v == null ? NaN : /^\d+$/.test(String(v).trim()) ? Number(v) : (Date.parse(v) - Date.now()) / 1000;
    return Number.isFinite(s) ? Math.min(3600, Math.max(30, Math.ceil(s))) : 60;
}

// ── Conversions ──
const entier = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null; };
const nombre = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
/** Une date du service (ISO, avec ou sans heure, ou {year,month,day}) → 'AAAA-MM-JJ' ou null. */
function jour(v) {
    if (!v) return null;
    if (typeof v === 'object' && v.year) return `${v.year}-${String(v.month || 1).padStart(2, '0')}-${String(v.day || 1).padStart(2, '0')}`;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
/** Note Inko (0–10) → échelle du service (0–max), arrondie ; 0 ou null = pas de note. */
const versEchelle = (note, max) => (note == null || !(note > 0) ? null : Math.round(Math.min(10, note) * max / 10));
const depuisEchelle = (v, max) => { const n = nombre(v); return n == null || n <= 0 ? null : Math.round(n * 100 / max) / 10; };

/** Une entrée venue d'Inko, nettoyée : champs inconnus retirés, valeurs bornées. */
function entreeValide(e) {
    const o = {};
    if (!e || typeof e !== 'object') return o;
    if (e.statut !== undefined) {
        if (!STATUTS.includes(e.statut)) throw new ErreurSuivi('ENTREE', 'Statut inconnu.');
        o.statut = e.statut;
    }
    for (const k of ['chapitre', 'volume', 'relectures']) if (e[k] !== undefined) o[k] = e[k] === null || e[k] === '' ? null : entier(e[k]);
    if (e.note !== undefined) { const n = e.note === null || e.note === '' ? null : nombre(e.note); o.note = n == null ? null : Math.max(0, Math.min(10, n)); }
    for (const k of ['debut', 'fin']) if (e[k] !== undefined) o[k] = e[k] === null || e[k] === '' ? null : jour(e[k]);
    return o;
}

/** Statut d'un service → statut Inko, par table. */
const traduire = (table, v, defaut = null) => (v != null && Object.prototype.hasOwnProperty.call(table, v) ? table[v] : defaut);
const inverser = (table) => Object.fromEntries(Object.entries(table).map(([a, b]) => [b, a]));

module.exports = { AGENT, STATUTS, CHAMPS, ErreurSuivi, requete, delaiDemande, entier, nombre, jour, versEchelle, depuisEchelle, entreeValide, traduire, inverser };
