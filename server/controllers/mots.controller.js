// ============================================================
// controllers/mots.controller.js — STA-10, les mots gardés en lisant
// ------------------------------------------------------------
// GET    /api/me/mots                      — tous, ceux à revoir d'abord
// POST   /api/me/mots                      — en garder un
// PUT    /api/me/mots/:langue/:mot         — écrire son sens
// POST   /api/me/mots/:langue/:mot/revoir  — encore, su ou facile
// DELETE /api/me/mots/:langue/:mot
// ============================================================
'use strict';

const { pool } = require('../config/db');
const mots = require('../lib/mots');

const cle = (req) => [req.params.langue, String(req.params.mot).normalize('NFC')];
const ABSENT = { error: 'Ce mot n’est pas dans ta liste.' };

async function lister(req, res, next) {
    try { res.json(await mots.lister(pool, req.user.id)); } catch (e) { next(e); }
}
async function garder(req, res, next) {
    try {
        const r = await mots.garder(pool, req.user.id, req.body);
        if (!r.ok) return res.status(400).json({ error: r.erreur });
        res.json(r);
    } catch (e) { next(e); }
}
async function definir(req, res, next) {
    try {
        const mot = await mots.definir(pool, req.user.id, ...cle(req), req.body.definition);
        if (!mot) return res.status(404).json(ABSENT);
        res.json({ ok: true, mot });
    } catch (e) { next(e); }
}
async function revoir(req, res, next) {
    try {
        const mot = await mots.revoir(pool, req.user.id, ...cle(req), req.body);
        if (!mot) return res.status(404).json(ABSENT);
        res.json({ ok: true, mot });
    } catch (e) { next(e); }
}
async function retirer(req, res, next) {
    try { res.json({ ok: await mots.retirer(pool, req.user.id, ...cle(req)) }); } catch (e) { next(e); }
}

module.exports = { lister, garder, definir, revoir, retirer };
