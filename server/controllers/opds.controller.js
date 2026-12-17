// ============================================================
// opds.controller.js — FEA-28 : les fichiers importés, lus depuis une liseuse
// ------------------------------------------------------------
// KOReader, Moon+ Reader, Librera, Panels… parlent OPDS : un flux Atom qui
// liste des livres et dit où les télécharger. Inko gardait les EPUB, CBZ et
// PDF importés (local_imports) sans qu'aucune liseuse puisse les atteindre :
// il fallait les recopier à la main sur l'appareil.
//
// ── Un JETON dédié, jamais le mot de passe ──────────────────
// Une liseuse s'authentifie en HTTP Basic, et garde ses identifiants en clair
// dans sa configuration. Y mettre le mot de passe du compte le confierait à
// un appareil qu'on prête, qu'on perd, qu'on revend. On lui donne donc un
// jeton à part :
//   · créé depuis Paramètres, montré UNE seule fois, stocké en empreinte ;
//   · révocable seul, sans toucher au compte ni aux autres appareils ;
//   · il n'ouvre QUE ce flux en lecture — aucune autre route ne l'accepte.
// Le nom d'utilisateur demandé par la liseuse doit être celui du compte (ou
// son e-mail) : un jeton recopié ailleurs ne suffit pas seul.
//
// Le jeton est exclu des exports et sauvegardes (lib/compte-donnees.js) :
// c'est un secret de CETTE installation.
// ============================================================
'use strict';
const crypto = require('crypto');
const fs     = require('fs');
const { pool } = require('../config/db');
const { adressesLocales } = require('./devices.controller');

const MIME = {
    epub: 'application/epub+zip',
    cbz:  'application/vnd.comicbook+zip',
    pdf:  'application/pdf',
};
const EXT = { epub: '.epub', cbz: '.cbz', pdf: '.pdf' };
const FLUX = 'application/atom+xml;profile=opds-catalog;kind=acquisition';

const empreinte = (jeton) => crypto.createHash('sha256').update(String(jeton)).digest('hex');
const xml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const iso = (d) => { const t = new Date(d); return Number.isNaN(t.getTime()) ? new Date(0).toISOString() : t.toISOString(); };

// ── Gestion de l'accès, depuis l'application (session ordinaire) ──

// Les adresses à donner à la liseuse : celles du hub sur le réseau local.
// Jamais 127.0.0.1, qui désignerait la liseuse elle-même — même règle que le
// QR d'appairage (devices.controller.js).
function liens(req) {
    const port = req.socket?.localPort || process.env.PORT || 8088;
    return adressesLocales().map(a => `http://${a}:${port}/api/opds`);
}

// GET /me/opds — l'accès est-il ouvert, et a-t-il servi ?
async function etat(req, res, next) {
    try {
        const [[row]] = await pool.query(
            'SELECT created_at, last_used_at, kosync_hash FROM opds_access WHERE user_id = ?', [req.user.id]);
        res.json({
            actif: !!row,
            koreader: !!(row && row.kosync_hash),   // INT-02 : un jeton d'avant ne sert pas à la synchronisation
            creeLe: row ? row.created_at : null,
            utiliseLe: row ? row.last_used_at : null,
            utilisateur: req.user.username,
            liens: liens(req),
        });
    } catch (e) { next(e); }
}

// POST /me/opds — crée (ou remplace) le jeton, rendu UNE seule fois.
async function creer(req, res, next) {
    try {
        const jeton = crypto.randomBytes(24).toString('base64url');   // 192 bits
        // INT-02 : le même jeton sert de mot de passe à la synchronisation
        // KOReader, qui n'envoie que son MD5 : on en garde l'empreinte aussi.
        await pool.query(
            `INSERT INTO opds_access (user_id, token_hash, kosync_hash) VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE token_hash = VALUES(token_hash), kosync_hash = VALUES(kosync_hash), created_at = CURRENT_TIMESTAMP, last_used_at = NULL`,
            [req.user.id, empreinte(jeton), empreinte(crypto.createHash('md5').update(jeton).digest('hex'))]);
        res.status(201).json({ jeton, utilisateur: req.user.username, chemin: '/api/opds', liens: liens(req), koreader: true });
    } catch (e) { next(e); }
}

