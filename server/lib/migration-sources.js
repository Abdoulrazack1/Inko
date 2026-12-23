// ============================================================
// lib/migration-sources.js — déménager une œuvre d'une source à l'autre
// ------------------------------------------------------------
// Audit XIII.1. Trois sources d'Inko ne répondent plus ou plus complètement,
// et 13 séries en dépendent (chireads 9, novelfull 3, novelbin 1). Leur
// progression, leurs notes, leurs signets sont toujours en base — mais l'œuvre
// est inatteignable. Sans migration, une source qui casse est une perte sèche.
//
// ── Deux règles gouvernent tout ce fichier ──────────────────
//
// 1. ON NE DEVINE JAMAIS. Le report se fait par NUMÉRO de chapitre, et un
//    numéro sans équivalent en face est signalé, pas rapproché du plus proche.
//    Faire croire à un lecteur qu'il a lu un chapitre qu'il n'a pas lu est
//    exactement le genre d'erreur qu'il ne pourra ni voir ni corriger.
//
// 2. TOUT EST RÉVERSIBLE PENDANT SEPT JOURS. L'état antérieur complet est
//    conservé avant la moindre écriture. Le score qui guide le choix de la
//    cible n'est qu'une heuristique : il faut pouvoir se tromper.
//
// Au-delà de sept jours, la progression a repris sur la nouvelle source :
// restaurer détruirait ce qui a été lu depuis. La fenêtre est donc fermée.
'use strict';

const { escapeId } = require('mysql2');
const { pool } = require('../config/db');
const appariement = require('./appariement');
const sourcesLiees = require('./sources-liees');

const FENETRE_JOURS = 7;

// `etat_avant` est stocké en JSON : les dates y deviennent des chaînes ISO en
// `Z`, que MySQL refuse telles quelles pour une colonne TIMESTAMP
// (« Incorrect datetime value »). On les rend à `mysql2` sous forme d'objet
// Date, qu'il sait formater. Sans ça, l'annulation échoue — c'est-à-dire
// précisément au moment où l'utilisateur en a besoin.
function dateOuNull(v) {
    if (v == null) return null;
    const d = v instanceof Date ? v : new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
}

// Ce que la migration sait transporter. Chaque entrée est indépendante :
// l'utilisateur coche ce qu'il veut, et un élément qui échoue n'emporte pas
// les autres.
const TRANSPORTABLE = ['favori', 'progression', 'chapitres_lus', 'notes', 'notation', 'signets'];

const TABLES_OEUVRE = ['collection_papier', 'tomes', 'dates_lecture'];

/**
 * Photographie tout ce qui se rattache à une œuvre, pour un utilisateur.
 * C'est à la fois l'entrée de la migration et son filet de sécurité.
 */
async function etatDe(userId, mangaId) {
    const [[favori]] = await pool.query(
        'SELECT * FROM favorites WHERE user_id = ? AND manga_id = ?', [userId, mangaId]);
    const [[progression]] = await pool.query(
        'SELECT * FROM progress WHERE user_id = ? AND manga_id = ?', [userId, mangaId]);
    const [chapitresLus] = await pool.query(
        'SELECT * FROM read_chapters WHERE user_id = ? AND manga_id = ?', [userId, mangaId]);
    const [notes] = await pool.query(
        'SELECT * FROM reading_notes WHERE user_id = ? AND manga_id = ?', [userId, mangaId]);
    const [[notation]] = await pool.query(
        'SELECT * FROM ratings WHERE user_id = ? AND manga_id = ?', [userId, mangaId]);
    const [signets] = await pool.query(
        'SELECT * FROM bookmarks WHERE user_id = ? AND manga_id = ?', [userId, mangaId]);
    // DAT-22 : la place dans les listes, l'historique des positions, l'activité
    // et les commentaires restaient attachés à l'ancienne série : elle
    // disparaissait de ses listes. Ils suivent désormais, et sont photographiés
    // pour l'annulation (des identifiants suffisent pour les trois derniers).
    const [elements] = await pool.query(
        'SELECT li.* FROM list_items li JOIN lists l ON l.id = li.list_id WHERE l.user_id = ? AND li.manga_id = ?', [userId, mangaId]);
    // Les volumes sur l'étagère et les dates de lecture tiennent à l'œuvre (BIB-17).
    const oeuvre = {};
    for (const t of TABLES_OEUVRE) [oeuvre[t]] = await pool.query(`SELECT * FROM \`${t}\` WHERE user_id = ? AND manga_id = ?`, [userId, mangaId]);
    const ids = async (table) => (await pool.query(`SELECT id FROM \`${table}\` WHERE user_id = ? AND manga_id = ?`, [userId, mangaId]))[0].map(r => r.id);
    return {
        favori: favori || null, progression: progression || null, chapitresLus, notes, notation: notation || null, signets,
        elements, historique: await ids('progress_history'), activite: await ids('events'), commentaires: await ids('comments'), oeuvre,
    };
}

