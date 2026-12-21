// ============================================================
// controllers/recommandations.controller.js — SOC-04
// ------------------------------------------------------------
// GET  /api/me/foyer            — les autres membres du hub
// POST /api/me/recommandations  — recommander une série à l'un d'eux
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

module.exports = { foyer, recommander };
