// controllers/compte/listes.js — listes (dont intelligentes) et signets
// Découpé de user.controller.js (audit ARC-03), sans changement de comportement.
'use strict';
const { pool } = require('../../config/db');
const couverture = require('../../lib/couverture');
const etiquettes = require('../../lib/etiquettes');
const partagees = require('../../lib/listes-partagees');
const { idOeuvreValide, enTransaction } = require('./commun');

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
    // BIB-03 : une étiquette (« prêté », « à relire »), sous sa forme unique.
    if (typeof r.etiquette === 'string') { const [e] = etiquettes.normaliser([r.etiquette]); if (e) out.etiquette = e; }
    if (Number.isFinite(+r.minRating) && +r.minRating >= 1 && +r.minRating <= 5) out.minRating = +r.minRating;
    // « Non lu depuis N jours » : la règle qui fait d'une liste un rappel —
    // ce qu'on a commencé puis laissé filer. Bornée à dix ans.
    if (Number.isInteger(+r.inactifJours) && +r.inactifJours >= 1 && +r.inactifJours <= 3650) out.inactifJours = +r.inactifJours;
    // FEA-20 : « au moins N chapitres non lus » — ce qui s'est accumulé et
    // attend.
    if (Number.isInteger(+r.nonLusMin) && +r.nonLusMin >= 1 && +r.nonLusMin <= 9999) out.nonLusMin = +r.nonLusMin;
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
        // Une série suivie d'un cœur n'a pas de statut : commencée, elle est en cours, comme sur l'accueil.
        const commencee = regles.status.includes('reading')
            ? ' OR (f.status IS NULL AND EXISTS (SELECT 1 FROM progress c WHERE c.user_id = f.user_id AND c.manga_id = f.manga_id))' : '';
        where.push(`(f.status IN (${regles.status.map(() => '?').join(',')})${commencee})`);
        params.push(...regles.status);
    }
    if (regles.category) { where.push('f.category = ?'); params.push(regles.category); }
    if (regles.source)   { where.push('f.source = ?');   params.push(regles.source); }
    // La colonne est un tableau JSON : les guillemets évitent que « prêt » trouve « prêté ».
    if (regles.etiquette) { where.push('LOCATE(?, f.etiquettes) > 0'); params.push(JSON.stringify(regles.etiquette)); }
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
    if (regles.nonLusMin) {
        // Le chiffre EXACT tenu par le scan des mises à jour (migration 22),
        // pas « dernier chapitre − lus » : cette estimation-là affichait
        // 65 740 non-lus sur 490 séries. Une série pas encore vérifiée
        // (NULL) n'entre pas : on ne sait pas, on n'invente pas.
        where.push('f.unread_count >= ?');
        params.push(regles.nonLusMin);
    }
    const [rows] = await pool.query(
        `SELECT f.manga_id, f.source, f.title, f.cover
         FROM favorites f ${jointure}
         WHERE ${where.join(' AND ')}
         ORDER BY f.added_at DESC LIMIT 500`, params);
    return rows.map(r => ({ id: r.manga_id, source: r.source, title: r.title, cover: r.cover }));
}

