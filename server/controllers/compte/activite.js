// controllers/compte/activite.js — journal d’activité, statistiques, notes, temps de lecture
// Découpé de user.controller.js (audit ARC-03), sans changement de comportement.
'use strict';
const { pool } = require('../../config/db');
const { pushEvent, lecturePrivee } = require('./commun');
const { signaler } = require('../../lib/suivi/envois');
const { noterLecture } = require('./domotique');
const { fuseau, formateurJour, serieEnCours, plusLongueSerie, derniersMois } = require('../../lib/jours');

// ──────────────────────────────────────────────────────────────
// EVENTS / ACTIVITY
// ──────────────────────────────────────────────────────────────
async function getEvents(req, res, next) {
    try {
        const limit = Math.min(Math.max(parseInt(req.query.limit || '200', 10) || 200, 1), 500);   // API-14
        // ING-07 : `offset` demande une tranche { items, total }. `limit` seul
        // garde le tableau d'avant (API-14), que l'application utilise déjà.
        const offset = req.query.offset !== undefined ? Math.max(parseInt(req.query.offset, 10) || 0, 0) : null;
        // Les evenements deja ecrits sans numero ne sont pas perdus : le
        // meme chapitre est dans `read_chapters` avec le sien. On le joint
        // plutot que de reecrire la table — la donnee est deja juste, c'est
        // sa copie dans l'evenement qui manquait.
        const [rows] = await pool.query(
            `SELECT e.id, e.type, e.manga_id, e.source, e.chapter_id, e.metadata,
                    e.created_at, e.origine, f.title AS titre, rc.chapter_number AS rc_chapter
             FROM events e
             LEFT JOIN read_chapters rc
                    ON rc.user_id = e.user_id AND rc.chapter_id = e.chapter_id
             LEFT JOIN favorites f
                    ON f.user_id = e.user_id AND f.manga_id = e.manga_id
             WHERE e.user_id = ?
             ORDER BY e.created_at DESC, e.id DESC LIMIT ? OFFSET ?`,
            [req.user.id, limit, offset || 0]
        );
        // BUG-01 : `source` manquait ici, donc chaque entrée d'historique
        // arrivait au client sans elle — et le client la remplaçait par la
        // source courante. C'est le bout de la chaîne que la migration 19
        // rend enfin lisible.
        const items = rows.map(r => {
            const meta = r.metadata
                ? (typeof r.metadata === 'string' ? JSON.parse(r.metadata) : r.metadata)
                : null;
            // Le numero joint ne SERT que si l'evenement n'en a pas : ce que
            // l'evenement dit de lui-meme reste prioritaire.
            const chapitre = meta && meta.chapter != null ? null : r.rc_chapter;
            return {
                id: r.id, type: r.type,
                mangaId: r.manga_id, source: r.source || null, chapterId: r.chapter_id,
                metadata: chapitre != null ? { ...(meta || {}), chapter: chapitre } : meta,
                at: r.created_at,
                // FEA-04 : d'où vient l'action (DAT-02), et le titre quand la
                // série est encore suivie — le journal de la bibliothèque les dit.
                origine: r.origine || null,
                title: r.titre || null,
            };
        });
        if (offset === null) return res.json(items);
        const [[{ total }]] = await pool.query('SELECT COUNT(*) AS total FROM events WHERE user_id = ?', [req.user.id]);
        res.json({ items, total: Number(total), limit, offset });
    } catch (e) { next(e); }
}

