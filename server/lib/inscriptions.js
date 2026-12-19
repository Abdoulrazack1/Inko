// ============================================================
// lib/inscriptions.js — qui peut créer un compte sur ce hub (CPT-05)
// ------------------------------------------------------------
// Trois modes : ouvertes (tout le monde), sur invitation (un lien à usage
// unique, créé par un administrateur), fermées. Le mode est rangé en base
// (app_settings) pour se régler depuis les Paramètres ; sans réglage, la
// variable INSCRIPTIONS décide, comme avant (OPS-01).
//
// Le code d'une invitation n'est jamais gardé en clair : seule son empreinte
// SHA-256 est en base. Il n'est montré qu'une fois, à sa création.
// ============================================================
'use strict';
const crypto = require('crypto');
const { pool } = require('../config/db');

const MODES = ['ouvertes', 'invitation', 'fermees'];
const CLE = 'inscriptions_mode';
const JOURS_MAX = 30;

const empreinte = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');
const modeParDefaut = () => (/^ferm/i.test(process.env.INSCRIPTIONS || '') ? 'fermees' : /^invit/i.test(process.env.INSCRIPTIONS || '') ? 'invitation' : 'ouvertes');

async function mode() {
    try {
        const [[r]] = await pool.query('SELECT v FROM app_settings WHERE k = ?', [CLE]);
        if (r && MODES.includes(r.v)) return r.v;
    } catch (e) { /* table absente : la variable décide */ }
    return modeParDefaut();
}
async function regler(m) {
    if (!MODES.includes(m)) throw Object.assign(new Error('Mode inconnu'), { status: 400 });
    await pool.query('INSERT INTO app_settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [CLE, m]);
    return m;
}

/** Crée une invitation ; rend le code en clair, la seule fois qu'il existe. */
async function inviter(adminId, { note = null, jours = 7 } = {}) {
    const j = Math.min(Math.max(Math.round(Number(jours) || 7), 1), JOURS_MAX);
    const code = crypto.randomBytes(18).toString('base64url');
    const [r] = await pool.query(
        'INSERT INTO invitations (empreinte, cree_par, note, expire_le) VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? DAY))',
        [empreinte(code), adminId, note ? String(note).slice(0, 80) : null, j]);
    return { id: r.insertId, code, jours: j };
}
async function lister() {
    const [l] = await pool.query(
        `SELECT i.id, i.note, i.cree_le, i.expire_le, i.utilisee_le, u.username AS utilisee_par
           FROM invitations i LEFT JOIN users u ON u.id = i.utilisee_par
          ORDER BY i.id DESC LIMIT 50`);
    const maintenant = Date.now();
    return l.map((x) => ({
        id: x.id, note: x.note, creeLe: x.cree_le, expireLe: x.expire_le, utiliseeLe: x.utilisee_le, utiliseePar: x.utilisee_par,
        etat: x.utilisee_le ? 'utilisee' : new Date(x.expire_le).getTime() <= maintenant ? 'expiree' : 'valide',
    }));
}
async function retirer(id) {
    const [r] = await pool.query('DELETE FROM invitations WHERE id = ?', [id]);
    return r.affectedRows > 0;
}
async function valide(code) {
    if (typeof code !== 'string' || code.length < 10 || code.length > 64) return false;
    const [[r]] = await pool.query('SELECT id FROM invitations WHERE empreinte = ? AND utilisee_le IS NULL AND expire_le > NOW()', [empreinte(code)]);
    return !!r;
}
/** Réserve l'invitation (une seule fois, même à deux en même temps). Rend son id, ou null. */
async function consommer(code) {
    if (typeof code !== 'string' || code.length < 10 || code.length > 64) return null;
    const h = empreinte(code);
    const [r] = await pool.query('UPDATE invitations SET utilisee_le = NOW() WHERE empreinte = ? AND utilisee_le IS NULL AND expire_le > NOW()', [h]);
    if (!r.affectedRows) return null;
    const [[x]] = await pool.query('SELECT id FROM invitations WHERE empreinte = ?', [h]);
    return x.id;
}
async function rendre(id) { await pool.query('UPDATE invitations SET utilisee_le = NULL WHERE id = ? AND utilisee_par IS NULL', [id]); }
async function attribuer(id, userId) { await pool.query('UPDATE invitations SET utilisee_par = ? WHERE id = ?', [userId, id]); }

module.exports = { MODES, mode, regler, inviter, lister, retirer, valide, consommer, rendre, attribuer, empreinte, modeParDefaut };
