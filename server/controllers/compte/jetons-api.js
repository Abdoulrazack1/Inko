// controllers/compte/jetons-api.js — jetons d'API personnels (INT-03)
// Créés et révoqués depuis l'application, avec une session ordinaire : un
// jeton ne peut ni en créer, ni en lister, ni en révoquer (auth.js le refuse
// avant d'arriver ici).
'use strict';
const crypto = require('crypto');
const { pool } = require('../../config/db');
const { PREFIXE_JETON_API, empreinteJeton } = require('../../middleware/auth');

const PORTEES = ['lecture', 'ecriture'];
const DUREES = [7, 30, 90, 365];   // jours ; null = sans échéance
const MAX_PAR_COMPTE = 20;

/** Valide la demande de création. Pure, testée. */
function lireDemande(corps) {
    const b = corps && typeof corps === 'object' ? corps : {};
    const nom = String(b.nom ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!nom) return { erreur: 'Donne un nom au jeton : à quoi il sert.' };
    const portee = PORTEES.includes(b.portee) ? b.portee : null;
    if (!portee) return { erreur: 'Portée inconnue : « lecture » ou « ecriture ».' };
    let jours = null;
    if (b.jours !== null && b.jours !== undefined && b.jours !== '') {
        jours = Number(b.jours);
        if (!DUREES.includes(jours)) return { erreur: 'Durée inconnue : 7, 30, 90 ou 365 jours, ou sans échéance.' };
    }
    return { nom, portee, jours };
}

const ligne = (r) => ({
    id: r.id, nom: r.nom, portee: r.portee,
    expireLe: r.expires_at, creeLe: r.created_at, utiliseLe: r.last_used_at,
    expire: !!(r.expires_at && new Date(r.expires_at) <= new Date()),
});

// GET /me/api-tokens
async function lister(req, res, next) {
    try {
        const [rows] = await pool.query(
            'SELECT id, nom, portee, expires_at, created_at, last_used_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC, id DESC',
            [req.user.id]);
        res.json(rows.map(ligne));
    } catch (e) { next(e); }
}

// POST /me/api-tokens — le jeton est rendu UNE seule fois.
async function creer(req, res, next) {
    try {
        const d = lireDemande(req.body);
        if (d.erreur) return res.status(400).json({ error: d.erreur });
        const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM api_tokens WHERE user_id = ?', [req.user.id]);
        if (Number(n.n) >= MAX_PAR_COMPTE) {
            return res.status(409).json({ error: `${MAX_PAR_COMPTE} jetons au plus : révoque ceux qui ne servent plus.` });
        }
        const jeton = PREFIXE_JETON_API + crypto.randomBytes(24).toString('base64url');
        const expire = d.jours ? new Date(Date.now() + d.jours * 86400000) : null;
        const [r] = await pool.query(
            'INSERT INTO api_tokens (user_id, nom, token_hash, portee, expires_at) VALUES (?, ?, ?, ?, ?)',
            [req.user.id, d.nom, empreinteJeton(jeton), d.portee, expire]);
        const [[row]] = await pool.query(
            'SELECT id, nom, portee, expires_at, created_at, last_used_at FROM api_tokens WHERE id = ?', [r.insertId]);
        res.status(201).json({ ...ligne(row), jeton });
    } catch (e) { next(e); }
}

// DELETE /me/api-tokens/:id — l'appel suivant avec ce jeton reçoit 401.
async function revoquer(req, res, next) {
    try {
        const id = parseInt(req.params.id, 10);
        if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Identifiant invalide' });
        const [r] = await pool.query('DELETE FROM api_tokens WHERE id = ? AND user_id = ?', [id, req.user.id]);
        if (!r.affectedRows) return res.status(404).json({ error: 'Jeton introuvable' });
        res.json({ ok: true });
    } catch (e) { next(e); }
}

module.exports = { lister, creer, revoquer, lireDemande, PORTEES, DUREES };
