// ============================================================
// lib/quotas-comptes.js — limites par compte (CPT-15)
// ------------------------------------------------------------
// Sur un hub partagé, un compte peut remplir le disque d'imports, ou ouvrir
// des sources que l'administrateur préfère réserver. Le contrôle parental
// (CPT-11) répond pour un enfant ; ici, c'est pour n'importe quel compte qui
// n'administre pas :
//   · un quota d'imports en Mo, à la place de LOCAL_IMPORT_QUOTA_MB ;
//   · un nombre de chapitres téléchargés par jour ;
//   · une liste de sources permises (les autres sont refusées par le hub,
//     comme pour un profil enfant, par middleware/parental.js).
//
// Rangé dans app_settings (clé `quotas_comptes`), lu par l'administrateur
// seulement : rien n'entre dans l'export du compte, et le compte ne peut pas
// lever ses propres limites.
// ============================================================
'use strict';

const CLE = 'quotas_comptes';
const IMPORTS_MAX_MO = 1024 * 1024;   // 1 To : au-delà, c'est une faute de frappe
const CHAPITRES_MAX = 10000;
const DUREE = 15000;
let cache = { v: null, t: 0 };

/** Valide des limites reçues. Rend { limites } ou { erreur, champ }. Pure. */
function valider(b) {
    const o = b && typeof b === 'object' ? b : {};
    const r = {};
    if (o.importsMo != null && o.importsMo !== '') {
        const n = Number(o.importsMo);
        if (!Number.isInteger(n) || n < 0 || n > IMPORTS_MAX_MO) return { erreur: 'Le quota d’imports est un nombre entier de Mo.', champ: 'importsMo' };
        r.importsMo = n;
    }
    if (o.chapitresJour != null && o.chapitresJour !== '') {
        const n = Number(o.chapitresJour);
        if (!Number.isInteger(n) || n < 0 || n > CHAPITRES_MAX) return { erreur: 'Le nombre de chapitres par jour est un nombre entier.', champ: 'chapitresJour' };
        r.chapitresJour = n;
    }
    if (o.sources != null) {
        if (!Array.isArray(o.sources) || !o.sources.length || o.sources.length > 200
            || o.sources.some((s) => typeof s !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(s))) {
            return { erreur: 'Liste de sources invalide.', champ: 'sources' };
        }
        r.sources = [...new Set(o.sources)];
    }
    return { limites: r };
}

/** Ce compte a-t-il au moins une limite ? */
const limite = (l) => !!l && (l.importsMo != null || l.chapitresJour != null || !!l.sources);

async function toutes(pool = require('../config/db').pool) {
    if (cache.v && Date.now() - cache.t < DUREE) return cache.v;
    let m = new Map();
    try {
        const [[r]] = await pool.query('SELECT v FROM app_settings WHERE k = ?', [CLE]);
        const o = r ? JSON.parse(r.v) : null;
        if (o && typeof o === 'object') m = new Map(Object.entries(o).filter(([k]) => /^\d+$/.test(k)));
    } catch (e) { /* base injoignable ou valeur abîmée : aucune limite */ }
    cache = { v: m, t: Date.now() };
    return m;
}

/** Les limites d'un compte, ou null. */
async function de(userId, pool) {
    const l = (await toutes(pool)).get(String(userId));
    return limite(l) ? l : null;
}

/** Un compte au moins a des sources limitées : les routes des sources demandent alors un compte. */
async function sourcesLimitees(pool) {
    for (const l of (await toutes(pool)).values()) if (l && Array.isArray(l.sources)) return true;
    return false;
}

