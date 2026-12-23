// ============================================================
// controllers/clubs.controller.js — les clubs de lecture (SOC-09)
// ------------------------------------------------------------
// GET    /api/me/clubs                          mes clubs et mes invitations
// POST   /api/me/clubs                          en créer un et inviter
// GET    /api/me/clubs/:id                      un club : étapes, membres, où en est chacun
// PUT    /api/me/clubs/:id                      nom, étapes, invités (qui organise)
// DELETE /api/me/clubs/:id                      le supprimer (qui organise)
// POST   /api/me/clubs/:id/reponse              accepter ou refuser l'invitation
// PUT    /api/me/clubs/:id/position             « j'en suis au chapitre 24 »
// DELETE /api/me/clubs/:id/membres/moi          le quitter
// GET    /api/me/clubs/:id/etapes/:au/messages  la discussion d'une étape
// POST   /api/me/clubs/:id/etapes/:au/messages  y écrire
// DELETE /api/me/clubs/:id/messages/:message    effacer un message
// ============================================================
'use strict';

const { pool } = require('../config/db');
const clubs = require('../lib/clubs');

/** Une route : `faire` rend ce qu'on répond, ou { statut, erreur }. */
const route = (faire, statut = 200) => async (req, res, next) => {
    try {
        const r = await faire({ id: req.user.id, username: req.user.username }, req);
        if (r?.erreur) return res.status(r.statut).json({ error: r.erreur });
        res.status(statut).json(r);
    } catch (e) { next(e); }
};

module.exports = {
    lister: route(async (moi) => ({ clubs: await clubs.lister(pool, moi.id) })),
    creer: route((moi, req) => clubs.creer(pool, moi, req.body), 201),
    voir: route(async (moi, req) => {
        const club = await clubs.voir(pool, moi.id, req.params.id);
        return club ? { club } : { statut: 404, erreur: 'Club introuvable' };
    }),
    modifier: route((moi, req) => clubs.modifier(pool, moi, req.params.id, req.body)),
    supprimer: route((moi, req) => clubs.supprimer(pool, moi, req.params.id)),
    repondre: route((moi, req) => clubs.repondre(pool, moi, req.params.id, req.body.accepte === true)),
    situer: route((moi, req) => clubs.situer(pool, moi, req.params.id, req.body.chapitre)),
    quitter: route((moi, req) => clubs.quitter(pool, moi, req.params.id)),
    messages: route((moi, req) => clubs.messages(pool, moi, req.params.id, req.params.au, req.query.quandMeme === '1')),
    ecrire: route((moi, req) => clubs.ecrire(pool, moi, req.params.id, req.params.au, req.body.texte), 201),
    effacer: route((moi, req) => clubs.effacer(pool, moi, req.params.id, req.params.message)),
};
