// controllers/compte/progression.js — progression, historique, position par appareil, chapitres lus
// Découpé de user.controller.js (audit ARC-03), sans changement de comportement.
'use strict';
const { pool } = require('../../config/db');
const Auth = require('../auth.controller');
const { jourValide } = require('./dates-lecture');
const { numeroChapitre, pushEvent, pagination, pageSql, repondrePage } = require('./commun');
const { signaler } = require('../../lib/suivi/envois');
const clubs = require('../../lib/clubs');   // SOC-09
const presence = require('../../lib/presence-discord');

// ──────────────────────────────────────────────────────────────
// PROGRESS
// ──────────────────────────────────────────────────────────────
async function getAllProgress(req, res, next) {
    try {
        const sql = 'SELECT manga_id, chapter_id, chapter_number, page, total_pages, source, updated_at FROM progress WHERE user_id = ?';
        const enPosition = r => ({
            chapterId:  r.chapter_id,
            chapter:    r.chapter_number,
            page:       r.page,
            totalPages: r.total_pages || null,   // audit HIST2
            source:     r.source || null,
            updatedAt:  r.updated_at,
        });
        // ING-07 : avec `limit` ou `offset`, une tranche { items, total } —
        // chaque élément porte son mangaId. Sans, l'objet par série, comme avant.
        const p = pagination(req);
        if (p.demande) {
            const { rows, total } = await pageSql(p, sql, [req.user.id], 'ORDER BY updated_at DESC, manga_id');
            return repondrePage(res, p, rows.map(r => ({ mangaId: r.manga_id, ...enPosition(r) })), total);
        }
        const [rows] = await pool.query(sql + ' ORDER BY updated_at DESC', [req.user.id]);
        const map = {};
        rows.forEach(r => { map[r.manga_id] = enPosition(r); });
        res.json(map);
    } catch (e) { next(e); }
}

async function setProgress(req, res, next) {
    try {
        await enregistrerPosition(req, req.params.mangaId, req.body);
        res.json({ ok: true });
        presence.lecture(req, req.params.mangaId, req.body);   // INT-08 : après la réponse, sans l'attendre
    } catch (e) { next(e); }
}