// DAT-23 : l'annulation réécrivait une poignée de colonnes choisies. Le reste
// (note d'un signet, sourdine d'une série, date d'ajout, dates de lecture)
// était perdu ou remplacé par l'heure de l'annulation. Une ligne
// photographiée est désormais réécrite EN ENTIER.
function valeurSql(v) {
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v)) return new Date(v);
    if (v !== null && typeof v === 'object' && !(v instanceof Date)) return JSON.stringify(v);
    return v;
}
async function reecrire(conn, table, ligne, remplacements = {}) {
    const l = { ...ligne, ...remplacements };
    const cols = Object.keys(l).filter(c => l[c] !== undefined);
    await conn.query(
        `INSERT INTO ${escapeId(table)} (${cols.map(c => escapeId(c)).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
         ON DUPLICATE KEY UPDATE ${cols.map(c => `${escapeId(c)} = VALUES(${escapeId(c)})`).join(', ')}`,
        cols.map(c => valeurSql(l[c])));
}

/**
 * API-06 : même réécriture pour une liste de lignes, une requête par paquet de
 * 500 lignes de mêmes colonnes. Annuler la migration d'une série longue
 * réécrivait sinon un chapitre lu par requête, plus de mille dans la transaction.
 */
async function reecrireTout(conn, table, lignes, remplacements = {}) {
    const groupes = new Map();
    for (const ligne of lignes || []) {
        const l = { ...ligne, ...remplacements };
        const cols = Object.keys(l).filter(c => l[c] !== undefined);
        const cle = cols.join('|');
        if (!groupes.has(cle)) groupes.set(cle, { cols, valeurs: [] });
        groupes.get(cle).valeurs.push(cols.map(c => valeurSql(l[c])));
    }
    for (const { cols, valeurs } of groupes.values()) {
        const noms = cols.map(c => escapeId(c));
        for (let i = 0; i < valeurs.length; i += 500) {
            await conn.query(
                `INSERT INTO \`${table}\` (${noms.join(', ')}) VALUES ?
                 ON DUPLICATE KEY UPDATE ${noms.map(n => `${n} = VALUES(${n})`).join(', ')}`,
                [valeurs.slice(i, i + 500)]);
        }
    }
}

/**
 * Déplace ce qui tient à l'ŒUVRE et pas à la source : tomes papier et dates de
 * lecture. Ce que l'arrivée a déjà l'emporte ; le doublon s'efface.
 */
async function suivreOeuvre(conn, userId, deId, versId) {
    for (const table of TABLES_OEUVRE) {
        await conn.query(`UPDATE IGNORE \`${table}\` SET manga_id = ? WHERE user_id = ? AND manga_id = ?`, [versId, userId, deId]);
        await conn.query(`DELETE FROM \`${table}\` WHERE user_id = ? AND manga_id = ?`, [userId, deId]);
    }
}

