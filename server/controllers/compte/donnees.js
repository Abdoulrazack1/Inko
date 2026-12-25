// controllers/compte/donnees.js — export, import, sauvegardes, effacement de l’historique
// Découpé de user.controller.js (audit ARC-03), sans changement de comportement.
'use strict';
const { pool } = require('../../config/db');
const couverture = require('../../lib/couverture');
const { enTransaction, idOeuvreValide } = require('./commun');
const { transactionPerdue } = require('../../lib/transaction');
const retourBibliotheque = require('../../lib/retour-bibliotheque');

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
        const complet = await require('../../lib/compte-donnees').exporter(uid);
        res.json({
            inkoVersion: 4,
            ...complet,
            // SAU-07 : ce que le fichier contient, table par table. À
            // l'arrivée, l'assistant de déménagement compare ce bilan avec
            // celui du nouveau compte.
            bilan: Object.fromEntries(Object.entries(complet.tables || {}).map(([t, l]) => [t, Array.isArray(l) ? l.length : 0])),
            sources: [...new Set(((complet.tables || {}).favorites || []).map(f => f.source).filter(Boolean))].sort(),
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
        const r = await require('../../lib/backup').runBackup({ etiquette });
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
            const imported = await enTransaction(cx => require('../../lib/compte-donnees').importer(uid, d, cx));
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
        const raison = require('../../lib/compte-donnees').raisonLisible;
        let cx = null;
        async function bulk(sql, rows, cb, partie) {
            for (let i = 0; i < rows.length; i += CHUNK) {
                const slice = rows.slice(i, i + CHUNK);
                try {
                    await cx.query(sql, [slice]);
                    cb(slice.length);
                } catch (e) {
                    if (transactionPerdue(e)) throw e;   // pas la faute du fichier : enTransaction recommence
                    const err = new Error(`Import annulé, rien n’a été modifié : la partie « ${partie} » du fichier est refusée (${raison(e)}, lignes ${i + 1} à ${i + slice.length}).`);
                    err.status = 400; err.code = 'IMPORT_REFUSE';
                    throw err;
                }
            }
        }

        await enTransaction(async (connexion) => {
        cx = connexion;
        for (const k of Object.keys(counts)) counts[k] = 0;   // un essai perdu ne compte pas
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
            // SOC-07 : une réaction dit au foyer « j'ai lu cette planche ».
            await pool.query('DELETE FROM reactions_planches WHERE user_id = ? AND cree_le > (NOW() - INTERVAL ? DAY)', [uid, jours]);
            // `progress` porte la position COURANTE, pas une trace datée : la
            // purger sur une fenêtre reviendrait à perdre sa place dans les
            // séries qu'on est en train de lire. On n'y touche pas ici.
            return res.json({ ok: true, scope: `${jours}j`, deleted: { events: e.affectedRows, readChapters: r.affectedRows } });
        }
        await pool.query('DELETE FROM events WHERE user_id = ?', [uid]);
        await pool.query('DELETE FROM progress WHERE user_id = ?', [uid]);
        await pool.query('DELETE FROM read_chapters WHERE user_id = ?', [uid]);
        await pool.query('DELETE FROM reactions_planches WHERE user_id = ?', [uid]);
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
const sauvegardes = require('../../lib/backup');

async function listBackups(req, res, next) {
    try {
        res.json({
            encrypted: sauvegardes.chiffrementActif(),
            // Le chemin est affiché mais NON modifiable ici : laisser le web
            // choisir un dossier d'écriture, c'est laisser écrire n'importe où.
            // Il reste réglé par BACKUP_DIR (audit AMEL-75).
            directory: sauvegardes.BACKUP_DIR,
            items: sauvegardes.listerSauvegardes(),
            retard: sauvegardes.retardSauvegarde(),
        });
    } catch (e) { next(e); }
}

// Toute l'instance est copiée : réservé à l'administrateur (SAU-05).
async function creerBackup(req, res, next) {
    try {
        const r = await sauvegardes.runBackup();
        res.json({ ok: true, accounts: r.accounts, encrypted: r.encrypted,
            ...(r.verification ? { verifiee: r.verification.ok } : {}) });   // SAU-11
    } catch (e) { next(e); }
}

// SAU-11 : relire et restaurer à blanc une sauvegarde, à la demande.
// Toute l'instance est en jeu : administrateur seulement.
async function verifierBackup(req, res, next) {
    try {
        // Le nom passé plus loin (registre, journal) est celui lu sur le disque,
        // jamais la valeur reçue : elle ne sert qu'à le choisir dans la liste.
        const b = sauvegardes.listerSauvegardes().find(x => x.file === req.params.file);
        if (!b) return res.status(404).json({ error: 'Sauvegarde introuvable' });
        const r = await sauvegardes.verifierEtNoter(b.file);
        if (!r) return res.status(500).json({ error: 'La vérification n’a pas pu se faire' });
        res.json(r);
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

// FEA-03 : « elle contient 497 favoris » ne dit pas ce que la restauration
// CHANGE. La fusion n'ajoute que ce qui manque : on compte donc ce qui
// manque aujourd'hui, et on nomme les premières séries qui reviendraient.
async function ceQuiReviendrait(uid, mien) {
    const id = (l) => String((l && (l.manga_id ?? l.mangaId)) || '');
    const favoris = (Array.isArray(mien.favorites) ? mien.favorites : []).filter(l => id(l));
    const lus = (Array.isArray(mien.readChapters) ? mien.readChapters : []).filter(l => id(l));
    const [fav] = await pool.query('SELECT manga_id FROM favorites WHERE user_id = ?', [uid]);
    const [rc] = await pool.query('SELECT manga_id, chapter_id FROM read_chapters WHERE user_id = ?', [uid]);
    const dejaFav = new Set(fav.map(r => r.manga_id));
    const dejaLu = new Set(rc.map(r => r.manga_id + '|' + r.chapter_id));
    const reviennent = favoris.filter(l => !dejaFav.has(id(l)));
    return {
        actuel: { favorites: fav.length, readChapters: rc.length },
        retour: {
            favorites: reviennent.length,
            readChapters: lus.filter(l => !dejaLu.has(id(l) + '|' + String(l.chapter_id ?? l.chapterId ?? ''))).length,
            apercu: reviennent.slice(0, 6).map(l => String(l.title || id(l)).slice(0, 120)),
        },
    };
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
            ...(await ceQuiReviendrait(req.user.id, mien)),
            // SAU-08 : null si cette sauvegarde est trop ancienne pour y revenir.
            depart: await retourBibliotheque.departs(req.user.id, mien),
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

// SAU-08 : la bibliothèque redevient celle de ce jour-là ; l'état d'aujourd'hui est gardé avant.
async function revenirBackup(req, res, next) {
    try {
        const data = sauvegardes.lireSauvegarde(req.params.file, req.body?.passphrase);
        const mien = extraireMonCompte(data, req.user);
        if (!mien) return res.status(404).json({ error: "Ton compte n'apparait pas dans cette sauvegarde" });
        if (!retourBibliotheque.possible(mien)) return res.status(409).json({ error: 'Cette sauvegarde est trop ancienne pour revenir en arrière : « Restaurer » reste possible.', code: 'SAUVEGARDE_INCOMPLETE' });
        const avant = await sauvegardeAvantImport(req.user.id, 'retour');
        if (!avant.ok) return refusSansSauvegarde(res);
        const rendu = await retourBibliotheque.revenir(req.user.id, mien);
        res.json({ ok: true, rendu, sauvegarde: avant.fichier });
    } catch (e) {
        if (e.status) return res.status(e.status).json({ error: e.message, code: e.code });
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
        const chapterId = String(req.query.chapterId || '').trim() || null;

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
            await pool.query('DELETE FROM reactions_planches WHERE user_id = ? AND manga_id = ? AND chapter_id = ?', [uid, mangaId, chapterId]);
            compte.events = e.affectedRows; compte.readChapters = r.affectedRows; compte.progress = p.affectedRows;
        } else {
            const [e] = await pool.query('DELETE FROM events WHERE user_id = ? AND manga_id = ?', [uid, mangaId]);
            const [r] = await pool.query('DELETE FROM read_chapters WHERE user_id = ? AND manga_id = ?', [uid, mangaId]);
            const [p] = await pool.query('DELETE FROM progress WHERE user_id = ? AND manga_id = ?', [uid, mangaId]);
            await pool.query('DELETE FROM reactions_planches WHERE user_id = ? AND manga_id = ?', [uid, mangaId]);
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

/** SAU-07 : combien de lignes le compte compte, pour vérifier un déménagement. */
async function bilanDemenagement(req, res, next) {
    try { res.json(await require('../../lib/compte-donnees').bilan(req.user.id)); } catch (e) { next(e); }
}

module.exports = {
    bilanDemenagement,
    exportData,
    importData,
    clearHistory,
    deleteHistoryEntry,
    exportHistory,
    listBackups,
    creerBackup,
    verifierBackup,
    previewBackup,
    restoreBackup,
    revenirBackup,
};
