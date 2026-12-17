// ============================================================
// controllers/suivi.controller.js — services de suivi (SUI-01 à SUI-05)
// ============================================================
'use strict';
const S = require('../lib/suivi');

const envelopper = (fn) => async (req, res, next) => {
    try { const r = await fn(req, res); if (!res.headersSent) res.json(r === undefined ? { ok: true } : r); }
    catch (e) { next(e); }
};
const uid = (req) => req.user.id;

module.exports = {
    liste:       envelopper(async (req) => ({ services: await S.services(uid(req)) })),
    connecter:   envelopper((req) => S.connecter(uid(req), req.params.service, req.body || {})),
    autoriser:   envelopper((req) => S.autoriser(uid(req), req.params.service, (req.body || {}).redirection)),
    retour:      envelopper((req) => S.retour(uid(req), (req.body || {}).etat, (req.body || {}).code)),
    deconnecter: envelopper((req) => S.deconnecter(uid(req), req.params.service)),
    chercher:    envelopper(async (req) => ({ resultats: await S.chercher(uid(req), req.params.service, req.query.titre) })),
    liens:       envelopper(async (req) => ({ liens: await S.liens(uid(req), req.query.mangaId, req.query.source) })),
    lier:        envelopper(async (req) => {
        const b = req.body || {};
        await S.lier(uid(req), req.params.service, b.mangaId, b.source, b.distantId, b.distantTitre);
    }),
    lire:        envelopper(async (req) => ({ entree: await S.lire(uid(req), req.params.service, req.params.distantId) })),
    ecrire:      envelopper(async (req) => ({ entree: await S.ecrire(uid(req), req.params.service, req.params.distantId, (req.body || {}).entree) })),
    listeDistante: envelopper(async (req) => ({ entrees: await S.liste(uid(req), req.params.service) })),
    proposer:    envelopper(async (req) => ({ propositions: await S.proposer(uid(req), req.params.service, (req.body || {}).series) })),
    lierEnLot:   envelopper(async (req) => ({ associees: await S.lierEnLot(uid(req), req.params.service, (req.body || {}).liens) })),
    ecarts:      envelopper((req) => S.ecarts(uid(req), req.params.service)),
    config:      envelopper(() => ({ clients: S.configClients() })),
    poserConfig: envelopper((req) => { S.poserClient(req.params.service, req.body || {}); return { clients: S.configClients() }; }),
};
