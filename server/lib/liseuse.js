// ============================================================
// lib/liseuse.js — envoyer un livre à sa liseuse par courriel (INT-06)
// ------------------------------------------------------------
// Kindle et PocketBook donnent à chaque appareil une adresse : un EPUB ou un
// PDF envoyé là apparaît dans la bibliothèque de la liseuse. Le navigateur
// convertit (liseuse.js) ; ici, on ne fait que poster.
//
// À qui on accepte d'écrire : les adresses de liseuses connues, ou celle du
// compte. Sans cette règle, un compte du hub enverrait n'importe quel fichier
// à n'importe qui, avec l'adresse de la personne qui gère le hub. Elle seule
// peut viser une autre adresse.
//
// Rien n'est gardé : le fichier passe en mémoire et part.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { pool } = require('../config/db');
const mailer = require('./mailer');

const DOMAINES = ['kindle.com', 'free.kindle.com', 'pbsync.com'];
const EMAIL = /^[^\s@<>",;]{1,64}@([^\s@<>",;]{1,190}\.[^\s@<>",;]{2,})$/;
const MO = 1024 * 1024;
/**
 * La plus grosse pièce jointe. Amazon accepte 50 Mo par courriel, mais la
 * plupart des serveurs d'envoi s'arrêtent à 25, encodage compris : 18 Mo de
 * fichier en font 25 une fois joints.
 */
const pieceMax = () => Math.min(48, Math.max(1, parseInt(process.env.LISEUSE_PIECE_MO || '18', 10) || 18)) * MO;

const erreur = (message, status = 400, code) => Object.assign(new Error(message), { status, expose: true, code });

function lireAdresse(brut, compte) {
    const adresse = String(brut || '').trim();
    const m = EMAIL.exec(adresse);
    if (!m) throw erreur('Cette adresse n’est pas complète.', 400, 'ADRESSE_LISEUSE');
    const libre = compte.admin || DOMAINES.includes(m[1].toLowerCase()) || adresse.toLowerCase() === String(compte.email || '').toLowerCase();
    if (!libre) throw erreur('Ce n’est pas l’adresse d’une liseuse. Elle finit par @kindle.com ou @pbsync.com.', 403, 'ADRESSE_LISEUSE');
    return adresse;
}

/** Le vrai format, lu dans le fichier : l'extension ne prouve rien. */
function format(donnees, importe) {
    if (donnees.subarray(0, 5).toString('latin1') === '%PDF-') return { ext: '.pdf', type: 'application/pdf' };
    // Un EPUB commence par une entrée « mimetype » non compressée.
    const epub = { ext: '.epub', type: 'application/epub+zip' };
    if (donnees.readUInt32BE(0) !== 0x504b0304) return null;
    // Un livre déjà rangé comme EPUB a été vérifié à l'import, même un peu mal emballé.
    if (importe === 'epub' || donnees.subarray(30, 58).toString('latin1') === 'mimetypeapplication/epub+zip') return epub;
    return null;
}
const nomPropre = (titre) => String(titre || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Livre';

/** Ce que répond le serveur de courriel, dit simplement. */
function motif(e, octets) {
    const mo = Math.ceil(octets / MO);
    if (e.responseCode === 552 || e.responseCode === 523 || /size|too large/i.test(e.response || '')) return erreur(`Le serveur de courriel refuse un fichier de ${mo} Mo.`, 413, 'PIECE_TROP_LOURDE');
    if (e.code === 'EAUTH') return erreur('Le serveur de courriel refuse les identifiants du hub.', 502);
    if (['ECONNECTION', 'ESOCKET', 'ETIMEDOUT', 'EDNS', 'ECONNREFUSED'].includes(e.code)) return erreur('Le serveur de courriel ne répond pas.', 502);
    return erreur('Le serveur de courriel a refusé l’envoi.', 502);
}

async function poster(compte, /** @type {any} */ { adresse, titre, donnees, type }) {
    if (!mailer.isConfigured()) throw erreur('Ce hub ne sait pas encore envoyer de courriels.', 409, 'COURRIEL_ABSENT');
    const to = lireAdresse(adresse, compte);
    const f = donnees.length > 60 && format(donnees, type);
    if (!f) throw erreur('Seuls un EPUB ou un PDF peuvent partir vers une liseuse.');
    if (donnees.length > pieceMax()) throw erreur(`Ce fichier dépasse ${pieceMax() / MO} Mo, la limite d’un courriel.`, 413, 'PIECE_TROP_LOURDE');
    const nom = nomPropre(titre);
    try { await mailer.envoyer({ to, subject: nom, text: 'Envoyé depuis Inko.', attachments: [{ filename: nom + f.ext, content: donnees, contentType: f.type }] }); }
    catch (e) { throw motif(e, donnees.length); }
}

const repondre = (e, res, next) => (e.expose ? res.status(e.status).json({ error: e.message, code: e.code }) : next(e));
async function compteDe(req) {
    const [[u]] = await pool.query('SELECT id, email, role FROM users WHERE id = ?', [req.user.id]);
    return { id: req.user.id, email: u?.email, admin: u?.role === 'admin' };
}

// GET /api/me/liseuse — l'envoi est-il possible, et depuis quelle adresse
async function etat(req, res) {
    const possible = mailer.isConfigured();
    const de = /<([^>]+)>/.exec(process.env.MAIL_FROM || '')?.[1] || (process.env.MAIL_FROM || '').trim();
    // Kindle n'accepte que les expéditeurs approuvés : la personne doit connaître cette adresse.
    res.json({ possible, expediteur: possible ? de || null : null, domaines: DOMAINES, pieceMax: pieceMax() });
}

const recevoir = multer({ storage: multer.memoryStorage(), limits: { fileSize: 48 * MO, files: 1, fields: 4, fieldSize: 2048 } }).single('fichier');
// POST /api/me/liseuse — multipart : fichier, adresse, titre
function envoyerFichier(req, res, next) {
    recevoir(req, res, async (err) => {
        if (err) return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Ce fichier est trop lourd pour un courriel.' : 'Fichier reçu invalide' });
        try {
            if (!req.file) throw erreur('Aucun fichier reçu');
            await poster(await compteDe(req), { adresse: req.body.adresse, titre: req.body.titre, donnees: req.file.buffer });
            res.json({ ok: true });
        } catch (e) { repondre(e, res, next); }
    });
}

// POST /api/me/liseuse/import/:id — un EPUB ou un PDF déjà importé, tel quel
async function envoyerImport(req, res, next) {
    try {
        const ligne = await require('../controllers/local.controller').cheminLocal(req.user.id, req.params.id);
        if (!ligne || !ligne.abs) return res.status(404).json({ error: 'Fichier introuvable' });
        if (ligne.type === 'cbz') throw erreur('Une archive d’images doit être convertie avant l’envoi.');
        // Un seul fichier ouvert, mesuré puis lu : il ne peut pas changer entre les deux.
        let f, donnees;
        try { f = await fs.promises.open(ligne.abs, 'r'); } catch (e) { return res.status(404).json({ error: 'Fichier manquant sur le disque' }); }
        try {
            if ((await f.stat()).size > pieceMax()) throw erreur(`Ce fichier dépasse ${pieceMax() / MO} Mo, la limite d’un courriel.`, 413, 'PIECE_TROP_LOURDE');
            donnees = await f.readFile();
        } finally { await f.close(); }
        await poster(await compteDe(req), { adresse: req.body.adresse, titre: ligne.title || path.parse(ligne.abs).name, type: ligne.type, donnees });
        res.json({ ok: true });
    } catch (e) { repondre(e, res, next); }
}

module.exports = { etat, envoyerFichier, envoyerImport, _internes: { lireAdresse, format, nomPropre, motif, pieceMax, poster, DOMAINES } };