/**
 * Migre une œuvre. Rien n'est écrit avant que l'état antérieur ne soit
 * enregistré — si cette écriture échoue, la migration n'a pas lieu.
 *
 * @param {number} userId
 * @param {{source:string, mangaId:string}} de
 * @param {{source:string, mangaId:string, titre?:string, cover?:string}} vers
 * @param {string[]} conserver  sous-ensemble de TRANSPORTABLE
 * @param {Array} chapitresCible  chapitres de la source d'arrivée : { id, number }
 * @param {{ lier?: boolean }} [options]  `lier` : la source quittée reste liée à la série (BIB-09)
 */
async function migrer(userId, de, vers, conserver, chapitresCible, { lier = false } = {}) {
    const garder = new Set((conserver || []).filter(x => TRANSPORTABLE.includes(x)));
    if (!garder.size) {
        const e = new Error('Rien à conserver : la migration n’aurait aucun effet.');
        e.status = 400; throw e;
    }
    if (de.source === vers.source && de.mangaId === vers.mangaId) {
        const e = new Error('La source d’arrivée est la source de départ.');
        e.status = 400; throw e;
    }

    const avant = await etatDe(userId, de.mangaId);
    if (!avant.favori && !avant.progression && !avant.chapitresLus.length) {
        const e = new Error('Rien à migrer pour cette œuvre.');
        e.status = 404; throw e;
    }

    // L'appariement se calcule AVANT toute écriture : s'il ne donne rien, on
    // veut le dire à l'utilisateur sans avoir rien touché.
    // `lib/appariement.js` ne connaît PAS le schéma de la base : on lui passe
    // la forme qu'il documente. Les lignes de `read_chapters` portent
    // `chapter_number` ; la conversion se fait ici, à la frontière, plutôt
    // qu'en élargissant le contrat d'un module qu'on veut pouvoir lire seul.
    const lus = (avant.chapitresLus || []).map(c => ({
        chapterId: c.chapter_id,
        chapter: c.chapter_number,
    }));
    const { reportes, absents } = appariement.apparierChapitres(lus, chapitresCible);
    const parAncienId = new Map(reportes.map(r => [r.ancienId, r]));

    // La CIBLE aussi est photographiée. Migrer vers une série déjà suivie
    // (fusion de deux doublons) écrit par-dessus ce qu'elle avait ; sans sa
    // photographie, l'annulation supprimait tout côté arrivée — favori,
    // progression, chapitres lus, note, signets qui existaient AVANT.
    const cible = de.mangaId === vers.mangaId ? null : await etatDe(userId, vers.mangaId);

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // Le filet, d'abord. `etat_avant` porte l'intégralité de ce qui va être
        // touché : sans lui, l'annulation ne pourrait que supprimer, pas rendre.
        const [ins] = await conn.query(
            `INSERT INTO source_migrations
                (user_id, manga_id, source_avant, id_avant, source_apres, id_apres, etat_avant, reportes, absents)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [userId, de.mangaId, de.source, de.mangaId, vers.source, vers.mangaId,
                JSON.stringify({ ...avant, cible }), reportes.length, absents.length]);

        const memeId = de.mangaId === vers.mangaId;

        if (garder.has('favori') && avant.favori && !(cible && cible.favori)) {
            // Cas courant : la série n'est pas encore suivie à l'arrivée. Le
            // favori est COPIÉ en entier (date d'ajout, sourdine, catégorie,
            // statut…) ; seuls changent l'identifiant, la source et ce que la
            // source d'arrivée sait mieux (titre, couverture). Les compteurs
            // propres à l'ancienne source repartent de zéro.
            await reecrire(conn, 'favorites', avant.favori, {
                manga_id: vers.mangaId, source: vers.source,
                title: vers.titre || avant.favori.title, cover: vers.cover || avant.favori.cover,
                unread_count: null, latest_at: null, checked_at: null,
            });
            if (!memeId) await conn.query('DELETE FROM favorites WHERE user_id = ? AND manga_id = ?', [userId, de.mangaId]);
        } else if (garder.has('favori') && avant.favori) {
            // Le favori porte l'identifiant ET la source : les deux changent.
            // `INSERT … ON DUPLICATE` plutôt qu'un UPDATE, car l'utilisateur
            // peut déjà avoir la série en favori sur la source d'arrivée.
            await conn.query(
                `INSERT INTO favorites (user_id, manga_id, source, title, cover, category, status, status_updated_at, last_chapter, etiquettes, perso, saga, saga_rang)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE source = VALUES(source),
                     title = COALESCE(VALUES(title), title),
                     cover = COALESCE(VALUES(cover), cover),
                     category = COALESCE(VALUES(category), category),
                     status = COALESCE(VALUES(status), status),
                     etiquettes = COALESCE(VALUES(etiquettes), etiquettes),
                     perso = COALESCE(VALUES(perso), perso),
                     saga_rang = IF(saga IS NULL, VALUES(saga_rang), saga_rang),
                     saga = COALESCE(saga, VALUES(saga))`,
                [userId, vers.mangaId, vers.source,
                    vers.titre || avant.favori.title, vers.cover || avant.favori.cover,
                    avant.favori.category, avant.favori.status, dateOuNull(avant.favori.status_updated_at),
                    avant.favori.last_chapter, avant.favori.etiquettes ?? null, avant.favori.perso ?? null,
                    avant.favori.saga ?? null, avant.favori.saga_rang ?? null]);
            if (!memeId) {
                await conn.query('DELETE FROM favorites WHERE user_id = ? AND manga_id = ?', [userId, de.mangaId]);
            }
        }

        // BIB-09 : les autres sources de la série la suivent, celle qu'on quitte
        // aussi si on l'a demandé (fusion de deux fiches).
        if (garder.has('favori') && avant.favori) {
            const liees = sourcesLiees.normaliser([
                ...sourcesLiees.lire(cible?.favori?.liees),
                ...(lier && de.source ? [{ source: de.source, id: de.mangaId }] : []),
                ...sourcesLiees.lire(avant.favori.liees),
            ], vers.source);
            await conn.query('UPDATE favorites SET liees = ? WHERE user_id = ? AND manga_id = ?',
                [liees.length ? JSON.stringify(liees) : null, userId, vers.mangaId]);
        }

        if (garder.has('chapitres_lus') && reportes.length) {
            // API-06 : par paquets de 500 plutôt qu'une requête par chapitre —
            // une série longue en compte plus de mille, dans la transaction.
            for (let i = 0; i < reportes.length; i += 500) {
                await conn.query(
                    'INSERT IGNORE INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES ?',
                    [reportes.slice(i, i + 500).map(r => [userId, vers.mangaId, r.nouvelId, r.numero])]);
            }
            if (!memeId) {
                await conn.query('DELETE FROM read_chapters WHERE user_id = ? AND manga_id = ?', [userId, de.mangaId]);
            }
        }

        if (garder.has('progression') && avant.progression) {
            // La position courante prend le PLUS GRAND numéro effectivement
            // reporté — pas celui d'origine, qui peut ne pas exister en face.
            // La page dans le chapitre n'est pas transportée : deux sources ne
            // découpent pas les planches pareil, et une page inventée renvoie
            // le lecteur au mauvais endroit sans qu'il comprenne.
            const courant = parAncienId.get(avant.progression.chapter_id);
            const meilleur = courant || reportes.reduce(
                (acc, r) => (!acc || r.numero > acc.numero ? r : acc), null);
            if (meilleur) {
                // La cible peut déjà avoir une progression (fusion de
                // doublons) : la plus AVANCÉE gagne. Écraser ramenait une
                // série lue jusqu'au 1120 au chapitre 30 de l'autre source.
                // L'ordre des affectations compte : MySQL les applique de
                // gauche à droite, `chapter_number` est donc mis à jour EN
                // DERNIER, après les colonnes qui le comparent.
                await conn.query(
                    `INSERT INTO progress (user_id, manga_id, chapter_id, chapter_number, page, total_pages, source, updated_at)
                     VALUES (?, ?, ?, ?, 1, NULL, ?, NOW())
                     ON DUPLICATE KEY UPDATE
                         chapter_id  = IF(VALUES(chapter_number) > COALESCE(chapter_number, -1), VALUES(chapter_id), chapter_id),
                         page        = IF(VALUES(chapter_number) > COALESCE(chapter_number, -1), 1, page),
                         total_pages = IF(VALUES(chapter_number) > COALESCE(chapter_number, -1), NULL, total_pages),
                         source      = VALUES(source), updated_at = NOW(),
                         chapter_number = GREATEST(COALESCE(chapter_number, -1), VALUES(chapter_number))`,
                    [userId, vers.mangaId, meilleur.nouvelId, meilleur.numero, vers.source]);
            }
            if (!memeId) {
                await conn.query('DELETE FROM progress WHERE user_id = ? AND manga_id = ?', [userId, de.mangaId]);
            }
        }

        // Notes, notation : rattachées à l'ŒUVRE, pas au chapitre. Elles
        // suivent l'identifiant sans transformation.
        if (garder.has('notes') && avant.notes.length && !memeId) {
            await conn.query(
                'UPDATE reading_notes SET manga_id = ?, source = ? WHERE user_id = ? AND manga_id = ?',
                [vers.mangaId, vers.source, userId, de.mangaId]);
        }
        if (garder.has('notation') && avant.notation && !memeId) {
            // Clé primaire (user_id, manga_id) : un `UPDATE … SET manga_id`
            // suivi d'un `DELETE … WHERE manga_id = ancien` supprimerait la
            // ligne qu'on vient de déplacer si l'UPDATE avait été ignoré pour
            // cause de doublon. On écrit la cible, puis on retire la source.
            await conn.query(
                `INSERT INTO ratings (user_id, manga_id, rating, review)
                 VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE rating = VALUES(rating), review = COALESCE(VALUES(review), review)`,
                [userId, vers.mangaId, avant.notation.rating, avant.notation.review]);
            await conn.query('DELETE FROM ratings WHERE user_id = ? AND manga_id = ?', [userId, de.mangaId]);
        }

        // Signets : ancrés à un chapitre PRÉCIS. On ne reporte que ceux dont le
        // chapitre a trouvé son équivalent ; les autres sont laissés, et
        // comptés dans les avertissements.
        // `bookmarks` n'a pas de clé technique : sa clé primaire est
        // (user_id, manga_id, chapter_id). On INSÈRE donc la version migrée
        // puis on retire l'ancienne, plutôt que de tenter un UPDATE par `id`
        // — qui n'existe pas et ne toucherait aucune ligne.
        let signetsPerdus = 0;
        if (garder.has('signets') && avant.signets.length) {
            const lignes = [];
            for (const s of avant.signets) {
                const r = parAncienId.get(s.chapter_id);
                if (!r) { signetsPerdus++; continue; }
                lignes.push([userId, vers.mangaId, r.nouvelId, vers.source,
                    vers.titre || s.title, vers.cover || s.cover, r.numero, s.page, s.label, s.note ?? null]);
            }
            for (let i = 0; i < lignes.length; i += 500) {   // API-06 : une requête par paquet
                await conn.query(
                    `INSERT IGNORE INTO bookmarks
                        (user_id, manga_id, chapter_id, source, title, cover, chapter_num, page, label, note)
                     VALUES ?`, [lignes.slice(i, i + 500)]);
            }
            if (!memeId) {
                await conn.query('DELETE FROM bookmarks WHERE user_id = ? AND manga_id = ?', [userId, de.mangaId]);
            }
        }

        // DAT-22 : la série garde sa place dans les listes, son historique de
        // positions, son activité et ses commentaires.
        if (!memeId) {
            for (const e of avant.elements) {
                await conn.query(
                    `INSERT INTO list_items (list_id, manga_id, source, title, cover, position) VALUES (?, ?, ?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE list_id = list_id`,
                    [e.list_id, vers.mangaId, vers.source, vers.titre || e.title, vers.cover || e.cover, e.position]);
                await conn.query('DELETE FROM list_items WHERE list_id = ? AND manga_id = ?', [e.list_id, de.mangaId]);
            }
            for (const [table, liste] of [['progress_history', avant.historique], ['events', avant.activite], ['comments', avant.commentaires]]) {
                if (liste.length) {
                    await conn.query(`UPDATE \`${table}\` SET manga_id = ? WHERE user_id = ? AND id IN (?)`, [vers.mangaId, userId, liste]);
                }
            }
            // Les volumes sur l'étagère et les dates de lecture ne dépendent pas de la source (BIB-17).
            await suivreOeuvre(conn, userId, de.mangaId, vers.mangaId);
            await conn.query('UPDATE collection_papier SET source = ? WHERE user_id = ? AND manga_id = ?', [vers.source, userId, vers.mangaId]);
        }

        await conn.commit();
        return {
            id: ins.insertId,
            migre: true,
            chapitresReportes: reportes.length,
            chapitresAbsents: absents,
            signetsPerdus,
            reversibleJusquA: new Date(Date.now() + FENETRE_JOURS * 86400e3).toISOString(),
        };
    } catch (e) {
        try { await conn.rollback(); } catch (e2) { /* connexion déjà perdue */ }
        throw e;
    } finally {
        conn.release();
    }
}

