// ============================================================
// notes.controller.js — Journal de lecture : notes personnelles
// ------------------------------------------------------------
// Notes privées prises pendant la lecture, rattachées au contexte
// (série / chapitre / page). Synchronisées côté serveur comme les
// favoris et la progression.
// ============================================================
const { pool } = require('../config/db');
const couverture = require('../lib/couverture');   // SEC-22
const { formateurJour } = require('../lib/jours');
const vignette = require('../lib/vignette');   // STA-08
const ailleurs = require('../lib/journal-ailleurs');   // STA-07

const IMAGE_REFUSEE = { error: 'Cette image ne peut pas être jointe (format ou taille).', code: 'IMAGE_REFUSEE' };
const MOODS = ['love', 'wow', 'laugh', 'cry', 'angry', 'think', 'fear', 'meh'];

// STA-08 : l'image ne voyage jamais avec la liste (500 notes, 500 images) ;
// la note dit seulement qu'elle existe.
const COLONNES = `id, manga_id, source, manga_title, cover, chapter_id, chapter_num, page, body, mood,
    created_at, updated_at, kind, pinned, couleur, image IS NOT NULL AS avec_image`;
const relire = async (id) => mapNote((await pool.query(`SELECT ${COLONNES} FROM reading_notes WHERE id = ?`, [id]))[0][0]);

function mapNote(r) {
    return {
        id: r.id,
        mangaId: r.manga_id,
        source: r.source || null,
        mangaTitle: r.manga_title || null,
        cover: couverture.brute(r.cover),   // SEC-22 : même filtre en lecture (notes déjà enregistrées)
        chapterId: r.chapter_id || null,
        chapterNum: r.chapter_num != null ? Number(r.chapter_num) : null,
        page: r.page != null ? r.page : null,
        body: r.body,
        mood: r.mood || null,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        kind: r.kind || 'note',
        pinned: !!r.pinned,
        image: !!r.avec_image,
        couleur: r.couleur || null,
    };
}

// Types d'entrée du journal (migration 23). « note » reste le défaut : les
// notes prises dans le lecteur n'ont rien à préciser.
const KINDS = ['note', 'citation', 'reflexion'];
// ROM-01 : la couleur d'un passage surligné dans un roman.
const COULEURS = ['jaune', 'vert', 'bleu', 'rose'];

// GET /api/me/notes?manga=&q=&limit=  — journal (tout) ou notes d'une série
async function listNotes(req, res, next) {
    try {
        const uid = req.user.id;
        const manga = req.query.manga;
        const q = String(req.query.q || '').trim();
        const limit  = Math.min(Math.max(parseInt(req.query.limit || '500', 10) || 500, 1), 1000);   // API-14 : ?limit=abc
        // Audit J2/J3 : offset + total — au-delà de la limite, les notes les
        // plus anciennes disparaissaient silencieusement du Journal (et de sa
        // recherche), sans indicateur ni « charger plus ».
        const offset = Math.max(0, parseInt(req.query.offset || '0', 10) || 0);
        const where = ['user_id = ?'];
        const params = [uid];
        if (manga) { where.push('manga_id = ?'); params.push(manga); }
        if (q) { where.push('(body LIKE ? OR manga_title LIKE ?)'); params.push('%' + q + '%', '%' + q + '%'); }
        const [rows] = await pool.query(
            `SELECT ${COLONNES} FROM reading_notes WHERE ${where.join(' AND ')} ORDER BY pinned DESC, created_at DESC LIMIT ${limit} OFFSET ${offset}`,
            params
        );
        const [[tot]] = await pool.query(
            `SELECT COUNT(*) AS n FROM reading_notes WHERE ${where.join(' AND ')}`, params
        );
        res.json({ notes: rows.map(mapNote), total: tot.n });
    } catch (e) { next(e); }
}

// GET /api/me/notes/stats — compteurs pour le journal (total, séries, humeurs)
async function notesStats(req, res, next) {
    try {
        const uid = req.user.id;
        const [[c]] = await pool.query(
            'SELECT COUNT(*) AS total, COUNT(DISTINCT manga_id) AS series FROM reading_notes WHERE user_id = ?',
            [uid]
        );
        const [moods] = await pool.query(
            'SELECT mood, COUNT(*) AS n FROM reading_notes WHERE user_id = ? AND mood IS NOT NULL GROUP BY mood',
            [uid]
        );
        res.json({ total: c.total || 0, series: c.series || 0, moods: Object.fromEntries(moods.map(m => [m.mood, m.n])) });
    } catch (e) { next(e); }
}

