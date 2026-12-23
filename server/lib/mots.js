// ============================================================
// lib/mots.js — les mots gardés en lisant, et quand les revoir (STA-10)
// ------------------------------------------------------------
// On garde un mot avec la phrase où il a été lu et, si l'on veut, son sens.
// Il revient le lendemain, puis de plus en plus tard tant qu'on s'en
// souvient : un jour, trois, une semaine… Oublié, il repart du début.
//
// La clé d'un mot est sa langue et lui-même : le téléphone et le hub parlent
// du même mot sans s'échanger d'identifiant. Les accents et la casse
// comptent : « pêche » n'est pas « péché ».
//
// `moi-local.js` tient les mêmes règles pour le téléphone sans hub ;
// `contrat-telephone.db.test.js` vérifie qu'elles ne divergent pas.
// ============================================================
'use strict';

const { jour } = require('./jours');

const PALIERS = [1, 3, 7, 16, 35, 90, 180];   // jours d'attente après 1, 2, 3… bonnes réponses
const REPONSES = ['encore', 'su', 'facile'];
const MOTS_MAX = 5000;
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

/** Ce que devient l'étape d'un mot après une réponse, et l'attente en jours. */
function apres(etape, reponse) {
    if (reponse === 'encore') return { etape: 0, jours: 0 };
    const n = Math.min(PALIERS.length, Math.max(0, etape) + (reponse === 'facile' ? 2 : 1));
    return { etape: n, jours: PALIERS[n - 1] };
}
function plusTard(cle, jours) {
    const d = new Date(cle + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + jours);
    return d.toISOString().slice(0, 10);
}
/**
 * Le jour où l'on répond, tel que le lecteur le vit. Une réponse donnée hors
 * ligne arrive plus tard : son jour fait foi, s'il n'est pas dans l'avenir.
 */
function jourDe(propose) {
    const ici = jour(new Date());
    if (!JOUR.test(propose || '') || Number.isNaN(Date.parse(propose))) return ici;
    return propose <= plusTard(ici, 1) ? propose : ici;
}

const propre = (v, max) => String(v ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, max);
const langueDe = (l) => (/^[a-z]{2,3}/.exec(String(l || '').toLowerCase()) || ['fr'])[0];

const COLONNES = `langue, mot, definition, phrase, source, manga_id, titre, chapter_id, chapter_number, etape,
    DATE_FORMAT(du, '%Y-%m-%d') AS du, vus, cree_le`;
const forme = (l) => ({
    langue: l.langue, mot: l.mot, definition: l.definition || '', phrase: l.phrase || '',
    source: l.source || null, mangaId: l.manga_id || null, titre: l.titre || null,
    chapterId: l.chapter_id || null, chapitre: l.chapter_number == null ? null : Number(l.chapter_number),
    etape: l.etape, du: l.du, vus: l.vus, creeLe: l.cree_le,
    // Ce que vaudrait chaque réponse, pour l'écrire sur les boutons.
    attente: { su: apres(l.etape, 'su').jours, facile: apres(l.etape, 'facile').jours },
});

async function un(pool, uid, langue, mot) {
    const [[l]] = await pool.query(`SELECT ${COLONNES} FROM mots_rencontres WHERE user_id = ? AND langue = ? AND mot = ?`, [uid, langue, mot]);
    return l ? forme(l) : null;
}

/** Tous les mots, ceux à revoir d'abord. */
async function lister(pool, uid) {
    const [l] = await pool.query(`SELECT ${COLONNES} FROM mots_rencontres WHERE user_id = ? ORDER BY du, cree_le, mot`, [uid]);
    return { mots: l.map(forme) };
}

/** Garde un mot. Déjà gardé, il conserve sa place et son sens ; on complète ce qui manquait. */
async function garder(pool, uid, corps) {
    const mot = propre(corps.mot, 80), langue = langueDe(corps.langue);
    if (!/[\p{L}\p{N}]/u.test(mot)) return { ok: false, erreur: 'Ce mot est vide.' };
    const deja = await un(pool, uid, langue, mot);
    if (!deja) {
        const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM mots_rencontres WHERE user_id = ?', [uid]);
        if (n >= MOTS_MAX) return { ok: false, erreur: `Tu gardes déjà ${MOTS_MAX} mots. Supprimes-en avant d’en ajouter.` };
    }
    // `etape` et `du` : un mot supprimé par erreur revient là où il en était.
    const du = JOUR.test(corps.du || '') && !Number.isNaN(Date.parse(corps.du)) ? corps.du : plusTard(jourDe(corps.jour), 1);
    const texte = (v, max) => propre(v, max) || null;
    await pool.query(
        `INSERT INTO mots_rencontres (user_id, langue, mot, definition, phrase, source, manga_id, titre, chapter_id, chapter_number, etape, du)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE definition = COALESCE(definition, VALUES(definition)), phrase = COALESCE(phrase, VALUES(phrase))`,
        [uid, langue, mot, String(corps.definition ?? '').trim().slice(0, 2000) || null, texte(corps.phrase, 400), texte(corps.source, 64), texte(corps.mangaId, 191),
            texte(corps.titre, 255), texte(corps.chapterId, 191), corps.chapitre != null && Number.isFinite(Number(corps.chapitre)) ? Number(corps.chapitre) : null,
            Math.min(PALIERS.length, Math.max(0, corps.etape || 0)), du]);
    return { ok: true, deja: !!deja, mot: await un(pool, uid, langue, mot) };
}

async function definir(pool, uid, langue, mot, definition) {
    await pool.query('UPDATE mots_rencontres SET definition = ? WHERE user_id = ? AND langue = ? AND mot = ?',
        [String(definition ?? '').trim().slice(0, 2000) || null, uid, langue, mot]);
    return un(pool, uid, langue, mot);
}

async function retirer(pool, uid, langue, mot) {
    const [r] = await pool.query('DELETE FROM mots_rencontres WHERE user_id = ? AND langue = ? AND mot = ?', [uid, langue, mot]);
    return r.affectedRows > 0;
}

/** Une réponse. Revu avant son jour, un mot su ne prend pas d'avance. */
async function revoir(pool, uid, langue, mot, { reponse, jour: propose }) {
    const m = await un(pool, uid, langue, mot);
    if (!m) return null;
    const j = jourDe(propose), avance = m.du > j && reponse !== 'encore';
    const r = avance ? null : apres(m.etape, reponse);
    await pool.query('UPDATE mots_rencontres SET etape = ?, du = ?, vus = vus + 1 WHERE user_id = ? AND langue = ? AND mot = ?',
        [r ? r.etape : m.etape, r ? plusTard(j, r.jours) : m.du, uid, langue, mot]);
    return un(pool, uid, langue, mot);
}

module.exports = { lister, garder, definir, retirer, revoir, apres, plusTard, jourDe, PALIERS, REPONSES };
