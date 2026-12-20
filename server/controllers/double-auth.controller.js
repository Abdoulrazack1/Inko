// ============================================================
// controllers/double-auth.controller.js — CPT-12
// ------------------------------------------------------------
// GET  /api/me/2fa              — actif ? combien de codes de secours restent
// POST /api/me/2fa/preparer     — un secret neuf (pas encore actif) et son QR
// POST /api/me/2fa/activer      — le premier code juste active, et donne les codes de secours
// POST /api/me/2fa/secours      — dix nouveaux codes (un code juste requis)
// POST /api/me/2fa/desactiver   — un code juste requis
// DELETE /api/admin/users/:id/2fa — l'administrateur retire la double authentification d'un compte
// ============================================================
'use strict';
const { pool } = require('../config/db');
const T = require('../lib/totp');
const C = require('../lib/crypto');
const D = require('../lib/double-auth');

const moi = async (id) => (await pool.query('SELECT * FROM users WHERE id = ?', [id]))[0][0];

async function lire(req, res, next) {
    try { res.json(D.etat(await moi(req.user.id))); } catch (e) { next(e); }
}

async function preparer(req, res, next) {
    try {
        const u = await moi(req.user.id);
        if (u.totp_actif) return res.status(409).json({ error: 'La double authentification est déjà active.' });
        const secret = T.secretNeuf();
        await pool.query('UPDATE users SET totp_secret = ?, totp_pas = NULL WHERE id = ?', [C.encrypt(secret), u.id]);
        res.json({ secret, uri: T.uri(secret, u.username) });
    } catch (e) { next(e); }
}

async function activer(req, res, next) {
    try {
        const u = await moi(req.user.id);
        if (u.totp_actif) return res.status(409).json({ error: 'La double authentification est déjà active.' });
        const secret = C.decrypt(u.totp_secret);
        if (!secret) return res.status(400).json({ error: 'Commence par afficher le QR code.' });
        const pas = T.verifier(secret, req.body.code);
        if (pas == null) return res.status(400).json({ error: 'Ce code ne convient pas. Vérifie l’heure du téléphone.', code: 'TOTP_INVALIDE' });
        const s = T.codesSecours();
        await pool.query('UPDATE users SET totp_actif = 1, totp_pas = ?, totp_secours = ? WHERE id = ?', [pas, JSON.stringify(s.empreintes), u.id]);
        res.json({ actif: true, codes: s.codes });
    } catch (e) { next(e); }
}

async function nouveauxSecours(req, res, next) {
    try {
        const u = await moi(req.user.id);
        if (!u.totp_actif) return res.status(409).json({ error: 'La double authentification n’est pas active.' });
        if (!(await D.controler(pool, u, req.body.code))) return res.status(400).json({ error: 'Ce code ne convient pas.', code: 'TOTP_INVALIDE' });
        const s = T.codesSecours();
        await pool.query('UPDATE users SET totp_secours = ? WHERE id = ?', [JSON.stringify(s.empreintes), u.id]);
        res.json({ codes: s.codes });
    } catch (e) { next(e); }
}

async function desactiver(req, res, next) {
    try {
        const u = await moi(req.user.id);
        if (!u.totp_actif) return res.json({ actif: false });
        if (!(await D.controler(pool, u, req.body.code))) return res.status(400).json({ error: 'Ce code ne convient pas.', code: 'TOTP_INVALIDE' });
        await pool.query('UPDATE users SET totp_actif = 0, totp_secret = NULL, totp_pas = NULL, totp_secours = NULL WHERE id = ?', [u.id]);
        res.json({ actif: false });
    } catch (e) { next(e); }
}

// Le téléphone perdu ET les codes de secours égarés : seul l'administrateur
// peut rouvrir la porte.
async function retirerParAdmin(req, res, next) {
    try {
        const id = parseInt(req.params.id, 10);
        const [r] = await pool.query('UPDATE users SET totp_actif = 0, totp_secret = NULL, totp_pas = NULL, totp_secours = NULL WHERE id = ?', [id]);
        if (!r.affectedRows) return res.status(404).json({ error: 'Compte introuvable' });
        res.json({ ok: true });
    } catch (e) { next(e); }
}

module.exports = { lire, preparer, activer, nouveauxSecours, desactiver, retirerParAdmin };
