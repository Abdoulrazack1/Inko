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
        const n = retenues(dernieres).length, el = document.getElementById('seSourcesTitre');
        if (el) el.textContent = n === dernieres.length ? 'Toutes les sources' : `${n} source${n > 1 ? 's' : ''} sur ${dernieres.length}`;
    }
    /** Une seule source : rien à choisir, rien à montrer. */
    function peindre(sources, surChange) {
        const bloc = document.getElementById('seSources'), liste = document.getElementById('seSourcesListe');
        if (!bloc || !liste) return;
        dernieres = sources;
        bloc.hidden = sources.length < 2;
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
    }
    window.MHRechercheSources = { basculer, peindre, retenues };
})();
