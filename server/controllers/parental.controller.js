// controllers/parental.controller.js — profils enfants (CPT-11)
//
// L'administrateur règle le profil enfant d'un autre compte ; le compte enfant
// lit ses propres restrictions pour que l'écran les explique. Il ne peut pas
// les modifier : les routes d'écriture sont réservées à l'administrateur, et
// la table n'entre ni dans l'export ni dans l'import du compte
// (lib/compte-donnees.js).
'use strict';
const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');
const CP = require('../lib/controle-parental');
const { fuseauValide } = require('../lib/notif-horaires');

const CODE = /^\d{4,8}$/;
const vue = (c) => (c ? { actif: true, classification: c.classification, sources: c.sources, plage: c.plage, fuseau: c.fuseau } : { actif: false });

async function compteCible(req, res) {
    const id = parseInt(req.params.id, 10);
    const [[u]] = await pool.query('SELECT id, role FROM users WHERE id = ?', [id]);
    if (!u) { res.status(404).json({ error: 'Compte introuvable' }); return null; }
    if (u.id === req.user.id) { res.status(400).json({ error: 'Un administrateur ne peut pas être un profil enfant.', code: 'ADMIN' }); return null; }
    return u;
}

/** GET /admin/users/:id/parental */
async function lire(req, res, next) {
    try {
        const u = await compteCible(req, res);
        if (!u) return;
        CP.oublier(u.id);
        res.json(vue(await CP.de(u.id)));
    } catch (e) { next(e); }
}

/** PUT /admin/users/:id/parental { classification, sources, plage, fuseau, code } */
async function regler(req, res, next) {
    try {
        const u = await compteCible(req, res);
        if (!u) return;
        if (u.role === 'admin') return res.status(400).json({ error: 'Retire d’abord l’administration à ce compte : un administrateur pourrait lever ses propres limites.', code: 'ADMIN' });
        const b = req.body || {};
        const classification = CP.NIVEAUX.includes(b.classification) ? b.classification : null;
        if (!classification) return res.status(400).json({ error: 'Classification invalide', champ: 'classification' });
        let sources = null;
        if (b.sources != null) {
            if (!Array.isArray(b.sources) || b.sources.length > 200 || b.sources.some((s) => typeof s !== 'string' || s.length > 64)) {
                return res.status(400).json({ error: 'Liste de sources invalide', champ: 'sources' });
            }
            sources = JSON.stringify([...new Set(b.sources)]);
        }
        const plage = b.plage ? CP.plageValide(b.plage) : null;
        if (b.plage && !plage) return res.status(400).json({ error: 'Horaires invalides', champ: 'plage' });
        const fuseau = b.fuseau ? fuseauValide(b.fuseau) : null;
        const code = b.code == null || b.code === '' ? null : String(b.code);
        if (code && !CODE.test(code)) return res.status(400).json({ error: 'Le code fait de 4 à 8 chiffres.', champ: 'code' });
        const [[avant]] = await pool.query('SELECT code_hash FROM controle_parental WHERE user_id = ?', [u.id]);
        if (!avant && !code) return res.status(400).json({ error: 'Choisis un code pour quitter ce profil.', champ: 'code' });
        const hash = code ? await bcrypt.hash(code, 10) : avant.code_hash;
        await pool.query(
            `INSERT INTO controle_parental (user_id, classification, sources, plage, fuseau, code_hash, regle_par)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE classification = VALUES(classification), sources = VALUES(sources), plage = VALUES(plage),
                                     fuseau = VALUES(fuseau), code_hash = VALUES(code_hash), regle_par = VALUES(regle_par)`,
            [u.id, classification, sources, plage, fuseau, hash, req.user.id]);
        CP.oublier(u.id);
        res.json(vue(await CP.de(u.id)));
    } catch (e) { next(e); }
}

/** DELETE /admin/users/:id/parental */
async function retirer(req, res, next) {
    try {
        const u = await compteCible(req, res);
        if (!u) return;
        await pool.query('DELETE FROM controle_parental WHERE user_id = ?', [u.id]);
        CP.oublier(u.id);
        res.json({ actif: false });
    } catch (e) { next(e); }
}

/** GET /me/parental — ce que le profil connecté peut lire, pour l'expliquer à l'écran. */
async function moi(req, res, next) {
    try {
        const c = await CP.de(req.user.id);
        res.json(c ? { ...vue(c), ouvert: CP.ouvert(c), message: c.plage ? CP.messageFerme(c) : null } : { actif: false });
    } catch (e) { next(e); }
}

/** Le code d'un profil enfant est-il le bon ? Sans contrôle, toujours vrai. */
async function codeValide(userId, code) {
    CP.oublier(userId);
    const c = await CP.de(userId);
    if (!c) return true;
    return typeof code === 'string' && CODE.test(code) && bcrypt.compare(code, c.codeHash);
}

module.exports = { lire, regler, retirer, moi, codeValide };
