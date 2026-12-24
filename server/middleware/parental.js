// middleware/parental.js — applique un profil enfant aux routes des sources (CPT-11)
//
// Posé sur /sources, /mangas/*, /chapters/*, /search-all et leurs variantes
// /sources/:sourceId/*. Pour un compte sans contrôle parental, il ne fait rien.
//
//   · hors des heures permises     → 403 HORS_HORAIRE
//   · source non permise           → 403 SOURCE_INTERDITE
//   · fiche au-delà de la classification → 403 CLASSIFICATION
//   · listes et recherches         → les œuvres refusées sont retirées
//   · liste des sources            → seules les sources permises
//
// Tant qu'un profil enfant existe sur le hub, ces routes demandent un compte :
// sinon, se déconnecter suffirait à tout lever.
'use strict';
const auth = require('./auth');
const CP = require('../lib/controle-parental');

function refuser(res, code, error) { return res.status(403).json({ error, code }); }

function filtrerListe(c, corps, sourceDe) {
    if (!corps || typeof corps !== 'object') return corps;
    if (Array.isArray(corps.results)) {
        const gardes = corps.results.filter((m) => CP.oeuvrePermise(c, m));
        return gardes.length === corps.results.length ? corps
            : { ...corps, results: gardes, filteredOut: (corps.filteredOut || 0) + corps.results.length - gardes.length };
    }
    if (Array.isArray(corps.groups)) {
        return {
            ...corps,
            groups: corps.groups
                .filter((g) => CP.sourcePermise(c, sourceDe(g.source)))
                .map((g) => (Array.isArray(g.items) ? { ...g, items: g.items.filter((m) => CP.oeuvrePermise(c, m)) } : g)),
        };
    }
    return corps;
}

/**
 * Ce qu'un compte a le droit de lire, ou null s'il n'a aucune limite.
 * CPT-15 : sans profil enfant, les sources permises fixées par un
 * administrateur s'appliquent de la même façon, sans classification ni horaire.
 */
async function restrictions(user) {
    const c = await CP.de(user.id);
    if (c || user.role === 'admin') return c;
    const q = await require('../lib/quotas-comptes').de(user.id);
    return q && q.sources ? { classification: 'tous', sources: q.sources, plage: null, fuseau: null, quota: true } : null;
}

/**
 * @param {'sources'|'liste'|'fiche'|'lecture'|'partout'} genre
 */
function garde(genre) {
    return (req, res, next) => auth.authOptional(req, res, async () => {
        try {
            const extensions = require('../extensions/loader');
            if (!req.user) {
                if (!require('../controllers/auth.controller').localModeEnabled()
                    && (await CP.enfantsExistent() || await require('../lib/quotas-comptes').sourcesLimitees())) {
                    return res.status(401).json({ error: 'Connecte-toi pour lire sur ce hub.', code: 'COMPTE_REQUIS' });
                }
                return next();
            }
            const c = await restrictions(req.user);
            if (!c) return next();
            if (!CP.ouvert(c)) return refuser(res, 'HORS_HORAIRE', CP.messageFerme(c));
            const sourceDe = (id) => extensions.get(id) || null;
            const json = res.json.bind(res);
            if (genre === 'sources') {
                res.json = (corps) => json(Array.isArray(corps) ? corps.filter((s) => CP.sourcePermise(c, s)) : corps);
                return next();
            }
            if (genre === 'partout') {
                res.json = (corps) => json(filtrerListe(c, corps, sourceDe));
                return next();
            }
            const sid = req.query.source || req.params.sourceId;
            const src = sid ? sourceDe(sid) : extensions.defaultSource();
            if (src && !CP.sourcePermise(c, src)) return refuser(res, 'SOURCE_INTERDITE', c.quota ? 'Cette source n’est pas ouverte pour ce compte.' : 'Cette source n’est pas ouverte sur ce profil.');
            if (genre === 'liste') res.json = (corps) => json(filtrerListe(c, corps, sourceDe));
            if (genre === 'fiche') {
                res.json = (corps) => {
                    if (res.statusCode >= 400 || CP.oeuvrePermise(c, corps)) return json(corps);
                    res.status(403);
                    return json({ error: 'Cette œuvre n’est pas ouverte sur ce profil.', code: 'CLASSIFICATION' });
                };
            }
            next();
        } catch (e) { next(e); }
    });
}

module.exports = { garde, restrictions, _filtrerListe: filtrerListe };
