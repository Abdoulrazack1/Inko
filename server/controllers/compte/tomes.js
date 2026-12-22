// controllers/compte/tomes.js — la collection papier (BIB-17)
// ------------------------------------------------------------
// Les volumes qu'on possède en vrai : lesquels, à quel prix, prêtés à qui.
// Rangés par ŒUVRE, sans exiger qu'elle soit suivie : on peut avoir chez soi
// une série qu'on ne lit pas ici. La fiche garde donc titre et couverture.
'use strict';
const { pool } = require('../../config/db');
const { enTransaction, idOeuvreValide } = require('./commun');
const couverture = require('../../lib/couverture');

const MAX = 999;
const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const jourValide = (j) => typeof j === 'string' && JOUR.test(j) && !Number.isNaN(Date.parse(j + 'T00:00:00Z'))
    && new Date(j + 'T00:00:00Z').toISOString().slice(0, 10) === j;

/** Un ISBN-10 ou 13, tirets admis, rendu en ISBN-13 ; `null` s'il est faux. */
function isbn13(v) {
    const s = String(v == null ? '' : v).replace(/[\s-]/g, '').toUpperCase();
    const cle = (d) => (10 - [...d].reduce((n, c, i) => n + Number(c) * (i % 2 ? 3 : 1), 0) % 10) % 10;
    if (/^97[89]\d{10}$/.test(s)) return cle(s.slice(0, 12)) === Number(s[12]) ? s : null;
    if (!/^\d{9}[\dX]$/.test(s)) return null;
    if ([...s].reduce((n, c, i) => n + (c === 'X' ? 10 : Number(c)) * (10 - i), 0) % 11) return null;
    const corps = '978' + s.slice(0, 9);
    return corps + cle(corps);
}

const numeroValide = (n) => Number.isSafeInteger(n) && n >= 0 && n <= MAX;

/** Vérifie un tome envoyé ; seuls les champs présents sont rendus. */
function lireTome(t) {
    if (!t || typeof t !== 'object' || !numeroValide(t.numero)) return { erreur: 'Numéro de tome invalide' };
    const r = { numero: t.numero };
    if ('prix' in t) {
        const p = t.prix === null || t.prix === '' ? null : Number(t.prix);
        if (p !== null && !(p >= 0 && p <= 99999)) return { erreur: 'Prix invalide' };
        r.prix = p === null ? null : Math.round(p * 100) / 100;
    }
    if ('preteA' in t) r.preteA = typeof t.preteA === 'string' && t.preteA.trim() ? t.preteA.trim().slice(0, 80) : null;
    for (const c of ['preteLe', 'acheteLe']) {
        if (!(c in t)) continue;
        if (t[c] && !jourValide(t[c])) return { erreur: 'Date invalide' };
        r[c] = t[c] || null;
    }
    if ('isbn' in t) {
        r.isbn = t.isbn ? isbn13(t.isbn) : null;
        if (t.isbn && !r.isbn) return { erreur: 'Cet ISBN n’est pas valide' };
    }
    return r;
}

const COLONNES = `numero, prix, prete_a AS preteA, DATE_FORMAT(prete_le, '%Y-%m-%d') AS preteLe,
    isbn, DATE_FORMAT(achete_le, '%Y-%m-%d') AS acheteLe`;
const rendre = (t) => ({ numero: t.numero, prix: t.prix === null ? null : Number(t.prix), preteA: t.preteA, preteLe: t.preteLe, isbn: t.isbn, acheteLe: t.acheteLe });

/** GET /me/tomes — toute la collection, une entrée par série. */
async function getTomes(req, res, next) {
    try {
        const [series] = await pool.query('SELECT manga_id, source, title, cover, total FROM collection_papier WHERE user_id = ? ORDER BY title, manga_id', [req.user.id]);
        const [tomes] = await pool.query(`SELECT manga_id, ${COLONNES} FROM tomes WHERE user_id = ? ORDER BY manga_id, numero`, [req.user.id]);
        const par = new Map(series.map((s) => [s.manga_id, { mangaId: s.manga_id, source: s.source, title: s.title, cover: s.cover, total: s.total, tomes: [] }]));
        for (const t of tomes) par.get(t.manga_id)?.tomes.push(rendre(t));
        res.json([...par.values()]);
    } catch (e) { next(e); }
}

