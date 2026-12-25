// HUB-07 — « Où sont mes données ». Administrateur, depuis l'ordinateur du hub.
'use strict';
const emplacements = require('../lib/emplacements');
const disque = require('../lib/espace-disque');
const { estLocale } = require('../lib/reseau');
const { origineAdmiseEnLocal } = require('../middleware/security');

// Ouvrir une fenêtre n'a de sens que devant l'écran du hub.
const devantLEcran = (req) => emplacements.ouvrable() && estLocale(req) && origineAdmiseEnLocal(req.headers.origin);

// HUB-08 : chaque dossier dit aussi la place qui reste sur son disque.
async function lire(req, res, next) {
    try { res.json({ dossiers: await disque.emplacements(), ouvrable: devantLEcran(req), seuil: disque.seuil() }); } catch (e) { next(e); }
}

// CNF-09 : à part, parce que Windows met une seconde à le dire.
async function chiffrement(req, res, next) {
    try { res.json({ ...(await require('../lib/chiffrement-disque').etat()), reglable: devantLEcran(req) }); } catch (e) { next(e); }
}

function ouvrir(req, res, next) {
    try {
        if (!devantLEcran(req)) return res.status(403).json({ error: 'À faire depuis l’ordinateur qui héberge Inko.', code: 'DEPUIS_LE_HUB' });
        if (!emplacements.ouvrir(String(req.params.cle))) return res.status(404).json({ error: 'Ce dossier n’existe pas encore.' });
        res.json({ ok: true });
    } catch (e) { next(e); }
}

module.exports = { lire, chiffrement, ouvrir };
