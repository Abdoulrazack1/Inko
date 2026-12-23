// ============================================================
// controllers/recommandations.controller.js — SOC-04
// ------------------------------------------------------------
// GET  /api/me/foyer            — les autres membres du hub
// POST /api/me/recommandations  — recommander une série à l'un d'eux
// POST /api/me/recherches/alerte — une recherche enregistrée a des nouveautés (DEC-08)
// POST /api/me/recherches/relancer — relancer les miennes sans attendre l'heure (DEC-08)
// GET  /api/me/foyer/activite   — ce que les autres membres ont commencé ou terminé (SOC-06)
// ============================================================
'use strict';

const { pool } = require('../config/db');
const reco = require('../lib/recommandations');

async function foyer(req, res, next) {
    try { res.json({ membres: await reco.membres(pool, req.user.id) }); }
    catch (e) { next(e); }
}

async function recommander(req, res, next) {
    try {
        const r = await reco.recommander(pool, { id: req.user.id, username: req.user.username }, req.body || {});
        if (!r.ok) return res.status(r.statut).json({ error: r.erreur });
        res.status(201).json({ ok: true });
    } catch (e) { next(e); }
}

// POST /api/me/recherches/alerte — DEC-08 : une notification pour soi-même.
async function alerteRecherche(req, res, next) {
    try {
        const m = reco.alerteRecherche(req.body || {});
        if (!m) return res.status(400).json({ error: 'Le lien doit ouvrir une recherche.' });
        await require('../lib/notify').createNotification(req.user.id, m);
        res.status(201).json({ ok: true });
    } catch (e) { next(e); }
}

// POST /api/me/recherches/relancer — DEC-08. Interroger toutes les sources
// prend du temps : la réponse part avant, la notification suivra.
function relancerRecherches(req, res) {
    require('../lib/recherches-relances').lancer({ userId: req.user.id });
    res.status(202).json({ ok: true });
}

async function activiteFoyer(req, res, next) {
    // SOC-09 : l'accueil sait d'un même appel s'il a des clubs à montrer.
    try {
        const [activite, clubs] = await Promise.all([require('../lib/activite-foyer').activite(pool, req.user.id), require('../lib/clubs').combien(pool, req.user.id)]);
        res.json({ ...activite, clubs });
    }
    catch (e) { next(e); }
}

module.exports = { foyer, recommander, alerteRecherche, relancerRecherches, activiteFoyer };
