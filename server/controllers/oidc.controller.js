// ============================================================
// controllers/oidc.controller.js — CPT-17
// ------------------------------------------------------------
// GET/PUT/DELETE /api/app/oidc      — régler le fournisseur (administrateur)
// POST   /api/auth/oidc/depart      — où envoyer le navigateur pour se connecter
// GET    /api/auth/oidc/retour      — le fournisseur renvoie ici
// POST   /api/auth/oidc/terminer    — ouvre la session (ou demande le second code)
// GET    /api/me/oidc               — mon compte est-il relié ?
// POST   /api/me/oidc/lier          — relier mon compte
// DELETE /api/me/oidc               — le délier
//
// Le retour ne donne jamais de session dans l'adresse : il range le résultat
// côté hub, et la page le réclame avec son cookie. Ainsi le code de double
// authentification (CPT-12) reste demandé, et rien de secret n'est dans
// l'historique du navigateur.
// ============================================================
'use strict';
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { pool } = require('../config/db');
const { sign } = require('../middleware/auth');
const journal = require('../lib/journal-connexions');
const O = require('../lib/oidc');
const Auth = require('./auth.controller');

const COOKIE = 'inko_oidc';
const cookie = (req) => { const { maxAge: _m, ...o } = Auth.cookieOpts(req); return { ...o, path: '/api' }; };
const garde = (f) => async (req, res, next) => {
    try { await f(req, res); }
    catch (e) { if (e instanceof O.Refus) return res.status(e.statut).json({ error: e.message, ...(e.code ? { code: e.code } : {}) }); next(e); }
};

// ── Régler ───────────────────────────────────────────────────
const lire = garde(async (_req, res) => res.json(O.etat()));
const regler = garde(async (req, res) => { await O.enregistrer(req.body); res.json(O.etat()); });
const oublier = garde(async (_req, res) => { O.oublier(); res.json(O.etat()); });

// ── Partir ───────────────────────────────────────────────────
async function envoyer(req, res, plus) {
    // L'origine que dit le navigateur : derrière un relais, le hub ne sait pas toujours qu'il est en https.
    const { id, url } = await O.partir({ origine: req.headers.origin, ...plus });
    res.cookie(COOKIE, id, { ...cookie(req), maxAge: 10 * 60e3 });
    res.json({ url });
}
const depart = garde((req, res) => envoyer(req, res, { retour: req.body.retour }));
const lier = garde(async (req, res) => {
    // Même règle que pour une clé d'accès : c'est une nouvelle porte du compte.
    if (!(await require('./cles-acces.controller').confirme(req))) {
        const saisi = !!req.body.motDePasse;
        throw Object.assign(new O.Refus(saisi ? 'Mot de passe incorrect' : 'Confirme ton mot de passe pour relier ce compte.', 403), { code: saisi ? 'MOT_DE_PASSE_FAUX' : 'MOT_DE_PASSE_REQUIS' });
    }
    await envoyer(req, res, { userId: req.user.id });
});

// ── Revenir ──────────────────────────────────────────────────
async function creerCompte(i) {
    // Un pseudo suit les règles de l'inscription, et ne prend pas celui d'un autre.
    const base = i.nom.normalize('NFC').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 28);
    const pseudo = base.length >= 2 ? base : 'Lecteur';
    const hash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
    for (let n = 1; n <= 50; n++) {
        const nom = n === 1 ? pseudo : `${pseudo} ${n}`;
        try {
            const [r] = await pool.query('INSERT INTO users (username, email, password_hash, avatar) VALUES (?, ?, ?, ?)', [nom, i.email, hash, nom[0].toUpperCase()]);
            await Auth.profilPrive(r.insertId);
            await Auth.promouvoirSiPremier(r.insertId);
            return r.insertId;
        } catch (e) {
            if (e.code !== 'ER_DUP_ENTRY') throw e;
            if (!/username/.test(e.message)) return null;   // l'adresse vient d'être prise : on la relira
        }
    }
    throw new O.Refus('Ce nom d’utilisateur est déjà pris sur ce hub.', 409);
}
const noterLien = (i, uid) => pool.query('INSERT INTO identites_oidc (emetteur, sujet, user_id, email) VALUES (?, ?, ?, ?)', [i.emetteur, i.sujet, uid, i.email || null]);

/** Une nouvelle porte du compte : si ce n'est pas toi, c'est ici que tu l'apprends. */
const prevenir = (i, uid) => require('../lib/notify').createNotification(uid, {
    type: 'cle_acces', title: `Ton compte est relié à ${i.fournisseur}`,
    body: `${i.email || i.nom}. Si ce n’est pas toi, retire ce lien et change ton mot de passe.`, link: '/parametres.html#cardOidc',
});

