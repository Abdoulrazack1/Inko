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
        // Une Map, et non l'objet : le nom de la source n'y devient jamais une propriété.
        const sources = new Map(Object.entries(lire().sources));
        sources.delete(source);                     // la plus récente en dernier
        sources.set(source, propre(f));
        const garde = [...sources].slice(-30);
        try { localStorage.setItem(CLE, JSON.stringify({ view, sources: Object.fromEntries(garde) })); } catch (e) { /* plein : rien de perdu d'important */ }
    }

    function garderVue(view) {
        try { localStorage.setItem(CLE, JSON.stringify({ view, sources: lire().sources })); } catch (e) { /* idem */ }
    }

    // Les filtres que montrait chaque source (« * » : toutes à la fois). Posés
    // avant le premier affichage, ils évitent que la rangée passe de deux
    // lignes à une pendant que le hub répond.
    const CLE_FILTRES = 'inko_catalogue_filtres';
    function lireMontres() {
        try { return new Map(Object.entries(JSON.parse(localStorage.getItem(CLE_FILTRES)) || {})); } catch (e) { return new Map(); }
    }
    function montres(source) {
        const l = lireMontres().get(source);
        return Array.isArray(l) ? l.map(String) : null;
    }
    function garderMontres(source, groupes) {
        const m = lireMontres();
        m.delete(source); m.set(source, groupes);
        try { localStorage.setItem(CLE_FILTRES, JSON.stringify(Object.fromEntries([...m].slice(-30)))); } catch (e) { /* plein : la rangée attendra la réponse */ }
    }

    // La place est rangée SOUS l'adresse de la page (dans le nom de la clé) :
    // elle ne vaut que pour cette adresse, et rien de l'adresse n'est relu.
    const clePlace = () => `${CLE_PLACE}:${location.pathname}${location.search}`;
    function oublierPlaces() {
        try {
            for (let i = sessionStorage.length - 1; i >= 0; i--) {
                const k = sessionStorage.key(i);
                if (k === CLE_PLACE || k?.startsWith(CLE_PLACE + ':')) sessionStorage.removeItem(k);
            }
        } catch (e) { /* stockage fermé */ }
    }
    function garderPlace(p) {
        oublierPlaces();
        try { sessionStorage.setItem(clePlace(), JSON.stringify({ ...p, quand: Date.now() })); }
        catch (e) { oublierPlaces(); }
    }
    /** Seulement en REVENANT : ouvrir le catalogue doit montrer du neuf. */
    function reprendrePlace(source, tout) {
        const nav = performance.getEntriesByType?.('navigation')[0];
        if (nav?.type !== 'back_forward') return null;
        let p;
        try { p = JSON.parse(sessionStorage.getItem(clePlace())); } catch (e) { return null; }
        const ok = p && p.source === source && p.tout === tout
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
        if (!resultats.length) return null;
        // Les nombres aussi sont relus : seul un nombre fini revient.
        const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
        const ancre = p.ancre && typeof p.ancre === 'object' ? { i: n(p.ancre.i), haut: n(p.ancre.haut) } : null;
        return { source, tout, resultats, total: n(p.total), page: Math.max(1, n(p.page)), charges: n(p.charges),
            decalage: n(p.decalage), reste: p.reste === true, tete: p.tete === true, y: n(p.y), ancre };
    }
    window.MHCatalogueMemoire = { filtres, garder, garderVue, garderPlace, reprendrePlace, montres, garderMontres, vue: () => lire().view };
})();
