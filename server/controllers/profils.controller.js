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
const crypto = require('crypto');
const Auth = require('./auth.controller');
const CP = require('../lib/controle-parental');

const COOKIE = 'inko_profils';
const MAX = 5;   // profils garés, en plus de l'actif

// CPT-11 : quand un profil enfant est ouvert, les profils garés sont
// « verrouillés » : en choisir un autre demande le code du profil enfant. Le
// verrou voyage avec la liste, scellé : retirer le verrou à la main casse le
// sceau, et la liste entière est alors ignorée — on ne gagne rien à y toucher.
const sceau = (jetons, v) => crypto.createHmac('sha256', SECRET).update(`cpt11|${v}|${jetons.join('|')}`).digest('base64url');

/** Les jetons garés, depuis le corps (sans cookie) ou le cookie. */
async function lireGares(req) {
    const b = req.body && req.body.jetons;
    if (Array.isArray(b)) return { jetons: b.filter((j) => typeof j === 'string' && j.length < 2048).slice(0, MAX), parCorps: true, verrou: null };
    let l = [];
    try { l = JSON.parse(req.cookies?.[COOKIE] || '[]'); } catch (e) { l = []; }
    if (l && !Array.isArray(l) && typeof l === 'object') {
        const j = Array.isArray(l.j) ? l.j.filter((x) => typeof x === 'string').slice(0, MAX) : [];
        const v = Number(l.v) || 0;
        const ok = typeof l.s === 'string' && l.s.length === 43
            && crypto.timingSafeEqual(Buffer.from(l.s), Buffer.from(sceau(j, v)));
        return ok ? { jetons: j, parCorps: false, verrou: v || null } : { jetons: [], parCorps: false, verrou: null };
    }
    // L'ancien format, un tableau sans sceau, n'est plus cru dès qu'un profil
    // enfant existe : sinon, réécrire le cookie à la main lèverait le verrou.
    if (!Array.isArray(l) || await CP.enfantsExistent()) return { jetons: [], parCorps: false, verrou: null };
    return { jetons: l.filter((j) => typeof j === 'string').slice(0, MAX), parCorps: false, verrou: null };
}
function ecrireGares(req, res, jetons, parCorps, verrou = null) {
    const l = jetons.slice(0, MAX);
    if (!parCorps) {
        const v = verrou || 0;
        if (l.length) res.cookie(COOKIE, JSON.stringify({ j: l, v, s: sceau(l, v) }), Auth.cookieOpts(req));
        else res.clearCookie(COOKIE, { path: '/' });
    }
    return parCorps ? { jetons: l } : {};
}

/** Le profil enfant qui verrouille l'appareil : l'actif s'il en est un, sinon celui du sceau s'il l'est encore. */
async function verrouDe(actifId, verrou) {
    if (actifId && await CP.de(actifId)) return actifId;
    if (verrou && await CP.de(verrou)) return verrou;
    return null;
}