async function getStats(req, res, next) {
    try {
        const uid = req.user.id;
        const [[totals]] = await pool.query(
            `SELECT
                (SELECT COUNT(*) FROM favorites WHERE user_id = ?) AS favorites,
                (SELECT COUNT(*) FROM favorites WHERE user_id = ? AND status IS NOT NULL) AS library,
                (SELECT COUNT(*) FROM read_chapters WHERE user_id = ?) AS chapters_read,
                (SELECT COUNT(*) FROM read_chapters WHERE user_id = ? AND read_at > NOW() - INTERVAL 30 DAY) AS chapters_this_month,
                (SELECT COUNT(DISTINCT manga_id) FROM read_chapters WHERE user_id = ?) AS series_read,
                (SELECT COUNT(*) FROM ratings WHERE user_id = ?) AS ratings`,
            [uid, uid, uid, uid, uid, uid]
        );

        // Heatmap + streak dans le fuseau de l'utilisateur (audit N55) : l'ancien
        // découpage DATE()/toISOString était 100% UTC — un chapitre lu à 0h30
        // heure de Paris comptait pour la veille, cassait les séries de lecture
        // et allumait la mauvaise case. Le regroupement par jour se fait donc en
        // Node (pas de CONVERT_TZ : les tables timezone de MySQL ne sont pas
        // chargées dans l'image Docker) avec un fuseau configurable.
        const dayKey = formateurJour();
        const [reads] = await pool.query(
            `SELECT read_at FROM read_chapters
             WHERE user_id = ? AND read_at > NOW() - INTERVAL 365 DAY`,
            [uid]
        );
        const heatmap = {};
        reads.forEach(r => {
            const k = dayKey(r.read_at);
            heatmap[k] = (heatmap[k] || 0) + 1;
        });

        const jours = Object.keys(heatmap);
        const streak = { current: serieEnCours(jours), longest: plusLongueSerie(jours) };

        res.json({ totals, heatmap, streak, timezone: fuseau() });
    } catch (e) { next(e); }
}

// ── Répartition des lectures dans le temps (audit AMEL-57) ──
// Les statistiques étaient des compteurs : « 1 042 chapitres », « 27 séries ».
// Aucun ne dit COMMENT la lecture évolue — ni qu'on a basculé des scans vers
// les romans, ni qu'une source a pris toute la place.
//
// La source vient de `favorites` quand la série est suivie, sinon de
// `progress` : on peut lire sans mettre en bibliothèque, et ces lectures-là
// existent aussi. Le format (manga / roman) se déduit de la source côté
// client, qui connaît déjà la liste des sources de romans — le dupliquer ici
// créerait deux vérités à tenir d'accord.
//
// Le genre, lui, N'EST PAS calculable : aucune table ne stocke les tags des
// œuvres. Il faudrait interroger chaque source pour les 391 favoris, à chaque
// consultation ou via une table à alimenter — hors de proportion avec ce que
// la question rapporte. La répartition par genre est donc absente, et c'est
// délibéré.
// ── STA-02 : ce qu'on a lu entre deux jours, bornes comprises ──
async function getStatsPeriode(req, res, next) {
    try {
        const { du, au } = req.query;
        const ok = (j) => typeof j === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(j) && !Number.isNaN(Date.parse(j));
        if (!ok(du) || !ok(au) || du > au) return res.status(400).json({ error: 'Période invalide' });
        const uid = req.user.id, jourDe = formateurJour();
        // Un jour de marge de chaque côté, puis le découpage à l'heure du lecteur.
        // STA-09 : la source accompagne chaque lecture, pour qu'un objectif
        // « romans seulement » se compte côté client (qui sait quelles
        // sources sont des romans, voir getStatsDistribution).
        const [lus] = await pool.query(
            `SELECT rc.manga_id, rc.read_at, COALESCE(f.source, p.source, 'inconnue') AS source
             FROM read_chapters rc
             LEFT JOIN favorites f ON f.user_id = rc.user_id AND f.manga_id = rc.manga_id
             LEFT JOIN progress  p ON p.user_id = rc.user_id AND p.manga_id = rc.manga_id
             WHERE rc.user_id = ? AND rc.read_at >= DATE_SUB(?, INTERVAL 1 DAY) AND rc.read_at < DATE_ADD(?, INTERVAL 2 DAY)`,
            [uid, du, au]);
        const series = new Set(), jours = new Set(), parSource = {};
        const compte = (src, cle) => {
            const o = parSource[src] || (parSource[src] = { chapitres: 0, terminees: 0 });
            o[cle]++;
        };
        let chapitres = 0, terminees = 0;
        for (const l of lus) {
            const j = jourDe(l.read_at);
            if (j < du || j > au) continue;
            chapitres++; series.add(l.manga_id); jours.add(j); compte(l.source, 'chapitres');
        }
        // Séries passées à « Terminée » pendant la période.
        const [finies] = await pool.query(
            `SELECT source, status_updated_at FROM favorites
             WHERE user_id = ? AND status = 'completed' AND status_updated_at >= DATE_SUB(?, INTERVAL 1 DAY) AND status_updated_at < DATE_ADD(?, INTERVAL 2 DAY)`,
            [uid, du, au]);
        for (const f of finies) {
            const j = jourDe(f.status_updated_at);
            if (j < du || j > au) continue;
            terminees++; compte(f.source || 'inconnue', 'terminees');
        }
        const [[temps]] = await pool.query(
            'SELECT COALESCE(SUM(seconds), 0) AS s, COUNT(*) AS n FROM reading_time WHERE user_id = ? AND day BETWEEN ? AND ?', [uid, du, au]);
        // `null` et non 0 : une période d'avant la mesure n'a pas « zéro minute ».
        res.json({ du, au, chapitres, series: series.size, jours: jours.size, terminees, parSource,
            secondes: temps.n ? Number(temps.s) : null });
    } catch (e) { next(e); }
}

