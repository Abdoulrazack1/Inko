// INT-08 — la présence Discord : l'état, les réglages, un essai.
'use strict';
const discord = require('../lib/presence-discord');
const garde = (f) => async (req, res, next) => {
    try { res.json(await f(req)); }
    catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); next(e); }
};
module.exports = {
    lire: garde((req) => discord.etat(req.user.id)),
    regler: garde((req) => discord.regler(req.user.id, req.body || {})),
    essayer: garde((req) => discord.essayer(req.user.id)),
};
