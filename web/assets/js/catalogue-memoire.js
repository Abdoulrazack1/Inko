// catalogue-memoire.js — ce que le catalogue retient
//
// PAGE-03 : les filtres de CHAQUE source (un genre de l'une n'existe pas chez
// l'autre). PAGE-04 : la grille et la hauteur où l'on était, au retour arrière.
(function () {
    'use strict';
    const CLE = 'inko_catalogue_ctx', CLE_PLACE = 'inko_catalogue_place';
    const LISTES = ['tags', 'excluded', 'status', 'demo', 'langs', 'ratings'];
    const DUREE = 30 * 60000;

    function lire() {
        let c;
        try { c = JSON.parse(localStorage.getItem(CLE)); } catch (e) { c = null; }
        if (!c || typeof c !== 'object') return { view: '', sources: {} };
        // Ancien format : un seul contexte, celui de la dernière source.
        if (!c.sources || typeof c.sources !== 'object') {
            const { source, view, ...filtres } = c;
            return { view: view || '', sources: source ? { [source]: filtres } : {} };
        }
        return { view: c.view || '', sources: c.sources };
    }
    function propre(f = {}) {
        const r = { sort: typeof f?.sort === 'string' ? f.sort : '', year: f?.year ? String(f.year) : '' };
        for (const l of LISTES) r[l] = Array.isArray(f?.[l]) ? f[l].map(String) : [];
        return r;
    }
    const filtres = (source) => propre(lire().sources[source]);
    function garder(source, f, view) {
        // Le nom de source sert de clé : jamais une clé qui toucherait au prototype.
        if (typeof source !== 'string' || source === '__proto__' || source === 'constructor' || source === 'prototype') return;
        const c = lire();
        delete c.sources[source];                   // la plus récente en dernier
        c.sources[source] = propre(f);
        const trop = Object.keys(c.sources).slice(0, -30);
        trop.forEach((s) => delete c.sources[s]);
        try { localStorage.setItem(CLE, JSON.stringify({ view, sources: c.sources })); } catch (e) { /* plein : rien de perdu d'important */ }
    }

    function garderVue(view) {
        try { localStorage.setItem(CLE, JSON.stringify({ view, sources: lire().sources })); } catch (e) { /* idem */ }
    }

    function garderPlace(p) {
        try { sessionStorage.setItem(CLE_PLACE, JSON.stringify({ ...p, quand: Date.now(), adresse: location.pathname + location.search })); }
        catch (e) { try { sessionStorage.removeItem(CLE_PLACE); } catch (err) { /* stockage fermé */ } }
    }
    /** Seulement en REVENANT : ouvrir le catalogue doit montrer du neuf. */
    function reprendrePlace(source, tout) {
        const nav = performance.getEntriesByType?.('navigation')[0];
        if (nav?.type !== 'back_forward') return null;
        let p;
        try { p = JSON.parse(sessionStorage.getItem(CLE_PLACE)); } catch (e) { return null; }
        const ok = p && p.adresse === location.pathname + location.search && p.source === source && p.tout === tout
            && Date.now() - p.quand < DUREE && Array.isArray(p.resultats) && p.resultats.length;
        if (!ok) return null;
        // Ce qui revient du stockage est relu champ par champ : seules des
        // valeurs simples passent, rien d'autre n'atteint l'affichage.
        const simple = (v) => (typeof v === 'string' || typeof v === 'number' ? v : undefined);
        const resultats = p.resultats.filter((m) => m && typeof m === 'object' && simple(m.id) !== undefined).map((m) => ({
            id: m.id, title: simple(m.title), cover: simple(m.cover), author: simple(m.author), status: simple(m.status),
            year: simple(m.year), _source: simple(m._source), _sourceName: simple(m._sourceName),
            contentRating: simple(m.contentRating), lastChapter: simple(m.lastChapter), coverThumb: simple(m.coverThumb),
            tags: Array.isArray(m.tags) ? m.tags.filter((t) => typeof t === 'string') : [],
        }));
        return resultats.length ? { ...p, resultats } : null;
    }
    window.MHCatalogueMemoire = { filtres, garder, garderVue, garderPlace, reprendrePlace, vue: () => lire().view };
})();
