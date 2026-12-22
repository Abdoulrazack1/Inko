// lib/sources-liees.js — une série, plusieurs sources (BIB-09)
// ------------------------------------------------------------
// `favorites.liees` (migration 57) nomme la même œuvre ailleurs :
// [{ source, id }]. La série garde UNE source, une progression et une fiche ;
// les autres complètent ses chapitres et prennent le relais quand elle se tait.
//
// Un chapitre venu d'une source liée porte sa provenance dans son identifiant :
// « @weebcentral~01J… ». C'est ce qui permet de l'ouvrir, de le marquer lu et de
// le télécharger comme un autre (même forme dans web/assets/js/sources-liees.js).
'use strict';

const MAX = 5;
const ID_MAX = 191;   // largeur de chapter_id en base

/** Saisie → liste propre : une entrée par source, jamais la source de la série elle-même. */
function normaliser(v, principale) {
    const vues = new Set([principale]), out = [];
    for (const l of Array.isArray(v) ? v : []) {
        const source = typeof l?.source === 'string' ? l.source.trim() : '', id = l?.id == null ? '' : String(l.id).trim();
        if (!/^[\w-]{1,64}$/.test(source) || !id || id.length > ID_MAX || vues.has(source)) continue;
        vues.add(source);
        out.push({ source, id });
        if (out.length === MAX) break;
    }
    return out;
}

/** Colonne → liste. Une valeur illisible vaut « aucune », jamais une erreur. */
function lire(colonne) {
    if (!colonne) return [];
    try { return normaliser(typeof colonne === 'string' ? JSON.parse(colonne) : colonne); } catch (e) { return []; }
}

const nombre = (c) => { const n = parseFloat(c.chapter); return Number.isFinite(n) ? n : null; };
const idLie = (source, id) => `@${source}~${id}`;

/**
 * Les chapitres de la série, plus ceux que seules les autres sources ont.
 * @param {any[]} chapitres  ceux de la source de la série, du plus récent au plus ancien
 * @param {Array<{ source: string, chapitres: any[] }>} autres
 */
function completer(chapitres, autres) {
    const vus = new Set(chapitres.map(nombre).filter((n) => n !== null)), ajouts = [];
    for (const { source, chapitres: liste } of autres) {
        for (const c of liste) {
            const n = nombre(c), id = idLie(source, c.id);
            if (n === null || vus.has(n) || id.length > ID_MAX) continue;
            vus.add(n);
            ajouts.push({ ...c, id, source });
        }
    }
    if (!ajouts.length) return chapitres;
    return [...chapitres, ...ajouts].sort((a, b) => (nombre(b) ?? -Infinity) - (nombre(a) ?? -Infinity));
}

module.exports = { MAX, normaliser, lire, idLie, completer };