/**
 * Annule une migration dans la fenêtre de sept jours : restaure l'état
 * photographié et retire ce qui avait été écrit du côté d'arrivée.
 */
async function annuler(userId, migrationId) {
    const [[m]] = await pool.query(
        'SELECT * FROM source_migrations WHERE id = ? AND user_id = ?', [migrationId, userId]);
    if (!m) { const e = new Error('Migration introuvable.'); e.status = 404; throw e; }
    if (m.annulee_at) { const e = new Error('Cette migration a déjà été annulée.'); e.status = 409; throw e; }

    const age = (Date.now() - new Date(m.created_at).getTime()) / 86400e3;
    if (age > FENETRE_JOURS) {
        // Refus explicite plutôt que restauration silencieuse : au-delà de la
        // fenêtre, la lecture a repris sur la nouvelle source et l'ancien état
        // est devenu FAUX. Restaurer effacerait ce qui a été lu depuis.
        const e = new Error(`Passé ${FENETRE_JOURS} jours, une migration ne peut plus être annulée — ta lecture a repris depuis.`);
        e.status = 409; throw e;
    }

    const avant = typeof m.etat_avant === 'string' ? JSON.parse(m.etat_avant) : m.etat_avant;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // Retirer d'abord ce que la migration a posé côté arrivée, sinon la
        // restauration se heurterait aux clés uniques.
        if (m.id_apres !== m.id_avant) {
            await conn.query('DELETE FROM favorites     WHERE user_id = ? AND manga_id = ?', [userId, m.id_apres]);
            await conn.query('DELETE FROM progress      WHERE user_id = ? AND manga_id = ?', [userId, m.id_apres]);
            await conn.query('DELETE FROM read_chapters WHERE user_id = ? AND manga_id = ?', [userId, m.id_apres]);
            // Seules les notes DÉPLACÉES repartent : la cible peut avoir les
            // siennes, écrites avant la migration.
            const deplacees = (avant.notes || []).map(n => n.id).filter(id => id != null);
            if (deplacees.length) {
                await conn.query(
                    `UPDATE reading_notes SET manga_id = ?, source = ? WHERE user_id = ? AND manga_id = ? AND id IN (${deplacees.map(() => '?').join(',')})`,
                    [m.id_avant, m.source_avant, userId, m.id_apres, ...deplacees]);
            }
            await conn.query('DELETE FROM ratings WHERE user_id = ? AND manga_id = ?', [userId, m.id_apres]);
            await conn.query('DELETE FROM bookmarks WHERE user_id = ? AND manga_id = ?', [userId, m.id_apres]);
            // Ce qui avait suivi la série (DAT-22) revient à l'ancienne. La
            // place de la cible dans ses listes est rendue par sa photographie.
            await conn.query(
                'DELETE li FROM list_items li JOIN lists l ON l.id = li.list_id WHERE l.user_id = ? AND li.manga_id = ?', [userId, m.id_apres]);
            for (const [table, liste] of [['progress_history', avant.historique], ['events', avant.activite], ['comments', avant.commentaires]]) {
                if (Array.isArray(liste) && liste.length) {
                    await conn.query(`UPDATE \`${table}\` SET manga_id = ? WHERE user_id = ? AND id IN (?)`, [m.id_avant, userId, liste]);
                }
            }
            // La photographie rend les deux côtés ; un tome rangé depuis reste
            // avec l'œuvre, sauf si l'arrivée avait déjà sa propre étagère.
            if (avant.oeuvre) {
                const cible = avant.cible?.oeuvre || {};
                if (!cible.tomes?.length) await suivreOeuvre(conn, userId, m.id_apres, m.id_avant);
                else for (const t of avant.oeuvre.tomes) await conn.query('DELETE FROM tomes WHERE user_id = ? AND manga_id = ? AND numero = ?', [userId, m.id_apres, t.numero]);
            }
        }

        await restaurerEtat(conn, userId, avant);
        // Ce que la cible avait avant la migration (fusion de doublons).
        if (avant.cible && m.id_apres !== m.id_avant) await restaurerEtat(conn, userId, avant.cible);

        await conn.query('UPDATE source_migrations SET annulee_at = NOW() WHERE id = ?', [migrationId]);
        await conn.commit();
        return { annulee: true, mangaId: m.id_avant, source: m.source_avant };
    } catch (e) {
        try { await conn.rollback(); } catch (e2) { /* connexion déjà perdue */ }
        throw e;
    } finally {
        conn.release();
    }
}

