// ============================================================
// lib/retour-bibliotheque.js — revenir à la bibliothèque d'un jour précis (SAU-08)
// ------------------------------------------------------------
// « Restaurer » fusionne : ce qui manque revient, le reste ne bouge pas. C'est
// le bon geste après une suppression malheureuse, pas après un import raté ou
// un classement en lot regretté : ce qui a été ajouté ou modifié depuis
// resterait.
//
// Ici la bibliothèque redevient celle de la sauvegarde : séries suivies avec
// leur statut, leurs catégories et leurs étiquettes, progression, chapitres
// lus, notes, signets et dates. Tout le reste du compte est laissé tel quel :
// réglages, listes, journal, commentaires, historique.
//
// Tout ou rien : une seule ligne refusée, et rien n'a changé.
// ============================================================
'use strict';
const { pool } = require('../config/db');
const { enTransaction } = require('./transaction');

const TABLES = ['favorites', 'progress', 'read_chapters', 'ratings', 'bookmarks', 'dates_lecture'];

/** Les lignes de la photographie, passées par les mêmes règles qu'un import. */
function lignes(photo, table) {
    const { idOeuvreValide } = require('../controllers/compte/commun');
    const couverture = require('./couverture');
    const brut = photo && photo.tables && photo.tables[table];
    if (!Array.isArray(brut)) return null;
    return brut.filter((l) => l && idOeuvreValide(l.manga_id))
        .map((l) => ('cover' in l ? { ...l, cover: couverture.brute(l.cover) } : l));
}

/** Une sauvegarde d'avant DAT-15 n'a pas tout : y revenir effacerait ce qu'elle ne connaît pas. */
const possible = (photo) => TABLES.slice(0, 4).every((t) => Array.isArray(photo && photo.tables && photo.tables[t]));

/** Ce que le retour enlèverait : les séries ajoutées depuis, et les statuts qui changeraient. */
async function departs(uid, photo) {
    if (!possible(photo)) return null;
    const avant = new Map(lignes(photo, 'favorites').map((l) => [String(l.manga_id), l]));
    const [ici] = await pool.query('SELECT manga_id, title, status, category FROM favorites WHERE user_id = ? ORDER BY added_at DESC, manga_id', [uid]);
    const partent = ici.filter((l) => !avant.has(String(l.manga_id)));
    const change = (a, b) => (a.status || null) !== (b.status || null) || (a.category || null) !== (b.category || null);
    return {
        favorites: partent.length,
        modifiees: ici.filter((l) => avant.has(String(l.manga_id)) && change(l, avant.get(String(l.manga_id)))).length,
        apercu: partent.slice(0, 6).map((l) => String(l.title || l.manga_id).slice(0, 120)),
    };
}

/** Remplace la bibliothèque du compte par celle de la photographie. */
async function revenir(uid, photo) {
    if (!possible(photo)) {
        throw Object.assign(new Error('Cette sauvegarde est trop ancienne pour revenir en arrière : « Restaurer » reste possible.'), { status: 409, code: 'SAUVEGARDE_INCOMPLETE' });
    }
    const tables = {};
    for (const t of TABLES) { const l = lignes(photo, t); if (l) tables[t] = l; }
    return enTransaction(async (cx) => {
        const rendu = await require('./compte-donnees').remplacer(uid, tables, cx);
        if (rendu.ignores) {
            const i = rendu.ignores[0];
            throw Object.assign(new Error(`Retour annulé, rien n’a été modifié : la sauvegarde contient une ligne refusée (${i.table}, ${i.raison}).`), { status: 400, code: 'RETOUR_REFUSE' });
        }
        return rendu;
    });
}

module.exports = { TABLES, possible, departs, revenir };
