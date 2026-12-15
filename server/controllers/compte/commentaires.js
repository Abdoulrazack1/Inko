// controllers/compte/commentaires.js — commentaires : portée, mentions, signalements
// Découpé de user.controller.js (audit ARC-03), sans changement de comportement.
'use strict';
const { pool } = require('../../config/db');
const { notifyMentions } = require('../../lib/notify');
const { createNotification } = require('../../lib/notify');
const { pushEvent } = require('./commun');

// ──────────────────────────────────────────────────────────────
// COMMENTS
// ──────────────────────────────────────────────────────────────

// Audit AMEL-50 : trois portées, et une seule règle pour toutes les
// requêtes de lecture — dupliquer la condition, c'est se garantir qu'une
// des copies finira par diverger et laisser fuiter du privé.
//   private  : seulement son auteur (un carnet, pas un message)
//   instance : les membres connectés de cette instance (l'ancien défaut)
//   public   : tout le monde, y compris les visiteurs non connectés
const VISIBILITES = ['private', 'instance', 'public'];
function visibiliteSql(user) {
    if (user?.role === 'admin') return { where: '1=1', params: [] };   // modération
    if (!user) return { where: "visibility = 'public'", params: [] };
    return { where: "(visibility IN ('public','instance') OR user_id = ?)", params: [user.id] };
}

async function getComments(req, res, next) {
    try {
        // Pagination par fil de discussion (audit N51) : l'ancien plafond dur
        // (300 plus anciens, jamais d'offset) faisait disparaître tout commentaire
        // au-delà du seuil — y compris celui qu'on venait de poster. On pagine
        // désormais les commentaires RACINE du plus récent au plus ancien, et on
        // ramène l'intégralité des réponses de chaque fil affiché pour ne jamais
        // couper un arbre en deux. Le front reconstruit l'arbre via parentId.
        const isAdmin = req.user?.role === 'admin';
        const limit   = Math.min(Math.max(parseInt(req.query.limit  || '50', 10) || 50, 1), 100);
        const offset  = Math.max(parseInt(req.query.offset || '0', 10) || 0, 0);
        // Audit AMEL-50 : filtre de visibilité. Un visiteur anonyme ne voit que
        // le public ; un membre voit en plus l'instance et SES propres notes
        // privées. Le filtre est posé en SQL, pas après coup en JavaScript :
        // un commentaire privé ne doit jamais quitter la base.
        const visSql = visibiliteSql(req.user);
        // Audit AMEL-52 : commentaires d'un chapitre précis. Sans ce filtre,
        // l'ancrage ne servirait qu'à afficher une étiquette.
        const chapId = String(req.query.chapterId || '').trim() || null;
        const filtreChap = chapId ? ' AND chapter_id = ?' : '';
        const [roots] = await pool.query(
            `SELECT id FROM comments
             WHERE manga_id = ? AND parent_id IS NULL AND ${visSql.where}${filtreChap}
             ORDER BY created_at DESC
             LIMIT ? OFFSET ?`,
            [req.params.mangaId, ...visSql.params, ...(chapId ? [chapId] : []), limit, offset]
        );
        let rows = [];
        if (roots.length) {
            [rows] = await pool.query(
                `WITH RECURSIVE thread AS (
                     SELECT id FROM comments WHERE id IN (?)
                     UNION ALL
                     SELECT c.id FROM comments c JOIN thread t ON c.parent_id = t.id
                 )
                 SELECT c.id, c.text, c.chapter_id, c.parent_id, c.created_at,
                        c.visibility, c.spoiler, c.user_id, u.username, u.avatar
                 FROM comments c
                 JOIN users u ON u.id = c.user_id
                 WHERE c.id IN (SELECT id FROM thread) AND ${visSql.where.replace(/\b(visibility|user_id)\b/g, 'c.$1')}
                 ORDER BY c.created_at ASC`,
                [roots.map(r => r.id), ...visSql.params]
            );
        }
        const [[counts]] = await pool.query(
            `SELECT COUNT(*) AS total, COALESCE(SUM(parent_id IS NULL), 0) AS roots
             FROM comments WHERE manga_id = ? AND ${visSql.where}${filtreChap}`,
            [req.params.mangaId, ...visSql.params, ...(chapId ? [chapId] : [])]
        );
        let reportCounts = {};
        if (isAdmin && rows.length) {
            const [reps] = await pool.query(
                `SELECT comment_id, COUNT(*) AS n FROM reports
                 WHERE status = 'open' AND comment_id IN (?) GROUP BY comment_id`,
                [rows.map(r => r.id)]
            );
            reps.forEach(r => { reportCounts[r.comment_id] = r.n; });
        }
        res.json({
            items: rows.map(r => ({
                id: r.id, text: r.text, chapterId: r.chapter_id,
                parentId: r.parent_id || null,
                visibility: r.visibility, spoiler: !!r.spoiler,
                user: r.username, avatar: r.avatar || r.username[0].toUpperCase(),
                createdAt: r.created_at,
                reports: reportCounts[r.id] || 0,
            })),
            total: Number(counts.total) || 0,
            hasMore: offset + roots.length < Number(counts.roots),
        });
    } catch (e) { next(e); }
}

