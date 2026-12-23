// ============================================================
// controllers/cles-acces.controller.js — CPT-13
// ------------------------------------------------------------
// GET    /api/me/cles-acces            — mes clés
// POST   /api/me/cles-acces/options    — un défi pour en créer une
// POST   /api/me/cles-acces            — la clé créée par l'appareil
// PUT    /api/me/cles-acces/:id        — la renommer
// DELETE /api/me/cles-acces/:id        — la retirer
// POST   /api/auth/cle-acces/options   — un défi pour se connecter
// POST   /api/auth/cle-acces           — la réponse signée : ouvre la session
// ============================================================
'use strict';
const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');
const { sign } = require('../middleware/auth');
const { estLocale } = require('../lib/reseau');
const journal = require('../lib/journal-connexions');
const K = require('../lib/cles-acces');
const Auth = require('./auth.controller');

const FRAICHE_MIN = 15;
const idCompte = (id) => Buffer.from(`inko:${id}`).toString('base64url');
const publique = (c) => ({ id: c.id, nom: c.nom, domaine: c.domaine, synchronisee: !!c.synchronisee, ajouteeLe: c.created_at, utiliseeLe: c.utilisee_le });

async function lister(req, res, next) {
    try {
        const [l] = await pool.query('SELECT * FROM cles_acces WHERE user_id = ? ORDER BY created_at DESC, id', [req.user.id]);
        res.json({ cles: l.map(publique) });
    } catch (e) { next(e); }
}

// Une clé ouvre le compte pour de bon : un onglet laissé ouvert, ou un jeton
// volé, ne doit pas suffire à en poser une. Il faut le mot de passe, une
// connexion toute récente, ou être devant l'ordinateur qui héberge Inko.
async function confirme(req) {
    if (Auth.localModeEnabled() && estLocale(req)) return true;
    const mdp = req.body && req.body.motDePasse;
    if (mdp) {
        const [[u]] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
        return !!u && bcrypt.compare(mdp, u.password_hash);
    }
    if (!req.sessionId) return false;
    const [[s]] = await pool.query('SELECT 1 AS ok FROM sessions WHERE id = ? AND user_id = ? AND created_at > NOW() - INTERVAL ? MINUTE', [req.sessionId, req.user.id, FRAICHE_MIN]);
    return !!s;
}

async function optionsCreation(req, res, next) {
    try {
        if (!(await confirme(req))) {
            const saisi = !!(req.body && req.body.motDePasse);
            return res.status(403).json(saisi
                ? { error: 'Mot de passe incorrect', code: 'MOT_DE_PASSE_FAUX' }
                : { error: 'Confirme ton mot de passe pour ajouter une clé.', code: 'MOT_DE_PASSE_REQUIS' });
        }
        const [l] = await pool.query('SELECT id, transports FROM cles_acces WHERE user_id = ?', [req.user.id]);
        if (l.length >= K.MAX_PAR_COMPTE) return res.status(409).json({ error: 'Tu as déjà beaucoup de clés d’accès : retires-en une d’abord.' });
        res.json({
            challenge: K.nouveauDefi('creer', req.user.id),
            user: { id: idCompte(req.user.id), name: req.user.username, displayName: req.user.username },
            algorithmes: Object.keys(K.ALGOS).map(Number),
            exclure: l.map((c) => ({ id: c.id, transports: c.transports ? c.transports.split(',') : [] })),
            timeout: K.DUREE_DEFI,
        });
    } catch (e) { next(e); }
}

