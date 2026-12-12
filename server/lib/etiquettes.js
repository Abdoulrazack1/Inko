// ============================================================
// lib/etiquettes.js — étiquettes personnelles des séries (audit FEA-21)
// ------------------------------------------------------------
// Une catégorie range : une série est dans UNE seule. Une étiquette qualifie :
// « à relire », « prêté », « pour Léa » se cumulent. Elles vivent dans
// `favorites.etiquettes` (migration 30), un tableau JSON — donc exportées,
// sauvegardées, restaurées et remises de la corbeille avec la ligne, sans
// code de plus (lib/compte-donnees.js lit toutes les colonnes).
//
// Une forme unique : minuscules, sans « # », espaces en tirets, lettres,
// chiffres, « - » et « _ » seulement. Sans elle, « À relire », « à relire »
// et « #à-relire » feraient trois étiquettes pour une seule intention.
// ============================================================
'use strict';

const MAX = 12;          // par série
const LONGUEUR = 24;     // par étiquette

function une(brut) {
    const t = String(brut ?? '').normalize('NFC').trim()
        .replace(/^#+/, '').replace(/\s+/g, '-').toLowerCase()
        .replace(/[^\p{L}\p{N}_-]/gu, '').replace(/-{2,}/g, '-').replace(/^-|-$/g, '')
        .slice(0, LONGUEUR);
    return t || null;
}

/** Tableau, ou texte séparé par des virgules → étiquettes propres, sans doublon. */
function normaliser(v) {
    const liste = Array.isArray(v) ? v : (typeof v === 'string' ? v.split(/[,;]/) : []);
    const out = [];
    for (const x of liste) {
        const e = une(x);
        if (e && !out.includes(e)) out.push(e);
        if (out.length >= MAX) break;
    }
    return out;
}

/** Colonne → tableau. Une valeur illisible vaut « aucune », jamais une erreur. */
function lire(colonne) {
    if (!colonne) return [];
    try { const a = typeof colonne === 'string' ? JSON.parse(colonne) : colonne; return Array.isArray(a) ? normaliser(a) : []; }
    catch (e) { return []; }
}

const ecrire = (liste) => (liste && liste.length ? JSON.stringify(liste) : null);

/** Applique ajouts et retraits ; rend la nouvelle liste (plafonnée). */
function appliquer(avant, ajouter = [], retirer = []) {
    const apres = avant.filter(e => !retirer.includes(e));
    for (const a of ajouter) if (!apres.includes(a)) apres.push(a);
    return apres.slice(0, MAX);
}

module.exports = { normaliser, lire, ecrire, appliquer, MAX, LONGUEUR };
