// ============================================================
// equipes.js — préférer une équipe de traduction (FIC-03)
// ------------------------------------------------------------
// Une source comme MangaDex propose souvent le même chapitre par plusieurs
// équipes. Elle en rend une par numéro, et les autres dans `versions`. Ici,
// par série :
//   · « Équipe préférée » : pour chaque numéro, la version de cette équipe
//     quand elle existe, la version habituelle sinon ;
//   · « Masquer les autres » : seuls les chapitres de cette équipe restent.
// Le choix est gardé sur l'appareil, série par série. Une source qui ne dit
// rien des équipes ne montre rien de tout ça.
// ============================================================
(function () {
    'use strict';
    const PREFIXE = 'inko_equipe:';

    const equipesDe = (c) => [c, ...(c.versions || [])].map((v) => v.scanlator).filter(Boolean);

    /** Les équipes présentes, de la plus fournie à la moins fournie. */
    function lister(chapitres) {
        const n = new Map();
        for (const c of chapitres || []) {
            for (const e of new Set(equipesDe(c))) n.set(e, (n.get(e) || 0) + 1);
        }
        return [...n.entries()].map(([nom, chapitres]) => ({ nom, chapitres }))
            .sort((a, b) => b.chapitres - a.chapitres || a.nom.localeCompare(b.nom));
    }

    /** Les chapitres, la version de l'équipe préférée à la place de l'habituelle. */
    function appliquer(chapitres, pref) {
        if (!pref || !pref.equipe) return chapitres;
        const out = [];
        for (const c of chapitres || []) {
            const v = c.scanlator === pref.equipe ? null : (c.versions || []).find((x) => x.scanlator === pref.equipe);
            if (v) out.push({ ...c, id: v.id, lang: v.lang, scanlator: v.scanlator, pages: v.pages, publishedAt: v.publishedAt || c.publishedAt, title: v.title ?? c.title });
            else if (c.scanlator === pref.equipe || !pref.masquer) out.push(c);
        }
        return out;
    }

    function lire(source, id) {
        try {
            const p = JSON.parse(localStorage.getItem(PREFIXE + source + ':' + id) || 'null');
            return p && typeof p.equipe === 'string' ? { equipe: p.equipe, masquer: !!p.masquer } : null;
        } catch (e) { return null; }
    }
    function ecrire(source, id, pref) {
        try {
            if (pref && pref.equipe) localStorage.setItem(PREFIXE + source + ':' + id, JSON.stringify({ equipe: pref.equipe, masquer: !!pref.masquer }));
            else localStorage.removeItem(PREFIXE + source + ':' + id);
        } catch (e) { /* stockage fermé : le choix vaut pour la visite */ }
    }

    window.MH = window.MH || {};
    window.MH.equipes = { lister, appliquer, lire, ecrire };
})();