/** Le compte d'un jeton encore valable, ou null. Mêmes règles que `authRequired`. */
async function compteDe(jeton) {
    let p;
    try { p = jwt.verify(jeton, SECRET); } catch (e) { return null; }
    if (!p || !p.uid || !p.jti) return null;   // un jeton d'API ou sans session ne se gare pas
    const [[u]] = await pool.query('SELECT id, username, email, avatar, photo_v, role, banned, token_version, created_at FROM users WHERE id = ?', [p.uid]);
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
const carte = async (u, actuel) => ({ id: u.id, username: u.username, avatar: Auth.publicUser(u).avatar, photo: Auth.publicUser(u).photo, actuel, enfant: !!(await CP.de(u.id)) });

async function actif(req) {
    const j = Auth.jetonPresente(req);
    const u = j ? await compteDe(j) : null;
    return u ? { jeton: j, u } : null;
}

/** POST /auth/profils — les profils ouverts sur cet appareil. */
async function liste(req, res, next) {
    try {
        const { jetons, parCorps, verrou } = await lireGares(req);
        const a = await actif(req);
        const gares = await nettoyer(jetons, a && a.u.id);
        const v = await verrouDe(a && a.u.id, verrou);
        res.json({
            localMode: Auth.localModeEnabled(),
            profils: await Promise.all([...(a ? [carte(a.u, true)] : []), ...gares.map((g) => carte(g.u, false))]),
            verrou: !!v,
            ...ecrireGares(req, res, gares.map((g) => g.jeton), parCorps, v),
        });
    } catch (e) { next(e); }
}

/** POST /auth/profils/garder — met le compte actif de côté, pour en ouvrir un autre. */
async function garder(req, res, next) {
    try {
        if (Auth.localModeEnabled()) return res.status(409).json({ error: 'Les profils demandent un hub à plusieurs comptes.', code: 'MODE_LOCAL' });
        const { jetons, parCorps, verrou } = await lireGares(req);
        const a = await actif(req);
        if (!a) return res.status(401).json({ error: 'Non authentifié' });
        const gares = await nettoyer(jetons, a.u.id);
        if (gares.length >= MAX) return res.status(409).json({ error: `${MAX + 1} profils au plus sur un appareil.`, code: 'TROP_DE_PROFILS' });
        const v = await verrouDe(a.u.id, verrou);
        res.clearCookie(Auth.COOKIE_NAME, { path: '/' });
        res.clearCookie(Auth.LEGACY_COOKIE_NAME, { path: '/' });
        res.json({ ok: true, ...ecrireGares(req, res, [a.jeton, ...gares.map((g) => g.jeton)], parCorps, v) });
    } catch (e) { next(e); }
}

/** POST /auth/profils/choisir { id } — passe sur un profil garé ; l'actif est garé à sa place. */
async function choisir(req, res, next) {
    try {
        const id = Number(req.body && req.body.id);
        const { jetons, parCorps, verrou } = await lireGares(req);
        const a = await actif(req);
        const v = await verrouDe(a && a.u.id, verrou);
        if (a && a.u.id === id) return res.json({ user: Auth.publicUser(a.u), token: a.jeton, ...ecrireGares(req, res, jetons, parCorps, v) });
        const gares = await nettoyer(jetons, a && a.u.id);
        const choisi = gares.find((g) => g.u.id === id);
        if (!choisi) return res.status(404).json({ error: 'Ce profil n’est plus ouvert sur cet appareil : reconnecte-toi.', code: 'PROFIL_ABSENT' });
        // CPT-11 : quitter un profil enfant demande son code.
        if (v && v !== id && !(await require('./parental.controller').codeValide(v, req.body && req.body.code))) {
            return res.status(403).json({ error: req.body && req.body.code ? 'Code incorrect.' : 'Le code parental est demandé pour quitter ce profil.', code: 'CODE_PARENTAL' });
        }
        const suivant = await CP.de(id) ? id : null;
        const reste = gares.filter((g) => g !== choisi).map((g) => g.jeton);
        res.cookie(Auth.COOKIE_NAME, choisi.jeton, Auth.cookieOpts(req));
        res.json({ user: Auth.publicUser(choisi.u), token: choisi.jeton, ...ecrireGares(req, res, a ? [a.jeton, ...reste] : reste, parCorps, suivant) });
    } catch (e) { next(e); }
}

/** POST /auth/profils/oublier { id } — retire un profil garé de l'appareil, et ferme sa session. */
async function oublier(req, res, next) {
    try {
        const id = Number(req.body && req.body.id);
        const { jetons, parCorps, verrou } = await lireGares(req);
        const a = await actif(req);
        const gares = await nettoyer(jetons, a && a.u.id);
        const parti = gares.find((g) => g.u.id === id);
        const v = await verrouDe(a && a.u.id, verrou);
        if (parti && v && v !== id && !(await require('./parental.controller').codeValide(v, req.body && req.body.code))) {
            return res.status(403).json({ error: req.body && req.body.code ? 'Code incorrect.' : 'Le code parental est demandé pour retirer un profil.', code: 'CODE_PARENTAL' });
        }
        if (parti) {
            const p = jwt.decode(parti.jeton);
            await pool.query('UPDATE sessions SET revoked_at = NOW() WHERE id = ? AND user_id = ? AND revoked_at IS NULL', [p.jti, p.uid]);
        }
        res.json({ ok: true, ...ecrireGares(req, res, gares.filter((g) => g !== parti).map((g) => g.jeton), parCorps, v) });
    } catch (e) { next(e); }
}

/**
 * Après une connexion par mot de passe : si le compte qui entre est un profil
 * enfant, les profils déjà garés sur l'appareil se verrouillent (CPT-11).
 * Sans quoi un enfant connecté puis déconnecté retrouverait la liste ouverte.
 */
async function verrouillerSiEnfant(req, res, userId) {
    try {
        const { jetons, parCorps, verrou } = await lireGares(req);
        if (parCorps || !jetons.length) return;
        if (!(await CP.de(userId))) {
            // Un mot de passe d'adulte vient d'être tapé : le verrou tombe.
            if (verrou) ecrireGares(req, res, jetons, false, null);
            return;
        }
        if (verrou && verrou !== userId && await CP.de(verrou)) return;   // déjà verrouillé par un autre enfant
        ecrireGares(req, res, jetons, false, userId);
    } catch (e) { /* la connexion réussit quand même */ }
}

module.exports = { liste, garder, choisir, oublier, verrouillerSiEnfant, MAX, _sceau: sceau };