async function getStatsDistribution(req, res, next) {
    try {
        const uid = req.user.id;
        const mois = Math.min(Math.max(parseInt(req.query.months || '12', 10) || 12, 1), 36);
        const jourDe = formateurJour();

        const [rows] = await pool.query(
            `SELECT rc.read_at, COALESCE(f.source, p.source, 'inconnue') AS source
             FROM read_chapters rc
             LEFT JOIN favorites f ON f.user_id = rc.user_id AND f.manga_id = rc.manga_id
             LEFT JOIN progress  p ON p.user_id = rc.user_id AND p.manga_id = rc.manga_id
             WHERE rc.user_id = ? AND rc.read_at > NOW() - INTERVAL ? MONTH`,
            [uid, mois]
        );

        // Axe des mois construit à partir d'AUJOURD'HUI, pas des données : un
        // mois sans lecture doit apparaître comme un creux, pas disparaître.
        const cles = derniersMois(mois);
        const index = new Map(cles.map((k, i) => [k, i]));

        const parSource = {};
        let horsFenetre = 0;
        for (const r of rows) {
            const k = jourDe(r.read_at).slice(0, 7);
            const i = index.get(k);
            if (i === undefined) { horsFenetre++; continue; }
            (parSource[r.source] = parSource[r.source] || new Array(cles.length).fill(0))[i]++;
        }

        res.json({
            months: cles,
            bySource: parSource,
            total: rows.length - horsFenetre,
            genresAvailable: false,   // aucune table de tags : voir le commentaire ci-dessus
        });
    } catch (e) { next(e); }
}

// ──────────────────────────────────────────────────────────────
// RATINGS (note + review)
// ──────────────────────────────────────────────────────────────
async function getMangaRating(req, res, next) {
    try {
        const mangaId = req.params.mangaId;
        // Moyenne + nombre + note de l'user courant
        const [[agg]] = await pool.query(
            'SELECT AVG(rating) AS avg, COUNT(*) AS count FROM ratings WHERE manga_id = ?',
            [mangaId]
        );
        let mine = null;
        const uid = req.user?.id || req.userId;
        if (uid) {
            const [[r]] = await pool.query(
                'SELECT rating, review FROM ratings WHERE user_id = ? AND manga_id = ?',
                [uid, mangaId]
            );
            if (r) mine = { rating: r.rating, review: r.review };
        }
        res.json({
            average: agg.avg ? Math.round(agg.avg * 10) / 10 : null,
            count:   agg.count || 0,
            mine,
        });
    } catch (e) { next(e); }
}