// DELETE /me/opds — ferme l'accès : la liseuse reçoit 401 dès la requête suivante.
async function revoquer(req, res, next) {
    try {
        await pool.query('DELETE FROM opds_access WHERE user_id = ?', [req.user.id]);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// ── Le flux, côté liseuse (HTTP Basic + jeton) ──

/** Décode un en-tête `Basic …` en `{ nom, jeton }`, ou `null`. Pure, testée. */
function lireBasic(entete) {
    const h = String(entete || '');
    if (!/^Basic\s+/i.test(h)) return null;
    let dec;
    try { dec = Buffer.from(h.replace(/^Basic\s+/i, ''), 'base64').toString('utf8'); } catch (e) { return null; }
    const i = dec.indexOf(':');
    if (i < 1) return null;
    const nom = dec.slice(0, i), jeton = dec.slice(i + 1);
    if (!jeton || jeton.length > 200 || nom.length > 191) return null;
    return { nom, jeton };
}

async function authOpds(req, res, next) {
    const refuser = () => {
        res.set('WWW-Authenticate', 'Basic realm="Inko OPDS", charset="UTF-8"');
        res.status(401).type('text/plain; charset=utf-8').send('Identifiants OPDS requis (Paramètres → Liseuses).');
    };
    const id = lireBasic(req.headers.authorization);
    if (!id) return refuser();
    try {
        const [[row]] = await pool.query(
            `SELECT u.id, u.username, u.email, u.banned
               FROM opds_access o JOIN users u ON u.id = o.user_id
              WHERE o.token_hash = ?`, [empreinte(id.jeton)]);
        const nom = id.nom.toLowerCase();
        if (!row || row.banned || ![row.username, row.email].some(n => n && String(n).toLowerCase() === nom)) return refuser();
        req.user = { id: row.id, username: row.username };
        pool.query('UPDATE opds_access SET last_used_at = CURRENT_TIMESTAMP WHERE user_id = ?', [row.id]).catch(() => {});
        next();
    } catch (e) { next(e); }
}

/** Le flux d'acquisition OPDS 1.2. Pure : `base` est le préfixe des liens. Testée. */
function flux({ base, utilisateur, userId, fichiers }) {
    const maj = iso(fichiers[0]?.created_at || Date.now());
    const entrees = fichiers.map(f => {
        const type = MIME[f.type];
        if (!type) return '';
        return `  <entry>
    <id>urn:inko:local:${Number(f.id)}</id>
    <title>${xml(f.title)}</title>
    <updated>${iso(f.created_at)}</updated>
    <dc:format>${type}</dc:format>
    <link rel="http://opds-spec.org/acquisition" href="${base}/fichier/${Number(f.id)}" type="${type}"${f.size ? ` length="${Number(f.size)}"` : ''}/>${f.cover ? `
    <link rel="http://opds-spec.org/image/thumbnail" href="${base}/vignette/${Number(f.id)}"/>
    <link rel="http://opds-spec.org/image" href="${base}/vignette/${Number(f.id)}"/>` : ''}
  </entry>`;
    }).filter(Boolean).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog">
  <id>urn:inko:opds:${Number(userId)}</id>
  <title>Inko — fichiers de ${xml(utilisateur)}</title>
  <updated>${maj}</updated>
  <author><name>Inko</name></author>
  <link rel="self" href="${base}/" type="${FLUX}"/>
  <link rel="start" href="${base}/" type="${FLUX}"/>
${entrees}
</feed>
`;
}

// GET /opds/ — la liste des fichiers importés
async function catalogue(req, res, next) {
    try {
        const [fichiers] = await pool.query(
            'SELECT id, title, type, size, (cover IS NOT NULL) AS cover, created_at FROM local_imports WHERE user_id = ? ORDER BY created_at DESC',
            [req.user.id]);
        res.set('Cache-Control', 'private, no-store');
        // `baseUrl` est le point de montage du routeur (/api ou /api/v1) : les
        // liens restent dans la version d'API que la liseuse a demandée.
        res.type(FLUX + '; charset=utf-8').send(flux({
            base: req.baseUrl + '/opds', utilisateur: req.user.username, userId: req.user.id, fichiers,
        }));
    } catch (e) { next(e); }
}

const idValide = (v) => /^\d{1,12}$/.test(String(v || ''));
/** Un nom de fichier lisible pour la liseuse : le titre, pas « 1733-x8f2.epub ». */
function nomLisible(titre, type) {
    const base = String(titre || 'inko').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'inko';
    return base + (EXT[type] || '');
}

// GET /opds/fichier/:id — le fichier, au propriétaire seulement
async function fichier(req, res, next) {
    try {
        if (!idValide(req.params.id)) return res.status(404).end();
        // FMT-02 : un fichier de dossier surveillé se sert depuis son dossier.
        const row = await require('./local.controller').cheminLocal(req.user.id, req.params.id);
        if (!row) return res.status(404).end();
        const fp = row.abs;
        if (!fp || !fs.existsSync(fp)) return res.status(404).end();
        res.download(fp, nomLisible(row.title, row.type), {
            headers: { 'Content-Type': MIME[row.type] || 'application/octet-stream', 'Cache-Control': 'private, max-age=86400' },
        }, (err) => { if (err && !res.headersSent) next(err); });
    } catch (e) { next(e); }
}

// GET /opds/vignette/:id — la couverture extraite à l'import (data-URI en base)
async function vignette(req, res, next) {
    try {
        if (!idValide(req.params.id)) return res.status(404).end();
        const [[row]] = await pool.query(
            'SELECT cover FROM local_imports WHERE id = ? AND user_id = ?',
            [parseInt(req.params.id, 10), req.user.id]);
        const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(row?.cover || ''));
        if (!m) return res.status(404).end();
        res.set('Cache-Control', 'private, max-age=86400');
        res.type(m[1]).send(Buffer.from(m[2], 'base64'));
    } catch (e) { next(e); }
}

module.exports = { empreinte, liens, nomLisible, etat, creer, revoquer, authOpds, catalogue, fichier, vignette, _lireBasic: lireBasic, _flux: flux, _nomLisible: nomLisible };
