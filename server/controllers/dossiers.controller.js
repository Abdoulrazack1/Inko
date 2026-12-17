// controllers/dossiers.controller.js — dossiers surveillés (FMT-02)
//
// Réservé à l'administrateur, depuis l'ordinateur qui héberge Inko : un
// chemin du disque du hub n'est pas une chose qu'un téléphone appairé ou un
// autre compte doit pouvoir pointer. Les fichiers vont dans « Mes fichiers »
// du compte qui ajoute le dossier.
'use strict';
const { pool } = require('../config/db');
const D = require('../lib/dossier-surveille');

const MAX_DOSSIERS = 20;
const vue = (d) => ({
    id: d.id, chemin: d.chemin, fichiers: d.nb_fichiers, nonLus: d.nb_non_lus,
    erreur: d.erreur || null, dernierPassage: d.dernier_passage, ajouteLe: d.created_at,
});

/** GET /admin/dossiers */
async function liste(req, res, next) {
    try {
        const [l] = await pool.query('SELECT * FROM dossiers_surveilles WHERE user_id = ? ORDER BY id', [req.user.id]);
        res.json({ dossiers: l.map(vue), periodeMinutes: D.PERIODE_MS / 60000 });
    } catch (e) { next(e); }
}

/** POST /admin/dossiers { chemin } — ajoute le dossier et fait un premier passage. */
async function ajouter(req, res, next) {
    try {
        let chemin;
        try { chemin = D.validerChemin(req.body && req.body.chemin); }
        catch (e) { return res.status(e.status || 400).json({ error: e.message, champ: 'chemin' }); }
        const [l] = await pool.query('SELECT id, chemin FROM dossiers_surveilles WHERE user_id = ?', [req.user.id]);
        if (l.length >= MAX_DOSSIERS) return res.status(409).json({ error: `${MAX_DOSSIERS} dossiers au plus.`, code: 'TROP_DE_DOSSIERS' });
        const sep = require('path').sep;
        const chevauche = l.find((d) => d.chemin === chemin || chemin.startsWith(d.chemin + sep) || d.chemin.startsWith(chemin + sep));
        if (chevauche) return res.status(409).json({ error: `Ce dossier recoupe un dossier déjà suivi : ${chevauche.chemin}`, code: 'DEJA_SUIVI' });
        const [r] = await pool.query('INSERT INTO dossiers_surveilles (user_id, chemin) VALUES (?, ?)', [req.user.id, chemin]);
        const bilan = await D.analyser(r.insertId);
        const [[d]] = await pool.query('SELECT * FROM dossiers_surveilles WHERE id = ?', [r.insertId]);
        res.status(201).json({ dossier: vue(d), bilan });
    } catch (e) { next(e); }
}

async function dossierDe(req, res) {
    const [[d]] = await pool.query('SELECT * FROM dossiers_surveilles WHERE id = ? AND user_id = ?', [parseInt(req.params.id, 10), req.user.id]);
    if (!d) res.status(404).json({ error: 'Dossier introuvable' });
    return d || null;
}

/** POST /admin/dossiers/:id/analyser — un passage tout de suite. */
async function analyser(req, res, next) {
    try {
        const d = await dossierDe(req, res);
        if (!d) return;
        const bilan = await D.analyser(d.id);
        const [[apres]] = await pool.query('SELECT * FROM dossiers_surveilles WHERE id = ?', [d.id]);
        res.json({ dossier: vue(apres), bilan });
    } catch (e) { next(e); }
}

/** DELETE /admin/dossiers/:id — ne suit plus le dossier ; ses fichiers quittent la liste, le disque n'est pas touché. */
async function retirer(req, res, next) {
    try {
        const d = await dossierDe(req, res);
        if (!d) return;
        const [r] = await pool.query('DELETE FROM local_imports WHERE dossier_id = ? AND user_id = ?', [d.id, req.user.id]);
        await pool.query('DELETE FROM dossiers_surveilles WHERE id = ?', [d.id]);
        res.json({ ok: true, retires: r.affectedRows });
    } catch (e) { next(e); }
}

module.exports = { liste, ajouter, analyser, retirer };
