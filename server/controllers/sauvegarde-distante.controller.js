// FEA-05 — régler, essayer et relire la copie WebDAV (administrateur).
'use strict';
const webdav = require('../lib/sauvegarde-webdav');

// L'état ne contient ni le mot de passe ni la phrase.
const garde = (f) => async (req, res, next) => {
    try { await f(req, res); }
    catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); next(e); }
};

const lire = garde(async (_req, res) => res.json(webdav.etat()));

// Enregistrer et copier sont deux gestes : sur un ordinateur neuf, on règle
// pour RÉCUPÉRER ; une copie immédiate écraserait celle du jour par une base vide.
const regler = garde(async (req, res) => {
    const { url, utilisateur, motDePasse, phrase } = req.body || {};
    webdav.enregistrer({ url, utilisateur, motDePasse, phrase });
    res.json(webdav.etat());
});
const copier = garde(async (_req, res) => {
    if (!webdav.etat().active) return res.status(404).json({ error: 'Aucun serveur réglé.' });
    await require('../lib/backup').runBackup();
    res.json(webdav.etat());
});
const oublier = garde(async (_req, res) => { webdav.oublier(); res.json(webdav.etat()); });
const recuperer = garde(async (_req, res) => res.json({ fichier: await webdav.recuperer() }));

module.exports = { lire, regler, copier, oublier, recuperer };
