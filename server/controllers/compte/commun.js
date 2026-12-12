// controllers/compte/commun.js — aides partagées : validation, événements, transactions, pagination
// Découpé de user.controller.js (audit ARC-03), sans changement de comportement.
'use strict';
const { pool } = require('../../config/db');
const corbeille = require('../../lib/corbeille');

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

module.exports = {
    idOeuvreValide,
    pushEvent,
    enTransaction,
    pushEvents,
    repondreCollection,
    numeroChapitre,
};
