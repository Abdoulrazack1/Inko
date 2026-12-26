// ============================================================
// koreader.controller.js — INT-02 : serveur de synchronisation pour KOReader
// ------------------------------------------------------------
// KOReader (extension « Synchronisation de la progression ») accepte un
// serveur personnalisé : on lui donne l'adresse du hub suivie de /api/koreader.
// Il y parle le protocole kosync :
//   POST /users/create          — inscription : refusée, le compte existe déjà ;
//   GET  /users/auth            — vérifie x-auth-user / x-auth-key ;
//   PUT  /syncs/progress        — envoie la position d'un livre ;
//   GET  /syncs/progress/:doc   — demande la dernière position connue ;
//   GET  /healthcheck.
//
// ── Les identifiants ────────────────────────────────────────
// Le nom est celui du compte (ou son e-mail). Le « mot de passe » est le
// jeton des liseuses de Paramètres (le même qu'OPDS), jamais celui du compte :
// KOReader le garde en clair. Il n'en envoie que le MD5 (x-auth-key) ; la
// base garde l'empreinte SHA-256 de ce MD5 (opds_access.kosync_hash).
//
// ── Les positions ───────────────────────────────────────────
// Une position reçue est gardée telle quelle (koreader_progress), même pour
// un livre qu'Inko ne connaît pas : deux liseuses peuvent s'en servir entre
// elles. Quand le livre est un fichier importé dans Inko, la réponse prend la
// position la plus récente des deux côtés : celle de la liseuse ou celle du
// lecteur d'Inko (user_settings.localReaderProgress), convertie
// (lib/koreader.js). Le lecteur d'Inko fait de même à l'ouverture
// (GET /library/local/:id/koreader).
// ============================================================
'use strict';
const { pool } = require('../config/db');
const ko = require('../lib/koreader');
const { empreinte } = require('./opds.controller');

const refus = (res) => res.status(401).json({ message: 'Unauthorized', code: 2001 });
const court = (v, n) => String(v == null ? '' : v).slice(0, n);

async function authKo(req, res, next) {
    const nom = String(req.headers['x-auth-user'] || '').toLowerCase();
    const cle = String(req.headers['x-auth-key'] || '').toLowerCase();
    if (!nom || nom.length > 191 || !/^[a-f0-9]{32}$/.test(cle)) return refus(res);
    try {
        const [[row]] = await pool.query(
            `SELECT u.id, u.username, u.email, u.banned
               FROM opds_access o JOIN users u ON u.id = o.user_id
              WHERE o.kosync_hash = ?`, [empreinte(cle)]);
        if (!row || row.banned || ![row.username, row.email].some(n => n && String(n).toLowerCase() === nom)) return refus(res);
        req.user = { id: row.id, username: row.username };
        pool.query('UPDATE opds_access SET last_used_at = CURRENT_TIMESTAMP WHERE user_id = ?', [row.id]).catch(() => {});
        next();
    } catch (e) { next(e); }
}

// L'inscription se fait dans Inko, pas depuis la liseuse.
function creerCompte(req, res) {
    res.status(403).json({ message: 'Crée un jeton dans Inko : Paramètres › Liseuses, puis utilise « Se connecter ».', code: 2005 });
}

const autorise = (req, res) => res.json({ authorized: 'OK' });
const sante = (req, res) => res.json({ state: 'OK' });

// ── Relier un document KOReader à un fichier importé ──

const PAR_PASSE = 500;   // empreintes calculées au plus par requête

/** Calcule les empreintes manquantes des fichiers de l'utilisateur. */
async function completerEmpreintes(userId) {
    const { cheminLocal } = require('./local.controller');
    const [rows] = await pool.query(
        'SELECT id FROM local_imports WHERE user_id = ? AND koreader_md5 IS NULL ORDER BY id DESC LIMIT ?', [userId, PAR_PASSE]);
    for (const { id } of rows) {
        const f = await cheminLocal(userId, id);
        let h = '';
        try { if (f && f.abs) h = ko.md5Partiel(f.abs); } catch (e) { h = ''; }
        // Un fichier illisible reçoit une empreinte vide : on ne le relit pas à chaque fois.
        await pool.query('UPDATE local_imports SET koreader_md5 = ? WHERE id = ? AND user_id = ?', [h, id, userId]);
    }
}

/** Le fichier importé qui correspond à `doc`, ou null. */
async function fichierDe(userId, doc) {
    await completerEmpreintes(userId);
    const [[par]] = await pool.query(
        'SELECT id, type FROM local_imports WHERE user_id = ? AND koreader_md5 = ? LIMIT 1', [userId, doc]);
    if (par) return par;
    // Méthode « nom de fichier » : le nom donné au téléchargement OPDS, ou
    // celui du fichier d'origine.
    const { nomLisible } = require('./opds.controller');
    const [tous] = await pool.query('SELECT id, type, title, filename, chemin, meta FROM local_imports WHERE user_id = ?', [userId]);
    for (const f of tous) {
        let origine = '';
        try { origine = (JSON.parse(f.meta || '{}') || {}).fichier || ''; } catch (e) { origine = ''; }
        const noms = [nomLisible(f.title, f.type), origine, f.chemin, f.filename].filter(Boolean);
        if (noms.some(n => ko.md5Nom(n) === doc)) return { id: f.id, type: f.type };
    }
    return null;
}

