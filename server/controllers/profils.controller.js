// controllers/profils.controller.js — « Qui lit ? » sur un appareil partagé (CPT-08)
//
// Plusieurs comptes restent ouverts sur le même appareil ; un seul est actif.
// Les autres sessions sont « garées » dans un second cookie httpOnly,
// `inko_profils` : leurs jetons ne passent jamais par le JavaScript de la
// page, comme celui du compte actif (SEC-06).
//
// L'application Android et un front servi sur une autre origine n'ont pas de
// cookie : ils gardent déjà leur jeton dans le stockage local (PERSIST_TOKEN
// dans api.js). Ils envoient alors les jetons garés dans le corps (`jetons`)
// et reçoivent la liste mise à jour en retour.
//
// Changer de profil ne demande pas de mot de passe : c'est le principe d'un
// appareil partagé. Le verrou de l'application (CPT-09) protège l'appareil.
'use strict';
const jwt = require('jsonwebtoken');
const SECRET = require('../lib/secret');
const { pool } = require('../config/db');
const Auth = require('./auth.controller');

const COOKIE = 'inko_profils';
const MAX = 5;   // profils garés, en plus de l'actif

/** Les jetons garés, depuis le corps (sans cookie) ou le cookie. */
function lireGares(req) {
    const b = req.body && req.body.jetons;
    if (Array.isArray(b)) return { jetons: b.filter((j) => typeof j === 'string' && j.length < 2048).slice(0, MAX), parCorps: true };
    let l = [];
    try { l = JSON.parse(req.cookies?.[COOKIE] || '[]'); } catch (e) { l = []; }
    return { jetons: Array.isArray(l) ? l.filter((j) => typeof j === 'string').slice(0, MAX) : [], parCorps: false };
}
function ecrireGares(req, res, jetons, parCorps) {
    const l = jetons.slice(0, MAX);
    if (!parCorps) {
        if (l.length) res.cookie(COOKIE, JSON.stringify(l), Auth.cookieOpts(req));
        else res.clearCookie(COOKIE, { path: '/' });
    }
    return parCorps ? { jetons: l } : {};
}

/** Le compte d'un jeton encore valable, ou null. Mêmes règles que `authRequired`. */
async function compteDe(jeton) {
    let p;
    try { p = jwt.verify(jeton, SECRET); } catch (e) { return null; }
    if (!p || !p.uid || !p.jti) return null;   // un jeton d'API ou sans session ne se gare pas
    const [[u]] = await pool.query('SELECT id, username, email, avatar, role, banned, token_version, created_at FROM users WHERE id = ?', [p.uid]);
    if (!u || u.banned || (p.tv || 0) !== (u.token_version || 0)) return null;
    const [[s]] = await pool.query(
        `SELECT s.id FROM sessions s LEFT JOIN devices d ON d.id = s.device_id
          WHERE s.id = ? AND s.user_id = ? AND s.revoked_at IS NULL
            AND (s.expires_at IS NULL OR s.expires_at > NOW())
            AND (s.device_id IS NULL OR d.revoked_at IS NULL)`, [p.jti, u.id]);
    return s ? u : null;
}

/** Garés valables, sans doublon ni le compte actif. */
async function nettoyer(jetons, actifId) {
    const vus = new Set(actifId ? [actifId] : []);
    const out = [];
    for (const j of jetons) {
        const u = await compteDe(j);
        if (!u || vus.has(u.id)) continue;
        vus.add(u.id);
        out.push({ jeton: j, u });
    }
    return out;
}
const carte = (u, actuel) => ({ id: u.id, username: u.username, avatar: Auth.publicUser(u).avatar, actuel });

async function actif(req) {
    const j = Auth.jetonPresente(req);
    const u = j ? await compteDe(j) : null;
    return u ? { jeton: j, u } : null;
}

/** POST /auth/profils — les profils ouverts sur cet appareil. */
async function liste(req, res, next) {
    try {
        const { jetons, parCorps } = lireGares(req);
        const a = await actif(req);
        const gares = await nettoyer(jetons, a && a.u.id);
        res.json({
            localMode: Auth.localModeEnabled(),
            profils: [...(a ? [carte(a.u, true)] : []), ...gares.map((g) => carte(g.u, false))],
            ...ecrireGares(req, res, gares.map((g) => g.jeton), parCorps),
        });
    } catch (e) { next(e); }
}

/** POST /auth/profils/garder — met le compte actif de côté, pour en ouvrir un autre. */
async function garder(req, res, next) {
    try {
        if (Auth.localModeEnabled()) return res.status(409).json({ error: 'Les profils demandent un hub à plusieurs comptes.', code: 'MODE_LOCAL' });
        const { jetons, parCorps } = lireGares(req);
        const a = await actif(req);
        if (!a) return res.status(401).json({ error: 'Non authentifié' });
        const gares = await nettoyer(jetons, a.u.id);
        if (gares.length >= MAX) return res.status(409).json({ error: `${MAX + 1} profils au plus sur un appareil.`, code: 'TROP_DE_PROFILS' });
        res.clearCookie(Auth.COOKIE_NAME, { path: '/' });
        res.clearCookie(Auth.LEGACY_COOKIE_NAME, { path: '/' });
        res.json({ ok: true, ...ecrireGares(req, res, [a.jeton, ...gares.map((g) => g.jeton)], parCorps) });
    } catch (e) { next(e); }
}

/** POST /auth/profils/choisir { id } — passe sur un profil garé ; l'actif est garé à sa place. */
async function choisir(req, res, next) {
    try {
        const id = Number(req.body && req.body.id);
        const { jetons, parCorps } = lireGares(req);
        const a = await actif(req);
        if (a && a.u.id === id) return res.json({ user: Auth.publicUser(a.u), token: a.jeton, ...ecrireGares(req, res, jetons, parCorps) });
        const gares = await nettoyer(jetons, a && a.u.id);
        const choisi = gares.find((g) => g.u.id === id);
        if (!choisi) return res.status(404).json({ error: 'Ce profil n’est plus ouvert sur cet appareil : reconnecte-toi.', code: 'PROFIL_ABSENT' });
        const reste = gares.filter((g) => g !== choisi).map((g) => g.jeton);
        res.cookie(Auth.COOKIE_NAME, choisi.jeton, Auth.cookieOpts(req));
        res.json({ user: Auth.publicUser(choisi.u), token: choisi.jeton, ...ecrireGares(req, res, a ? [a.jeton, ...reste] : reste, parCorps) });
    } catch (e) { next(e); }
}

/** POST /auth/profils/oublier { id } — retire un profil garé de l'appareil, et ferme sa session. */
async function oublier(req, res, next) {
    try {
        const id = Number(req.body && req.body.id);
        const { jetons, parCorps } = lireGares(req);
        const a = await actif(req);
        const gares = await nettoyer(jetons, a && a.u.id);
        const parti = gares.find((g) => g.u.id === id);
        if (parti) {
            const p = jwt.decode(parti.jeton);
            await pool.query('UPDATE sessions SET revoked_at = NOW() WHERE id = ? AND user_id = ? AND revoked_at IS NULL', [p.jti, p.uid]);
        }
        res.json({ ok: true, ...ecrireGares(req, res, gares.filter((g) => g !== parti).map((g) => g.jeton), parCorps) });
    } catch (e) { next(e); }
}

module.exports = { liste, garder, choisir, oublier, MAX };
