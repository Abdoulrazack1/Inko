// recherche-sources.js — quelles sources interroger (PAGE-05)
//
// On retient les sources ÉCARTÉES, pas les choisies : une source installée
// demain est interrogée d'office, au lieu de manquer sans un mot.
(function () {
    'use strict';
    const CLE = 'rechercheSansSources';
    function ecartees() {
        let l = window.Storage?.getPref?.(CLE);
        try { l = typeof l === 'string' ? JSON.parse(l) : l; } catch (e) { l = null; }
        return new Set(Array.isArray(l) ? l.map(String) : []);
    }
    /** Jamais de liste vide : tout écarté revient à tout interroger. */
    function retenues(sources) {
        const non = ecartees(), l = sources.filter((s) => !non.has(s.id));
        return l.length ? l : sources;
    }
    /** @returns {boolean} faux si ce serait la dernière source cochée */
    function basculer(sources, id, oui) {
        const non = ecartees();
        if (oui) non.delete(id); else non.add(id);
        if (sources.every((s) => non.has(s.id))) return false;
        window.Storage?.setPref?.(CLE, JSON.stringify([...non]));
        return true;
    }

    let dernieres = [];
    function titre() {
        const n = retenues(dernieres).length, el = document.getElementById('seSourcesTitre'), toutes = n === dernieres.length;
        if (el) el.textContent = toutes ? 'Toutes les sources' : `${n} source${n > 1 ? 's' : ''} sur ${dernieres.length}`;
        document.getElementById('seSources')?.classList.toggle('restreinte', !toutes);
        // UXD-106 : tout reprendre, ou ne garder que la source qu'on lit. En décocher quarante une à une n'était pas un choix.
        const gestes = document.getElementById('seSourcesGestes');
        const ici = dernieres.find((s) => s.id === window.API?.sources?.current);
        if (gestes) gestes.innerHTML = window.MH.html`<button type="button" data-garder="toutes" aria-disabled="${String(toutes)}">Toutes</button>
            ${ici ? window.MH.html`<button type="button" data-garder="ici">${`Seulement ${ici.name || ici.id}`}</button>` : ''}`.toString();
    }
    function garder(ids) {
        window.Storage?.setPref?.(CLE, JSON.stringify(dernieres.filter((s) => !ids.includes(s.id)).map((s) => s.id)));
    }
    /** Le panneau flotte : il se referme dès qu'on fait autre chose. */
    function fermable(bloc) {
        if (bloc.dataset.fermable) return;
        bloc.dataset.fermable = '1';
        document.addEventListener('pointerdown', (e) => { if (bloc.open && !bloc.contains(/** @type {Node} */ (e.target))) bloc.open = false; });
        bloc.addEventListener('focusout', (e) => { if (e.relatedTarget && !bloc.contains(/** @type {Node} */ (e.relatedTarget))) bloc.open = false; });
        bloc.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || !bloc.open) return;
            e.stopPropagation();
            bloc.open = false;
            bloc.querySelector('summary').focus();
        });
    }
    /** Une seule source : rien à choisir, rien à montrer. */
    function peindre(sources, surChange) {
        const bloc = document.getElementById('seSources'), liste = document.getElementById('seSourcesListe');
        if (!bloc || !liste) return;
        dernieres = sources;
        bloc.hidden = sources.length < 2;
        bloc.closest('.se-bar')?.classList.toggle('seule', bloc.hidden);   // la croix et l’image vont au bout
        fermable(bloc);
        const on = new Set(retenues(sources).map((s) => s.id));
        liste.innerHTML = window.MH.html`${sources.map((s) => window.MH.html`<label class="se-source"><input type="checkbox" value="${s.id}" ${on.has(s.id) ? 'checked' : ''}><span>${s.name || s.id}</span></label>`)}`;
        titre();
        liste.onchange = (e) => {
            if (!basculer(sources, e.target.value, e.target.checked)) {
                e.target.checked = true;
                window.MH.toast?.('Garde au moins une source');
                return;
            }
            titre();
            surChange?.();
        };
        document.getElementById('seSourcesGestes').onclick = (e) => {
            const quoi = e.target.closest('[data-garder]')?.dataset.garder;
            if (!quoi || (quoi === 'toutes' && retenues(sources).length === sources.length)) return;
            garder(quoi === 'toutes' ? sources.map((s) => s.id) : [window.API.sources.current]);
            const actives = new Set(retenues(sources).map((s) => s.id));
            liste.querySelectorAll('input').forEach((c) => { c.checked = actives.has(c.value); });
            titre();
            /** @type {HTMLElement} */ (document.querySelector(`#seSourcesGestes [data-garder="${quoi}"]`)).focus();
            surChange?.();
        };
    }
    window.MHRechercheSources = { basculer, peindre, retenues };
})();
