// succes.js — les succès de lecture, une seule liste pour toute l'application (UXD-55)
// ------------------------------------------------------------
// Le profil et les statistiques avaient chacun la leur : « Collectionneur »
// valait 10 séries d'un côté et 25 de l'autre, et le même jour pouvait dire
// « débloqué » ici et « verrouillé » là.
(function () {
    'use strict';

    /** @returns {Array<{ico:string,name:string,desc:string,unite:string,but:number,val:number,ok:boolean}>} */
    function liste(stats, favs) {
        const t = (stats && stats.totals) || {};
        const suivies = Array.isArray(favs) ? favs : [];
        const lus = t.chapters_read || 0;
        const jours = Object.values((stats && stats.heatmap) || {}).filter((n) => n > 0).length;
        const serie = Math.max(stats?.streak?.longest || 0, stats?.streak?.current || 0);
        const sources = new Set(suivies.map((f) => f.source || 'mangadex')).size;
        const romans = suivies.filter((f) => window.MH?.isNovelSource?.(f.source)).length;
        return [
            ['book', 'Premier pas', 'Lire son premier chapitre', 'chapitre(s)', 1, lus],
            ['heart', 'Coup de cœur', 'Ajouter un favori', 'favori(s)', 1, Math.max(t.favorites || 0, suivies.length)],
            ['star', 'Critique', 'Donner un avis', 'avis', 1, t.ratings || 0],
            ['flame', 'Lancé', '10 chapitres lus', 'chapitre(s)', 10, lus],
            ['target', 'Centurion', '100 chapitres lus', 'chapitre(s)', 100, lus],
            ['trophy', 'Dévoreur', '1 000 chapitres lus', 'chapitre(s)', 1000, lus],
            ['zap', 'En feu', '3 jours d’affilée', 'jour(s) d’affilée', 3, serie],
            ['zap', 'Marathon', '7 jours d’affilée', 'jour(s) d’affilée', 7, serie],
            ['zap', 'Inarrêtable', '30 jours d’affilée', 'jour(s) d’affilée', 30, serie],
            ['calendar', 'Régulier', '7 jours de lecture', 'jour(s) de lecture', 7, jours],
            ['calendar', 'Pilier', '30 jours de lecture', 'jour(s) de lecture', 30, jours],
            ['layers', 'Collectionneur', '10 séries dans la bibliothèque', 'série(s)', 10, t.library || 0],
            ['bookmark', 'Touche-à-tout', '10 séries différentes lues', 'série(s)', 10, t.series_read || 0],
            ['globe', 'Explorateur', 'Suivre des séries de 3 sources', 'source(s)', 3, sources],
            ['fileText', 'Rat de bibliothèque', 'Suivre 5 romans', 'roman(s)', 5, romans],
        ].map(([ico, name, desc, unite, but, val]) => ({ ico, name, desc, unite, but, val, ok: val >= but }));
    }

    /** Les succès à portée, le plus proche d'abord. */
    function prochains(l, n = 3) {
        return l.filter((b) => !b.ok).sort((a, b) => b.val / b.but - a.val / a.but || a.but - b.but).slice(0, n);
    }

    window.MHSucces = { liste, prochains };
})();
