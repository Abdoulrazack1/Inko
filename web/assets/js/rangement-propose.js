// rangement-propose.js — un rangement proposé, jamais imposé (BIB-22)
//
// Les genres des séries ne sont pas gardés en base : on les demande à la
// source, série par série, au moment où la personne le demande (pas avant :
// cent requêtes pour une fonction qu'on n'utilise pas, ce serait du gâchis).
//
// Deux sortes de propositions :
//   · les HABITUDES : si la plupart des séries d'une catégorie partagent un
//     genre, une série non rangée de ce genre est proposée pour elle ;
//   · les GENRES : sinon, les séries non rangées qui partagent un genre
//     forment une nouvelle catégorie, à partir de trois.
// Chaque proposition se coche ou se décoche. Rien ne bouge sans « Ranger ».
(function () {
    'use strict';
    if (window.MHRangement) return;
    const MIN_GROUPE = 3, MAX_SERIES = 80, EN_PARALLELE = 3;

    const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const joli = (s) => { const t = String(s || '').trim(); return t ? t[0].toUpperCase() + t.slice(1) : t; };

    /** Les noms de genres d'une œuvre, quelle que soit la forme que la source leur donne. */
    function genresDe(m) {
        const brut = [...(m?.tags || []), ...(m?.genres || [])];
        const vus = new Set(), out = [];
        for (const g of brut) {
            const nom = (typeof g === 'string' ? g : g?.name || g?.nom || '').trim();
            if (nom && !vus.has(norm(nom))) { vus.add(norm(nom)); out.push(nom); }
        }
        return out;
    }

    /**
     * Genre → catégorie, appris des séries déjà rangées : le genre que portent
     * au moins la moitié des séries d'une catégorie (deux au moins).
     */
    function habitudes(rangees) {
        const parCat = new Map();
        for (const s of rangees) {
            if (!s.categorie) continue;
            if (!parCat.has(s.categorie)) parCat.set(s.categorie, []);
            parCat.get(s.categorie).push(s.genres || []);
        }
        const out = new Map();
        for (const [cat, listes] of parCat) {
            if (listes.length < 2) continue;
            const compte = new Map();
            for (const l of listes) for (const g of new Set(l.map(norm))) compte.set(g, (compte.get(g) || 0) + 1);
            const [g, n] = [...compte].sort((a, b) => b[1] - a[1])[0] || [];
            if (g && n >= 2 && n * 2 >= listes.length && !out.has(g)) out.set(g, cat);
        }
        return out;
    }

    /**
     * Les propositions : [{ categorie, existe, series: [mangaId], genre }].
     * Une série n'apparaît que dans une proposition.
     */
    function proposer(nonRangees, rangees, { categories = [], min = MIN_GROUPE } = {}) {
        const appris = habitudes(rangees);
        const existantes = new Map(categories.map((c) => [norm(c), c]));
        const props = new Map();
        const ajouter = (cat, existe, genre, id) => {
            if (!props.has(cat)) props.set(cat, { categorie: cat, existe, genre, series: [] });
            props.get(cat).series.push(id);
        };
        const restent = [];
        for (const s of nonRangees) {
            const g = (s.genres || []).map(norm);
            const cible = g.map((x) => appris.get(x) || existantes.get(x)).find(Boolean);
            if (cible) ajouter(cible, true, null, s.mangaId);
            else if (g.length) restent.push(s);
        }
        // Les genres les plus partagés d'abord : « Action » avant « Cuisine ».
        const compte = new Map();
        for (const s of restent) for (const g of new Set(s.genres.map(norm))) compte.set(g, (compte.get(g) || 0) + 1);
        const nomDe = new Map();
        for (const s of restent) for (const g of s.genres) if (!nomDe.has(norm(g))) nomDe.set(norm(g), joli(g));
        for (const s of restent) {
            const g = [...new Set(s.genres.map(norm))].sort((a, b) => compte.get(b) - compte.get(a) || a.localeCompare(b))[0];
            if (compte.get(g) >= min) ajouter(nomDe.get(g), false, nomDe.get(g), s.mangaId);
        }
        return [...props.values()].filter((p) => p.existe || p.series.length >= min)
            .sort((a, b) => (b.existe - a.existe) || b.series.length - a.series.length);
    }

    /** Les genres de chaque série : ceux déjà connus, sinon la source, trois à la fois, MAX_SERIES requêtes au plus. */
    async function chargerGenres(favs, surAvance) {
        const out = new Map();
        // Les fiches déjà ouvertes ont laissé leurs genres sur l'appareil
        // (`inko_tags_series`, api.js) : pas besoin de redemander.
        let connus = {};
        try { connus = JSON.parse(localStorage.getItem('inko_tags_series') || '{}') || {}; } catch (e) { /* illisible : on redemande */ }
        const liste = [];
        for (const f of favs.filter((x) => x.source && x.mangaId)) {
            const k = connus[`${f.source}|${f.mangaId}`];
            if (Array.isArray(k) && k.length) out.set(f.mangaId, genresDe({ tags: k }));
            else if (liste.length < MAX_SERIES) liste.push(f);
        }
        let i = 0, fait = 0;
        const ouvrier = async () => {
            while (i < liste.length) {
                const f = liste[i++];
                try { out.set(f.mangaId, genresDe(await window.API.mangas.getFrom(f.source, f.mangaId))); }
                catch (e) { window.MH?.err?.('rangement', e); }
                surAvance?.(++fait, liste.length);
            }
        };
        await Promise.all(Array.from({ length: EN_PARALLELE }, ouvrier));
        return out;
    }

    /**
     * Ouvre la feuille. `appliquer(categorie, ids)` range réellement ;
     * `termine()` est appelé après.
     */
    async function ouvrir({ favs, categories, appliquer, termine }) {
        const MH = window.MH;
        if (!MH.feuille) await MH.charger('assets/js/feuille.js');
        const corps = document.createElement('div');
        corps.className = 'rangement-propose';
        corps.innerHTML = '<p class="rangement-etat" role="status">Je regarde les genres de tes séries…</p>';
        let props = [];
        const f = MH.feuille({ titre: 'Rangement proposé', hauteur: 'filtres', contenu: corps,
            actions: [
                { libelle: 'Annuler', onClick: (x) => x?.fermer?.() },
                { libelle: 'Ranger la sélection', principal: true, onClick: async (x) => {
                    const choisies = [...corps.querySelectorAll('input[data-i]:checked')].map((c) => props[Number(c.dataset.i)]);
                    if (!choisies.length) { MH.toast?.('Rien de coché'); return; }
                    let n = 0;
                    for (const p of choisies) {
                        try { await appliquer(p.categorie, p.series); n += p.series.length; }
                        catch (e) { MH.toastErreur?.(e); }
                    }
                    x?.fermer?.();
                    if (n) MH.toast?.(`${n} série${n > 1 ? 's' : ''} rangée${n > 1 ? 's' : ''}`);
                    termine?.();
                } },
            ] });
        const etat = corps.querySelector('.rangement-etat');
        const nonRangees = favs.filter((x) => !x.category);
        if (!nonRangees.length) { etat.textContent = 'Toutes tes séries ont déjà une catégorie.'; return f; }
        // Les séries rangées servent à apprendre les habitudes : on en lit
        // quelques-unes par catégorie, pas toutes.
        const parCat = new Map();
        for (const x of favs) if (x.category) { const l = parCat.get(x.category) || []; if (l.length < 6) l.push(x); parCat.set(x.category, l); }
        const echantillon = [...parCat.values()].flat();
        const aLire = [...nonRangees.slice(0, MAX_SERIES - Math.min(echantillon.length, 30)), ...echantillon.slice(0, 30)];
        const genres = await chargerGenres(aLire, (a, t) => { etat.textContent = `Je regarde les genres de tes séries… ${a} sur ${t}`; });
        const avec = (l) => l.filter((x) => genres.has(x.mangaId)).map((x) => ({ mangaId: x.mangaId, categorie: x.category, genres: genres.get(x.mangaId) }));
        props = proposer(avec(nonRangees), avec(echantillon), { categories });
        if (!props.length) { etat.textContent = 'Pas assez de genres en commun pour proposer un rangement.'; return f; }
        const titre = (id) => favs.find((x) => x.mangaId === id)?.title || id;
        etat.textContent = `${props.length} proposition${props.length > 1 ? 's' : ''}. Décoche ce qui ne te va pas.`;
        const ul = document.createElement('ul');
        ul.className = 'rangement-liste';
        props.forEach((p, i) => {
            const li = document.createElement('li');
            li.innerHTML = MH.html`<label class="rangement-choix">
                <input type="checkbox" data-i="${i}" checked>
                <span class="rangement-nom">${p.categorie}</span>
                <span class="rangement-quoi">${p.existe ? 'catégorie existante' : 'nouvelle catégorie'} · ${p.series.length} série${p.series.length > 1 ? 's' : ''}</span>
            </label>
            <p class="rangement-titres">${p.series.slice(0, 6).map(titre).join(', ')}${p.series.length > 6 ? '…' : ''}</p>`.toString();
            ul.append(li);
        });
        corps.append(ul);
        return f;
    }

    window.MHRangement = { genresDe, habitudes, proposer, chargerGenres, ouvrir, MIN_GROUPE, MAX_SERIES };
})();