/** Écrit la position d'une série. Aussi appelée quand une liseuse tourne les pages (INT-01). */
async function enregistrerPosition(req, mangaId, corps) {
    const { chapterId, chapter, page, totalPages, source } = corps;
    // total_pages (audit HIST2) : persiste le vrai nombre de pages du
    // chapitre pour que le profil calcule un % exact au lieu de deviner 20.
    const tp = Number.isFinite(parseInt(totalPages, 10)) && parseInt(totalPages, 10) > 0
        ? parseInt(totalPages, 10) : null;
    // Audit AMEL-29 : le dernier écrivain gagnait, sans comparaison de
    // dates. Deux appareils qui lisent la même série — un téléphone hors
    // ligne qui rejoue sa file au retour du réseau, une tablette restée
    // ouverte — pouvaient donc faire RECULER la progression : l'écriture
    // arrivée en dernier écrasait la plus avancée.
    //
    // `updated_at` sert d'arbitre. `clientAt` est la date à laquelle le
    // client a réellement lu ; sans elle on retombe sur l'heure du serveur,
    // ce qui reste le comportement d'avant.
    //
    // La comparaison est faite DANS le UPDATE, pas en JS : deux requêtes
    // concurrentes sur la même ligne s'entrelaceraient entre le SELECT et
    // l'UPDATE, et on retomberait sur le défaut qu'on corrige.
    // Chapitre précédemment enregistré : l'événement « lu » ne part qu'au
    // CHANGEMENT de chapitre. Avant, chaque page tournée (sauvegarde
    // débouncée) en créait un — l'activité et les statistiques comptaient
    // 69 lectures pour une semaine de 19 chapitres.
    const [[avant]] = await pool.query(
        'SELECT chapter_id FROM progress WHERE user_id = ? AND manga_id = ?', [req.user.id, mangaId]);
    // DAT-21 : une date venue du FUTUR (horloge d'appareil déréglée) gagnait
    // contre toutes les suivantes : la position restait figée sur tous les
    // appareils, et chaque enregistrement répondait pourtant « réussi ».
    // Une date lointaine (2150) faisait même échouer la requête. La date
    // du client est donc bornée par celle du serveur.
    const clientAt = Number.isFinite(Date.parse(corps.clientAt || ''))
        ? new Date(Math.min(Date.parse(corps.clientAt), Date.now())) : null;
    await pool.query(
        `INSERT INTO progress (user_id, manga_id, chapter_id, chapter_number, page, total_pages, source, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))
         ON DUPLICATE KEY UPDATE
            chapter_id     = IF(VALUES(updated_at) >= updated_at, VALUES(chapter_id),     chapter_id),
            chapter_number = IF(VALUES(updated_at) >= updated_at, VALUES(chapter_number), chapter_number),
            page           = IF(VALUES(updated_at) >= updated_at, VALUES(page),           page),
            total_pages    = IF(VALUES(updated_at) >= updated_at, VALUES(total_pages),    total_pages),
            source         = IF(VALUES(updated_at) >= updated_at, COALESCE(VALUES(source), source), source),
            updated_at     = GREATEST(updated_at, VALUES(updated_at))`,
        [req.user.id, mangaId, chapterId || null, numeroChapitre(chapter), page || 1, tp, source || null, clientAt]
    );
    await noterPositionAppareil(req, mangaId, { chapterId, chapter, page, tp, source, clientAt });
    await enregistrerHistorique(req.user.id, mangaId, chapterId, chapter, page, source);
    if (!avant || avant.chapter_id !== (chapterId || null)) {
        await pushEvent(req.user.id, 'read',
            { mangaId, source, chapterId, metadata: { chapter, page } }, req);
    }
}

// ── Historique de progression (audit AMEL-28) ────────────────
// `progress` ne garde qu'une ligne par (compte, série) : ouvrir par erreur le
// chapitre 1 d'une série lue au chapitre 300 écrasait définitivement la
// position. On conserve une trace, mais UNIQUEMENT aux changements de chapitre
// — enregistrer chaque page tournée produirait des milliers de lignes par série
// sans rien apporter : ce qu'on veut retrouver, c'est « j'étais au chapitre
// 300 », pas « page 14 ».
const HISTO_MAX = 20;

