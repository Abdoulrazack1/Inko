// controllers/inscriptions.controller.js — mode d'inscription et invitations (CPT-05)
'use strict';
const I = require('../lib/inscriptions');

/** Public : la page de connexion sait s'il faut une invitation, et si celle du lien vaut encore. */
async function etat(req, res, next) {
    try {
        const mode = await I.mode();
        const code = typeof req.query.invitation === 'string' ? req.query.invitation : null;
        res.json({ mode, invitationValide: code ? await I.valide(code) : null });
    } catch (e) { next(e); }
}
async function lire(req, res, next) {
    try { res.json({ mode: await I.mode(), invitations: await I.lister() }); } catch (e) { next(e); }
}
async function regler(req, res, next) {
    try { res.json({ mode: await I.regler(req.body.mode) }); } catch (e) { next(e); }
}
async function inviter(req, res, next) {
    try { res.json(await I.inviter(req.user.id, { note: req.body.note, jours: req.body.jours })); } catch (e) { next(e); }
}
async function retirer(req, res, next) {
    try {
        if (!(await I.retirer(+req.params.id))) return res.status(404).json({ error: 'Invitation introuvable' });
        res.json({ ok: true });
    } catch (e) { next(e); }
}
module.exports = { etat, lire, regler, inviter, retirer };
