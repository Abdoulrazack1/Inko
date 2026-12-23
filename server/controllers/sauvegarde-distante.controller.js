// FEA-05 — régler, essayer et relire la copie distante, WebDAV ou S3 (administrateur).
'use strict';
const distante = require('../lib/sauvegarde-distante');

// L'état ne contient ni le mot de passe ni la phrase.
const garde = (f) => async (req, res, next) => {
    try { await f(req, res); }
    catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); next(e); }
};

const lire = garde(async (_req, res) => res.json(distante.etat()));

// Enregistrer et copier sont deux gestes : sur un ordinateur neuf, on règle
// pour RÉCUPÉRER ; une copie immédiate écraserait celle du jour par une base vide.
const regler = garde(async (req, res) => {
    const { type, url, utilisateur, motDePasse, phrase, compartiment, region, dossier } = req.body || {};
    distante.enregistrer({ type, url, utilisateur, motDePasse, phrase, compartiment, region, dossier });
    res.json(distante.etat());
});
const copier = garde(async (_req, res) => {
    if (!distante.etat().active) return res.status(404).json({ error: 'Aucun serveur réglé.' });
    await require('../lib/backup').runBackup();
    res.json(distante.etat());
});
const oublier = garde(async (_req, res) => { distante.oublier(); res.json(distante.etat()); });
const recuperer = garde(async (_req, res) => res.json({ fichier: await distante.recuperer() }));

module.exports = { lire, regler, copier, oublier, recuperer };
