// controllers/compte/sagas.js — relier des séries dans leur ordre de lecture (BIB-15)
// ------------------------------------------------------------
// Une saga n'est qu'un nom et un rang posés sur des séries SUIVIES : elle ne
// crée jamais de favori, et disparaît avec sa dernière série.
const { enTransaction, idOeuvreValide } = require('./commun');

const nomSaga = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, 160) : '');

/**
 * PUT /me/sagas { nom, ancien?, series: [ids dans l'ordre] }
 * Remplace la saga `nom` (et `ancien`, si on la renomme). Une liste vide la défait.
 */
async function definirSaga(req, res, next) {
    try {
        const nom = nomSaga(req.body?.nom), ancien = nomSaga(req.body?.ancien);
        const ids = [...new Set((Array.isArray(req.body?.series) ? req.body.series : []).filter(idOeuvreValide).map(String))].slice(0, 200);
        if (!nom) return res.status(400).json({ error: 'Donne un nom à la saga', code: 'SAISIE_INVALIDE' });
        const count = await enTransaction(async (cx) => {
            await cx.query('UPDATE favorites SET saga = NULL, saga_rang = NULL WHERE user_id = ? AND saga IN (?)', [req.user.id, [nom, ancien || nom]]);
            let n = 0;
            for (const id of ids) {
                const [r] = await cx.query('UPDATE favorites SET saga = ?, saga_rang = ? WHERE user_id = ? AND manga_id = ?', [nom, n + 1, req.user.id, id]);
                if (r.affectedRows) n++;
            }
            return n;
        });
        res.json({ ok: true, nom, count });
    } catch (e) { next(e); }
}

module.exports = { definirSaga };
