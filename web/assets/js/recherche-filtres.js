// ============================================================
// recherche-filtres.js — filtres avancés de la recherche globale (DEC-02)
// ------------------------------------------------------------
// Le type et le statut existaient déjà (puces au-dessus des résultats). On
// ajoute ce que les résultats portent aussi : genres à inclure ou à exclure,
// années, langues, sources.
//
// Les choix proposés viennent des résultats eux-mêmes : un genre que rien
// ne porte serait un filtre qui ne rend jamais rien. Les genres sont
// rapprochés sans casse ni accents (« Comédie », « comedie » et « COMÉDIE »
// sont le même), parce que chaque source écrit les siens.
//
// Le filtre vit aussi dans l'adresse (g, an, l, s), pour qu'une recherche
// filtrée se garde en favori ou se partage.
// ============================================================
(function (fabrique) {
    /* global module */
    // Le hub relance les recherches enregistrées avec ces mêmes filtres (DEC-08).
    if (typeof module === 'object' && module.exports) module.exports = fabrique();
    else { window.MH = window.MH || {}; window.MH.filtresRecherche = fabrique(); }
})(function () {
    'use strict';

    const cle = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

    function vide() {
        return { inclus: [], exclus: [], anMin: null, anMax: null, langues: [], sources: [] };
    }

    function actifs(f) {
        return f.inclus.length + f.exclus.length + f.langues.length + f.sources.length
            + (f.anMin != null || f.anMax != null ? 1 : 0);
    }

    /** Ce que les résultats permettent de filtrer, du plus courant au plus rare. */
    function options(oeuvres) {
        const genres = new Map(), langues = new Map(), sources = new Map();
        let anMin = null, anMax = null;
        for (const w of oeuvres || []) {
            for (const g of w.genres || []) {
                const k = cle(g);
                if (!k) continue;
                const e = genres.get(k) || { cle: k, nom: String(g).trim(), n: 0 };
                e.n++;
                genres.set(k, e);
            }
            for (const l of w.langues || []) langues.set(l, (langues.get(l) || 0) + 1);
            for (const s of w.sources || []) {
                const e = sources.get(s.source) || { id: s.source, nom: s.sourceName || s.source, n: 0 };
                e.n++;
                sources.set(s.source, e);
            }
            const an = +w.year;
            if (an > 0) {
                anMin = anMin == null ? an : Math.min(anMin, an);
                anMax = anMax == null ? an : Math.max(anMax, an);
            }
        }
        const parNombre = (a, b) => b.n - a.n || a.nom.localeCompare(b.nom);
        return {
            genres: [...genres.values()].sort(parNombre),
            langues: [...langues.entries()].map(([id, n]) => ({ id, nom: id.toUpperCase(), n })).sort(parNombre),
            sources: [...sources.values()].sort(parNombre),
            anMin, anMax,
        };
    }

    function garde(w, f) {
        const g = new Set((w.genres || []).map(cle));
        if (f.inclus.some((k) => !g.has(k))) return false;
        if (f.exclus.some((k) => g.has(k))) return false;
        if (f.langues.length && !(w.langues || []).some((l) => f.langues.includes(l))) return false;
        if (f.sources.length && !(w.sources || []).some((s) => f.sources.includes(s.source))) return false;
        if (f.anMin != null || f.anMax != null) {
            const an = +w.year;
            // Une œuvre sans année ne passe pas un filtre d'années : on ne
            // saurait pas dire si elle y entre.
            if (!(an > 0)) return false;
            if (f.anMin != null && an < f.anMin) return false;
            if (f.anMax != null && an > f.anMax) return false;
        }
        return true;
    }
    function appliquer(oeuvres, f) {
        return actifs(f) ? (oeuvres || []).filter((w) => garde(w, f)) : (oeuvres || []);
    }

    /** Genre : neutre → inclus → exclu → neutre. */
    function basculerGenre(f, k) {
        if (f.inclus.includes(k)) {
            f.inclus = f.inclus.filter((x) => x !== k);
            f.exclus = [...f.exclus, k];
        } else if (f.exclus.includes(k)) {
            f.exclus = f.exclus.filter((x) => x !== k);
        } else {
            f.inclus = [...f.inclus, k];
        }
        return f;
    }

    // ── Adresse ──
    const liste = (v) => (v || '').split(',').map((x) => x.trim()).filter(Boolean);
    function lire(params) {
        const f = vide();
        for (const g of liste(params.get('g'))) {
            if (g.startsWith('-')) f.exclus.push(cle(g.slice(1)));
            else f.inclus.push(cle(g.replace(/^\+/, '')));
        }
        const an = /^(\d{4})?-(\d{4})?$/.exec(params.get('an') || '');
        if (an) { f.anMin = an[1] ? +an[1] : null; f.anMax = an[2] ? +an[2] : null; }
        f.langues = liste(params.get('l'));
        f.sources = liste(params.get('s'));
        f.inclus = f.inclus.filter(Boolean);
        f.exclus = f.exclus.filter(Boolean);
        return f;
    }
    function ecrire(params, f) {
        const g = [...f.inclus, ...f.exclus.map((k) => '-' + k)].join(',');
        const an = f.anMin != null || f.anMax != null ? `${f.anMin ?? ''}-${f.anMax ?? ''}` : '';
        for (const [k, v] of [['g', g], ['an', an], ['l', f.langues.join(',')], ['s', f.sources.join(',')]]) {
            if (v) params.set(k, v); else params.delete(k);
        }
        return params;
    }

    return { cle, vide, actifs, options, appliquer, basculerGenre, lire, ecrire };
});