async function enregistrerHistorique(userId, mangaId, chapterId, chapter, page, source) {
    if (!chapterId) return;
    try {
        const [[dernier]] = await pool.query(
            `SELECT chapter_id FROM progress_history
             WHERE user_id = ? AND manga_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 1`,
            [userId, mangaId]);
        if (dernier && dernier.chapter_id === chapterId) return;   // même chapitre : rien à noter

        await pool.query(
            `INSERT INTO progress_history (user_id, manga_id, chapter_id, chapter_number, page, source)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [userId, mangaId, chapterId, numeroChapitre(chapter), page || 1, source || null]);

        // Purge bornée : sans elle, une longue série accumulerait indéfiniment.
        // On garde les 20 dernières positions, ce qui couvre largement le
        // « je viens de perdre ma place » sans devenir un journal de lecture.
        await pool.query(
            `DELETE FROM progress_history
             WHERE user_id = ? AND manga_id = ?
               AND id NOT IN (
                   SELECT id FROM (
                       SELECT id FROM progress_history
                       WHERE user_id = ? AND manga_id = ?
                       ORDER BY recorded_at DESC, id DESC LIMIT ?
                   ) AS derniers
               )`,
            [userId, mangaId, userId, mangaId, HISTO_MAX]);
    } catch (e) {
        // L'historique est un filet de sécurité, pas une donnée critique : son
        // échec ne doit jamais empêcher d'enregistrer la progression elle-même.
        console.warn('[progress] historique non enregistré :', e.code || e.message);
    }
}

// GET /api/me/progress/:mangaId/history — positions précédentes
// ── Position par appareil ──────────────────────────────────
// L'appareil : un téléphone appairé a son identifiant (VIII.5.1) ; un
// navigateur envoie le sien (un uuid tiré une fois et gardé en local). Le nom
// vient de l'appairage, sinon du navigateur (« Chrome sur Windows ») : c'est
// ce que l'utilisateur reconnaît dans la liste de ses sessions.
async function appareilDe(req) {
    if (req.appareil) return req.appareil;   // déjà connu : une liseuse (INT-01)
    if (req.deviceId) {
        const [[d]] = await pool.query('SELECT nom FROM devices WHERE id = ?', [req.deviceId]);
        return { id: 'dev:' + req.deviceId, nom: d?.nom || 'Appareil appairé' };
    }
    const brut = String(req.body?.appareil || '');
    if (!/^[A-Za-z0-9-]{8,60}$/.test(brut)) return null;
    return { id: 'nav:' + brut, nom: Auth.decrireAppareil(req.headers?.['user-agent']) };
}
async function noterPositionAppareil(req, mangaId, { chapterId, chapter, page, tp, source, clientAt }) {
    const a = await appareilDe(req);
    if (!a) return;
    // Même arbitre que la ligne commune : une écriture plus ancienne (file
    // hors-ligne rejouée) ne fait pas reculer la position de CET appareil.
    await pool.query(
        `INSERT INTO progress_devices (user_id, manga_id, appareil_id, appareil_nom, chapter_id, chapter_number, page, total_pages, source, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))
         ON DUPLICATE KEY UPDATE
            appareil_nom   = VALUES(appareil_nom),
            chapter_id     = IF(VALUES(updated_at) >= updated_at, VALUES(chapter_id),     chapter_id),
            chapter_number = IF(VALUES(updated_at) >= updated_at, VALUES(chapter_number), chapter_number),
            page           = IF(VALUES(updated_at) >= updated_at, VALUES(page),           page),
            total_pages    = IF(VALUES(updated_at) >= updated_at, VALUES(total_pages),    total_pages),
            source         = IF(VALUES(updated_at) >= updated_at, COALESCE(VALUES(source), source), source),
            updated_at     = GREATEST(updated_at, VALUES(updated_at))`,
        [req.user.id, mangaId, a.id, a.nom, chapterId || null, numeroChapitre(chapter), page || 1, tp, source || null, clientAt]);
}

// GET /me/progress/:mangaId/appareils — où en est chaque appareil sur cette série.
async function getProgressAppareils(req, res, next) {
    try {
        const moi = await appareilDe({ ...req, body: { appareil: req.query?.appareil } });
        const [rows] = await pool.query(
            `SELECT appareil_id, appareil_nom, chapter_id, chapter_number, page, total_pages, source, updated_at
             FROM progress_devices WHERE user_id = ? AND manga_id = ?
             ORDER BY updated_at DESC LIMIT 8`, [req.user.id, req.params.mangaId]);
        res.json(rows.map(r => ({
            nom: r.appareil_nom, chapterId: r.chapter_id, chapter: r.chapter_number,
            page: r.page, totalPages: r.total_pages, source: r.source,
            at: new Date(r.updated_at).getTime(), courant: !!moi && r.appareil_id === moi.id,
        })));
    } catch (e) { next(e); }
}

async function getProgressHistory(req, res, next) {
    try {
        const [rows] = await pool.query(
            `SELECT chapter_id, chapter_number, page, source, recorded_at
             FROM progress_history WHERE user_id = ? AND manga_id = ?
             ORDER BY recorded_at DESC, id DESC LIMIT ?`,
            [req.user.id, req.params.mangaId, HISTO_MAX]);
        res.json(rows.map(r => ({
            chapterId: r.chapter_id, chapter: r.chapter_number,
            page: r.page, source: r.source, at: r.recorded_at,
        })));
    } catch (e) { next(e); }
}

// Retire une œuvre de "reprendre la lecture" (efface sa progression)
async function deleteProgress(req, res, next) {
    try {
        await pool.query('DELETE FROM progress WHERE user_id = ? AND manga_id = ?',
            [req.user.id, req.params.mangaId]);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// ──────────────────────────────────────────────────────────────
// READ CHAPTERS
// ──────────────────────────────────────────────────────────────
async function getReadChapters(req, res, next) {
    try {
        const sql = 'SELECT manga_id, chapter_id, chapter_number, read_at FROM read_chapters WHERE user_id = ?';
        // ING-07 : une tranche de chapitres lus, du plus récent au plus ancien,
        // éventuellement pour une seule série (`mangaId`).
        const p = pagination(req, 200, 1000);
        if (p.demande) {
            const serie = typeof req.query.mangaId === 'string' && req.query.mangaId ? req.query.mangaId : null;
            const { rows, total } = await pageSql(p, sql + (serie ? ' AND manga_id = ?' : ''), serie ? [req.user.id, serie] : [req.user.id], 'ORDER BY read_at DESC, chapter_id');
            return repondrePage(res, p, rows.map(r => ({ mangaId: r.manga_id, chapterId: r.chapter_id, chapter: r.chapter_number, readAt: r.read_at })), total);
        }
        const [rows] = await pool.query(sql + ' ORDER BY read_at DESC', [req.user.id]);
        const byManga = {};
        rows.forEach(r => {
            byManga[r.manga_id] = byManga[r.manga_id] || [];
            byManga[r.manga_id].push({ chapterId: r.chapter_id, chapter: r.chapter_number, readAt: r.read_at });
        });
        res.json(byManga);
    } catch (e) { next(e); }
}

// Tient le compteur de non-lus (migration 22) à jour entre deux scans :
// lire un chapitre le fait baisser tout de suite dans la bibliothèque.
function ajusterNonLus(uid, mangaId, delta) {
    if (!delta) return Promise.resolve();
    return pool.query(
        `UPDATE favorites SET unread_count = GREATEST(unread_count + ?, 0)
         WHERE user_id = ? AND manga_id = ? AND unread_count IS NOT NULL`,
        [delta, uid, mangaId]
    ).catch(() => { /* colonne absente : sans gravité */ });
}

async function marquerLu(req, { mangaId, chapterId, chapter }) {
    const [r] = await pool.query(
        `INSERT IGNORE INTO read_chapters (user_id, manga_id, chapter_id, chapter_number)
         VALUES (?, ?, ?, ?)`,
        [req.user.id, mangaId, chapterId, numeroChapitre(chapter)]
    );
    if (!r.affectedRows) return;
    // `pushEvent` ne lit que `mangaId`, `chapterId`, `source` et `metadata`.
    // `chapter` posé à côté partait donc à la poubelle, en silence : tout
    // chapitre coché depuis la liste produisait un événement sans son numéro,
    // et l'historique affichait « Chapitre ? » pour toujours. Mesuré sur un
    // compte réel : 14 entrées sur 437.
    await pushEvent(req.user.id, 'read', { mangaId, chapterId, metadata: { chapter } }, req);
    await ajusterNonLus(req.user.id, mangaId, -r.affectedRows);
    signaler(req.user.id, mangaId, 'chapitre');   // SUI-06
    clubs.apresLecture(pool, req.user.id, mangaId).catch(() => { /* l'annonce au club n'est pas la lecture */ });
}

async function markChapter(req, res, next) {
    try {
        const { mangaId, chapterId, chapter, read = true } = req.body;
        if (!mangaId || !chapterId) return res.status(400).json({ error: 'mangaId et chapterId requis' });
        if (read) await marquerLu(req, { mangaId, chapterId, chapter });
        else {
            const [r] = await pool.query(
                'DELETE FROM read_chapters WHERE user_id = ? AND chapter_id = ?',
                [req.user.id, chapterId]
            );
            await ajusterNonLus(req.user.id, mangaId, r.affectedRows || 0);
        }
        res.json({ ok: true });
    } catch (e) { next(e); }
}

/** Écrit des chapitres lus. `lignes` : [compte, série, chapitre, numéro] et, si `dates`, le jour. */
async function marquerPlusieurs(uid, mangaId, lignes, dates = false) {
    const [r] = await pool.query(
        `INSERT IGNORE INTO read_chapters (user_id, manga_id, chapter_id, chapter_number${dates ? ', read_at' : ''}) VALUES ?`, [lignes]);
    await ajusterNonLus(uid, mangaId, -(r.affectedRows || 0));
    if (r.affectedRows) { signaler(uid, mangaId, 'chapitre'); clubs.apresLecture(pool, uid, mangaId).catch(() => {}); }
}

// Marque plusieurs chapitres lus en un seul appel (ex. "marquer jusqu'ici")
async function markChaptersBulk(req, res, next) {
    try {
        const { mangaId, chapters } = req.body;
        if (!mangaId || !Array.isArray(chapters) || !chapters.length)
            return res.status(400).json({ error: 'mangaId et chapters[] requis' });
        // SUI-07 : un livre importé a été lu un autre jour. Sans ce jour, vingt
        // livres repris de Goodreads feraient de ce soir le record de l'année.
        const { le } = req.body;
        if (le && (!jourValide(le) || Date.parse(le) > Date.now() + 864e5)) return res.status(400).json({ error: 'Jour de lecture invalide' });
        const values = chapters
            .filter(c => c && c.chapterId)
            .map(c => [req.user.id, mangaId, c.chapterId, (c.chapter ?? null), ...(le ? [le + ' 12:00:00'] : [])]);
        if (!values.length) return res.json({ ok: true, count: 0 });
        await marquerPlusieurs(req.user.id, mangaId, values, !!le);
        res.json({ ok: true, count: values.length });
    } catch (e) { next(e); }
}

// POST /me/read-chapters/unmark-bulk — annulation d'un marquage (audit AMEL-40)
// « Marquer tout comme lu » touche des centaines de chapitres d'un coup et
// n'avait AUCUN retour arrière : un clic malheureux effaçait la frontière entre
// lu et non lu, qui est la donnée la plus longue à reconstituer.
// Le démarquage un par un existait, mais 1 183 requêtes pour annuler un geste
// unique n'est pas une annulation.
async function unmarkChaptersBulk(req, res, next) {
    try {
        const { mangaId, chapterIds } = req.body || {};
        if (!mangaId || !Array.isArray(chapterIds) || !chapterIds.length) {
            return res.status(400).json({ error: 'mangaId et chapterIds[] requis' });
        }
        const ids = chapterIds.filter(c => typeof c === 'string' && c).slice(0, 5000);
        if (!ids.length) return res.json({ ok: true, count: 0 });
        const [r] = await pool.query(
            `DELETE FROM read_chapters
             WHERE user_id = ? AND manga_id = ? AND chapter_id IN (${ids.map(() => '?').join(',')})`,
            [req.user.id, mangaId, ...ids]);
        await ajusterNonLus(req.user.id, mangaId, r.affectedRows || 0);
        res.json({ ok: true, count: r.affectedRows });
    } catch (e) { next(e); }
}

module.exports = {
    getAllProgress,
    setProgress,
    enregistrerPosition,
    deleteProgress,
    getProgressHistory,
    getReadChapters,
    markChapter,
    marquerLu,
    marquerPlusieurs,
    markChaptersBulk,
    unmarkChaptersBulk,
    getProgressAppareils,
};