async function setMangaRating(req, res, next) {
    try {
        const mangaId = req.params.mangaId;
        const { rating, review } = req.body || {};
        // Audit AMEL-47 : echelle sur 10 (demi-etoiles). Une note sur 5
        // envoyee par un client anterieur reste acceptee et convertie, plutot
        // que rejetee : un ancien onglet ouvert ne doit pas casser.
        let r = parseInt(rating, 10);
        const surCinq = req.body?.scale === 5;
        if (surCinq && r >= 1 && r <= 5) r = r * 2;
        if (!r || r < 1 || r > 10)
            return res.status(400).json({ error: 'Note entre 1 et 10 requise (demi-etoiles)' });
        // Une note seule (les étoiles, le suivi) ne dit rien de l'avis : on le
        // garde. Elle l'effaçait.
        await pool.query(
            `INSERT INTO ratings (user_id, manga_id, rating, review)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE rating = VALUES(rating)${review === undefined ? '' : ', review = VALUES(review)'}`,
            [req.user.id, mangaId, r, review || null]
        );
        await pushEvent(req.user.id, 'rating', { mangaId, metadata: { rating: r } }, req);
        signaler(req.user.id, mangaId, 'note');   // SUI-06
        res.json({ ok: true });
    } catch (e) { next(e); }
}