/**
 * Réécrit une photographie prise par `etatDe` (favori, progression, note,
 * chapitres lus, signets). Sert à l'annulation, pour la source ET la cible.
 */
async function restaurerEtat(conn, userId, etat) {
    for (const t of TABLES_OEUVRE) await reecrireTout(conn, t, etat.oeuvre?.[t], { user_id: userId });
    // Chaque ligne photographiée est réécrite en entier (DAT-23).
    if (etat.favori) await reecrire(conn, 'favorites', etat.favori, { user_id: userId });
    if (etat.progression) await reecrire(conn, 'progress', etat.progression, { user_id: userId });
    if (etat.notation) await reecrire(conn, 'ratings', etat.notation, { user_id: userId });
    await reecrireTout(conn, 'read_chapters', etat.chapitresLus, { user_id: userId });
    await reecrireTout(conn, 'bookmarks', etat.signets, { user_id: userId });
    await reecrireTout(conn, 'list_items', etat.elements);
}

/** Migrations encore annulables, les plus récentes d'abord. */
async function annulables(userId) {
    const [rows] = await pool.query(
        `SELECT id, manga_id, source_avant, source_apres, id_apres, reportes, absents, created_at
           FROM source_migrations
          WHERE user_id = ? AND annulee_at IS NULL
            AND created_at > NOW() - INTERVAL ? DAY
          ORDER BY created_at DESC`, [userId, FENETRE_JOURS]);
    return rows;
}

/**
 * Purge les photographies devenues inutiles. `etat_avant` contient la
 * bibliothèque d'une série entière : les garder indéfiniment ferait de cette
 * table le prochain DB-01.
 */
async function purger() {
    try {
        const [r] = await pool.query(
            'DELETE FROM source_migrations WHERE created_at < NOW() - INTERVAL ? DAY', [FENETRE_JOURS * 2]);
        return r.affectedRows || 0;
    } catch (e) {
        console.warn('[migration] purge impossible :', e.message);
        return 0;
    }
}

module.exports = { etatDe, migrer, annuler, annulables, purger, TRANSPORTABLE, FENETRE_JOURS };