/** Les positions d'Inko, par fichier, puis celle du fichier `id` (user_settings.localReaderProgress). */
async function positionsInko(userId) {
    const [[s]] = await pool.query('SELECT data FROM user_settings WHERE user_id = ?', [userId]);
    let data = s && s.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { data = null; } }
    const p = data && data.localReaderProgress;
    return p && typeof p === 'object' ? p : {};
}
async function positionInko(userId, id) {
    const p = (await positionsInko(userId))[String(id)];
    return p && typeof p === 'object' ? p : null;
}

// PUT /koreader/syncs/progress
async function envoyer(req, res, next) {
    try {
        const b = req.body || {};
        if (!ko.docValide(b.document) || typeof b.progress !== 'string' || !b.progress) {
            return res.status(400).json({ message: 'Invalid request', code: 2003 });
        }
        const pct = Math.max(0, Math.min(1, Number(b.percentage) || 0));
        const ts = Math.floor(Date.now() / 1000);
        await pool.query(
            `INSERT INTO koreader_progress (user_id, document, progress, percentage, device, device_id, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE progress = VALUES(progress), percentage = VALUES(percentage),
                 device = VALUES(device), device_id = VALUES(device_id), updated_at = VALUES(updated_at)`,
            [req.user.id, b.document.toLowerCase(), court(b.progress, 512), pct, court(b.device, 100), court(b.device_id, 100), ts]);
        res.json({ document: b.document, timestamp: ts });
    } catch (e) { next(e); }
}

// GET /koreader/syncs/progress/:document
async function lire(req, res, next) {
    try {
        const doc = String(req.params.document || '').toLowerCase();
        if (!ko.docValide(doc)) return res.status(400).json({ message: 'Invalid request', code: 2003 });
        const [[row]] = await pool.query(
            'SELECT document, progress, percentage, device, device_id, updated_at FROM koreader_progress WHERE user_id = ? AND document = ?',
            [req.user.id, doc]);
        let rep = row ? {
            document: row.document, progress: row.progress, percentage: Number(row.percentage),
            device: row.device, device_id: row.device_id, timestamp: Number(row.updated_at),
        } : null;
        const f = await fichierDe(req.user.id, doc);
        if (f) {
            const p = await positionInko(req.user.id, f.id);
            const conv = ko.versKoreader(p);
            const quand = p && Number(p.at) ? Math.floor(Number(p.at) / 1000) : 0;
            if (conv && quand && (!rep || quand > rep.timestamp)) {
                rep = { document: doc, progress: conv.progress, percentage: conv.percentage, device: 'Inko', device_id: 'inko', timestamp: quand };
            }
        }
        res.json(rep || {});
    } catch (e) { next(e); }
}

// GET /library/local/:id/koreader — la dernière position venue d'une liseuse,
// convertie pour le lecteur d'Inko (session ordinaire).
async function positionFichier(req, res, next) {
    try {
        const { cheminLocal } = require('./local.controller');
        const f = await cheminLocal(req.user.id, req.params.id);
        if (!f) return res.status(404).json({ error: 'Fichier introuvable' });
        let doc = f.koreader_md5;
        if (doc == null) {
            try { doc = f.abs ? ko.md5Partiel(f.abs) : ''; } catch (e) { doc = ''; }
            await pool.query('UPDATE local_imports SET koreader_md5 = ? WHERE id = ? AND user_id = ?', [doc, f.id, req.user.id]);
        }
        let origine = '';
        try { origine = (JSON.parse(f.meta || '{}') || {}).fichier || ''; } catch (e) { origine = ''; }
        const { nomLisible } = require('./opds.controller');
        const docs = [doc, ...[nomLisible(f.title, f.type), origine, f.chemin, f.filename].filter(Boolean).map(ko.md5Nom)].filter(Boolean);
        const [rows] = await pool.query(
            'SELECT progress, device, updated_at FROM koreader_progress WHERE user_id = ? AND document IN (?) AND device_id <> ? ORDER BY updated_at DESC LIMIT 1',
            [req.user.id, docs, 'inko']);
        const r = rows[0];
        const pos = r && ko.depuisKoreader(r.progress, f.type);
        if (!pos) return res.json({ position: null });
        res.json({ position: Object.assign(pos, { at: Number(r.updated_at) * 1000 }), appareil: r.device || '' });
    } catch (e) { next(e); }
}

module.exports = { authKo, creerCompte, autorise, sante, envoyer, lire, positionFichier, positionsInko, completerEmpreintes, _fichierDe: fichierDe };
