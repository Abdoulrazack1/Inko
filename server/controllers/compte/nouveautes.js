// controllers/compte/nouveautes.js — nouveaux chapitres : vérification et scans de bibliothèque
// Découpé de user.controller.js (audit ARC-03), sans changement de comportement.
'use strict';

// ──────────────────────────────────────────────────────────────
// UPDATES — nouveaux chapitres des mangas suivis (refonte §15)
// Cœur partagé dans lib/updates.js (aussi utilisé par la tâche de
// fond qui pousse les notifications de nouveaux chapitres).
// ──────────────────────────────────────────────────────────────
const updatesLib = require('../../lib/updates');

async function checkUpdates(req, res, next) {
    try {
        const uid    = req.user.id;
        const manga  = req.query.manga || null;                       // vérif d'une seule série
        const scope  = req.query.scope === 'all' ? 'all' : 'active';  // défaut : ignore Terminé/Abandonné
        const lang   = (req.query.lang || 'fr,en');
        // API-04 : le balayage SYNCHRONE de toute la bibliothèque (sans
        // `manga`) est remplacé par le scan en tâche de fond (POST/GET
        // /me/updates/scan). Il reste servi — l'app Android 1.4.1 installée
        // l'appelle encore — mais s'annonce déprécié (RFC 9745), avec son
        // remplaçant. Il sera retiré au contrat d'API 2 (lib/contrat-api.js).
        if (!manga) {
            res.set('Deprecation', '@1796428800');   // 5 décembre 2026
            res.set('Link', '</api/me/updates/scan>; rel="successor-version"');
        }

        // Garde serveur (§15.4-5) : 15 min entre deux scans COMPLETS, pour ne
        // pas marteler les sites scrapés. Pas de garde pour la vérification
        // d'une seule série.
        //
        // BUG-13 : ce garde répondait 429 — un code d'ERREUR pour un état
        // parfaitement normal. Relevé pendant l'audit sur 12 pages sur 20 :
        // chaque page affichait un échec en console alors que rien n'allait
        // mal, et le client traitait « déjà vérifié » comme « impossible de
        // vérifier ». L'app se bridait elle-même.
        //
        // On rend désormais le DERNIER résultat connu, en 200, marqué comme
        // non frais. La donnée est réelle, seulement datée — et le garde reste
        // entier : aucun scan sortant n'est déclenché.
        if (!manga) {
            const left = updatesLib.fullScanCooldown(uid);
            if (left > 0) {
                const dernier = updatesLib.dernierScan(uid);
                if (dernier) {
                    return res.json({
                        ...dernier,
                        frais: false,
                        prochainScanDansMs: left,
                    });
                }
                // Sans résultat en cache (redémarrage, ou éviction), on ne peut
                // rien affirmer. On le dit, plutôt que de rendre une liste vide
                // qui se lirait « aucune nouveauté ».
                return res.status(429).json({
                    error: `Bibliothèque déjà vérifiée récemment — réessaie dans ${Math.ceil(left / 60000)} min`,
                    retryInMs: left,
                });
            }
        }

        const result = await updatesLib.scanUserUpdates(uid, { scope, mangaId: manga, lang });
        if (!manga) updatesLib.markFullScan(uid, result);
        res.json({ ...result, frais: true, checkedAt: Date.now() });
    } catch (e) { next(e); }
}


// Scan de bibliothèque en tâche de fond : POST le lance (ou rejoint celui en
// cours), GET en rend l'avancement puis le résultat.
async function startUpdatesScan(req, res, next) {
    try {
        const uid = req.user.id;
        const scope = req.body?.scope === 'all' ? 'all' : 'active';
        const lang = String(req.body?.lang || 'fr,en').slice(0, 40);
        const force = !!req.body?.force;
        res.status(202).json(updatesLib.lancerScan(uid, { scope, lang, force }));
    } catch (e) { next(e); }
}

// UPD-07 : arrêter un scan en cours.
async function annulerUpdatesScan(req, res, next) {
    try { res.json(updatesLib.annulerScan(req.user.id)); } catch (e) { next(e); }
}

async function getUpdatesScan(req, res, next) {
    try {
        const uid = req.user.id;
        const job = updatesLib.etatScan(uid);
        if (job) return res.json(job);
        // Aucun scan depuis le démarrage : on rend le dernier résultat connu s'il existe.
        const dernier = updatesLib.dernierScan(uid);
        if (dernier) return res.json({ etat: 'fini', ...dernier, frais: false });
        res.json({ etat: 'aucun' });
    } catch (e) { next(e); }
}

module.exports = {
    startUpdatesScan,
    getUpdatesScan,
    annulerUpdatesScan,
    checkUpdates,
};
