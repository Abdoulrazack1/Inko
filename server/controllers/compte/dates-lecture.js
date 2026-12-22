// controllers/compte/dates-lecture.js — début, fin et relectures d'une série (FIC-14)
//
// La note et l'avis avaient leur place ; les dates, non. On les range à part
// de `ratings` : on peut dater une lecture sans la noter, et la note y est
// obligatoire.
//
// La lecture propose aussi ce qu'elle sait déjà : le jour du premier
// chapitre lu, et celui où la série est passée à « Terminée ». Rien n'est
// rempli d'office ; c'est une suggestion, que l'interface offre d'un clic.
'use strict';
const { pool } = require('../../config/db');
const { formateurJour } = require('../../lib/jours');

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const jourValide = (j) => typeof j === 'string' && JOUR.test(j) && !Number.isNaN(Date.parse(j + 'T00:00:00Z'))
    && new Date(j + 'T00:00:00Z').toISOString().slice(0, 10) === j;

/** Vérifie le corps ; rend { debut, fin, relectures } ou { erreur }. */
function lireCorps(c, demain) {
    const debut = c.debut || null, fin = c.fin || null;
    for (const [nom, j] of [['début', debut], ['fin', fin]]) {
        if (j !== null && !jourValide(j)) return { erreur: `Date de ${nom} invalide` };
        if (j !== null && j > demain) return { erreur: `La date de ${nom} est dans le futur` };
    }
    if (debut && fin && debut > fin) return { erreur: 'La fin doit suivre le début' };
    const relectures = c.relectures == null ? 0 : Number(c.relectures);
    if (!Number.isSafeInteger(relectures) || relectures < 0 || relectures > 999) return { erreur: 'Nombre de relectures invalide' };
    return { debut, fin, relectures };
}

async function getDatesLecture(req, res, next) {
    try {
        const uid = req.user.id, m = req.params.mangaId, jourDe = formateurJour();
        const [[d]] = await pool.query(
            "SELECT DATE_FORMAT(debut, '%Y-%m-%d') AS debut, DATE_FORMAT(fin, '%Y-%m-%d') AS fin, relectures FROM dates_lecture WHERE user_id = ? AND manga_id = ?", [uid, m]);
        const [[p]] = await pool.query('SELECT MIN(read_at) AS premier FROM read_chapters WHERE user_id = ? AND manga_id = ?', [uid, m]);
        const [[f]] = await pool.query("SELECT status_updated_at AS le FROM favorites WHERE user_id = ? AND manga_id = ? AND status = 'completed'", [uid, m]);
        res.json({
            debut: d ? d.debut : null, fin: d ? d.fin : null, relectures: d ? Number(d.relectures) : 0,
            suggestion: { debut: p && p.premier ? jourDe(p.premier) : null, fin: f && f.le ? jourDe(f.le) : null },
        });
    } catch (e) { next(e); }
}

async function setDatesLecture(req, res, next) {
    try {
        const demain = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
        const v = lireCorps(req.body || {}, demain);
        if (v.erreur) return res.status(400).json({ error: v.erreur });
        const uid = req.user.id, m = req.params.mangaId;
        if (!v.debut && !v.fin && !v.relectures) {
            await pool.query('DELETE FROM dates_lecture WHERE user_id = ? AND manga_id = ?', [uid, m]);
        } else {
            await pool.query(
                `INSERT INTO dates_lecture (user_id, manga_id, debut, fin, relectures) VALUES (?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE debut = VALUES(debut), fin = VALUES(fin), relectures = VALUES(relectures)`,
                [uid, m, v.debut, v.fin, v.relectures]);
        }
        res.json({ ok: true, debut: v.debut, fin: v.fin, relectures: v.relectures });
    } catch (e) { next(e); }
}

async function deleteDatesLecture(req, res, next) {
    try {
        await pool.query('DELETE FROM dates_lecture WHERE user_id = ? AND manga_id = ?', [req.user.id, req.params.mangaId]);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

module.exports = { jourValide, getDatesLecture, setDatesLecture, deleteDatesLecture, _lireCorps: lireCorps };