async function lireSerie(cx, uid, id) {
    const [[s]] = await cx.query('SELECT source, title, cover, total FROM collection_papier WHERE user_id = ? AND manga_id = ?', [uid, id]);
    const [tomes] = await cx.query(`SELECT ${COLONNES} FROM tomes WHERE user_id = ? AND manga_id = ? ORDER BY numero`, [uid, id]);
    return { mangaId: id, source: s?.source ?? null, title: s?.title ?? null, cover: s?.cover ?? null, total: s?.total ?? null, tomes: tomes.map(rendre) };
}

/** GET /me/tomes/:mangaId */
async function getTomesSerie(req, res, next) {
    try { res.json(await lireSerie(pool, req.user.id, req.params.mangaId)); } catch (e) { next(e); }
}

/**
 * PUT /me/tomes/:mangaId { source?, title?, cover?, total?, poser?, oter? }
 * Pose ou complète des tomes, en retire d'autres : jamais la liste entière, pour
 * qu'un téléphone resté hors ligne n'efface pas ce qui a été ajouté ailleurs.
 */
async function modifierTomes(req, res, next) {
    try {
        const uid = req.user.id, id = String(req.params.mangaId), c = req.body || {};
        if (!idOeuvreValide(id)) return res.status(400).json({ error: 'Série invalide', code: 'SAISIE_INVALIDE' });
        const poser = (Array.isArray(c.poser) ? c.poser : []).map(lireTome);
        const faux = poser.find((t) => t.erreur);
        if (faux) return res.status(400).json({ error: faux.erreur, code: 'SAISIE_INVALIDE' });
        const oter = (Array.isArray(c.oter) ? c.oter : []).filter(numeroValide);
        const etat = await enTransaction(async (cx) => {
            await cx.query(
                `INSERT INTO collection_papier (user_id, manga_id, source, title, cover, total) VALUES (?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE source = COALESCE(VALUES(source), source), title = COALESCE(VALUES(title), title),
                     cover = COALESCE(VALUES(cover), cover)${'total' in c ? ', total = VALUES(total)' : ''}`,
                [uid, id, c.source || null, c.title || null, couverture.brute(c.cover) || null, c.total || null]);
            if (oter.length) await cx.query('DELETE FROM tomes WHERE user_id = ? AND manga_id = ? AND numero IN (?)', [uid, id, oter]);
            if (poser.length) {
                const deja = new Map((await lireSerie(cx, uid, id)).tomes.map((t) => [t.numero, t]));
                for (const t of poser) deja.set(t.numero, { prix: null, preteA: null, preteLe: null, isbn: null, acheteLe: null, ...deja.get(t.numero), ...t });
                const lignes = [...new Set(poser.map((t) => t.numero))].map((n) => deja.get(n))
                    .map((t) => [uid, id, t.numero, t.prix, t.preteA, t.preteA ? t.preteLe : null, t.isbn, t.acheteLe]);
                await cx.query(
                    `INSERT INTO tomes (user_id, manga_id, numero, prix, prete_a, prete_le, isbn, achete_le) VALUES ?
                     ON DUPLICATE KEY UPDATE prix = VALUES(prix), prete_a = VALUES(prete_a), prete_le = VALUES(prete_le), isbn = VALUES(isbn), achete_le = VALUES(achete_le)`, [lignes]);
            }
            const s = await lireSerie(cx, uid, id);
            // Plus aucun tome : la série quitte la collection.
            if (!s.tomes.length) await cx.query('DELETE FROM collection_papier WHERE user_id = ? AND manga_id = ?', [uid, id]);
            return s;
        });
        res.json(etat);
    } catch (e) { next(e); }
}

module.exports = { getTomes, getTomesSerie, modifierTomes, _isbn13: isbn13, _lireTome: lireTome };
