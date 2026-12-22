// controllers/compte/listes-suivies.js — suivre ou signaler une liste publique (PAGE-18)
//
// Une liste publique se lisait et se copiait (#369). On ne pouvait ni la
// retrouver plus tard sans garder le lien, ni dire qu'elle n'avait rien à
// faire là. Suivre la range dans « Listes suivies » de ses collections, à
// jour de ce que son auteur y ajoute (c'est l'original, pas une copie).
// Signaler la met dans la file de modération, à côté des commentaires.
//
// Les mêmes règles que la page publique : une liste privée, ou dont l'auteur
// a un profil privé, répond 404, sans dire laquelle des deux.
'use strict';
const { pool } = require('../../config/db');

/** La liste, si elle est publique et que son auteur l'est aussi ; sinon null. */
async function listePublique(id) {
    const n = parseInt(id, 10);
    if (!Number.isSafeInteger(n) || n <= 0) return null;
    const [[l]] = await pool.query(
        `SELECT l.id, l.user_id, s.data AS reglages FROM lists l LEFT JOIN user_settings s ON s.user_id = l.user_id
         WHERE l.id = ? AND l.is_public = 1`, [n]);
    if (!l) return null;
    if (l.reglages) {
        let st = l.reglages;
        try { st = typeof st === 'string' ? JSON.parse(st) : st; } catch (e) { st = null; }
        if (st?.privacy?.privateProfile) return null;
    }
    return { id: l.id, userId: l.user_id };
}

const INTROUVABLE = { error: 'Liste introuvable' };

// GET /me/listes-suivies — celles qui sont encore publiques. Une liste
// redevenue privée n'est pas oubliée : elle réapparaît si elle se rouvre.
async function lister(req, res, next) {
    try {
        const [lignes] = await pool.query(
            `SELECT l.id, l.name, l.description, u.username AS owner, ls.suivie_le, s.data AS reglages,
                    (SELECT COUNT(*) FROM list_items li WHERE li.list_id = l.id) AS items
             FROM listes_suivies ls
             JOIN lists l ON l.id = ls.list_id AND l.is_public = 1
             JOIN users u ON u.id = l.user_id
             LEFT JOIN user_settings s ON s.user_id = l.user_id
             WHERE ls.user_id = ? ORDER BY ls.suivie_le DESC`, [req.user.id]);
        // De quoi la reconnaître : ses cinq premières couvertures (UXD-75).
        const couvertures = new Map();
        if (lignes.length) {
            const [c] = await pool.query(
                `SELECT list_id, manga_id, cover FROM (
                    SELECT list_id, manga_id, cover, ROW_NUMBER() OVER (PARTITION BY list_id ORDER BY position, added_at) AS rang
                    FROM list_items WHERE list_id IN (?)) x WHERE rang <= 5 ORDER BY list_id, rang`, [lignes.map((l) => l.id)]);
            for (const x of c) couvertures.set(x.list_id, [...(couvertures.get(x.list_id) || []), { id: x.manga_id, cover: x.cover }]);
        }
        const prive = (d) => { try { return !!(typeof d === 'string' ? JSON.parse(d) : d)?.privacy?.privateProfile; } catch (e) { return false; } };
        res.json(lignes.filter((l) => !prive(l.reglages)).map((l) => ({
            id: l.id, name: l.name, description: l.description, owner: l.owner, items: Number(l.items), suivieLe: l.suivie_le,
            couvertures: couvertures.get(l.id) || [],
        })));
    } catch (e) { next(e); }
}

// PUT /me/listes-suivies/:listId
async function suivre(req, res, next) {
    try {
        const l = await listePublique(req.params.listId);
        if (!l) return res.status(404).json(INTROUVABLE);
        if (l.userId === req.user.id) return res.status(400).json({ error: 'C’est ta liste : elle est déjà dans tes collections.' });
        await pool.query('INSERT IGNORE INTO listes_suivies (user_id, list_id) VALUES (?, ?)', [req.user.id, l.id]);
        res.json({ suivie: true });
    } catch (e) { next(e); }
}

// DELETE /me/listes-suivies/:listId — toujours possible, même si la liste
// est devenue privée entre-temps.
async function nePlusSuivre(req, res, next) {
    try {
        const n = parseInt(req.params.listId, 10);
        if (Number.isSafeInteger(n)) await pool.query('DELETE FROM listes_suivies WHERE user_id = ? AND list_id = ?', [req.user.id, n]);
        res.json({ suivie: false });
    } catch (e) { next(e); }
}

// POST /lists/:listId/signaler { raison }
async function signaler(req, res, next) {
    try {
        const l = await listePublique(req.params.listId);
        if (!l) return res.status(404).json(INTROUVABLE);
        if (l.userId === req.user.id) return res.status(400).json({ error: 'On ne signale pas sa propre liste.' });
        const raison = String((req.body || {}).raison || '').trim().slice(0, 255) || null;
        // Un seul signalement ouvert par personne et par liste : insister ne
        // le fait pas monter dans la file.
        const [[deja]] = await pool.query("SELECT id FROM reports WHERE reporter_id = ? AND list_id = ? AND status = 'open'", [req.user.id, l.id]);
        if (deja) return res.json({ ok: true, deja: true });
        await pool.query('INSERT INTO reports (reporter_id, list_id, reason) VALUES (?, ?, ?)', [req.user.id, l.id, raison]);
        res.status(201).json({ ok: true });
    } catch (e) { next(e); }
}

module.exports = { listePublique, listerListesSuivies: lister, suivreListe: suivre, nePlusSuivreListe: nePlusSuivre, signalerListe: signaler };
