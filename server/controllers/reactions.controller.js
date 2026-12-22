// ============================================================
// controllers/reactions.controller.js — SOC-07
// ------------------------------------------------------------
// GET /api/me/reactions — les réactions d'un chapitre, sur ce que j'ai lu
// PUT /api/me/reactions — poser, changer ou retirer la mienne
// ============================================================
'use strict';

const { pool } = require('../config/db');
const reactions = require('../lib/reactions-planches');

async function lire(req, res, next) {
    try {
        const { manga, source, chapitre, page, fin } = req.query;
        if (!manga || !chapitre || String(manga).length > 191 || String(chapitre).length > 191) return res.status(400).json({ error: 'Série et chapitre requis.' });
        res.json(await reactions.lire(pool, req.user.id, { mangaId: String(manga), source: String(source || '').slice(0, 64), chapitre: String(chapitre), vue: parseInt(page, 10) || 0, fini: fin === '1' }));
    } catch (e) { next(e); }
}

async function poser(req, res, next) {
    try {
        const r = await reactions.poser(pool, req.user.id, req.body);
        if (!r.ok) return res.status(400).json({ error: r.erreur });
        res.json({ ok: true });
    } catch (e) { next(e); }
}

module.exports = { lire, poser };