// Les miennes, puis celles où l'on m'a invité (SOC-05).
async function getLists(req, res, next) {
    try {
        const moi = req.user.id;
        const [lists] = await pool.query(
            `SELECT l.id, l.user_id, l.name, l.description, l.is_public, l.rules, l.created_at, m.ecrire, u.username
             FROM lists l JOIN users u ON u.id = l.user_id
             LEFT JOIN liste_membres m ON m.list_id = l.id AND m.user_id = ?
             WHERE l.user_id = ? OR m.user_id IS NOT NULL
             ORDER BY l.user_id <> ?, l.created_at DESC, l.id DESC`,
            [moi, moi, moi]
        );
        if (!lists.length) return res.json([]);
        const ids = lists.map(l => l.id);
        const membres = await partagees.membresDe(pool, ids);
        const [items] = await pool.query(
            `SELECT i.list_id, i.manga_id, i.source, i.title, i.cover, i.position, i.added_at, u.username AS par
             FROM list_items i LEFT JOIN users u ON u.id = i.ajoute_par
             WHERE i.list_id IN (?) ORDER BY i.position, i.added_at`,
            [ids]
        );
        const byList = {};
        items.forEach(it => {
            byList[it.list_id] = byList[it.list_id] || [];
            byList[it.list_id].push({ id: it.manga_id, source: it.source, title: it.title, cover: it.cover, addedAt: it.added_at,
                // Qui l'a ajoutée ne se dit que dans une liste à plusieurs.
                ...(membres.has(it.list_id) && it.par ? { par: it.par } : {}) });
        });

        const sortie = [];
        for (const l of lists) {
            const regles = lireRegles(l.rules), aMoi = l.user_id === moi;
            const contenu = regles ? await itemsDeRegles(l.user_id, regles) : (byList[l.id] || []);
            sortie.push({
                id: l.id, name: l.name, description: l.description,
                isPublic: !!l.is_public, createdAt: l.created_at,
                // Les critères décrivent la bibliothèque de leur auteur : à lui seul.
                rules: (aMoi && regles) || null, smart: !!regles,
                role: aMoi ? 'proprietaire' : l.ecrire && !regles ? 'ecrire' : 'lire',
                proprietaire: { id: l.user_id, nom: l.username },
                membres: membres.get(l.id) || [],
                items: contenu,
                mangaIds: contenu.map(it => it.id),
            });
        }
        res.json(sortie);
    } catch (e) { next(e); }
}

// PUT /me/lists/:id/membres — qui peut la voir, qui peut la remplir (SOC-05)
async function definirMembres(req, res, next) {
    try {
        const r = await partagees.definir(pool, req.user, req.params.id, req.body?.membres);
        if (r.erreur) return res.status(r.statut).json({ error: r.erreur });
        res.json(r);
    } catch (e) { next(e); }
}

// DELETE /me/lists/:id/membres/moi — quitter la liste de quelqu'un
async function quitterListe(req, res, next) {
    try {
        const [r] = await pool.query('DELETE FROM liste_membres WHERE list_id = ? AND user_id = ?', [req.params.id, req.user.id]);
        if (!r.affectedRows) return res.status(404).json({ error: 'Liste introuvable' });
        res.json({ ok: true });
    } catch (e) { next(e); }
}

/** Le droit d'écrire, ou la réponse qui le refuse. */
async function ecriture(req, res) {
    const d = await partagees.droit(pool, req.user.id, req.params.id);
    if (!d) { res.status(404).json({ error: 'Liste introuvable' }); return null; }
    if (d.role === 'lire') { res.status(403).json({ error: 'Tu peux lire cette liste, pas la modifier.' }); return null; }
    return d;
}
/** Le nom, la visibilité, la suppression : à son auteur seul. */
async function reserveeALAuteur(req, res) {
    const d = await partagees.droit(pool, req.user.id, req.params.id);
    if (!d || d.role === 'proprietaire') return false;   // inconnue : l'UPDATE ne touchera rien, comme avant
    res.status(403).json({ error: 'Seule la personne qui a créé la liste peut faire ça.' });
    return true;
}

