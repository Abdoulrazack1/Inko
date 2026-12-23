// ============================================================
// masquage.js — « Pas intéressé » et genres masqués (DEC-05)
// ------------------------------------------------------------
// Deux listes, gardées sur l'appareil et répliquées au compte :
//   · des œuvres écartées d'un geste (« Pas intéressé ») ;
//   · des genres qu'on ne veut plus voir proposés.
// Elles s'appliquent aux pages qui PROPOSENT : catalogue, recherche, accueil,
// pages de genre et d'auteur, « Du même auteur ». Jamais à la bibliothèque :
// ce qu'on a ajouté soi-même reste là où on l'a mis.
//
// Un genre qu'on demande explicitement (filtre du catalogue, page du genre)
// n'est pas retiré de sa propre liste : on le cherche, on le voit.
// ============================================================
(function () {
    'use strict';
    window.MH = window.MH || {};
    if (window.MH.masquage) return;

    const CLE = 'inko_masquage';
    const MAX_OEUVRES = 500;
    const MAX_GENRES = 100;

    /** Un genre se compare sans casse ni accents : « Comédie » = « comedie ». */
    const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

    function lire() {
        try {
            const d = JSON.parse(localStorage.getItem(CLE) || '{}') || {};
            return {
                oeuvres: Array.isArray(d.oeuvres) ? d.oeuvres.filter((o) => o && o.id) : [],
                genres: Array.isArray(d.genres) ? d.genres.filter((g) => typeof g === 'string' && g.trim()) : [],
            };
        } catch (e) { return { oeuvres: [], genres: [] }; }
    }

    function ecrire(d, { distant = true } = {}) {
        const propre = { oeuvres: d.oeuvres.slice(-MAX_OEUVRES), genres: d.genres.slice(0, MAX_GENRES) };
        try { localStorage.setItem(CLE, JSON.stringify(propre)); } catch (e) { window.MH?.err?.('masquage.js', e); }
        try { window.dispatchEvent(new CustomEvent('masquage:change')); } catch (e) { /* vieux moteur */ }
        if (distant) {
            try {
                if (window.API?.isLoggedIn?.()) {
                    window.API.me.saveSettings({ masquage: propre }).catch((e) => window.MH?.err?.('masquage.js', e));
                }
            } catch (e) { window.MH?.err?.('masquage.js', e); }
        }
        return propre;
    }

    const sourceDe = (m, source) => String(m?._source || m?.source || source || window.API?.sources?.current || '');

    function oeuvreMasquee(source, id) {
        const s = String(source || ''), i = String(id);
        return lire().oeuvres.some((o) => String(o.id) === i && (!o.s || !s || o.s === s));
    }

    function genreMasque(nom) {
        const n = norm(nom);
        return !!n && lire().genres.some((g) => norm(g) === n);
    }

    /** Les noms de genres d'une œuvre, quelle que soit la forme que la source leur donne. */
    function genresDe(m) {
        const brut = [...(m?.tags || []), ...(m?.genres || [])];
        return brut.map((g) => (typeof g === 'string' ? g : g?.name || g?.nom || '')).filter(Boolean);
    }

    /**
     * true si l'œuvre doit disparaître d'une liste de propositions.
     * `sauf` : des genres demandés explicitement, qui ne masquent pas.
     */
    function masque(m, source, { sauf = [] } = {}) {
        if (!m || m.id == null) return false;
        const d = lire();
        if (!d.oeuvres.length && !d.genres.length) return false;
        const s = sourceDe(m, source), i = String(m.id);
        if (d.oeuvres.some((o) => String(o.id) === i && (!o.s || !s || o.s === s))) return true;
        if (!d.genres.length) return false;
        const exempts = new Set(sauf.map(norm));
        const caches = new Set(d.genres.map(norm).filter((g) => !exempts.has(g)));
        return genresDe(m).some((g) => caches.has(norm(g)));
    }

    function filtrer(liste, source, opts) {
        return (liste || []).filter((m) => !masque(m, source, opts));
    }

    function masquerOeuvre({ source, id, titre }) {
        const d = lire();
        const s = String(source || ''), i = String(id);
        d.oeuvres = d.oeuvres.filter((o) => !(String(o.id) === i && (o.s || '') === s));
        d.oeuvres.push({ s, id: i, t: String(titre || '').slice(0, 200) });
        ecrire(d);
    }

    function retablirOeuvre(source, id) {
        const d = lire();
        const s = String(source || ''), i = String(id);
        d.oeuvres = d.oeuvres.filter((o) => !(String(o.id) === i && (!o.s || !s || o.s === s)));
        ecrire(d);
    }

    function masquerGenre(nom) {
        const propre = String(nom || '').trim().slice(0, 80);
        if (!propre || genreMasque(propre)) return;
        const d = lire();
        d.genres.push(propre);
        ecrire(d);
    }

    function retablirGenre(nom) {
        const d = lire();
        const n = norm(nom);
        d.genres = d.genres.filter((g) => norm(g) !== n);
        ecrire(d);
    }

    /** Le compte fait foi au chargement, comme pour les sources désactivées. */
    async function synchroniser() {
        if (!window.API?.isLoggedIn?.() || !window.API.me?.settings) return;
        try {
            const r = (await window.API.me.settings())?.masquage;
            if (!r || typeof r !== 'object') return;
            const distant = { oeuvres: Array.isArray(r.oeuvres) ? r.oeuvres : [], genres: Array.isArray(r.genres) ? r.genres : [] };
            if (JSON.stringify(distant) !== JSON.stringify(lire())) ecrire(distant, { distant: false });
        } catch (e) { /* hors ligne : la liste locale reste valable */ }
    }

    // ── Réglages : la liste, et de quoi la défaire ──────────
    function panneau(zone) {
        if (!zone) return;
        const d = lire();
        const oeuvres = d.oeuvres.slice().reverse();
        const nomSource = (s) => (s && window.MH.sourceName?.(s)) || s || '';
        zone.innerHTML = MH.html`
            <div class="set-row masq-ajout">
                <label class="set-row-label" for="masqGenre">Masquer un genre</label>
                <form class="masq-form" id="masqGenreForm">
                    <input type="text" class="champ" id="masqGenre" maxlength="80" placeholder="ex. Horreur" autocomplete="off">
                    <button type="submit" class="btn btn-secondary">Masquer</button>
                </form>
            </div>
            <h3 class="masq-titre">Genres masqués</h3>
            ${d.genres.length
                ? MH.html`<ul class="masq-genres">${d.genres.map((g) => MH.html`<li>
                    <span>${g}</span>
                    <button type="button" class="masq-x" data-retablir-genre="${g}" aria-label="Ne plus masquer « ${g} »">${MH.brut(MH.icon('fermer', 14))}</button>
                  </li>`)}</ul>`
                : MH.html`<p class="masq-vide">Aucun genre masqué.</p>`}
            <h3 class="masq-titre">Œuvres écartées</h3>
            ${oeuvres.length
                ? MH.html`<ul class="masq-oeuvres">${oeuvres.map((o) => MH.html`<li>
                    <span class="masq-nom">${o.t || o.id}</span>
                    <span class="masq-src">${nomSource(o.s)}</span>
                    <button type="button" class="btn btn-ghost masq-retablir" data-retablir-s="${o.s || ''}" data-retablir-id="${o.id}">Rétablir</button>
                  </li>`)}</ul>`
                : MH.html`<p class="masq-vide">Aucune œuvre écartée. Sur une carte, l’appui long (ou le clic droit) propose « Pas intéressé ».</p>`}`;
        zone.querySelector('#masqGenreForm')?.addEventListener('submit', (e) => {
            e.preventDefault();
            const champ = /** @type {HTMLInputElement} */ (zone.querySelector('#masqGenre'));
            if (!champ.value.trim()) return;
            masquerGenre(champ.value);
            panneau(zone);
            /** @type {HTMLElement|null} */ (zone.querySelector('#masqGenre'))?.focus();
        });
        zone.querySelectorAll('[data-retablir-genre]').forEach((b) => b.addEventListener('click', () => {
            retablirGenre(/** @type {HTMLElement} */ (b).dataset.retablirGenre);
            panneau(zone);
            /** @type {HTMLElement|null} */ (zone.querySelector('#masqGenre'))?.focus();
        }));
        zone.querySelectorAll('[data-retablir-id]').forEach((b) => b.addEventListener('click', () => {
            const el = /** @type {HTMLElement} */ (b);
            retablirOeuvre(el.dataset.retablirS, el.dataset.retablirId);
            panneau(zone);
            /** @type {HTMLElement|null} */ (zone.querySelector('#masqGenre'))?.focus();
        }));
    }

    window.MH.masquage = {
        lire, oeuvreMasquee, genreMasque, masque, filtrer,
        masquerOeuvre, retablirOeuvre, masquerGenre, retablirGenre,
        synchroniser, panneau, norm,
    };

    const zone = document.getElementById('masquageListe');
    if (zone) {
        panneau(zone);
        synchroniser().then(() => panneau(zone));
    } else {
        synchroniser();
    }
})();