async function creer(req, res, next) {
    try {
        const b = req.body;
        let v;
        try { v = K.verifierCreation(b, { userId: req.user.id, origine: req.headers.origin }); } catch (e) {
            if (!(e instanceof K.Refus)) throw e;
            console.warn('[cles-acces] création refusée :', e.message);
            return res.status(400).json({ error: 'Cette clé n’a pas pu être vérifiée. Réessaie.', code: 'CLE_REFUSEE' });
        }
        const nom = String(b.nom || '').trim().slice(0, 80) || v.gestionnaire || Auth.decrireAppareil(req.headers['user-agent']);
        const transports = (b.transports || []).filter((t) => /^[a-z-]{2,20}$/.test(t)).join(',').slice(0, 120) || null;
        try {
            await pool.query('INSERT INTO cles_acces (id, user_id, nom, domaine, cle_publique, algorithme, compteur, synchronisee, transports) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [v.id, req.user.id, nom, v.domaine, b.clePublique, b.algorithme, v.compteur, v.synchronisee ? 1 : 0, transports]);
        } catch (e) {
            if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Cette clé est déjà enregistrée.' });
            throw e;
        }
        // Si ce n'est pas toi, c'est ici que tu l'apprends.
        await require('../lib/notify').createNotification(req.user.id, {
            type: 'cle_acces', title: 'Une clé d’accès a été ajoutée à ton compte',
            body: `${nom} · ${v.domaine}. Si ce n’est pas toi, retire-la et change ton mot de passe.`, link: '/parametres.html#cardClesAcces',
        });
        const [[c]] = await pool.query('SELECT * FROM cles_acces WHERE id = ?', [v.id]);
        res.status(201).json(publique(c));
    } catch (e) { next(e); }
}

async function renommer(req, res, next) {
    try {
        const nom = String(req.body.nom).trim();
        if (!nom) return res.status(400).json({ error: 'Donne un nom à cette clé.' });
        const [r] = await pool.query('UPDATE cles_acces SET nom = ? WHERE id = ? AND user_id = ?', [nom, req.params.id, req.user.id]);
        if (!r.affectedRows) return res.status(404).json({ error: 'Clé introuvable' });
        res.json({ ok: true });
    } catch (e) { next(e); }
}

async function retirer(req, res, next) {
    try {
        const [r] = await pool.query('DELETE FROM cles_acces WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
        if (!r.affectedRows) return res.status(404).json({ error: 'Clé introuvable' });
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// ── Se connecter ────────────────────────────────────────────
// Aucun compte n'est nommé : c'est l'appareil qui propose ses clés.
function optionsConnexion(_req, res) {
    res.json({ challenge: K.nouveauDefi('entrer'), timeout: K.DUREE_DEFI });
}

async function entrer(req, res, next) {
    try {
        const b = req.body;
        const refus = { error: 'Cette clé d’accès n’ouvre aucun compte ici. Connecte-toi avec ton mot de passe.', code: 'CLE_INCONNUE' };
        const [[cle]] = await pool.query('SELECT * FROM cles_acces WHERE id = ?', [b.id]);
        if (!cle || (b.userHandle && b.userHandle !== idCompte(cle.user_id))) return res.status(401).json(refus);
        let v;
        try { v = K.verifierConnexion(b, cle); } catch (e) {
            if (!(e instanceof K.Refus)) throw e;
            console.warn('[cles-acces] connexion refusée :', e.message);
            await journal.noter(cle.user_id, req, { methode: 'cle-acces', reussie: false });
            return res.status(401).json({ error: 'La clé d’accès n’a pas pu être vérifiée. Réessaie, ou connecte-toi avec ton mot de passe.', code: 'CLE_REFUSEE' });
        }
        const [[user]] = await pool.query('SELECT * FROM users WHERE id = ?', [cle.user_id]);
        if (user.banned) return res.status(403).json({ error: 'Compte suspendu', code: 'BANNED' });
        await pool.query('UPDATE cles_acces SET compteur = ?, utilisee_le = NOW() WHERE id = ?', [v.compteur, cle.id]);
        // Pas de code en plus (CPT-12) : l'appareil ET la personne viennent d'être reconnus.
        const token = await sign(user, req);
        await journal.noter(user.id, req, { methode: 'cle-acces' });
        res.cookie(Auth.COOKIE_NAME, token, Auth.cookieOpts(req));
        await require('./profils.controller').verrouillerSiEnfant(req, res, user.id);   // CPT-11
        res.json({ user: Auth.publicUser(user), token });
    } catch (e) { next(e); }
}

/** Y a-t-il au moins une clé sur ce hub ? L'écran de connexion n'en parle que si oui. */
async function enService() {
    try { const [[r]] = await pool.query('SELECT 1 AS ok FROM cles_acces LIMIT 1'); return !!r; } catch (e) { return false; }
}

module.exports = { lister, optionsCreation, creer, renommer, retirer, optionsConnexion, entrer, enService, confirme };