async function deleteMangaRating(req, res, next) {
    try {
        await pool.query('DELETE FROM ratings WHERE user_id = ? AND manga_id = ?',
            [req.user.id, req.params.mangaId]);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// Mes notes (pour profil)
async function getMyRatings(req, res, next) {
    try {
        const [rows] = await pool.query(
            'SELECT manga_id, rating, review, updated_at FROM ratings WHERE user_id = ? ORDER BY updated_at DESC',
            [req.user.id]
        );
        res.json(rows.map(r => ({ mangaId: r.manga_id, rating: r.rating, review: r.review, updatedAt: r.updated_at })));
    } catch (e) { next(e); }
}


// ── Temps de lecture REELLEMENT mesure ───────────────────
//
// Le lecteur compte par tranches de 30 s, en ne creditant que l'onglet
// VISIBLE (un telephone pose ecran allume sur une planche n'est pas de la
// lecture), et verse a `POST /me/temps-lecture`.
//
// Cette route n'existait pas. Les mesures partaient donc en 404, avalees par
// le `.catch(() => {})` de l'appelant, pendant que le profil affichait
// `chapitres_lus x 8` — une multiplication presentee comme une statistique.
async function ajouterTempsLecture(req, res, next) {
    try {
        const brut = Number(req.body && req.body.secondes);
        // Borne haute : une tranche fait 30 s. On accepte large pour un
        // rattrapage apres veille, mais pas n'importe quoi — un client
        // fautif ne doit pas pouvoir inscrire des annees de lecture.
        const secondes = Number.isFinite(brut) ? Math.min(Math.max(Math.round(brut), 0), 3600) : 0;
        // Lecture privée : ni le temps, ni « en train de lire », ni la série.
        if (!secondes || lecturePrivee(req)) return res.status(204).end();
        noterLecture(req.user.id);   // INT-09 : « en train de lire »
        await pool.query(
            `INSERT INTO reading_time (user_id, day, seconds) VALUES (?, CURDATE(), ?)
             ON DUPLICATE KEY UPDATE seconds = seconds + VALUES(seconds)`,
            [req.user.id, secondes]);
        // STA-03 : la même tranche, rangée aussi par série quand le lecteur la dit.
        const mangaId = typeof req.body?.mangaId === 'string' ? req.body.mangaId.trim().slice(0, 191) : '';
        if (mangaId) {
            const source = typeof req.body.source === 'string' ? req.body.source.trim().slice(0, 64) : '';
            await pool.query(
                `INSERT INTO reading_time_series (user_id, source, manga_id, seconds, last_day) VALUES (?, ?, ?, ?, CURDATE())
                 ON DUPLICATE KEY UPDATE seconds = seconds + VALUES(seconds), last_day = CURDATE()`,
                [req.user.id, source, mangaId, secondes]);
        }
        res.status(204).end();
    } catch (e) { next(e); }
}

// GET /me/stats/temps-series — STA-03 : le temps mesuré, série par série,
// avec ce qu'il faut pour regrouper par source et par auteur (le genre, le
// hub ne le garde pas : la page le complète avec ce que l'appareil connaît).
async function getStatsTempsSeries(req, res, next) {
    try {
        const [rows] = await pool.query(
            `SELECT t.source, t.manga_id, t.seconds, DATE_FORMAT(t.last_day, '%Y-%m-%d') AS dernier,
                    f.title, f.perso
               FROM reading_time_series t
               LEFT JOIN favorites f ON f.user_id = t.user_id
                    -- Interclassement explicite : une base créée avec un autre défaut garderait sinon deux interclassements incompatibles.
                    AND f.manga_id = t.manga_id COLLATE utf8mb4_unicode_ci
              WHERE t.user_id = ?
              ORDER BY t.seconds DESC
              LIMIT 500`, [req.user.id]);
        const series = rows.map((r) => {
            let perso = null;
            try { perso = r.perso ? (typeof r.perso === 'string' ? JSON.parse(r.perso) : r.perso) : null; } catch (e) { perso = null; }
            const auteur = typeof perso?.author === 'string' ? perso.author.trim().slice(0, 200) : '';
            return { mangaId: r.manga_id, source: r.source || null, titre: (perso?.title || r.title || '').slice(0, 512) || null,
                auteur: auteur || null, secondes: Number(r.seconds), dernier: r.dernier };
        });
        res.json({ series, total: series.reduce((n, s) => n + s.secondes, 0) });
    } catch (e) { next(e); }
}

// GET /me/stats/vitesse — STA-06 : temps moyen par chapitre, et temps pour
// rattraper les séries en cours (celles qu'on n'a ni finies ni abandonnées).
async function getStatsVitesse(req, res, next) {
    try {
        const uid = req.user.id;
        const V = require('../../lib/vitesse-lecture');
        const [temps] = await pool.query(
            `SELECT DATE_FORMAT(day, '%Y-%m-%d') AS jour, seconds FROM reading_time
             WHERE user_id = ? AND day >= DATE_SUB(CURDATE(), INTERVAL ? DAY)`, [uid, V.FENETRE_JOURS]);
        const [lus] = await pool.query(
            'SELECT read_at FROM read_chapters WHERE user_id = ? AND read_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)', [uid, V.FENETRE_JOURS]);
        const v = V.vitesse(temps.map((t) => ({ jour: t.jour, secondes: Number(t.seconds) })), lus.map((l) => l.read_at));
        const [favs] = await pool.query(
            `SELECT manga_id, source, title, unread_count FROM favorites
             WHERE user_id = ? AND unread_count > 0 AND (status IS NULL OR status NOT IN ('completed', 'dropped'))`, [uid]);
        const r = V.rattrapage(favs.map((f) => ({ mangaId: f.manga_id, source: f.source, titre: f.title, nonLus: f.unread_count })), v.secondesParChapitre);
        res.json({ fenetre: V.FENETRE_JOURS, ...v, rattrapage: r });
    } catch (e) { next(e); }
}

// GET /me/temps-lecture?jours=30
//
// Rend le total ET le detail par jour. `mesure: false` quand rien n'a encore
// ete releve : l'interface doit pouvoir DIRE qu'elle ne sait pas, plutot que
// de presenter un zero comme une mesure.
async function getTempsLecture(req, res, next) {
    try {
        const jours = Math.min(Math.max(parseInt(req.query.jours, 10) || 30, 1), 365);
        const [lignes] = await pool.query(
            `SELECT DATE_FORMAT(day, '%Y-%m-%d') AS jour, seconds
             FROM reading_time
             WHERE user_id = ? AND day >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
             ORDER BY day`,
            [req.user.id, jours]);
        const [[tout]] = await pool.query(
            'SELECT COALESCE(SUM(seconds), 0) AS total FROM reading_time WHERE user_id = ?',
            [req.user.id]);
        res.json({
            mesure: Number(tout.total) > 0,
            totalSecondes: Number(tout.total) || 0,
            fenetre: jours,
            parJour: lignes.map(l => ({ jour: l.jour, secondes: Number(l.seconds) })),
        });
    } catch (e) { next(e); }
}

module.exports = {
    getStatsVitesse,
    getStatsTempsSeries,
    getEvents,
    getStats,
    getStatsDistribution,
    getStatsPeriode,
    getMangaRating,
    setMangaRating,
    deleteMangaRating,
    getMyRatings,
    ajouterTempsLecture,
    getTempsLecture,
};