// Derniers commentaires toutes séries confondues (vitrine catalogue)
async function getRecentComments(req, res, next) {
    try {
        const limit = Math.min(Math.max(parseInt(req.query.limit || '6', 10) || 6, 1), 20);   // API-14
        const [rows] = await pool.query(
            `SELECT c.id, c.text, c.manga_id, c.created_at, c.spoiler,
                    u.username, u.avatar,
                    rt.rating,
                    (SELECT f.title  FROM favorites f WHERE f.manga_id = c.manga_id AND f.title IS NOT NULL LIMIT 1) AS manga_title,
                    (SELECT f.source FROM favorites f WHERE f.manga_id = c.manga_id AND f.source IS NOT NULL LIMIT 1) AS manga_source
             FROM comments c
             JOIN users u ON u.id = c.user_id
             LEFT JOIN ratings rt ON rt.user_id = c.user_id AND rt.manga_id = c.manga_id
             WHERE c.visibility IN ('public','instance')
             ORDER BY c.created_at DESC
             LIMIT ?`,
            [limit]
        );
        res.json(rows.map(r => ({
            id: r.id, text: r.text, mangaId: r.manga_id, spoiler: !!r.spoiler,
            mangaTitle: r.manga_title || null, mangaSource: r.manga_source || null,
            rating: r.rating || null,
            user: r.username, avatar: r.avatar || r.username[0].toUpperCase(),
            createdAt: r.created_at,
        })));
    } catch (e) { next(e); }
}

async function addComment(req, res, next) {
    try {
        const { text, chapterId, parentId, spoiler } = req.body;
        const mangaId = req.params.mangaId;
        if (!text || text.trim().length < 1)
            return res.status(400).json({ error: 'Commentaire vide' });
        if (text.length > 1000)
            return res.status(400).json({ error: 'Commentaire trop long (1000 caractères max)' });
        // Audit AMEL-50 : une portée inconnue ne doit pas silencieusement
        // retomber sur le défaut le plus ouvert — on refuse.
        let visibility = req.body.visibility || 'instance';
        if (!VISIBILITES.includes(visibility))
            return res.status(400).json({ error: 'Portée invalide (private, instance ou public)' });

        // Réponse : valide que le parent existe et appartient à la même œuvre
        let parent = null;
        if (parentId) {
            const [[p]] = await pool.query(
                'SELECT id, user_id, visibility FROM comments WHERE id = ? AND manga_id = ?',
                [parentId, mangaId]
            );
            if (!p) return res.status(400).json({ error: 'Commentaire parent introuvable' });
            parent = p;
            // Une réponse ne peut pas être plus visible que ce à quoi elle
            // répond : elle en cite le contenu, l'élargir le divulguerait.
            if (VISIBILITES.indexOf(visibility) > VISIBILITES.indexOf(p.visibility))
                visibility = p.visibility;
        }

        const [r] = await pool.query(
            'INSERT INTO comments (user_id, manga_id, chapter_id, text, parent_id, visibility, spoiler) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [req.user.id, mangaId, chapterId || null, text.trim(), parent ? parent.id : null,
                visibility, spoiler ? 1 : 0]
        );
        await pushEvent(req.user.id, 'comment', { mangaId, chapterId }, req);

        // Notifications : réponse au parent + mentions @username.
        // Un commentaire privé ne notifie personne — la notification porte les
        // 140 premiers caractères du texte, elle contournerait la portée que
        // l'on vient d'appliquer en base.
        const link = `/serie.html?id=${encodeURIComponent(mangaId)}#comment-${r.insertId}`;
        if (visibility !== 'private') {
            if (parent && parent.user_id !== req.user.id) {
                await createNotification(parent.user_id, {
                    type: 'reply', title: `@${req.user.username} a répondu à ton commentaire`,
                    body: text.trim().slice(0, 140), link, actor: req.user.username,
                });
            }
            await notifyMentions(text, { actor: req.user.username, link });
        }

        res.json({ id: r.insertId, ok: true });
    } catch (e) { next(e); }
}

// Signaler un commentaire (modération)
async function reportComment(req, res, next) {
    try {
        const commentId = parseInt(req.params.commentId, 10);
        if (!commentId) return res.status(400).json({ error: 'Commentaire invalide' });
        const { reason } = req.body || {};
        const [[c]] = await pool.query('SELECT id, manga_id FROM comments WHERE id = ?', [commentId]);
        if (!c) return res.status(404).json({ error: 'Commentaire introuvable' });
        // Un seul signalement ouvert par utilisateur et par commentaire
        const [[dup]] = await pool.query(
            `SELECT id FROM reports WHERE reporter_id = ? AND comment_id = ? AND status = 'open'`,
            [req.user.id, commentId]
        );
        if (dup) return res.json({ ok: true, already: true });
        await pool.query(
            'INSERT INTO reports (reporter_id, comment_id, manga_id, reason) VALUES (?, ?, ?, ?)',
            [req.user.id, commentId, c.manga_id, (reason || '').slice(0, 255) || null]
        );
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// Supprimer son propre commentaire (ou tout commentaire si admin)
async function deleteComment(req, res, next) {
    try {
        const commentId = parseInt(req.params.commentId, 10);
        if (!commentId) return res.status(400).json({ error: 'Commentaire invalide' });
        const isAdmin = req.user.role === 'admin';
        const [r] = await pool.query(
            `DELETE FROM comments WHERE id = ?` + (isAdmin ? '' : ' AND user_id = ?'),
            isAdmin ? [commentId] : [commentId, req.user.id]
        );
        if (!r.affectedRows) return res.status(404).json({ error: 'Introuvable ou non autorisé' });
        res.json({ ok: true });
    } catch (e) { next(e); }
}

module.exports = {
    getComments,
    addComment,
    getRecentComments,
    reportComment,
    deleteComment,
};