// POST /api/me/notes — crée une note
async function createNote(req, res, next) {
    try {
        const b = req.body || {};
        if (!b.mangaId) return res.status(400).json({ error: 'mangaId requis' });
        const body = String(b.body || '').trim();
        const image = b.image ? vignette.valider(b.image) : null;
        if (b.image && !image) return res.status(400).json(IMAGE_REFUSEE);
        if (!body && !image) return res.status(400).json({ error: 'La note est vide' });
        if (body.length > 5000) return res.status(400).json({ error: 'Note trop longue (5000 caractères max)' });
        const mood = MOODS.includes(b.mood) ? b.mood : null;
        const kind = KINDS.includes(b.kind) ? b.kind : 'note';
        // UX-01 : « Annuler » une suppression recrée la note ; elle garde sa
        // date d'origine (et donc sa place dans le journal). Seulement une
        // date passée et valide : on ne fabrique pas d'entrée « future ».
        const quand = b.createdAt ? new Date(b.createdAt) : null;
        const createdAt = quand && !Number.isNaN(quand.getTime()) && quand.getTime() <= Date.now() ? quand : new Date();
        const [r] = await pool.query(
            `INSERT INTO reading_notes
                (user_id, manga_id, source, manga_title, cover, chapter_id, chapter_num, page, body, mood, kind, created_at, image, couleur)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [req.user.id, b.mangaId, b.source || null, b.mangaTitle || null, couverture.brute(b.cover),
             b.chapterId || null, b.chapterNum != null && b.chapterNum !== '' ? b.chapterNum : null,
             b.page != null ? parseInt(b.page, 10) : null, body, mood, kind, createdAt, image,
             COULEURS.includes(b.couleur) ? b.couleur : null]
        );
        ailleurs.prevenir(req.user.id);
        res.json({ ok: true, note: await relire(r.insertId) });
    } catch (e) { next(e); }
}

// PUT /api/me/notes/:id — édite le texte / l'humeur (propriétaire uniquement)
async function updateNote(req, res, next) {
    try {
        const b = req.body || {};
        // Épingler ou changer la couleur seuls : pas besoin de renvoyer le texte.
        const seul = b.body !== undefined ? null
            : typeof b.pinned === 'boolean' ? ['pinned', b.pinned ? 1 : 0]
                : COULEURS.includes(b.couleur) ? ['couleur', b.couleur] : null;
        if (seul) {
            const [r0] = await pool.query(`UPDATE reading_notes SET ${seul[0]} = ? WHERE id = ? AND user_id = ?`,
                [seul[1], req.params.id, req.user.id]);
            if (!r0.affectedRows) return res.status(404).json({ error: 'Note introuvable' });
            return res.json({ ok: true, note: await relire(req.params.id) });
        }
        const body = String(b.body || '').trim();
        // `image` : une nouvelle, `null` pour la retirer, absente pour ne pas y toucher.
        const image = b.image ? vignette.valider(b.image) : b.image;
        if (b.image && !image) return res.status(400).json(IMAGE_REFUSEE);
        if (!body && !image) {
            const [[n]] = image === null ? [[null]]
                : await pool.query('SELECT id FROM reading_notes WHERE id = ? AND user_id = ? AND image IS NOT NULL', [req.params.id, req.user.id]);
            if (!n) return res.status(400).json({ error: 'La note est vide' });
        }
        if (body.length > 5000) return res.status(400).json({ error: 'Note trop longue (5000 caractères max)' });
        // Audit B1 : COALESCE(?, mood) rendait l'humeur ineffaçable — un
        // mood:null explicite (décocher l'humeur) était ignoré par MySQL.
        // Trois cas distincts : humeur valide → SET, null explicite → efface,
        // absent du payload → inchangée.
        const sets = ['body = ?'];
        const vals = [body];
        if (KINDS.includes(b.kind)) { sets.push('kind = ?'); vals.push(b.kind); }
        if (COULEURS.includes(b.couleur)) { sets.push('couleur = ?'); vals.push(b.couleur); }
        if (typeof b.pinned === 'boolean') { sets.push('pinned = ?'); vals.push(b.pinned ? 1 : 0); }
        if (MOODS.includes(b.mood)) { sets.push('mood = ?'); vals.push(b.mood); }
        else if (b.mood === null)   { sets.push('mood = NULL'); }
        if (image !== undefined) { sets.push('image = ?'); vals.push(image); }
        vals.push(req.params.id, req.user.id);
        const [r] = await pool.query(
            `UPDATE reading_notes SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`,
            vals
        );
        if (!r.affectedRows) return res.status(404).json({ error: 'Note introuvable' });
        ailleurs.prevenir(req.user.id);
        res.json({ ok: true, note: await relire(req.params.id) });
    } catch (e) { next(e); }
}

// GET /api/me/notes/:id/image — l'image jointe (propriétaire uniquement)
async function imageNote(req, res, next) {
    try {
        const [[r]] = await pool.query('SELECT image FROM reading_notes WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
        if (!r) return res.status(404).json({ error: 'Note introuvable' });
        // Une note importée d'un fichier n'est pas passée par notre contrôle.
        res.json({ image: vignette.valider(r.image) });
    } catch (e) { next(e); }
}

// DELETE /api/me/notes/:id — rend l'image retirée : « Annuler » recrée la note avec elle.
async function deleteNote(req, res, next) {
    try {
        const [[avant]] = await pool.query('SELECT image FROM reading_notes WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
        const [r] = await pool.query(
            'DELETE FROM reading_notes WHERE id = ? AND user_id = ?',
            [req.params.id, req.user.id]
        );
        if (!r.affectedRows) return res.status(404).json({ error: 'Note introuvable' });
        ailleurs.prevenir(req.user.id);
        res.json({ ok: true, ...(avant && avant.image ? { image: avant.image } : {}) });
    } catch (e) { next(e); }
}

// GET /api/me/journal/activite?jours=60
// Ce qu'on a LU, jour par jour : le carnet se remplit tout seul, même sans
// écrire une ligne. Deux traces se complètent : les chapitres marqués lus et
// l'historique de progression (beaucoup lisent sans rien marquer).
async function activite(req, res, next) {
    try {
        const uid = req.user.id;
        const jours = Math.min(Math.max(parseInt(req.query.jours || '60', 10) || 60, 1), 365);
        const jourDe = formateurJour();
        const [lus] = await pool.query(
            `SELECT manga_id, chapter_number AS ch, read_at AS at FROM read_chapters
             WHERE user_id = ? AND read_at >= NOW() - INTERVAL ? DAY`, [uid, jours]);
        let prog = [];
        try {
            [prog] = await pool.query(
                `SELECT manga_id, chapter_number AS ch, recorded_at AS at, source FROM progress_history
                 WHERE user_id = ? AND recorded_at >= NOW() - INTERVAL ? DAY`, [uid, jours]);
        } catch (e) { /* table absente : les chapitres lus suffisent */ }
        const [favs] = await pool.query('SELECT manga_id, title, cover, source FROM favorites WHERE user_id = ?', [uid]);
        const infos = new Map(favs.map(f => [f.manga_id, f]));
        // jour -> manga -> Set(chapitres)
        const parJour = new Map();
        const sourceDe = new Map();
        prog.forEach(r => { if (r.source && !sourceDe.has(r.manga_id)) sourceDe.set(r.manga_id, r.source); });
        try {
            const [ps] = await pool.query('SELECT manga_id, source FROM progress WHERE user_id = ? AND source IS NOT NULL', [uid]);
            ps.forEach(r => { if (!sourceDe.has(r.manga_id)) sourceDe.set(r.manga_id, r.source); });
        } catch (e) { /* sans importance : la série restera sans titre */ }
        for (const r of [...lus, ...prog]) {
            const j = jourDe(r.at);
            if (!parJour.has(j)) parJour.set(j, new Map());
            const m = parJour.get(j);
            if (!m.has(r.manga_id)) m.set(r.manga_id, new Set());
            if (r.ch != null) m.get(r.manga_id).add(Number(r.ch));
        }
        const out = [...parJour.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([jour, m]) => ({
            jour,
            series: [...m.entries()].map(([id, set]) => {
                const f = infos.get(id) || {};
                const chs = [...set].sort((a, b) => a - b);
                return { mangaId: id, titre: f.title || null, cover: f.cover || null, source: f.source || sourceDe.get(id) || null,
                    chapitres: chs.length, de: chs[0] ?? null, a: chs[chs.length - 1] ?? null };
            }).sort((a, b) => b.chapitres - a.chapitres),
        }));
        res.json({ jours: out });
    } catch (e) { next(e); }
}

module.exports = { imageNote, listNotes, notesStats, createNote, updateNote, deleteNote, activite };