async function poser(userId, limites, pool = require('../config/db').pool) {
    const m = new Map(await toutes(pool));
    if (limite(limites)) m.set(String(userId), limites);
    else m.delete(String(userId));
    await pool.query('INSERT INTO app_settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [CLE, JSON.stringify(Object.fromEntries(m))]);
    cache = { v: null, t: 0 };
}

/** Quota d'imports du compte en octets, ou celui du hub. */
async function quotaImports(userId, defautMo, pool) {
    const l = await de(userId, pool);
    return (l && l.importsMo != null ? l.importsMo : defautMo) * 1024 * 1024;
}

// ── Chapitres téléchargés dans la journée ────────────────────
// L'application l'annonce avant de garder un chapitre sur un appareil. Le même
// chapitre ne compte qu'une fois par jour : une reprise n'est pas une seconde
// demande. On garde une empreinte, pas ce qui a été téléchargé.
/** { limite, faits } ; { refuse: true } en plus si le chapitre n'entre pas dans la journée. */
async function noterChapitre(userId, chapitre, pool = require('../config/db').pool) {
    const max = ((await de(userId, pool)) || {}).chapitresJour;
    if (max == null) return { limite: null, faits: 0 };
    await pool.query('DELETE FROM chapitres_du_jour WHERE user_id = ? AND jour < CURDATE()', [userId]);
    const empreinte = require('crypto').createHash('sha256').update(String(chapitre)).digest('hex').slice(0, 40);
    const [r] = await pool.query('INSERT IGNORE INTO chapitres_du_jour (user_id, jour, empreinte) VALUES (?, CURDATE(), ?)', [userId, empreinte]);
    const faits = await faitsDuJour(userId, pool);
    if (!r.affectedRows || faits <= max) return { limite: max, faits };
    await pool.query('DELETE FROM chapitres_du_jour WHERE user_id = ? AND jour = CURDATE() AND empreinte = ?', [userId, empreinte]);
    return { limite: max, faits: faits - 1, refuse: true };
}
async function faitsDuJour(userId, pool = require('../config/db').pool) {
    const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM chapitres_du_jour WHERE user_id = ? AND jour = CURDATE()', [userId]);
    return Number(n.n);
}

/** GET /me/telechargements : où en est ma journée. */
async function servirJournee(req, res, next) {
    try {
        const max = ((await de(req.user.id)) || {}).chapitresJour;
        res.json({ limite: max ?? null, faits: max == null ? 0 : await faitsDuJour(req.user.id) });
    } catch (e) { next(e); }
}

/** POST /me/telechargements { chapitre } : un chapitre va être gardé sur un appareil. */
async function servirNote(req, res, next) {
    try {
        const { refuse, ...r } = await noterChapitre(req.user.id, req.body.chapitre);
        if (!refuse) return res.json(r);
        res.status(429).json({ ...r, code: 'QUOTA_TELECHARGEMENTS', error: r.limite
            ? `Ta limite du jour est atteinte (${r.limite}). La suite part demain.`
            : 'Ce compte ne peut pas télécharger de chapitres.' });
    } catch (e) { next(e); }
}

// ── Routes d'administration ─────────────────────────────────
async function compteCible(req, res) {
    const { pool } = require('../config/db');
    const id = parseInt(req.params.id, 10);
    const [[u]] = await pool.query('SELECT id, role FROM users WHERE id = ?', [id]);
    if (!u) { res.status(404).json({ error: 'Compte introuvable' }); return null; }
    if (u.role === 'admin') { res.status(400).json({ error: 'Un administrateur n’a pas de limites : il pourrait les lever lui-même.', code: 'ADMIN' }); return null; }
    return u;
}

/** GET /admin/users/:id/quotas */
async function servirLecture(req, res, next) {
    try {
        const u = await compteCible(req, res);
        if (!u) return;
        cache = { v: null, t: 0 };
        const l = await de(u.id);
        res.json({ actif: !!l, importsMo: l ? (l.importsMo ?? null) : null, sources: l ? (l.sources || null) : null, chapitresJour: l ? (l.chapitresJour ?? null) : null,
            importsMoHub: parseInt(process.env.LOCAL_IMPORT_QUOTA_MB || '2048', 10) });
    } catch (e) { next(e); }
}

/** PUT /admin/users/:id/quotas { importsMo, chapitresJour, sources } */
async function servirEcriture(req, res, next) {
    try {
        const u = await compteCible(req, res);
        if (!u) return;
        const v = valider(req.body);
        if (v.erreur) return res.status(400).json({ error: v.erreur, champ: v.champ });
        await poser(u.id, v.limites);
        require('./controle-parental').oublier(u.id);
        res.json({ ok: true, ...v.limites });
    } catch (e) { next(e); }
}

/** DELETE /admin/users/:id/quotas */
async function servirRetrait(req, res, next) {
    try {
        const u = await compteCible(req, res);
        if (!u) return;
        await poser(u.id, null);
        require('./controle-parental').oublier(u.id);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

function _oublier() { cache = { v: null, t: 0 }; }

module.exports = { valider, de, sourcesLimitees, poser, quotaImports, noterChapitre, servirJournee, servirNote, servirLecture, servirEcriture, servirRetrait, _oublier, CLE, IMPORTS_MAX_MO };
