// controllers/compte/domotique.js — de quoi remplir un tableau de bord (INT-09)
// Home Assistant, ou tout ce qui sait lire du JSON, interroge cette adresse
// avec un jeton d'API en lecture (INT-03) : des compteurs, et « est-ce que je
// lis en ce moment ? », qui sert à allumer une lampe.
//
// Aucun titre ici, exprès : un écran posé dans le salon n'a pas à dire ce
// qu'on lit, encore moins une série d'une catégorie masquée.
'use strict';
const { pool } = require('../../config/db');
const { formateurJour, serieEnCours } = require('../../lib/jours');

// Un lecteur ouvert envoie une tranche toutes les 30 s (temps-lecture.js).
// Deux manquées, et on ne lit plus.
const EN_LECTURE = 75 * 1000;
// Une domotique interroge souvent : les compteurs se recalculent au plus
// toutes les 30 s, ou dès qu'une tranche de lecture arrive.
const GARDE = 30 * 1000;

const derniereTranche = new Map();   // compte → heure de la dernière tranche
const gardes = new Map();            // compte → { a, compteurs }

/** Appelé à chaque tranche de lecture reçue (activite.js). */
function noterLecture(uid, maintenant = Date.now()) {
    derniereTranche.set(uid, maintenant);
    gardes.delete(uid);
}
const enLecture = (uid, maintenant = Date.now()) => maintenant - (derniereTranche.get(uid) ?? -Infinity) < EN_LECTURE;

async function compter(uid) {
    const [[f]] = await pool.query(
        `SELECT COALESCE(SUM(unread_count), 0) AS chapitres, COUNT(*) AS series FROM favorites
         WHERE user_id = ? AND unread_count > 0 AND (status IS NULL OR status NOT IN ('completed', 'dropped'))`, [uid]);
    const [[t]] = await pool.query('SELECT COALESCE(SUM(seconds), 0) AS s FROM reading_time WHERE user_id = ? AND day = CURDATE()', [uid]);
    const [lus] = await pool.query('SELECT read_at FROM read_chapters WHERE user_id = ? AND read_at > NOW() - INTERVAL 365 DAY', [uid]);
    const jourDe = formateurJour(), aujourdhui = jourDe(Date.now());
    const jours = lus.map((l) => jourDe(l.read_at));
    return {
        nonLus: Number(f.chapitres),
        seriesAvecNonLus: Number(f.series),
        minutesAujourdhui: Math.round(Number(t.s) / 60),
        chapitresAujourdhui: jours.filter((j) => j === aujourdhui).length,
        joursDAffilee: serieEnCours(jours, aujourdhui),
    };
}

// GET /me/domotique
async function lireDomotique(req, res, next) {
    try {
        const uid = req.user.id;
        let g = gardes.get(uid);
        if (!g || Date.now() - g.a > GARDE) {
            g = { a: Date.now(), compteurs: await compter(uid) };
            gardes.set(uid, g);
        }
        res.set('Cache-Control', 'no-store');
        res.json({ ...g.compteurs, enLecture: enLecture(uid) });
    } catch (e) { next(e); }
}

module.exports = { lireDomotique, noterLecture, enLecture, EN_LECTURE };