/** Le compte Inko de cette identité : relié, retrouvé par l'adresse, ou créé. */
async function compteDe(i) {
    const [[l]] = await pool.query('SELECT user_id FROM identites_oidc WHERE emetteur = ? AND sujet = ?', [i.emetteur, i.sujet]);
    if (l) return l.user_id;
    if (!/^[^\s@]+@[^\s@]+$/.test(i.email)) throw new O.Refus(`${i.fournisseur} n’a pas donné d’adresse e-mail. Autorise la portée « email » pour Inko.`, 403);
    const [[deja]] = await pool.query('SELECT id FROM users WHERE email = ?', [i.email]);
    if (deja) {
        // Une adresse non vérifiée ouvrirait le compte de quelqu'un d'autre.
        if (!i.emailVerifie) throw new O.Refus(`Un compte existe déjà ici avec cette adresse, et ${i.fournisseur} ne dit pas l’avoir vérifiée. Connecte-toi avec ton mot de passe, puis relie le compte dans Paramètres.`, 409);
        await noterLien(i, deja.id);
        await prevenir(i, deja.id);
        return deja.id;
    }
    if (!i.creer) throw new O.Refus('Tu n’as pas encore de compte sur ce hub. Demande à la personne qui l’administre de t’en créer un.', 403);
    const uid = await creerCompte(i);
    if (!uid) return compteDe(i);
    await noterLien(i, uid);
    return uid;
}

async function relier(i, uid) {
    const [[l]] = await pool.query('SELECT user_id FROM identites_oidc WHERE emetteur = ? AND sujet = ?', [i.emetteur, i.sujet]);
    if (l && l.user_id !== uid) throw new O.Refus(`Ce compte ${i.fournisseur} ouvre déjà un autre compte Inko.`, 409);
    if (l) return;
    await noterLien(i, uid);
    await prevenir(i, uid);
}

async function retour(req, res) {
    const id = req.cookies && req.cookies[COOKIE], d = O.lireDepart(id);
    const q = (k) => (typeof req.query[k] === 'string' ? req.query[k].slice(0, 4096) : '');
    let relie = false;
    if (d) {
        relie = !!d.userId;
        try {
            const i = await O.identite(d, { code: q('code'), state: q('state'), error: q('error') });
            if (relie) await relier(i, d.userId); else d.compte = await compteDe(i);
            d.fait = true;
        } catch (e) {
            if (!(e instanceof O.Refus)) console.error('[oidc] retour impossible :', e);
            d.refus = e instanceof O.Refus ? { statut: e.statut, error: e.message } : { statut: 500, error: 'La connexion n’a pas abouti. Réessaie.' };
        }
    }
    res.set('Cache-Control', 'no-store');
    res.redirect(302, relie ? '/parametres.html?oidc=fini#cardOidc' : `/connexion.html?oidc=fini${d && d.retour ? '&retour=' + encodeURIComponent(d.retour) : ''}`);
}

const terminer = garde(async (req, res) => {
    const id = req.cookies && req.cookies[COOKIE], d = O.lireDepart(id);
    const clore = () => { O.finir(id); res.clearCookie(COOKIE, cookie(req)); };
    if (!d || (!d.fait && !d.refus)) { clore(); throw new O.Refus('Cette connexion a expiré. Recommence.'); }
    if (d.refus) { clore(); return res.status(d.refus.statut).json({ error: d.refus.error }); }
    if (d.userId) { clore(); return res.json({ relie: true }); }
    const [[user]] = await pool.query('SELECT * FROM users WHERE id = ?', [d.compte]);
    if (!user) { clore(); throw new O.Refus('Ce compte n’existe plus.', 404); }
    if (user.banned) { clore(); return res.status(403).json({ error: 'Compte suspendu', code: 'BANNED' }); }
    // CPT-12 : même règle qu'avec le mot de passe. Le départ reste ouvert le temps du code.
    const refus = await require('../lib/double-auth').aLaConnexion(pool, user, req.body.code);
    if (refus) {
        if (refus.corps.code === 'TOTP_INVALIDE') await journal.noter(user.id, req, { methode: 'code-2fa', reussie: false });
        return res.status(refus.statut).json(refus.corps);
    }
    clore();
    await pool.query('UPDATE identites_oidc SET utilisee_le = NOW() WHERE user_id = ? AND emetteur = ?', [user.id, (O.config() || {}).emetteur || '']);
    const token = await sign(user, req);
    await journal.noter(user.id, req, { methode: 'oidc' });
    res.cookie(Auth.COOKIE_NAME, token, Auth.cookieOpts(req));
    await require('./profils.controller').verrouillerSiEnfant(req, res, user.id);   // CPT-11
    res.json({ user: Auth.publicUser(user), token });
});

// ── Mon compte ───────────────────────────────────────────────
const mien = garde(async (req, res) => {
    const c = O.config();
    if (!c) return res.json({ actif: false });
    const [[l]] = await pool.query('SELECT email, created_at, utilisee_le FROM identites_oidc WHERE user_id = ? AND emetteur = ? ORDER BY created_at LIMIT 1', [req.user.id, c.emetteur]);
    res.json({ actif: true, nom: O.nomDe(c), lien: l ? { email: l.email, depuis: l.created_at, utiliseLe: l.utilisee_le } : null });
});
const delier = garde(async (req, res) => {
    const [r] = await pool.query('DELETE FROM identites_oidc WHERE user_id = ?', [req.user.id]);
    if (!r.affectedRows) throw new O.Refus('Ce compte n’est relié à rien.', 404);
    res.json({ ok: true });
});

module.exports = { lire, regler, oublier, depart, retour, terminer, mien, lier, delier };
