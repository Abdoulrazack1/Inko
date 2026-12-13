// lib/fiche-perso.js — la fiche d'une série telle que l'utilisateur la veut (BIB-07, BIB-08)
// ------------------------------------------------------------
// Une colonne à part, `favorites.perso` (migration 32) : `title` et `cover`
// gardent ce que dit la source, qui continue de les mettre à jour. « Revenir à
// la version de la source » revient donc à vider cette colonne.
'use strict';
const couverture = require('./couverture');

const TEXTES = { title: 512, titleAlt: 512, author: 255, description: 10000 };
const GENRES_MAX = 30, GENRE_LONGUEUR = 40;
const IMAGE_MAX = 130000;   // une couverture réduite par le navigateur pèse ~60 ko
const ADRESSE_MAX = 2048;

function image(v) {
    if (typeof v !== 'string' || !v.trim()) return null;
    const s = v.trim();
    // Jamais de SVG : il peut porter du script.
    if (/^data:/i.test(s)) return s.length <= IMAGE_MAX && /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(s) ? s : null;
    const brute = couverture.brute(s);
    return brute && brute.length <= ADRESSE_MAX && /^https?:\/\//i.test(brute) ? brute : null;
}

/** Saisie → fiche propre, ou null si elle ne change rien. Un champ vide suit la source. */
function normaliser(v) {
    if (!v || typeof v !== 'object') return null;
    const out = {};
    for (const [cle, max] of Object.entries(TEXTES)) {
        const t = typeof v[cle] === 'string' ? v[cle].trim().slice(0, max) : '';
        if (t) out[cle] = t;
    }
    if (Array.isArray(v.tags)) {
        const tags = [...new Set(v.tags.map(t => String(t ?? '').trim().slice(0, GENRE_LONGUEUR)).filter(Boolean))].slice(0, GENRES_MAX);
        if (tags.length) out.tags = tags;
    }
    const cover = image(v.cover);
    if (cover) out.cover = cover;
    return Object.keys(out).length ? out : null;
}

/** Colonne → fiche. Une valeur illisible vaut « rien de personnel », jamais une erreur. */
function lire(colonne) {
    if (!colonne) return null;
    try { return normaliser(typeof colonne === 'string' ? JSON.parse(colonne) : colonne); } catch (e) { return null; }
}

module.exports = { normaliser, lire, image, IMAGE_MAX };
