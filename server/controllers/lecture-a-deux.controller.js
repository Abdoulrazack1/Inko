// ============================================================
// controllers/lecture-a-deux.controller.js — SOC-08
// ------------------------------------------------------------
// POST   /api/me/a-deux                  ouvrir une séance ici
// POST   /api/me/a-deux/:code/rejoindre  y entrer avec le code
// GET    /api/me/a-deux/:code?moi=&v=    attendre le prochain changement
// PUT    /api/me/a-deux/:code            dire où l'on est
// DELETE /api/me/a-deux/:code?moi=       partir
// ============================================================
'use strict';
const D = require('../lib/lecture-a-deux');

const envelopper = (fn) => async (req, res, next) => {
    try { const r = await fn(req, res); if (!res.writableEnded && !res.destroyed) res.json(r === undefined ? { ok: true } : r); }
    catch (e) { next(e); }
};
const personne = (req) => ({ id: req.user.id, nom: String(req.user.username || '').slice(0, 60) });
const page = (v) => Math.max(1, parseInt(v, 10) || 1);

module.exports = {
    ouvrir: envelopper((req) => D.ouvrir(personne(req), { manga: String(req.body.mangaId), source: String(req.body.source || ''), chapitre: String(req.body.chapitre), page: page(req.body.page) })),
    rejoindre: envelopper((req) => D.rejoindre(personne(req), req.params.code)),
    aller: envelopper((req) => D.aller(req.params.code, String(req.body.moi), { chapitre: String(req.body.chapitre), page: page(req.body.page) })),
    // L'écran parti sans prévenir (onglet fermé, Wi-Fi coupé) ne garde pas de demande ouverte.
    attendre: envelopper((req, res) => D.attendre(req.params.code, String(req.query.moi || ''), parseInt(String(req.query.v), 10) || 0, (finir) => res.on('close', finir))),
    quitter: envelopper((req) => D.quitter(req.params.code, String(req.query.moi || ''))),
};
