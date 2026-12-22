// controllers/compte/favoris.js — favoris, corbeille, statut de bibliothèque, catégories
// Découpé de user.controller.js (audit ARC-03), sans changement de comportement.
'use strict';
const { pool } = require('../../config/db');
const couverture = require('../../lib/couverture');
const corbeille = require('../../lib/corbeille');
const etiquettes = require('../../lib/etiquettes');
const fichePerso = require('../../lib/fiche-perso');
const frequences = require('../../lib/frequences-categories');
const sourcesLiees = require('../../lib/sources-liees');
const { signaler } = require('../../lib/suivi/envois');
const { enTransaction, idOeuvreValide, pushEvent, pushEvents, repondreCollection, pagination, pageSql, repondrePage } = require('./commun');

// ──────────────────────────────────────────────────────────────
// FAVORITES
// ──────────────────────────────────────────────────────────────
/** BIB-21 : le rappel d'un favori, ou null. */
const rappelDe = (r) => (r.rappel_le || r.rappel_chapitres ? { le: r.rappel_le || null, chapitres: r.rappel_chapitres ?? null } : null);

async function getFavorites(req, res, next) {
    try {
        // Audit DB-02 : le statut vivait dans une table `library` de même clé
        // primaire, ce qui imposait un LEFT JOIN sur la lecture la plus
        // fréquente de l'application. Il est désormais une colonne de
        // `favorites` (migration 7).
        // ING-07 : une tranche demandée est lue telle quelle en base.
        const p = pagination(req);
        let rows, total = null;
        if (p.demande) ({ rows, total } = await pageSql(p, 'SELECT * FROM favorites WHERE user_id = ?', [req.user.id], 'ORDER BY added_at DESC, manga_id'));
        else [rows] = await pool.query('SELECT * FROM favorites WHERE user_id = ? ORDER BY added_at DESC', [req.user.id]);
        const enFavori = r => ({
            mangaId: r.manga_id, source: r.source || 'mangadex',
            title: r.title, cover: r.cover, lastChapter: r.last_chapter,
            category: r.category || null, status: r.status || null,
            // Audit AMEL-54 : surveillée pour les nouveaux chapitres ou en
            // sourdine — distinct du fait de suivre la série.
            notify: r.notify !== 0,
            groupee: r.notify === 2,   // MAJ-03 : annoncée dans le résumé du jour
            addedAt: r.added_at,
            // Migration 22 : null tant que la série n'a pas été vérifiée.
            unreadCount: r.unread_count ?? null,
            rythme: r.rythme ?? null, rythmeJours: r.rythme_jours ?? null,
            etiquettes: etiquettes.lire(r.etiquettes),   // FEA-21
            perso: fichePerso.lire(r.perso),   // BIB-07
            saga: r.saga || null, sagaRang: r.saga ? r.saga_rang ?? null : null,   // BIB-15
            liees: sourcesLiees.lire(r.liees),   // BIB-09
            latestAt: r.latest_at || null,
            checkedAt: r.checked_at || null,
            archivedAt: r.archived_at || null,   // BIB-20
            // BIB-21 : « reprends dans deux semaines », « attends dix chapitres ».
            rappel: rappelDe(r),
        });
        if (p.demande) return repondrePage(res, p, rows.map(enFavori), total);
        res.json(rows.map(enFavori));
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
            try { sauvegarde = require('path').basename((await require('../../lib/backup').runBackup({ etiquette: 'retrait' })).file); }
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

// PUT /me/favorites/:mangaId/perso — sa propre fiche (BIB-07, BIB-08)
// Remplace toute la fiche personnelle ; vide, elle rend la version de la source.
async function definirPerso(req, res, next) {
    try {
        const corps = req.body || {};
        if (corps.cover && !fichePerso.image(corps.cover)) {
            return res.status(400).json({ error: 'Couverture refusée : image JPEG, PNG ou WebP légère, ou adresse http(s).', code: 'COUVERTURE_INVALIDE' });
        }
        const perso = fichePerso.normaliser(corps);
        const [[suivie]] = await pool.query('SELECT 1 AS n FROM favorites WHERE user_id = ? AND manga_id = ?', [req.user.id, req.params.mangaId]);
        if (!suivie) return res.status(404).json({ error: 'Série absente de la bibliothèque' });
        await pool.query('UPDATE favorites SET perso = ? WHERE user_id = ? AND manga_id = ?',
            [perso ? JSON.stringify(perso) : null, req.user.id, req.params.mangaId]);
        res.json({ ok: true, perso });
    } catch (e) { next(e); }
}

// PUT /me/favorites/:mangaId/sources { sources: [{ source, id }] } — la même
// série ailleurs (BIB-09). Remplace la liste ; vide, la série n'a plus que la sienne.
async function definirSources(req, res, next) {
    try {
        const [[f]] = await pool.query('SELECT source FROM favorites WHERE user_id = ? AND manga_id = ?', [req.user.id, req.params.mangaId]);
        if (!f) return res.status(404).json({ error: 'Série absente de la bibliothèque' });
        const liees = sourcesLiees.normaliser(req.body?.sources, f.source || 'mangadex');
        await pool.query('UPDATE favorites SET liees = ? WHERE user_id = ? AND manga_id = ?',
            [liees.length ? JSON.stringify(liees) : null, req.user.id, req.params.mangaId]);
        res.json({ ok: true, liees });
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
        const reparation = require('../../lib/reparation-couvertures');
        const r = await reparation.reparer(pool, req.user.id, mangaIds, {
            source: (id) => require('../../extensions/loader').get(id),
            verifierImage: require('../image.controller').verifierImage,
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

// PUT /me/favorites/:mangaId/rappel — BIB-21 : un rappel par série, l'un ou
// l'autre : dans `jours` jours, ou quand `chapitres` chapitres non lus attendent.
async function definirRappel(req, res, next) {
    try {
        const jours = req.body.jours == null ? null : Number(req.body.jours);
        const chapitres = req.body.chapitres == null ? null : Number(req.body.chapitres);
        if ((jours === null) === (chapitres === null)) return res.status(400).json({ error: 'Choisis un délai en jours ou un nombre de chapitres.' });
        const le = jours === null ? null : new Date(Date.now() + jours * 86400000);
        const [r] = await pool.query(
            'UPDATE favorites SET rappel_le = ?, rappel_chapitres = ? WHERE user_id = ? AND manga_id = ?',
            [le, chapitres, req.user.id, req.params.mangaId]);
        if (!r.affectedRows) return res.status(404).json({ error: 'Ajoute d\'abord la série à ta bibliothèque.' });
        res.json({ ok: true, rappel: { le, chapitres } });
    } catch (e) { next(e); }
}

// DELETE /me/favorites/:mangaId/rappel
async function retirerRappel(req, res, next) {
    try {
        await pool.query('UPDATE favorites SET rappel_le = NULL, rappel_chapitres = NULL WHERE user_id = ? AND manga_id = ?', [req.user.id, req.params.mangaId]);
        res.json({ ok: true, rappel: null });
    } catch (e) { next(e); }
}

// PUT /me/favorites/:mangaId/archive — BIB-20 : archiver ou rendre une série.
// Rien d'autre ne bouge : progression, lectures, notes, catégorie restent.
async function archiverFavori(req, res, next) {
    try {
        const archive = req.body && req.body.archive === true;
        const [r] = await pool.query(
            `UPDATE favorites SET archived_at = ${archive ? 'COALESCE(archived_at, NOW())' : 'NULL'} WHERE user_id = ? AND manga_id = ?`,
            [req.user.id, req.params.mangaId]);
        if (!r.affectedRows) return res.status(404).json({ error: 'Cette série n’est pas dans ta bibliothèque' });
        const [[row]] = await pool.query('SELECT archived_at FROM favorites WHERE user_id = ? AND manga_id = ?', [req.user.id, req.params.mangaId]);
        res.json({ ok: true, archivedAt: row ? row.archived_at : null });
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
        signaler(req.user.id, req.params.mangaId, 'statut');   // SUI-06
        res.json({ ok: true });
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
        await frequences.renommer(req.user.id, from, to);   // MAJ-04
        res.json({ ok: true, count: r.affectedRows });
    } catch (e) { next(e); }
}

async function deleteCategory(req, res, next) {
    try {
        const name = nomCategorie(req.body?.name);
        if (!name) return res.status(400).json({ error: 'Nom requis' });
        const [r] = await pool.query('UPDATE favorites SET category = NULL WHERE user_id = ? AND category = ?',
            [req.user.id, name]);
        await frequences.renommer(req.user.id, name, null);   // MAJ-04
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

// ── Étiquettes personnelles (audit FEA-21) ──────────────────
// Ajouts et retraits, sur une ou des milliers de séries d'un coup : c'est
// depuis la sélection multiple qu'on étiquette une bibliothèque. Seules les
// séries suivies sont touchées ; une étiquette ne crée jamais de favori.
async function setEtiquettesBulk(req, res, next) {
    try {
        const ids = (Array.isArray(req.body?.mangaIds) ? req.body.mangaIds : [])
            .filter(idOeuvreValide).slice(0, 5000);
        if (!ids.length) return res.status(400).json({ error: 'mangaIds[] requis' });
        const ajouter = etiquettes.normaliser(req.body?.ajouter);
        const retirer = etiquettes.normaliser(req.body?.retirer);
        if (!ajouter.length && !retirer.length) return res.status(400).json({ error: 'Rien à ajouter ni à retirer', code: 'SAISIE_INVALIDE' });
        const modifiees = await enTransaction(async (cx) => {
            const [lignes] = await cx.query(
                'SELECT manga_id, etiquettes FROM favorites WHERE user_id = ? AND manga_id IN (?) FOR UPDATE',
                [req.user.id, ids]);
            let n = 0;
            for (const l of lignes) {
                const avant = etiquettes.lire(l.etiquettes);
                const apres = etiquettes.appliquer(avant, ajouter, retirer);
                if (JSON.stringify(apres) === JSON.stringify(avant)) continue;
                await cx.query('UPDATE favorites SET etiquettes = ? WHERE user_id = ? AND manga_id = ?',
                    [etiquettes.ecrire(apres), req.user.id, l.manga_id]);
                n++;
            }
            return n;
        });
        res.json({ ok: true, count: modifiees, ajouter, retirer });
    } catch (e) { next(e); }
}

module.exports = {
    archiverFavori,
    definirRappel,
    retirerRappel,
    setEtiquettesBulk,
    renameCategory,
    deleteCategory,
    setCategoryBulk,
    getFavorites,
    addFavorite,
    removeFavorite,
    setFavoriteCategory,
    removeFavoritesBulk,
    getCorbeille,
    restaurerCorbeille,
    completerFavori,
    definirPerso,
    definirSources,
    reparerCouvertures,
    getLibrary,
    setLibraryStatus,
};
