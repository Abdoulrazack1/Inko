// controllers/compte/historique.js — toutes les lectures, page par page (STA-04)
//
// `/me/events` s'arrête à 500 lignes et compte les reprises. Ici on lit
// `read_chapters` : une ligne par chapitre lu, depuis le premier jour.
'use strict';
const { pool } = require('../../config/db');

const PAR_PAGE = 60;
const TITRE = "COALESCE(NULLIF(f.title, ''), (SELECT MAX(li.title) FROM list_items li JOIN lists l ON l.id = li.list_id WHERE l.user_id = rc.user_id AND li.manga_id = rc.manga_id))";

/**
 * GET /me/history?q=&avant=<secondes>&apres=<chapitre>
 * `avant` seul saute à une date ; avec `apres`, c'est la suite de la page
 * précédente. Une position et non un numéro de page : retirer une ligne ne
 * fait pas sauter la suivante.
 */
async function lireHistorique(req, res, next) {
    try {
        const uid = req.user.id;
        const ou = ['rc.user_id = ?'], p = [uid];
        const avant = Number(req.query.avant);
        if (req.query.avant !== undefined && req.query.avant !== '') {
            if (!Number.isInteger(avant) || avant < 0 || avant > 4102444800) return res.status(400).json({ error: 'date invalide' });
            const apres = typeof req.query.apres === 'string' ? req.query.apres.slice(0, 191) : '';
            if (apres) {
                ou.push('(rc.read_at < FROM_UNIXTIME(?) OR (rc.read_at = FROM_UNIXTIME(?) AND rc.chapter_id < ?))');
                p.push(avant, avant, apres);
            } else { ou.push('rc.read_at < FROM_UNIXTIME(?)'); p.push(avant); }
        }
        const q = (typeof req.query.q === 'string' ? req.query.q : '').trim().slice(0, 100);
        if (q) {
            const motif = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
            ou.push(`(${TITRE} LIKE ? OR rc.manga_id LIKE ?)`);
            p.push(motif, motif);
        }
        const [lignes] = await pool.query(
            `SELECT rc.manga_id, rc.chapter_id, rc.chapter_number, UNIX_TIMESTAMP(rc.read_at) AS lu,
                    ${TITRE} AS titre, f.cover, COALESCE(f.source, pr.source) AS source
             FROM read_chapters rc
             LEFT JOIN favorites f ON f.user_id = rc.user_id AND f.manga_id = rc.manga_id
             LEFT JOIN progress pr ON pr.user_id = rc.user_id AND pr.manga_id = rc.manga_id
             WHERE ${ou.join(' AND ')}
             ORDER BY rc.read_at DESC, rc.chapter_id DESC LIMIT ${PAR_PAGE + 1}`, p);
        const encore = lignes.length > PAR_PAGE;
        const page = lignes.slice(0, PAR_PAGE);

        // Série ni suivie ni en cours : le journal sait d'où elle venait.
        const orphelines = [...new Set(page.filter((l) => !l.source).map((l) => l.manga_id))];
        if (orphelines.length) {
            const [e] = await pool.query(
                'SELECT manga_id, MAX(source) AS source FROM events WHERE user_id = ? AND source IS NOT NULL AND manga_id IN (?) GROUP BY manga_id',
                [uid, orphelines]);
            const parId = new Map(e.map((x) => [x.manga_id, x.source]));
            page.forEach((l) => { l.source = l.source || parId.get(l.manga_id) || null; });
        }
        const der = page[page.length - 1];
        res.json({
            lectures: page.map((l) => ({
                mangaId: l.manga_id, chapterId: l.chapter_id, chapitre: l.chapter_number,
                luLe: Number(l.lu) * 1000, titre: l.titre || null, cover: l.cover || null, source: l.source || null,
            })),
            suite: encore ? { avant: Number(der.lu), apres: der.chapter_id } : null,
        });
    } catch (e) { next(e); }
}

module.exports = { lireHistorique };
