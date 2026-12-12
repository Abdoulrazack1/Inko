// controllers/compte/reglages.js — réglages synchronisés et liens AniList
// Découpé de user.controller.js (audit ARC-03), sans changement de comportement.
'use strict';
const { pool } = require('../../config/db');

// ──────────────────────────────────────────────────────────────
// SETTINGS (préférences synchronisées)
// ──────────────────────────────────────────────────────────────
async function getSettings(req, res, next) {
    try {
        const [[row]] = await pool.query('SELECT data FROM user_settings WHERE user_id = ?', [req.user.id]);
        const data = row ? (typeof row.data === 'string' ? JSON.parse(row.data) : row.data) : {};
        res.json(data || {});
    } catch (e) { next(e); }
}

async function setSettings(req, res, next) {
    try {
        const incoming = req.body || {};
        // Validation (audit API3) : objet simple, taille bornée — évite qu'un
        // client stocke des blobs arbitraires de plusieurs Mo dans user_settings.
        if (typeof incoming !== 'object' || Array.isArray(incoming))
            return res.status(400).json({ error: 'Réglages invalides (objet attendu)' });
        const payload = JSON.stringify(incoming);
        if (payload.length > 256 * 1024)
            return res.status(413).json({ error: 'Réglages trop volumineux (256 Ko max)' });
        // Fusion ATOMIQUE côté base (JSON_MERGE_PATCH, deep-merge) : deux écritures
        // partielles concurrentes (ex. UserData + toggle) ne s'écrasent plus l'une
        // l'autre — corrige la perte de mise à jour du read-modify-write JS.
        await pool.query(
            `INSERT INTO user_settings (user_id, data) VALUES (?, CAST(? AS JSON))
             ON DUPLICATE KEY UPDATE data = JSON_MERGE_PATCH(COALESCE(data, JSON_OBJECT()), CAST(? AS JSON))`,
            [req.user.id, payload, payload]
        );
        const [[row]] = await pool.query('SELECT data FROM user_settings WHERE user_id = ?', [req.user.id]);
        const data = row ? (typeof row.data === 'string' ? JSON.parse(row.data) : row.data) : {};
        res.json(data);
    } catch (e) { next(e); }
}

// ── Liens AniList (audit PERF-09) ────────────────────────────
// Ce cache titre → id AniList vivait dans user_settings.data, chargé À CHAQUE
// PAGE : 7 348 octets sur les 8 188 du blob, une entrée par titre jamais
// résolu, sans éviction. Table dédiée, chargée uniquement par anilist.js —
// donc seulement sur les pages qui en ont besoin.
async function getAnilistLinks(req, res, next) {
    try {
        const [rows] = await pool.query(
            'SELECT title_key, anilist_id, exact FROM anilist_links WHERE user_id = ?', [req.user.id]);
        const out = {};
        rows.forEach(r => { out[r.title_key] = { id: r.anilist_id, exact: !!r.exact }; });
        res.json(out);
    } catch (e) { next(e); }
}

// Fusion partielle : { "<clé>": { id, exact } } ; une valeur null supprime.
async function setAnilistLinks(req, res, next) {
    try {
        const body = req.body || {};
        if (typeof body !== 'object' || Array.isArray(body))
            return res.status(400).json({ error: 'Objet attendu' });
        const keys = Object.keys(body).slice(0, 500);
        const toUpsert = [], toDelete = [];
        for (const k of keys) {
            const key = String(k).slice(0, 191);
            if (!key) continue;
            const v = body[k];
            if (v === null) { toDelete.push(key); continue; }
            const id = parseInt(v && v.id, 10);
            if (!Number.isFinite(id)) continue;
            toUpsert.push([req.user.id, key, id, v.exact ? 1 : 0]);
        }
        if (toDelete.length) {
            await pool.query('DELETE FROM anilist_links WHERE user_id = ? AND title_key IN (?)',
                [req.user.id, toDelete]);
        }
        if (toUpsert.length) {
            await pool.query(
                `INSERT INTO anilist_links (user_id, title_key, anilist_id, exact) VALUES ?
                 ON DUPLICATE KEY UPDATE anilist_id = VALUES(anilist_id), exact = VALUES(exact)`,
                [toUpsert]);
        }
        res.json({ ok: true, updated: toUpsert.length, removed: toDelete.length });
    } catch (e) { next(e); }
}

module.exports = {
    getAnilistLinks,
    setAnilistLinks,
    getSettings,
    setSettings,
};
