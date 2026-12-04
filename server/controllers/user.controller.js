// controllers/user.controller.js — user data : favoris, library, progress, lists, comments, events
const { pool } = require('../config/db');
const { notifyMentions, createNotification } = require('../lib/notify');
const couverture = require('../lib/couverture');
const corbeille = require('../lib/corbeille');   // retraits annulables (audit DAT-01)
const Auth = require('./auth.controller');   // decrireAppareil : le nom lisible d'un navigateur

// Identifiant d'œuvre plausible. Les routes se contentaient d'un `if
// (!mangaId)` : une valeur non-chaîne passait donc au travers et arrivait en
// base sérialisée — un favori réellement enregistré sous l'identifiant
// « [object Object] » a été créé de cette façon (erreur d'appel côté client,
// `addFavorite({mangaId})` au lieu de `addFavorite(mangaId, meta)`).
// Le serveur ne peut pas empêcher un mauvais appel, mais il peut refuser
// d'écrire une donnée qu'aucune source ne produira jamais.
function idOeuvreValide(v) {
    if (typeof v !== 'string') return false;
    const t = v.trim();
    if (!t || t.length > 191) return false;
    // SEC-15 : un identifiant d'œuvre finit dans des attributs HTML. Aucune
    // source n'en produit avec ces caractères (vérifié sur une base réelle de
    // 521 favoris) : les refuser ferme la porte à une sauvegarde piégée.
    if (/[<>"'`\u0000-\u001f]/.test(t)) return false;
    return !/^\[object /.test(t) && t !== 'undefined' && t !== 'null';
}

// DAT-26 : `chapter || null` effaçait le chapitre 0 (prologue). Seul ce qui
// n'est pas un nombre devient « sans numéro ».
function numeroChapitre(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

// ── helper events ───────────────────────────────────────────────
// Audit AMEL-107 : le mode « lecture privée » ne couvrait que la progression,
// parce qu'il vivait entièrement côté client — le serveur n'en savait rien et
// continuait d'écrire dans `events`, qui alimente le flux d'activité et le
// profil. L'en-tête `X-Inko-Private` le lui apprend.
//
// L'ACTION demandée reste exécutée (ajouter un favori, poser un statut) :
// seule sa TRACE est omise. Refuser l'action serait de la perte de données
// déguisée en confidentialité.
function lecturePrivee(req) {
    return req?.headers?.['x-inko-private'] === '1';
}
// BUG-01 : un identifiant sans sa source finit envoyé à la source COURANTE.
// Plutôt que d'exiger que les sept appelants de `pushEvent` la transmettent —
// dont plusieurs ne l'ont pas sous la main — on la résout ici, une fois.
//
// L'ordre n'est pas arbitraire : le favori porte la source que l'utilisateur a
// CHOISIE en ajoutant la série, la progression celle où il l'a effectivement
// lue. En cas de désaccord, le choix explicite prime.
//
// Rien trouvé = NULL, et NULL sera ignoré à la lecture. Retomber sur la source
// courante est précisément le défaut qu'on referme : `2701` (Moby Dick chez
// Gutenberg) partait ainsi vers WeebCentral, qui répondait 200 avec une fiche
// vide.
async function sourceConnue(userId, mangaId, fournie) {
    if (fournie) return String(fournie).slice(0, 64);
    if (!mangaId) return null;
    try {
        const [[r]] = await pool.query(
            `SELECT source FROM (
                SELECT source, 1 AS rang FROM favorites
                 WHERE user_id = ? AND manga_id = ? AND source IS NOT NULL AND source <> ''
                UNION ALL
                SELECT source, 2 AS rang FROM progress
                 WHERE user_id = ? AND manga_id = ? AND source IS NOT NULL AND source <> ''
             ) t ORDER BY rang LIMIT 1`,
            [userId, mangaId, userId, mangaId]);
        return r?.source || null;
    } catch (e) { return null; }
}

async function pushEvent(userId, type, payload = {}, req = null) {
    if (req && lecturePrivee(req)) return;
    const { mangaId, chapterId, metadata } = payload;
    const source = await sourceConnue(userId, mangaId, payload.source);
    await pool.query(
        'INSERT INTO events (user_id, type, manga_id, source, chapter_id, metadata, origine) VALUES (?, ?, ?, ?, ?, ?, ?)',
        // `origine` (audit DAT-02) : le 9 novembre, 993 retraits sans la
        // moindre indication de qui les demandait.
        [userId, type, mangaId || null, source, chapterId || null, metadata ? JSON.stringify(metadata) : null, corbeille.origineDe(req)]
    );
}

/** Exécute `f(connexion)` dans une transaction ; tout ou rien. */
async function enTransaction(f) {
    const cx = await pool.getConnection();
    try {
        await cx.beginTransaction();
        const r = await f(cx);
        await cx.commit();
        return r;
    } catch (e) {
        try { await cx.rollback(); } catch (x) { /* connexion déjà perdue */ }
        throw e;
    } finally { cx.release(); }
}

/** Un événement par œuvre, en une seule requête. */
async function pushEvents(userId, type, mangaIds, metadata, req) {
    if (!mangaIds.length || (req && lecturePrivee(req))) return;
    const meta = metadata ? JSON.stringify(metadata) : null;
    const origine = corbeille.origineDe(req);
    for (let i = 0; i < mangaIds.length; i += 500) {
        await pool.query(
            'INSERT INTO events (user_id, type, manga_id, source, chapter_id, metadata, origine) VALUES ?',
            [mangaIds.slice(i, i + 500).map(id => [userId, type, id, null, null, meta, origine])]);
    }
}

// ── Pagination homogene (audit AMEL-121) ────────────────────
// Certaines routes paginaient, d'autres renvoyaient tout : /me/favorites sort
// 365 entrees d'un bloc, et un client tiers n'avait aucun moyen d'en demander
// moins. Les collections acceptent desormais `limit` et `offset`.
//
// LA FORME DE REPONSE NE CHANGE QUE SI ON LA DEMANDE. Sans `limit` ni
// `offset`, le tableau brut est renvoye comme avant — passer tout le monde a
// `{items,total}` casserait le frontend embarque, les exports et tout client
// existant, pour un benefice nul dans le cas courant.
function pagination(req, defaut = 100, max = 500) {
    const l = parseInt(req.query.limit, 10);
    const o = parseInt(req.query.offset, 10);
    const demande = Number.isFinite(l) || Number.isFinite(o);
    return {
        demande,
        limit: Number.isFinite(l) ? Math.min(Math.max(l, 1), max) : defaut,
        offset: Number.isFinite(o) ? Math.max(o, 0) : 0,
    };
}
// `total` est celui de la COLLECTION, pas de la tranche : sans lui, un client
// ne sait pas s'il doit redemander, et pagine a l'aveugle jusqu'a une page vide.
function repondreCollection(res, req, tous, mapper) {
    const p = pagination(req);
    if (!p.demande) return res.json(tous.map(mapper));
    return res.json({
        items: tous.slice(p.offset, p.offset + p.limit).map(mapper),
        total: tous.length,
        limit: p.limit,
        offset: p.offset,
    });
}

// ──────────────────────────────────────────────────────────────
// FAVORITES
// ──────────────────────────────────────────────────────────────
async function getFavorites(req, res, next) {
    try {
        // Audit DB-02 : le statut vivait dans une table `library` de même clé
        // primaire, ce qui imposait un LEFT JOIN sur la lecture la plus
        // fréquente de l'application. Il est désormais une colonne de
        // `favorites` (migration 7).
        const [rows] = await pool.query(
            `SELECT *
             FROM favorites
             WHERE user_id = ? ORDER BY added_at DESC`,
            [req.user.id]
        );
        repondreCollection(res, req, rows, r => ({
            mangaId: r.manga_id, source: r.source || 'mangadex',
            title: r.title, cover: r.cover, lastChapter: r.last_chapter,
            category: r.category || null, status: r.status || null,
            // Audit AMEL-54 : surveillée pour les nouveaux chapitres ou en
            // sourdine — distinct du fait de suivre la série.
            notify: r.notify !== 0,
            addedAt: r.added_at,
            // Migration 22 : null tant que la série n'a pas été vérifiée.
            unreadCount: r.unread_count ?? null,
            rythme: r.rythme ?? null, rythmeJours: r.rythme_jours ?? null,
            latestAt: r.latest_at || null,
            checkedAt: r.checked_at || null,
        }));
    } catch (e) { next(e); }
}

async function addFavorite(req, res, next) {
    try {
        const { mangaId, source, title } = req.body;
        const cover = couverture.brute(req.body && req.body.cover);
        if (!idOeuvreValide(mangaId)) return res.status(400).json({ error: 'mangaId invalide' });
        await pool.query(
            `INSERT INTO favorites (user_id, manga_id, source, title, cover)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE source = VALUES(source),
                title = COALESCE(VALUES(title), title),
                cover = COALESCE(VALUES(cover), cover)`,
            [req.user.id, mangaId, source || 'mangadex', title || null, cover || null]
        );
        await pushEvent(req.user.id, 'favorite', { mangaId, source }, req);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

async function removeFavorite(req, res, next) {
    try {
        // Au rythme d'une main, personne n'atteint ce plafond. Une boucle, si :
        // elle doit passer par le retrait en lot, qui exige de dire COMBIEN.
        const p = corbeille.plafondUnitaire(req.user.id);
        if (!p.ok) {
            if (res.set) res.set('Retry-After', String(p.attendreS));
            return res.status(429).json({
                error: `Trop de retraits d'affilée. Pour en retirer beaucoup, utilise « Sélectionner ». Réessaie dans ${p.attendreS} s.`,
                code: 'SUPPRESSION_EN_RAFALE', retryAfter: p.attendreS,
            });
        }
        const r = await enTransaction(cx => corbeille.retirer(cx, req.user.id, [req.params.mangaId], corbeille.origineDe(req)));
        await pushEvent(req.user.id, 'unfavorite', { mangaId: req.params.mangaId, metadata: r.retires.length ? { lot: r.lot } : undefined }, req);
        res.json({ ok: true, lot: r.retires.length ? r.lot : null });
    } catch (e) { next(e); }
}

// POST /me/favorites/bulk-remove — retrait en lot : atomique, annulable (DAT-03)
// `confirmer` doit valoir le nombre d'œuvres visées : le client dit ce qu'il
// croit retirer, et un écart (sélection qui a changé, boucle fautive) arrête tout.
async function removeFavoritesBulk(req, res, next) {
    try {
        const { mangaIds, confirmer } = req.body || {};
        if (!Array.isArray(mangaIds) || !mangaIds.length) return res.status(400).json({ error: 'mangaIds[] requis' });
        if (mangaIds.some(id => !idOeuvreValide(id))) return res.status(400).json({ error: 'mangaId invalide dans la liste' });
        const ids = [...new Set(mangaIds.map(String))];
        if (ids.length > corbeille.LOT_MAX) return res.status(400).json({ error: `Au plus ${corbeille.LOT_MAX} séries à la fois` });
        if (Number(confirmer) !== ids.length) {
            return res.status(400).json({ error: `Confirme le nombre exact de séries à retirer (${ids.length}).`, code: 'CONFIRMATION_REQUISE', nombre: ids.length });
        }
        // Avant un retrait massif, une photographie complète. Sans elle, on ne
        // retire rien : un filet qui n'a pas pu être tendu n'en est pas un.
        let sauvegarde = null;
        if (ids.length >= corbeille.SEUIL_SAUVEGARDE) {
            try { sauvegarde = require('path').basename((await require('../lib/backup').runBackup({ etiquette: 'retrait' })).file); }
            catch (e) {
                console.error('[corbeille] sauvegarde préalable impossible :', e.message);
                return res.status(503).json({ error: 'La sauvegarde préalable a échoué : rien n’a été retiré.', code: 'SAUVEGARDE_IMPOSSIBLE' });
            }
        }
        const r = await enTransaction(cx => corbeille.retirer(cx, req.user.id, ids, corbeille.origineDe(req)));
        await pushEvents(req.user.id, 'unfavorite', r.retires, { lot: r.lot, enLot: r.retires.length }, req);
        res.json({ ok: true, retires: r.retires.length, nonTrouves: ids.length - r.retires.length, lot: r.retires.length ? r.lot : null, sauvegarde });
    } catch (e) { next(e); }
}

// GET /me/favorites/corbeille — ce qui a été retiré depuis 30 jours
async function getCorbeille(req, res, next) {
    try {
        res.json({ dureeJours: corbeille.DUREE_JOURS, lots: await corbeille.lister(pool, req.user.id) });
    } catch (e) { next(e); }
}

// POST /me/favorites/corbeille/restaurer { lot? , mangaIds? }
async function restaurerCorbeille(req, res, next) {
    try {
        const { lot, mangaIds } = req.body || {};
        if (!lot && !(Array.isArray(mangaIds) && mangaIds.length)) return res.status(400).json({ error: 'lot ou mangaIds[] requis' });
        if (lot && !/^[0-9a-f-]{36}$/i.test(String(lot))) return res.status(400).json({ error: 'lot invalide' });
        if (mangaIds && (!Array.isArray(mangaIds) || mangaIds.length > corbeille.LOT_MAX)) return res.status(400).json({ error: 'mangaIds invalide' });
        const r = await enTransaction(cx => corbeille.restaurer(cx, req.user.id, { lot, mangaIds }));
        res.json({ ok: true, ...r });
    } catch (e) { next(e); }
}

// PUT /me/favorites/:mangaId/meta — complète ce qui MANQUE (audit COV-02)
// Jamais d'écrasement : un titre ou une couverture déjà présents restent, et
// une série absente de la bibliothèque n'y est pas ajoutée.
async function completerFavori(req, res, next) {
    try {
        const { title, cover } = req.body || {};
        const titre = typeof title === 'string' ? title.trim().slice(0, 512) : '';
        const brute = couverture.brute(cover);
        const image = brute && brute.length <= 512 ? brute : null;   // tronquée, une adresse ne vaut plus rien
        if (!titre && !image) return res.status(400).json({ error: 'title ou cover requis' });
        const [r] = await pool.query(
            `UPDATE favorites SET title = COALESCE(NULLIF(title, ''), ?), cover = COALESCE(NULLIF(cover, ''), ?)
             WHERE user_id = ? AND manga_id = ?`,
            [titre || null, image, req.user.id, req.params.mangaId]);
        res.json({ ok: true, modifie: r.changedRows > 0 });
    } catch (e) { next(e); }
}

// POST /me/favorites/reparer-couvertures { mangaIds } — les couvertures que le
// navigateur n'a pas pu afficher (audit COV-01) : redemandées à la source puis
// à AniList, vérifiées, enregistrées. Rend les nouvelles adresses.
async function reparerCouvertures(req, res, next) {
    try {
        const { mangaIds } = req.body || {};
        if (!Array.isArray(mangaIds) || !mangaIds.length || mangaIds.some(id => !idOeuvreValide(id))) {
            return res.status(400).json({ error: 'mangaIds[] requis' });
        }
        const reparation = require('../lib/reparation-couvertures');
        const r = await reparation.reparer(pool, req.user.id, mangaIds, {
            source: (id) => require('../extensions/loader').get(id),
            verifierImage: require('./image.controller').verifierImage,
        });
        res.json({ ok: true, ...r });
    } catch (e) { next(e); }
}

// Assigne une catégorie à un favori (crée le favori s'il n'existe pas)
async function setFavoriteCategory(req, res, next) {
    try {
        const { category, title, cover, source } = req.body;
        await pool.query(
            `INSERT INTO favorites (user_id, manga_id, category, title, cover, source)
             VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE category = VALUES(category),
                title = COALESCE(title, VALUES(title)), cover = COALESCE(cover, VALUES(cover))`,
            [req.user.id, req.params.mangaId, category || null, title || null, couverture.brute(cover), source || 'mangadex']
        );
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// ──────────────────────────────────────────────────────────────
// LIBRARY (status par manga)
// ──────────────────────────────────────────────────────────────
async function getLibrary(req, res, next) {
    try {
        // `library.rating` a été supprimée (migration 5) : c'était une colonne
        // morte, jamais renseignée, doublon de la table `ratings` qui porte la
        // note, l'avis et l'horodatage. On garde `rating: null` dans la réponse
        // pour ne pas casser un client qui lirait encore ce champ.
        //
        // Audit DB-02 : la table `library` elle-même a fusionné dans
        // `favorites` (migration 7). « Être dans la bibliothèque avec un
        // statut » = une ligne de favoris dont `status` n'est pas NULL. La
        // forme de la réponse ne change pas.
        const [rows] = await pool.query(
            `SELECT manga_id, status, added_at, status_updated_at FROM favorites
             WHERE user_id = ? AND status IS NOT NULL ORDER BY status_updated_at DESC`,
            [req.user.id]
        );
        repondreCollection(res, req, rows, r => ({
            mangaId: r.manga_id, status: r.status, rating: null,
            addedAt: r.added_at, updatedAt: r.status_updated_at,
        }));
    } catch (e) { next(e); }
}

async function setLibraryStatus(req, res, next) {
    try {
        const { status, rating } = req.body;
        const valid = ['reading', 'completed', 'planned', 'paused', 'dropped'];
        if (status && !valid.includes(status))
            return res.status(400).json({ error: 'Statut invalide' });

        // Audit DB-02 : retirer le statut ne supprime plus une ligne d'une
        // table dédiée — c'est le champ qui repasse à NULL. Le favori, lui,
        // reste : perdre son titre et sa couverture parce qu'on a effacé un
        // statut serait une régression.
        if (!status) {
            await pool.query(
                'UPDATE favorites SET status = NULL, status_updated_at = NULL WHERE user_id = ? AND manga_id = ?',
                [req.user.id, req.params.mangaId]);
            return res.json({ ok: true, removed: true });
        }

        // La note n'est plus stockée ici (colonne supprimée, migration 5) :
        // elle appartient à la table `ratings`, via PUT /me/ratings/:mangaId.
        //
        // L'INSERT ... ON DUPLICATE KEY crée le favori s'il n'existe pas :
        // poser un statut sur une série revient à la mettre dans sa
        // bibliothèque. C'était déjà ce que l'interface montrait — elle
        // n'affiche que `favorites`, donc un statut sans favori n'était visible
        // nulle part.
        await pool.query(
            `INSERT INTO favorites (user_id, manga_id, status, status_updated_at)
             VALUES (?, ?, ?, CURRENT_TIMESTAMP)
             ON DUPLICATE KEY UPDATE status = VALUES(status), status_updated_at = CURRENT_TIMESTAMP`,
            [req.user.id, req.params.mangaId, status]
        );
        await pushEvent(req.user.id, 'status_change',
            { mangaId: req.params.mangaId, metadata: { status, rating } }, req);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// ──────────────────────────────────────────────────────────────
// PROGRESS
// ──────────────────────────────────────────────────────────────
async function getAllProgress(req, res, next) {
    try {
        const [rows] = await pool.query(
            'SELECT manga_id, chapter_id, chapter_number, page, total_pages, source, updated_at FROM progress WHERE user_id = ? ORDER BY updated_at DESC',
            [req.user.id]
        );
        const map = {};
        rows.forEach(r => {
            map[r.manga_id] = {
                chapterId:  r.chapter_id,
                chapter:    r.chapter_number,
                page:       r.page,
                totalPages: r.total_pages || null,   // audit HIST2
                source:     r.source || null,
                updatedAt:  r.updated_at,
            };
        });
        res.json(map);
    } catch (e) { next(e); }
}

async function setProgress(req, res, next) {
    try {
        const { chapterId, chapter, page, totalPages, source } = req.body;
        const mangaId = req.params.mangaId;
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
        const clientAt = Number.isFinite(Date.parse(req.body.clientAt || ''))
            ? new Date(Math.min(Date.parse(req.body.clientAt), Date.now())) : null;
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
        res.json({ ok: true });
    } catch (e) { next(e); }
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
        const [rows] = await pool.query(
            'SELECT manga_id, chapter_id, chapter_number, read_at FROM read_chapters WHERE user_id = ? ORDER BY read_at DESC',
            [req.user.id]
        );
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

async function markChapter(req, res, next) {
    try {
        const { mangaId, chapterId, chapter, read = true } = req.body;
        if (!mangaId || !chapterId) return res.status(400).json({ error: 'mangaId et chapterId requis' });
        if (read) {
            const [r] = await pool.query(
                `INSERT IGNORE INTO read_chapters (user_id, manga_id, chapter_id, chapter_number)
                 VALUES (?, ?, ?, ?)`,
                [req.user.id, mangaId, chapterId, numeroChapitre(chapter)]
            );
            if (r.affectedRows) {
                // `pushEvent` ne lit que `mangaId`, `chapterId`, `source` et
                // `metadata`. `chapter` pose a cote partait donc a la poubelle,
                // en silence : tout chapitre coche depuis la liste produisait un
                // evenement sans son numero, et l'historique affichait
                // « Chapitre ? » pour toujours. Mesure sur un compte reel :
                // 14 entrees sur 437.
                await pushEvent(req.user.id, 'read',
                    { mangaId, chapterId, metadata: { chapter } }, req);
                await ajusterNonLus(req.user.id, mangaId, -r.affectedRows);
            }
        } else {
            const [r] = await pool.query(
                'DELETE FROM read_chapters WHERE user_id = ? AND chapter_id = ?',
                [req.user.id, chapterId]
            );
            await ajusterNonLus(req.user.id, mangaId, r.affectedRows || 0);
        }
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// Marque plusieurs chapitres lus en un seul appel (ex. "marquer jusqu'ici")
async function markChaptersBulk(req, res, next) {
    try {
        const { mangaId, chapters } = req.body;
        if (!mangaId || !Array.isArray(chapters) || !chapters.length)
            return res.status(400).json({ error: 'mangaId et chapters[] requis' });
        const values = chapters
            .filter(c => c && c.chapterId)
            .map(c => [req.user.id, mangaId, c.chapterId, (c.chapter ?? null)]);
        if (!values.length) return res.json({ ok: true, count: 0 });
        const [r] = await pool.query(
            'INSERT IGNORE INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES ?',
            [values]
        );
        await ajusterNonLus(req.user.id, mangaId, -(r.affectedRows || 0));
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

// ──────────────────────────────────────────────────────────────
// LISTS
// ──────────────────────────────────────────────────────────────
// ── Listes intelligentes (audit AMEL-38) ────────────────────
// Les filtres de la bibliothèque calculaient déjà « statut X + genre Y », mais
// ce calcul était jetable : impossible de le figer, de le nommer, d'y revenir.
// Une liste intelligente n'a pas de membres — elle a des RÈGLES, et son contenu
// se recalcule à chaque lecture. Elle ne se périme donc jamais.
//
// Les règles portent sur ce que la BASE connaît (statut, catégorie, note,
// source), et pas sur les genres : ceux-ci vivent chez les sources distantes,
// et les évaluer imposerait autant de scrapes que de séries à chaque
// affichage. La restriction est explicite plutôt que subie.
const REGLES_STATUT = new Set(['reading', 'completed', 'planned', 'paused', 'dropped']);

function lireRegles(brut) {
    if (!brut) return null;
    let r;
    try { r = typeof brut === 'string' ? JSON.parse(brut) : brut; } catch (e) { return null; }
    if (!r || typeof r !== 'object') return null;
    const out = {};
    if (Array.isArray(r.status)) out.status = r.status.filter(s => REGLES_STATUT.has(s));
    if (typeof r.category === 'string' && r.category.trim()) out.category = r.category.trim().slice(0, 64);
    if (typeof r.source === 'string' && r.source.trim()) out.source = r.source.trim().slice(0, 64);
    if (Number.isFinite(+r.minRating) && +r.minRating >= 1 && +r.minRating <= 5) out.minRating = +r.minRating;
    // « Non lu depuis N jours » : la règle qui fait d'une liste un rappel —
    // ce qu'on a commencé puis laissé filer. Bornée à dix ans.
    if (Number.isInteger(+r.inactifJours) && +r.inactifJours >= 1 && +r.inactifJours <= 3650) out.inactifJours = +r.inactifJours;
    // « Source active » : le serveur ne sait pas quelles sources sont
    // désactivées (réglage local à l'appareil). Le drapeau est gardé tel quel
    // et appliqué par le client à l'affichage.
    if (r.sourceActive === true) out.sourceActive = true;
    return Object.keys(out).length ? out : null;
}

async function itemsDeRegles(userId, regles) {
    const where = ['f.user_id = ?'];
    const params = [userId];
    if (regles.status?.length) {
        where.push(`f.status IN (${regles.status.map(() => '?').join(',')})`);
        params.push(...regles.status);
    }
    if (regles.category) { where.push('f.category = ?'); params.push(regles.category); }
    if (regles.source)   { where.push('f.source = ?');   params.push(regles.source); }
    let jointure = '';
    if (regles.minRating) {
        // Les règles parlent en ÉTOILES (1 à 5, c'est ce que propose le
        // formulaire) ; les notes sont stockées sur 10 depuis AMEL-47. La
        // comparaison brute rendait « 5 étoiles » = « 2,5 étoiles et plus ».
        jointure = 'JOIN ratings r ON r.user_id = f.user_id AND r.manga_id = f.manga_id';
        where.push('r.rating >= ?');
        params.push(regles.minRating * 2);
    }
    if (regles.inactifJours) {
        // Jamais ouverte, ou pas depuis N jours.
        jointure += ' LEFT JOIN progress p ON p.user_id = f.user_id AND p.manga_id = f.manga_id';
        where.push('(p.updated_at IS NULL OR p.updated_at < NOW() - INTERVAL ? DAY)');
        params.push(regles.inactifJours);
    }
    const [rows] = await pool.query(
        `SELECT f.manga_id, f.source, f.title, f.cover
         FROM favorites f ${jointure}
         WHERE ${where.join(' AND ')}
         ORDER BY f.added_at DESC LIMIT 500`, params);
    return rows.map(r => ({ id: r.manga_id, source: r.source, title: r.title, cover: r.cover }));
}

async function getLists(req, res, next) {
    try {
        const [lists] = await pool.query(
            'SELECT id, name, description, is_public, rules, created_at FROM lists WHERE user_id = ? ORDER BY created_at DESC',
            [req.user.id]
        );
        if (!lists.length) return res.json([]);
        const ids = lists.map(l => l.id);
        const [items] = await pool.query(
            'SELECT list_id, manga_id, source, title, cover, position FROM list_items WHERE list_id IN (?) ORDER BY position, added_at',
            [ids]
        );
        const byList = {};
        items.forEach(it => {
            byList[it.list_id] = byList[it.list_id] || [];
            byList[it.list_id].push({ id: it.manga_id, source: it.source, title: it.title, cover: it.cover });
        });

        const sortie = [];
        for (const l of lists) {
            const regles = lireRegles(l.rules);
            const contenu = regles ? await itemsDeRegles(req.user.id, regles) : (byList[l.id] || []);
            sortie.push({
                id: l.id, name: l.name, description: l.description,
                isPublic: !!l.is_public, createdAt: l.created_at,
                rules: regles || null, smart: !!regles,
                items: contenu,
                mangaIds: contenu.map(it => it.id),
            });
        }
        res.json(sortie);
    } catch (e) { next(e); }
}

async function createList(req, res, next) {
    try {
        const { name, description, isPublic, rules } = req.body || {};
        if ((name != null && typeof name !== 'string') || (description != null && typeof description !== 'string'))
            return res.status(400).json({ error: 'Saisie invalide', code: 'SAISIE_INVALIDE' });   // API-14
        if (!name || name.trim().length < 1)
            return res.status(400).json({ error: 'Nom requis' });
        // Audit AMEL-38 : les regles sont NORMALISEES avant stockage. On
        // n'enregistre que ce qu'on sait evaluer — un critere inconnu serait
        // accepte, affiche, et ne filtrerait rien.
        const regles = lireRegles(rules);
        const [r] = await pool.query(
            'INSERT INTO lists (user_id, name, description, is_public, rules) VALUES (?, ?, ?, ?, ?)',
            [req.user.id, name.trim(), description || null, !!isPublic, regles ? JSON.stringify(regles) : null]
        );
        res.json({ id: r.insertId, name: name.trim(), smart: !!regles, mangaIds: [] });
    } catch (e) { next(e); }
}

async function updateList(req, res, next) {
    try {
        const { name, description, isPublic, rules } = req.body || {};
        if ((name != null && typeof name !== 'string') || (description != null && typeof description !== 'string'))
            return res.status(400).json({ error: 'Saisie invalide', code: 'SAISIE_INVALIDE' });   // API-14
        const fields = [];
        const params = [];
        if (name)        { fields.push('name = ?');        params.push(name.trim()); }
        if (description !== undefined) { fields.push('description = ?'); params.push(description); }
        if (isPublic !== undefined) { fields.push('is_public = ?'); params.push(!!isPublic); }
        // `rules: null` retire les regles et rend la liste ordinaire ; absent,
        // le champ n'est pas touche (audit AMEL-38).
        if (rules !== undefined) {
            const regles = lireRegles(rules);
            fields.push('rules = ?'); params.push(regles ? JSON.stringify(regles) : null);
        }
        if (!fields.length) return res.json({ ok: true });
        params.push(req.params.id, req.user.id);
        await pool.query(`UPDATE lists SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`, params);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

async function deleteList(req, res, next) {
    try {
        await pool.query('DELETE FROM lists WHERE id = ? AND user_id = ?',
            [req.params.id, req.user.id]);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// ──────────────────────────────────────────────────────────────
// SIGNETS (audit AMEL-41)
// ──────────────────────────────────────────────────────────────
// Ils vivaient dans `user_settings.data.userdata.bookmarks` : un blob JSON
// rechargé à chaque page et réécrit EN ENTIER au moindre ajout. Un signet n'est
// pas une préférence — c'est une donnée qui croît, se liste et se supprime à
// l'unité. Le plafond arbitraire de 200 disparaît avec le blob.
async function getBookmarks(req, res, next) {
    try {
        const [rows] = await pool.query(
            `SELECT manga_id, chapter_id, source, title, cover, chapter_num, page, label, note, created_at
             FROM bookmarks WHERE user_id = ? ORDER BY created_at DESC`, [req.user.id]);
        res.json(rows.map(r => ({
            mangaId: r.manga_id, chapterId: r.chapter_id, source: r.source,
            title: r.title, cover: r.cover, chapterNum: r.chapter_num,
            page: r.page, label: r.label, note: r.note || '', at: new Date(r.created_at).getTime(),
        })));
    } catch (e) { next(e); }
}

async function addBookmark(req, res, next) {
    try {
        const { mangaId, chapterId, source, title, cover, chapterNum, page, label } = req.body || {};
        // La note est une phrase : bornée, sans espaces parasites, vide = aucune.
        const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
        if (!idOeuvreValide(mangaId) || !idOeuvreValide(chapterId)) {
            return res.status(400).json({ error: 'mangaId et chapterId requis' });
        }
        await pool.query(
            `INSERT INTO bookmarks
             (user_id, manga_id, chapter_id, source, title, cover, chapter_num, page, label, note)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
                source = VALUES(source), title = VALUES(title), cover = VALUES(cover),
                chapter_num = VALUES(chapter_num), page = VALUES(page), label = VALUES(label),
                note = VALUES(note), created_at = CURRENT_TIMESTAMP`,
            [req.user.id, mangaId, chapterId, source || null, title || null, couverture.brute(cover),
                Number.isFinite(+chapterNum) ? +chapterNum : null,
                Number.isFinite(+page) ? +page : 1, label || null, note || null]);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

async function removeBookmark(req, res, next) {
    try {
        await pool.query('DELETE FROM bookmarks WHERE user_id = ? AND manga_id = ? AND chapter_id = ?',
            [req.user.id, req.params.mangaId, req.params.chapterId]);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// PUT /me/lists/:id/order — réordonne les éléments (audit AMEL-37)
// `list_items.position` existait en base et était déjà utilisée pour TRIER
// (ORDER BY position, added_at), mais aucune route ne l'écrivait : elle valait
// 0 partout, si bien que l'ordre affiché était en réalité l'ordre d'ajout.
async function reorderList(req, res, next) {
    try {
        const ids = Array.isArray(req.body?.mangaIds) ? req.body.mangaIds : null;
        if (!ids || !ids.length) return res.status(400).json({ error: 'mangaIds requis' });

        const [[list]] = await pool.query('SELECT id FROM lists WHERE id = ? AND user_id = ?',
            [req.params.id, req.user.id]);
        if (!list) return res.status(404).json({ error: 'Liste introuvable' });

        // Un seul aller-retour plutôt qu'un UPDATE par ligne : une liste de
        // cent titres ferait sinon cent requêtes, et un réordonnancement à la
        // souris en déclenche un à chaque dépôt.
        const cas = ids.map((_, i) => 'WHEN ? THEN ?').join(' ');
        const params = [];
        ids.forEach((id, i) => { params.push(String(id), i); });
        await pool.query(
            `UPDATE list_items SET position = CASE manga_id ${cas} ELSE position END
             WHERE list_id = ? AND manga_id IN (${ids.map(() => '?').join(',')})`,
            [...params, req.params.id, ...ids.map(String)]);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

async function addToList(req, res, next) {
    try {
        const { mangaId, source, title, cover } = req.body;
        if (!idOeuvreValide(mangaId)) return res.status(400).json({ error: 'mangaId invalide' });
        // Check ownership
        const [[list]] = await pool.query('SELECT id FROM lists WHERE id = ? AND user_id = ?',
            [req.params.id, req.user.id]);
        if (!list) return res.status(404).json({ error: 'Liste introuvable' });
        await pool.query(
            `INSERT INTO list_items (list_id, manga_id, source, title, cover) VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE source=VALUES(source), title=VALUES(title), cover=VALUES(cover)`,
            [req.params.id, mangaId, source || null, title || null, couverture.brute(cover)]
        );
        res.json({ ok: true });
    } catch (e) { next(e); }
}

async function removeFromList(req, res, next) {
    try {
        const [[list]] = await pool.query('SELECT id FROM lists WHERE id = ? AND user_id = ?',
            [req.params.id, req.user.id]);
        if (!list) return res.status(404).json({ error: 'Liste introuvable' });
        await pool.query(
            'DELETE FROM list_items WHERE list_id = ? AND manga_id = ?',
            [req.params.id, req.params.mangaId]
        );
        res.json({ ok: true });
    } catch (e) { next(e); }
}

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
        const chapId = (req.query.chapterId || '').trim() || null;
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

// ──────────────────────────────────────────────────────────────
// EVENTS / ACTIVITY
// ──────────────────────────────────────────────────────────────
async function getEvents(req, res, next) {
    try {
        const limit = Math.min(Math.max(parseInt(req.query.limit || '200', 10) || 200, 1), 500);   // API-14
        // Les evenements deja ecrits sans numero ne sont pas perdus : le
        // meme chapitre est dans `read_chapters` avec le sien. On le joint
        // plutot que de reecrire la table — la donnee est deja juste, c'est
        // sa copie dans l'evenement qui manquait.
        const [rows] = await pool.query(
            `SELECT e.id, e.type, e.manga_id, e.source, e.chapter_id, e.metadata,
                    e.created_at, rc.chapter_number AS rc_chapter
             FROM events e
             LEFT JOIN read_chapters rc
                    ON rc.user_id = e.user_id AND rc.chapter_id = e.chapter_id
             WHERE e.user_id = ?
             ORDER BY e.created_at DESC LIMIT ?`,
            [req.user.id, limit]
        );
        // BUG-01 : `source` manquait ici, donc chaque entrée d'historique
        // arrivait au client sans elle — et le client la remplaçait par la
        // source courante. C'est le bout de la chaîne que la migration 19
        // rend enfin lisible.
        res.json(rows.map(r => {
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
            };
        }));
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
        const TZ = process.env.STATS_TZ || 'Europe/Paris';
        const dayFmt = new Intl.DateTimeFormat('en-CA', {   // en-CA → YYYY-MM-DD
            timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
        });
        const dayKey = d => dayFmt.format(d);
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

        // Séries de lecture (streak) — arithmétique calendaire sur les clés
        // YYYY-MM-DD elles-mêmes (minuit UTC), indépendante du fuseau du serveur.
        const set = new Set(Object.keys(heatmap));
        const prevKey = k => {
            const d = new Date(k + 'T00:00:00Z');
            d.setUTCDate(d.getUTCDate() - 1);
            return d.toISOString().slice(0, 10);
        };
        let current = 0; let k = dayKey(new Date());
        if (!set.has(k)) k = prevKey(k);
        while (set.has(k)) { current++; k = prevKey(k); }
        const sorted = [...set].sort();
        let longest = 0, run = 0, prev = null;
        sorted.forEach(d => {
            if (prev && (new Date(d) - new Date(prev)) / 86400000 === 1) run++; else run = 1;
            longest = Math.max(longest, run); prev = d;
        });

        res.json({ totals, heatmap, streak: { current, longest }, timezone: TZ });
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
async function getStatsDistribution(req, res, next) {
    try {
        const uid = req.user.id;
        const mois = Math.min(Math.max(parseInt(req.query.months || '12', 10) || 12, 1), 36);
        const TZ = process.env.STATS_TZ || 'Europe/Paris';
        const moisFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' });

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
        const cles = [];
        const maintenant = new Date();
        for (let i = mois - 1; i >= 0; i--) {
            const d = new Date(maintenant.getFullYear(), maintenant.getMonth() - i, 1);
            cles.push(moisFmt.format(d).slice(0, 7));
        }
        const index = new Map(cles.map((k, i) => [k, i]));

        const parSource = {};
        let horsFenetre = 0;
        for (const r of rows) {
            const k = moisFmt.format(r.read_at).slice(0, 7);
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
        await pool.query(
            `INSERT INTO ratings (user_id, manga_id, rating, review)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE rating = VALUES(rating), review = VALUES(review)`,
            [req.user.id, mangaId, r, review || null]
        );
        await pushEvent(req.user.id, 'rating', { mangaId, metadata: { rating: r } }, req);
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

// ──────────────────────────────────────────────────────────────
// SETTINGS (préférences synchronisées)
// ──────────────────────────────────────────────────────────────
async function getSettings(req, res, next) {
    try {
        const [[row]] = await pool.query('SELECT data FROM user_settings WHERE user_id = ?', [req.user.id]);
        const data = row ? (typeof row.data === 'string' ? JSON.parse(row.data) : row.data) : {};
        res.json(data || {});
    } catch (e) { next(e); }
}

async function setSettings(req, res, next) {
    try {
        const incoming = req.body || {};
        // Validation (audit API3) : objet simple, taille bornée — évite qu'un
        // client stocke des blobs arbitraires de plusieurs Mo dans user_settings.
        if (typeof incoming !== 'object' || Array.isArray(incoming))
            return res.status(400).json({ error: 'Réglages invalides (objet attendu)' });
        const payload = JSON.stringify(incoming);
        if (payload.length > 256 * 1024)
            return res.status(413).json({ error: 'Réglages trop volumineux (256 Ko max)' });
        // Fusion ATOMIQUE côté base (JSON_MERGE_PATCH, deep-merge) : deux écritures
        // partielles concurrentes (ex. UserData + toggle) ne s'écrasent plus l'une
        // l'autre — corrige la perte de mise à jour du read-modify-write JS.
        await pool.query(
            `INSERT INTO user_settings (user_id, data) VALUES (?, CAST(? AS JSON))
             ON DUPLICATE KEY UPDATE data = JSON_MERGE_PATCH(COALESCE(data, JSON_OBJECT()), CAST(? AS JSON))`,
            [req.user.id, payload, payload]
        );
        const [[row]] = await pool.query('SELECT data FROM user_settings WHERE user_id = ?', [req.user.id]);
        const data = row ? (typeof row.data === 'string' ? JSON.parse(row.data) : row.data) : {};
        res.json(data);
    } catch (e) { next(e); }
}

// ── Liens AniList (audit PERF-09) ────────────────────────────
// Ce cache titre → id AniList vivait dans user_settings.data, chargé À CHAQUE
// PAGE : 7 348 octets sur les 8 188 du blob, une entrée par titre jamais
// résolu, sans éviction. Table dédiée, chargée uniquement par anilist.js —
// donc seulement sur les pages qui en ont besoin.
async function getAnilistLinks(req, res, next) {
    try {
        const [rows] = await pool.query(
            'SELECT title_key, anilist_id, exact FROM anilist_links WHERE user_id = ?', [req.user.id]);
        const out = {};
        rows.forEach(r => { out[r.title_key] = { id: r.anilist_id, exact: !!r.exact }; });
        res.json(out);
    } catch (e) { next(e); }
}

// Fusion partielle : { "<clé>": { id, exact } } ; une valeur null supprime.
async function setAnilistLinks(req, res, next) {
    try {
        const body = req.body || {};
        if (typeof body !== 'object' || Array.isArray(body))
            return res.status(400).json({ error: 'Objet attendu' });
        const keys = Object.keys(body).slice(0, 500);
        const toUpsert = [], toDelete = [];
        for (const k of keys) {
            const key = String(k).slice(0, 191);
            if (!key) continue;
            const v = body[k];
            if (v === null) { toDelete.push(key); continue; }
            const id = parseInt(v && v.id, 10);
            if (!Number.isFinite(id)) continue;
            toUpsert.push([req.user.id, key, id, v.exact ? 1 : 0]);
        }
        if (toDelete.length) {
            await pool.query('DELETE FROM anilist_links WHERE user_id = ? AND title_key IN (?)',
                [req.user.id, toDelete]);
        }
        if (toUpsert.length) {
            await pool.query(
                `INSERT INTO anilist_links (user_id, title_key, anilist_id, exact) VALUES ?
                 ON DUPLICATE KEY UPDATE anilist_id = VALUES(anilist_id), exact = VALUES(exact)`,
                [toUpsert]);
        }
        res.json({ ok: true, updated: toUpsert.length, removed: toDelete.length });
    } catch (e) { next(e); }
}

// ──────────────────────────────────────────────────────────────
// EXPORT / RESET data
// ──────────────────────────────────────────────────────────────
async function exportData(req, res, next) {
    try {
        const uid = req.user.id;
        const [favorites]    = await pool.query('SELECT manga_id, source, title, cover, category, last_chapter, added_at FROM favorites WHERE user_id = ?', [uid]);
        // `library.rating` supprimée (migration 5) — les notes sont exportées
        // depuis la table `ratings`, plus bas. La table `library` elle-même a
        // fusionné dans `favorites` (migration 7, audit DB-02) ; la clé
        // `library` du fichier d'export est CONSERVÉE telle quelle pour que les
        // sauvegardes restent lisibles par les deux versions.
        const [library]      = await pool.query(
            'SELECT manga_id, status FROM favorites WHERE user_id = ? AND status IS NOT NULL', [uid]);
        const [progress]     = await pool.query('SELECT manga_id, chapter_id, chapter_number, page, source FROM progress WHERE user_id = ?', [uid]);
        const [readChapters] = await pool.query('SELECT manga_id, chapter_id, chapter_number FROM read_chapters WHERE user_id = ?', [uid]);
        const [ratings]      = await pool.query('SELECT manga_id, rating, review FROM ratings WHERE user_id = ?', [uid]);
        // Portabilité complète (RGPD art. 20, audit P3) : TOUTES les données du compte
        const [comments]     = await pool.query('SELECT manga_id, chapter_id, text, parent_id, created_at FROM comments WHERE user_id = ?', [uid]);
        const [events]       = await pool.query('SELECT type, manga_id, source, chapter_id, metadata, created_at FROM events WHERE user_id = ? ORDER BY created_at DESC LIMIT 5000', [uid]);
        const [lists]        = await pool.query('SELECT id, name, description, is_public, created_at FROM lists WHERE user_id = ?', [uid]);
        const [listItems] = lists.length
            ? await pool.query('SELECT list_id, manga_id, source, title, position FROM list_items WHERE list_id IN (?)', [lists.map(l => l.id)])
            : [[]];
        const [notifications] = await pool.query('SELECT type, title, body, link, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 500', [uid]).catch(() => [[]]);
        const [[settingsRow]] = await pool.query('SELECT data FROM user_settings WHERE user_id = ?', [uid]);
        // DAT-16 : `tables` porte TOUT le compte (signets, notes, liens AniList,
        // temps de lecture, historique…), et l'import le relit. Les clés
        // ci-dessous restent pour les versions antérieures.
        const complet = await require('../lib/compte-donnees').exporter(uid);
        res.json({
            inkoVersion: 4,
            ...complet,
            // Audit AMEL-47 : sans ce marqueur, une note « 4 » est ambiguë —
            // 4/5 dans un fichier d'avant la bascule, 4/10 après. L'import
            // doublerait les unes ou laisserait les autres divisées par deux.
            ratingScale: 10,
            exportedAt: new Date().toISOString(),
            user: { username: req.user.username, email: req.user.email, avatar: req.user.avatar, createdAt: req.user.created_at },
            favorites, library, progress, readChapters, ratings,
            comments, events, lists, listItems, notifications,
            settings: settingsRow ? (typeof settingsRow.data === 'string' ? JSON.parse(settingsRow.data) : settingsRow.data) : {},
        });
    } catch (e) { next(e); }
}

// Restaure une sauvegarde JSON (fusion, sans écraser ce qui n'est pas dans le fichier)
/**
 * DAT-14 : un import (ou une restauration, qui passe par lui) écrit par-dessus
 * ce que le compte contient. Avant, une photographie complète — la même que
 * celle d'avant un retrait massif. Si elle échoue sur un compte qui a des
 * données, on n'importe rien : un filet qui n'a pas pu être tendu n'en est pas
 * un. Sur un compte VIDE (le cas du sinistre : on réimporte dans un compte
 * neuf), il n'y a rien à écraser, et l'import passe quand même.
 * @returns {Promise<{ok: true, fichier: string|null}|{ok: false}>}
 */
async function sauvegardeAvantImport(uid, etiquette) {
    try {
        const r = await require('../lib/backup').runBackup({ etiquette });
        return { ok: true, fichier: require('path').basename(r.file) };
    } catch (e) {
        console.error(`[import] sauvegarde préalable impossible : ${e.message}`);
        const [[n]] = await pool.query(
            'SELECT (SELECT COUNT(*) FROM favorites WHERE user_id = ?) + (SELECT COUNT(*) FROM read_chapters WHERE user_id = ?) AS n', [uid, uid]);
        return Number(n.n) ? { ok: false } : { ok: true, fichier: null };
    }
}
const refusSansSauvegarde = (res) => res.status(503).json({
    error: 'La sauvegarde préalable a échoué : rien n’a été importé. Vérifie l’espace disque, puis réessaie.',
    code: 'SAUVEGARDE_IMPOSSIBLE',
});

async function importData(req, res, next) {
    try {
        const uid = req.user.id;
        // Un fichier d'import abîmé doit répondre 400 et dire quel champ, pas
        // planter (audit API-01 : `(d.favorites || []).filter is not a function`
        // → 500, sur la route qu'on utilise justement en cas de sinistre).
        const d = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? { ...req.body } : null;
        if (!d) return res.status(400).json({ error: 'Fichier d’import illisible : un objet est attendu.' });
        for (const champ of ['favorites', 'library', 'progress', 'readChapters', 'ratings', 'lists', 'listItems', 'bookmarks', 'notes']) {
            if (d[champ] === undefined || d[champ] === null) continue;
            if (!Array.isArray(d[champ])) return res.status(400).json({ error: `Fichier d’import illisible : « ${champ} » doit être une liste.`, champ });
            d[champ] = d[champ].filter(x => x && typeof x === 'object');   // une entrée vide ne fait pas tout échouer
        }
        if (d.settings !== undefined && d.settings !== null && (typeof d.settings !== 'object' || Array.isArray(d.settings))) {
            return res.status(400).json({ error: 'Fichier d’import illisible : « settings » doit être un objet.', champ: 'settings' });
        }
        // DAT-16 : un export récent porte `tables`, la photographie complète
        // du compte. L'ancien import ignorait listes, réglages, signets et
        // notes pourtant présents dans le fichier.
        if (d.tables !== undefined) {
            if (!d.tables || typeof d.tables !== 'object' || Array.isArray(d.tables)) {
                return res.status(400).json({ error: 'Fichier d’import illisible : « tables » doit être un objet.', champ: 'tables' });
            }
            for (const [t, lignes] of Object.entries(d.tables)) {
                if (!Array.isArray(lignes)) return res.status(400).json({ error: `Fichier d’import illisible : « tables.${t} » doit être une liste.`, champ: 'tables.' + t });
            }
            // Mêmes garde-fous qu'à l'écriture une par une : identifiants et
            // couvertures passent par les règles du serveur.
            for (const t of ['favorites', 'progress', 'read_chapters', 'bookmarks', 'ratings', 'reading_notes', 'progress_history', 'list_items']) {
                if (Array.isArray(d.tables[t])) d.tables[t] = d.tables[t].filter(l => l && idOeuvreValide(l.manga_id));
            }
            for (const t of ['favorites', 'bookmarks', 'list_items', 'reading_notes']) {
                if (Array.isArray(d.tables[t])) d.tables[t] = d.tables[t].map(l => ('cover' in l ? { ...l, cover: couverture.brute(l.cover) } : l));
            }
            // Échelle des notes (AMEL-47) : un fichier récent est déjà sur 10.
            const avant = await sauvegardeAvantImport(uid, req._etiquetteSauvegarde || 'import');   // DAT-14
            if (!avant.ok) return refusSansSauvegarde(res);
            // DAT-08 : tout ou rien — une transaction pour l'import entier.
            const imported = await enTransaction(cx => require('../lib/compte-donnees').importer(uid, d, cx));
            return res.json({ ok: true, imported, fichiersNonInclus: Array.isArray(d.fichiersImportes) ? d.fichiersImportes.length : 0, sauvegarde: avant.fichier });
        }
        const avant = await sauvegardeAvantImport(uid, req._etiquetteSauvegarde || 'import');   // DAT-14
        if (!avant.ok) return refusSansSauvegarde(res);
        const counts = { favorites: 0, library: 0, progress: 0, readChapters: 0, ratings: 0 };

        // Audit B3 : import batché (INSERT ... VALUES ? multi-lignes, par
        // paquets de 500) au pattern de markChaptersBulk — l'ancienne version
        // faisait une requête await-ée PAR entrée : sur une sauvegarde de
        // plusieurs milliers d'items, l'import durait des dizaines de
        // secondes et risquait un timeout côté front.
        const CHUNK = 500;
        // DAT-08 / API-02 : un paquet en erreur était IGNORÉ en silence (un
        // simple avertissement au journal) ; l'import se disait réussi en ayant
        // perdu des centaines de lignes. Tout l'import tient désormais dans une
        // transaction : au premier paquet refusé, rien n'est gardé, et la
        // réponse dit quelle partie du fichier et pourquoi.
        const raison = require('../lib/compte-donnees').raisonLisible;
        let cx = null;
        async function bulk(sql, rows, cb, partie) {
            for (let i = 0; i < rows.length; i += CHUNK) {
                const slice = rows.slice(i, i + CHUNK);
                try {
                    await cx.query(sql, [slice]);
                    cb(slice.length);
                } catch (e) {
                    const err = new Error(`Import annulé, rien n’a été modifié : la partie « ${partie} » du fichier est refusée (${raison(e)}, lignes ${i + 1} à ${i + slice.length}).`);
                    err.status = 400; err.code = 'IMPORT_REFUSE';
                    throw err;
                }
            }
        }

        await enTransaction(async (connexion) => {
        cx = connexion;
        const favRows = (d.favorites || [])
            .filter(f => idOeuvreValide(f.manga_id || f.mangaId))
            .map(f => [uid, f.manga_id || f.mangaId, f.source || null, f.title || null,
                       couverture.brute(f.cover), f.category || null, f.last_chapter ?? null]);
        await bulk(
            `INSERT INTO favorites (user_id, manga_id, source, title, cover, category, last_chapter)
             VALUES ?
             ON DUPLICATE KEY UPDATE source=COALESCE(VALUES(source),source),
               title=COALESCE(VALUES(title),title), cover=COALESCE(VALUES(cover),cover),
               category=COALESCE(VALUES(category),category)`,
            favRows, n => counts.favorites += n, 'favoris');

        // `library.rating` supprimée (migration 5) : un ancien fichier d'export
        // peut encore la porter, on l'ignore simplement — la note utile est
        // dans `d.ratings`, importée plus bas.
        // Audit DB-02 : le statut est maintenant une colonne de `favorites`.
        // L'import écrit donc dans la même table que le bloc précédent — d'où
        // l'ordre : les favoris d'abord (titre, couverture, source), les
        // statuts ensuite, sans écraser ce qui vient d'être posé.
        const libRows = (d.library || [])
            .filter(l => l.manga_id || l.mangaId)
            .map(l => [uid, l.manga_id || l.mangaId, l.status || 'reading']);
        await bulk(
            `INSERT INTO favorites (user_id, manga_id, status) VALUES ?
             ON DUPLICATE KEY UPDATE status=VALUES(status), status_updated_at=CURRENT_TIMESTAMP`,
            libRows, n => counts.library += n, 'statuts');

        const progRows = (d.progress || [])
            .filter(p => p.manga_id || p.mangaId)
            .map(p => [uid, p.manga_id || p.mangaId, p.chapter_id || p.chapterId || null,
                       p.chapter_number ?? p.chapter ?? null, p.page || 1, p.source || null]);
        await bulk(
            `INSERT INTO progress (user_id, manga_id, chapter_id, chapter_number, page, source)
             VALUES ?
             ON DUPLICATE KEY UPDATE chapter_id=VALUES(chapter_id), chapter_number=VALUES(chapter_number),
               page=VALUES(page), source=COALESCE(VALUES(source),source)`,
            progRows, n => counts.progress += n, 'progression');

        const readRows = (d.readChapters || [])
            .filter(r => (r.manga_id || r.mangaId) && (r.chapter_id || r.chapterId))
            .map(r => [uid, r.manga_id || r.mangaId, r.chapter_id || r.chapterId,
                       r.chapter_number ?? r.chapter ?? null]);
        await bulk(
            'INSERT IGNORE INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES ?',
            readRows, n => counts.readChapters += n, 'chapitres lus');

        // Audit DB-04 : l'import écrivait la note telle quelle. La validation
        // 1..5 n'existait qu'à l'écriture par l'API, donc un fichier d'import
        // (fabriqué à la main, exporté d'un autre outil, ou simplement ancien)
        // pouvait insérer n'importe quelle valeur. Depuis que la contrainte
        // CHECK existe en base, ces lignes seraient rejetées EN SILENCE et
        // l'utilisateur perdrait ses notes sans le savoir. On borne donc ici.
        //
        // Audit AMEL-47 : l'échelle est passée à 10. Un fichier qui ne porte
        // pas `ratingScale` vient forcément d'avant la bascule — ses notes sont
        // sur 5 et doivent être doublées, exactement comme la migration 12 l'a
        // fait en base. Sans cela, réimporter sa propre sauvegarde divisait
        // toutes ses notes par deux.
        const echelleSource = Number(d.ratingScale) === 10 ? 10 : 5;
        const facteur = echelleSource === 10 ? 1 : 2;
        const rateRows = (d.ratings || [])
            .filter(r => (r.manga_id || r.mangaId) && r.rating != null && !isNaN(parseFloat(r.rating)))
            .map(r => [uid, r.manga_id || r.mangaId,
                       Math.min(10, Math.max(1, Math.round(parseFloat(r.rating) * facteur))),
                       r.review || null]);
        await bulk(
            `INSERT INTO ratings (user_id, manga_id, rating, review) VALUES ?
             ON DUPLICATE KEY UPDATE rating=VALUES(rating), review=VALUES(review)`,
            rateRows, n => counts.ratings += n, 'notes');
        });

        res.json({ ok: true, imported: counts, sauvegarde: avant.fichier });
    } catch (e) { next(e); }
}

async function clearHistory(req, res, next) {
    try {
        const uid = req.user.id;
        // Audit AMEL-112 : `days` restreint la purge à une fenêtre récente.
        // L'interface proposait « Effacer les 30 derniers jours » depuis
        // toujours — sans aucun code derrière le bouton.
        const jours = parseInt(req.body?.days, 10);
        if (jours > 0 && jours <= 3650) {
            const [e] = await pool.query(
                'DELETE FROM events WHERE user_id = ? AND created_at > (NOW() - INTERVAL ? DAY)', [uid, jours]);
            const [r] = await pool.query(
                'DELETE FROM read_chapters WHERE user_id = ? AND read_at > (NOW() - INTERVAL ? DAY)', [uid, jours]);
            // `progress` porte la position COURANTE, pas une trace datée : la
            // purger sur une fenêtre reviendrait à perdre sa place dans les
            // séries qu'on est en train de lire. On n'y touche pas ici.
            return res.json({ ok: true, scope: `${jours}j`, deleted: { events: e.affectedRows, readChapters: r.affectedRows } });
        }
        await pool.query('DELETE FROM events WHERE user_id = ?', [uid]);
        await pool.query('DELETE FROM progress WHERE user_id = ?', [uid]);
        await pool.query('DELETE FROM read_chapters WHERE user_id = ?', [uid]);
        res.json({ ok: true, scope: 'tout' });
    } catch (e) { next(e); }
}

// ── Sauvegardes : lister, prévisualiser, restaurer (audit AMEL-73) ──
// Le script CLI existe (BUG-12) mais suppose un accès shell au serveur. Une
// sauvegarde qu'on ne sait restaurer qu'en SSH n'existe pas pour la personne
// qui utilise l'app — c'est exactement ce que l'audit reproche.
//
// Trois principes :
//   · on ne restaure QUE son propre compte, jamais celui d'un autre ;
//   · l'aperçu vient AVANT la confirmation, et il chiffre ce qui va entrer ;
//   · la restauration FUSIONNE (comme l'import) : rien n'est supprimé. Une
//     restauration qui écrase serait irréversible depuis un bouton.
const sauvegardes = require('../lib/backup');

async function listBackups(req, res, next) {
    try {
        res.json({
            encrypted: sauvegardes.chiffrementActif(),
            // Le chemin est affiché mais NON modifiable ici : laisser le web
            // choisir un dossier d'écriture, c'est laisser écrire n'importe où.
            // Il reste réglé par BACKUP_DIR (audit AMEL-75).
            directory: sauvegardes.BACKUP_DIR,
            items: sauvegardes.listerSauvegardes(),
        });
    } catch (e) { next(e); }
}

function extraireMonCompte(data, user) {
    // Rattachement par email puis par pseudo : l'`id` d'un dump vient d'une
    // AUTRE base (celle du jour de la sauvegarde) — s'y fier restaurerait les
    // donnees de quelqu'un d'autre apres une reinstallation.
    const cle = (v) => String(v || '').toLowerCase();
    return data.accounts.find(a => cle(a.user?.email) === cle(user.email))
        || data.accounts.find(a => cle(a.user?.username) === cle(user.username))
        || null;
}

async function previewBackup(req, res, next) {
    try {
        const data = sauvegardes.lireSauvegarde(req.params.file, req.body?.passphrase);
        const mien = extraireMonCompte(data, req.user);
        if (!mien) return res.status(404).json({ error: "Ton compte n'apparait pas dans cette sauvegarde" });
        const n = (a) => (Array.isArray(a) ? a.length : 0);
        res.json({
            createdAt: data.createdAt || null,
            accounts: data.accounts.length,
            mine: {
                username: mien.user?.username || null,
                favorites: n(mien.favorites), progress: n(mien.progress),
                readChapters: n(mien.readChapters), ratings: n(mien.ratings),
                lists: n(mien.lists),
            },
        });
    } catch (e) {
        if (e.status) return res.status(e.status).json({ error: e.message });
        next(e);
    }
}

async function restoreBackup(req, res, next) {
    try {
        const data = sauvegardes.lireSauvegarde(req.params.file, req.body?.passphrase);
        const mien = extraireMonCompte(data, req.user);
        if (!mien) return res.status(404).json({ error: "Ton compte n'apparait pas dans cette sauvegarde" });
        // On reutilise importData : meme code, donc memes bornes, meme
        // conversion d'echelle de notes, meme fusion. Une seconde
        // implementation divergerait tot ou tard.
        req.body = { ...mien, ratingScale: 5 };   // les dumps datent d'avant AMEL-47
        // DAT-14 : restaurer écrasait sans filet — l'état d'AVANT est photographié.
        req._etiquetteSauvegarde = 'restauration';
        return importData(req, res, next);
    } catch (e) {
        if (e.status) return res.status(e.status).json({ error: e.message });
        next(e);
    }
}

// ── Suppression sélective d'historique (audit AMEL-112) ──
// « Tout effacer » était la seule option : pour retirer UNE série d'une
// machine partagée, il fallait perdre l'intégralité de sa progression. La
// suppression ciblée porte sur les trois tables qui composent l'historique
// (events, progress, read_chapters) — n'en oublier une laisserait la ligne
// réapparaître au prochain rendu, ce qui est pire que ne rien supprimer.
async function deleteHistoryEntry(req, res, next) {
    try {
        const uid = req.user.id;
        const mangaId = req.params.mangaId;
        if (!idOeuvreValide(mangaId)) return res.status(400).json({ error: 'mangaId invalide' });
        const chapterId = (req.query.chapterId || '').trim() || null;

        const compte = { events: 0, progress: 0, readChapters: 0 };
        if (chapterId) {
            // Une entrée précise. `progress` n'est effacée que si elle pointe
            // ce chapitre : supprimer une vieille ligne d'historique ne doit
            // pas faire perdre la position de lecture COURANTE.
            const [e] = await pool.query(
                'DELETE FROM events WHERE user_id = ? AND manga_id = ? AND chapter_id = ?',
                [uid, mangaId, chapterId]);
            const [r] = await pool.query(
                'DELETE FROM read_chapters WHERE user_id = ? AND manga_id = ? AND chapter_id = ?',
                [uid, mangaId, chapterId]);
            const [p] = await pool.query(
                'DELETE FROM progress WHERE user_id = ? AND manga_id = ? AND chapter_id = ?',
                [uid, mangaId, chapterId]);
            compte.events = e.affectedRows; compte.readChapters = r.affectedRows; compte.progress = p.affectedRows;
        } else {
            const [e] = await pool.query('DELETE FROM events WHERE user_id = ? AND manga_id = ?', [uid, mangaId]);
            const [r] = await pool.query('DELETE FROM read_chapters WHERE user_id = ? AND manga_id = ?', [uid, mangaId]);
            const [p] = await pool.query('DELETE FROM progress WHERE user_id = ? AND manga_id = ?', [uid, mangaId]);
            compte.events = e.affectedRows; compte.readChapters = r.affectedRows; compte.progress = p.affectedRows;
        }
        // Le favori n'est PAS touché : effacer sa trace de lecture n'est pas
        // se désabonner d'une série.
        res.json({ ok: true, deleted: compte });
    } catch (e) { next(e); }
}

// ── Export de l'historique seul (audit AMEL-113) ──
// L'export global existe, mais il mélange favoris, réglages, listes et
// notifications : l'historique n'y est pas exploitable à part. En CSV il
// s'ouvre dans un tableur, ce qui est l'usage réel qu'on en a.
async function exportHistory(req, res, next) {
    try {
        const uid = req.user.id;
        const [rows] = await pool.query(
            `SELECT rc.manga_id, rc.chapter_id, rc.chapter_number, rc.read_at,
                    COALESCE(f.title, rc.manga_id) AS title,
                    COALESCE(f.source, p.source, '') AS source
             FROM read_chapters rc
             LEFT JOIN favorites f ON f.user_id = rc.user_id AND f.manga_id = rc.manga_id
             LEFT JOIN progress  p ON p.user_id = rc.user_id AND p.manga_id = rc.manga_id
             WHERE rc.user_id = ?
             ORDER BY rc.read_at DESC`,
            [uid]
        );

        if (req.query.format === 'csv') {
            // Séparateur ; et BOM : Excel en locale française lit le CSV
            // virgule comme une seule colonne, et l'UTF-8 sans BOM en mojibake.
            const esc = (v) => {
                let s = v == null ? '' : String(v);
                // SEC-26 : « =… », « +… », « -… », « @… » sont des formules
                // pour un tableur. Les titres viennent des sources : une
                // apostrophe en tête les neutralise.
                if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
                return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
            };
            const lignes = [['Titre', 'Chapitre', 'Source', 'Lu le', 'Identifiant', 'Chapitre (id)'].join(';')];
            for (const r of rows) {
                lignes.push([r.title, r.chapter_number, r.source,
                    r.read_at ? new Date(r.read_at).toISOString() : '',
                    r.manga_id, r.chapter_id].map(esc).join(';'));
            }
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', 'attachment; filename="inko-historique.csv"');
            return res.send('﻿' + lignes.join('\r\n'));
        }

        res.json({
            exportedAt: new Date().toISOString(),
            count: rows.length,
            entries: rows.map(r => ({
                mangaId: r.manga_id, title: r.title, source: r.source || null,
                chapterId: r.chapter_id, chapter: r.chapter_number, readAt: r.read_at,
            })),
        });
    } catch (e) { next(e); }
}

// ──────────────────────────────────────────────────────────────
// UPDATES — nouveaux chapitres des mangas suivis (refonte §15)
// Cœur partagé dans lib/updates.js (aussi utilisé par la tâche de
// fond qui pousse les notifications de nouveaux chapitres).
// ──────────────────────────────────────────────────────────────
const updatesLib = require('../lib/updates');

async function checkUpdates(req, res, next) {
    try {
        const uid    = req.user.id;
        const manga  = req.query.manga || null;                       // vérif d'une seule série
        const scope  = req.query.scope === 'all' ? 'all' : 'active';  // défaut : ignore Terminé/Abandonné
        const lang   = (req.query.lang || 'fr,en');

        // Garde serveur (§15.4-5) : 15 min entre deux scans COMPLETS, pour ne
        // pas marteler les sites scrapés. Pas de garde pour la vérification
        // d'une seule série.
        //
        // BUG-13 : ce garde répondait 429 — un code d'ERREUR pour un état
        // parfaitement normal. Relevé pendant l'audit sur 12 pages sur 20 :
        // chaque page affichait un échec en console alors que rien n'allait
        // mal, et le client traitait « déjà vérifié » comme « impossible de
        // vérifier ». L'app se bridait elle-même.
        //
        // On rend désormais le DERNIER résultat connu, en 200, marqué comme
        // non frais. La donnée est réelle, seulement datée — et le garde reste
        // entier : aucun scan sortant n'est déclenché.
        if (!manga) {
            const left = updatesLib.fullScanCooldown(uid);
            if (left > 0) {
                const dernier = updatesLib.dernierScan(uid);
                if (dernier) {
                    return res.json({
                        ...dernier,
                        frais: false,
                        prochainScanDansMs: left,
                    });
                }
                // Sans résultat en cache (redémarrage, ou éviction), on ne peut
                // rien affirmer. On le dit, plutôt que de rendre une liste vide
                // qui se lirait « aucune nouveauté ».
                return res.status(429).json({
                    error: `Bibliothèque déjà vérifiée récemment — réessaie dans ${Math.ceil(left / 60000)} min`,
                    retryInMs: left,
                });
            }
        }

        const result = await updatesLib.scanUserUpdates(uid, { scope, mangaId: manga, lang });
        if (!manga) updatesLib.markFullScan(uid, result);
        res.json({ ...result, frais: true, checkedAt: Date.now() });
    } catch (e) { next(e); }
}

// ── Catégories de la bibliothèque ───────────────────────────
// Une catégorie n'est qu'une valeur de `favorites.category` : la renommer ou
// la supprimer, c'est réécrire toutes les séries qui la portent — en UNE
// requête, là où l'interface appelait la route unitaire série par série.
const nomCategorie = (v) => {
    const s = String(v == null ? '' : v).trim().replace(/\s+/g, ' ');
    return s ? s.slice(0, 60) : null;
};

async function renameCategory(req, res, next) {
    try {
        const from = nomCategorie(req.body?.from);
        const to = nomCategorie(req.body?.to);
        if (!from || !to) return res.status(400).json({ error: 'Ancien et nouveau nom requis' });
        const [r] = await pool.query('UPDATE favorites SET category = ? WHERE user_id = ? AND category = ?',
            [to, req.user.id, from]);
        res.json({ ok: true, count: r.affectedRows });
    } catch (e) { next(e); }
}

async function deleteCategory(req, res, next) {
    try {
        const name = nomCategorie(req.body?.name);
        if (!name) return res.status(400).json({ error: 'Nom requis' });
        const [r] = await pool.query('UPDATE favorites SET category = NULL WHERE user_id = ? AND category = ?',
            [req.user.id, name]);
        res.json({ ok: true, count: r.affectedRows });
    } catch (e) { next(e); }
}

async function setCategoryBulk(req, res, next) {
    try {
        const ids = (Array.isArray(req.body?.mangaIds) ? req.body.mangaIds : [])
            .filter(idOeuvreValide).slice(0, 5000);
        if (!ids.length) return res.status(400).json({ error: 'mangaIds[] requis' });
        const cat = nomCategorie(req.body?.category);
        const [r] = await pool.query(
            `UPDATE favorites SET category = ? WHERE user_id = ? AND manga_id IN (${ids.map(() => '?').join(',')})`,
            [cat, req.user.id, ...ids]);
        res.json({ ok: true, count: r.affectedRows, category: cat });
    } catch (e) { next(e); }
}

// Scan de bibliothèque en tâche de fond : POST le lance (ou rejoint celui en
// cours), GET en rend l'avancement puis le résultat.
async function startUpdatesScan(req, res, next) {
    try {
        const uid = req.user.id;
        const scope = req.body?.scope === 'all' ? 'all' : 'active';
        const lang = String(req.body?.lang || 'fr,en').slice(0, 40);
        const force = !!req.body?.force;
        res.status(202).json(updatesLib.lancerScan(uid, { scope, lang, force }));
    } catch (e) { next(e); }
}

// UPD-07 : arrêter un scan en cours.
async function annulerUpdatesScan(req, res, next) {
    try { res.json(updatesLib.annulerScan(req.user.id)); } catch (e) { next(e); }
}

async function getUpdatesScan(req, res, next) {
    try {
        const uid = req.user.id;
        const job = updatesLib.etatScan(uid);
        if (job) return res.json(job);
        // Aucun scan depuis le démarrage : on rend le dernier résultat connu s'il existe.
        const dernier = updatesLib.dernierScan(uid);
        if (dernier) return res.json({ etat: 'fini', ...dernier, frais: false });
        res.json({ etat: 'aucun' });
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
        if (!secondes) return res.status(204).end();
        await pool.query(
            `INSERT INTO reading_time (user_id, day, seconds) VALUES (?, CURDATE(), ?)
             ON DUPLICATE KEY UPDATE seconds = seconds + VALUES(seconds)`,
            [req.user.id, secondes]);
        res.status(204).end();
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
    startUpdatesScan, getUpdatesScan, annulerUpdatesScan, renameCategory, deleteCategory, setCategoryBulk,
    getFavorites, addFavorite, removeFavorite, setFavoriteCategory,
    removeFavoritesBulk, getCorbeille, restaurerCorbeille, completerFavori, reparerCouvertures,
    getAnilistLinks, setAnilistLinks,
    getLibrary, setLibraryStatus,
    getAllProgress, setProgress, deleteProgress, getProgressHistory,
    getReadChapters, markChapter, markChaptersBulk, unmarkChaptersBulk,
    getLists, createList, updateList, deleteList, addToList, removeFromList, reorderList,
    getProgressAppareils,
    getBookmarks, addBookmark, removeBookmark,
    getComments, addComment, getRecentComments, reportComment, deleteComment,
    getEvents, getStats, getStatsDistribution,
    getMangaRating, setMangaRating, deleteMangaRating, getMyRatings,
    getSettings, setSettings,
    exportData, importData, clearHistory, deleteHistoryEntry, exportHistory,
    listBackups, previewBackup, restoreBackup,
    checkUpdates,
    ajouterTempsLecture, getTempsLecture,
};