// BIB-03 : ce que donneraient des règles pas encore enregistrées. Rien n'est écrit.
async function apercuListe(req, res, next) {
    try {
        const regles = lireRegles(req.body?.rules);
        if (!regles) return res.json({ items: [] });
        res.json({ items: await itemsDeRegles(req.user.id, regles) });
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

// Dupliquer, fusionner, ou copier chez soi la liste publique d'un autre : une
// nouvelle liste ordinaire, sans doublon, dans l'ordre des sources. Tout ou rien.
async function copierListes(req, res, next) {
    try {
        const { depuis, name } = req.body || {};
        const ids = Array.isArray(depuis) ? [...new Set(depuis)] : [];
        if (!ids.length || ids.length > 50 || !ids.every(i => Number.isSafeInteger(i) && i > 0) || typeof name !== 'string' || !name.trim())
            return res.status(400).json({ error: 'depuis[] et name requis', code: 'SAISIE_INVALIDE' });
        const [listes] = await pool.query(
            `SELECT l.id, l.user_id, l.rules, l.is_public, s.data FROM lists l
             LEFT JOIN user_settings s ON s.user_id = l.user_id WHERE l.id IN (?)`, [ids]);
        const [invite] = await pool.query('SELECT list_id FROM liste_membres WHERE user_id = ? AND list_id IN (?)', [req.user.id, ids]);
        const invites = new Set(invite.map(x => x.list_id));
        // Même règle que la page publique : le profil privé l'emporte sur la liste publique.
        const lisible = (l) => {
            if (l.user_id === req.user.id || invites.has(l.id)) return true;
            const reglages = typeof l.data === 'string' ? JSON.parse(l.data) : l.data;
            return !!l.is_public && !reglages?.privacy?.privateProfile;
        };
        const parId = new Map(listes.filter(lisible).map(l => [l.id, l]));
        if (parId.size !== ids.length) return res.status(404).json({ error: 'Liste introuvable' });
        const titres = new Map();
        for (const id of ids) {
            const l = parId.get(id), regles = lireRegles(l.rules);
            for (const it of await contenuDeListe(l.id, l.user_id, regles)) if (!titres.has(it.id)) titres.set(it.id, it);
        }
        const cnx = await pool.getConnection();
        try {
            await cnx.beginTransaction();
            const [r] = await cnx.query('INSERT INTO lists (user_id, name, is_public) VALUES (?, ?, 0)', [req.user.id, name.trim().slice(0, 100)]);
            const lignes = [...titres.values()].map((it, i) => [r.insertId, it.id, it.source || null, it.title || null, it.cover || null, i]);
            if (lignes.length) await cnx.query('INSERT INTO list_items (list_id, manga_id, source, title, cover, position) VALUES ?', [lignes]);
            await cnx.commit();
            res.json({ id: r.insertId, count: lignes.length });
        } catch (e) { await cnx.rollback(); throw e; } finally { cnx.release(); }
    } catch (e) { next(e); }
}

/** Le contenu d'une liste, intelligente ou non. */
async function contenuDeListe(id, proprietaire, regles) {
    if (regles) return itemsDeRegles(proprietaire, regles);
    const [rows] = await pool.query('SELECT manga_id, source, title, cover FROM list_items WHERE list_id = ? ORDER BY position, added_at', [id]);
    return rows.map(r => ({ id: r.manga_id, source: r.source, title: r.title, cover: r.cover }));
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
        if (await reserveeALAuteur(req, res)) return;
        params.push(req.params.id, req.user.id);
        await pool.query(`UPDATE lists SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`, params);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

async function deleteList(req, res, next) {
    try {
        if (await reserveeALAuteur(req, res)) return;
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

        if (!await ecriture(req, res)) return;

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
        const d = await ecriture(req, res);
        if (!d) return;
        const deja = await enTransaction(async (cx) => {
            // Un ajout à la fois par liste. Plusieurs d'un coup (une sélection,
            // deux personnes sur une liste partagée) se bloquaient l'un l'autre,
            // et MySQL en refusait une partie.
            await cx.query('SELECT id FROM lists WHERE id = ? FOR UPDATE', [d.id]);
            const [[present]] = await cx.query('SELECT 1 AS x FROM list_items WHERE list_id = ? AND manga_id = ?', [d.id, mangaId]);
            await cx.query(
                // En queue : à position 0, l'ajout passait DEVANT une liste déjà rangée.
                `INSERT INTO list_items (list_id, manga_id, source, title, cover, ajoute_par, position)
                 SELECT ?, ?, ?, ?, ?, ?, COALESCE(MAX(position), -1) + 1 FROM list_items WHERE list_id = ?
                 ON DUPLICATE KEY UPDATE source=VALUES(source), title=VALUES(title), cover=VALUES(cover)`,
                [d.id, mangaId, source || null, title || null, couverture.brute(cover), req.user.id, d.id]);
            return !!present;
        });
        if (!deja) await partagees.annoncerAjout(pool, req.user, d, title);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

async function removeFromList(req, res, next) {
    try {
        if (!await ecriture(req, res)) return;
        await pool.query(
            'DELETE FROM list_items WHERE list_id = ? AND manga_id = ?',
            [req.params.id, req.params.mangaId]
        );
        res.json({ ok: true });
    } catch (e) { next(e); }
}

module.exports = {
    contenuDeListe,
    copierListes,
    apercuListe,
    lireRegles,
    getLists,
    createList,
    updateList,
    deleteList,
    addToList,
    removeFromList,
    reorderList,
    definirMembres,
    quitterListe,
    getBookmarks,
    addBookmark,
    removeBookmark,
};
