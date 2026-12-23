// ============================================================
// noms-auteurs.js — reconnaître un auteur et réunir ses œuvres (DEC-03)
// ------------------------------------------------------------
// Le nom se compare sans casse, accents ni ponctuation, et dans n'importe
// quel ordre : « Oda Eiichiro » et « Eiichirō Oda » sont la même personne.
//
// Partagé par la page d'un auteur et par l'alerte sur ses nouveautés
// (recherches-enregistrees.js, DEC-14), qui le charge quand il en faut.
// ============================================================
(function (racine, fabrique) {
    /* global module */
    // Le hub reconnaît un auteur de la même façon (DEC-08).
    if (typeof module === 'object' && module.exports) module.exports = fabrique(null);
    else racine.MHAuteur = fabrique(racine);
})(typeof window !== 'undefined' ? window : this, function (page) {
    'use strict';

    const mots = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
        .replace(/[^a-z0-9Ѐ-ӿ぀-ヿ一-鿿가-힯]+/g, ' ').trim().split(' ').filter(Boolean);
    const cleMots = (t) => mots(t).sort().join(' ');

    function auteursDe(m) {
        const brut = [].concat(m.authors || [], m.author || [], m.artists || [], m.artist || []);
        return brut.map((a) => (typeof a === 'string' ? a : (a && (a.name || a.nom)) || '')).filter(Boolean);
    }
    /** Le même nom, sans casse, accents ni ordre. */
    const memeNom = (a, b) => !!cleMots(a) && cleMots(a) === cleMots(b);
    /** `m` est-elle de cet auteur ? Un nom d'auteur peut en réunir plusieurs (« A, B »). */
    function memeAuteur(m, nom) {
        const cible = cleMots(nom);
        if (!cible) return false;
        // Le nom entier d'abord (« ODA, Eiichiro »), puis chaque nom d'une liste.
        return auteursDe(m).some((a) => cleMots(a) === cible || a.split(/\s*[,;&/]\s*|\s+et\s+|\s+and\s+/i).some((x) => cleMots(x) === cible));
    }

    const cleTitre = (t) => mots(t).join(' ');
    /** Une carte par œuvre, toutes sources réunies, de la plus récente à la plus ancienne. */
    function regrouper(groupes, nom) {
        const parTitre = new Map();
        for (const g of groupes || []) {
            for (const m of g.items || []) {
                if (!memeAuteur(m, nom)) continue;
                const k = cleTitre(m.title);
                if (!k) continue;
                if (!parTitre.has(k)) parTitre.set(k, { title: m.title, cover: m.cover || m.coverThumb || '', year: +m.year || null, status: m.status || null, sources: [] });
                const w = parTitre.get(k);
                if (!w.cover && (m.cover || m.coverThumb)) w.cover = m.cover || m.coverThumb;
                if (!w.year && +m.year) w.year = +m.year;
                if (page?.MH?.isAdultManga?.(m, g.source)) w.adulte = true;
                if (!w.sources.some((s) => s.source === g.source)) w.sources.push({ source: g.source, sourceName: g.sourceName || g.source, id: m.id });
            }
        }
        return [...parTitre.values()].sort((a, b) => (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title));
    }

    /** « 2009 – 2023 », « 2023 », ou rien si aucune source ne donne d'année. */
    function annees(oeuvres) {
        const a = oeuvres.map((w) => w.year).filter(Boolean).sort((x, y) => x - y);
        if (!a.length) return '';
        return a[0] === a[a.length - 1] ? String(a[0]) : `${a[0]} – ${a[a.length - 1]}`;
    }

    return { memeAuteur, memeNom, regrouper, auteursDe, cleTitre, annees };
});
