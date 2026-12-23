// ============================================================
// eventail.js — des couvertures tenues en main, au bord d'une affiche
// ------------------------------------------------------------
// Partagé par l'accueil d'un compte neuf (UXD-91) et la page d'un auteur
// (UXD-93) : cinq couvertures au plus, celle du milieu donne sa couleur au
// bloc. Sous le minimum demandé, le signe posé par la feuille de style reste.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;

    /**
     * @param {HTMLElement} bloc une `.affiche` qui contient `.eventail`
     * @param {{ cover?: string, coverThumb?: string, id?: string, mangaId?: string }[]} series
     * @param {number} [minimum] en dessous, rien n'est posé
     */
    MH.eventail = function (bloc, series, minimum = 3) {
        const avec = (series || []).filter((s) => s.cover || s.coverThumb);
        // Un nombre impair : il y a toujours une couverture droite, au milieu.
        const lot = avec.slice(0, avec.length > 4 ? 5 : avec.length > 2 ? 3 : 1);
        if (!bloc) return false;
        // Les mêmes couvertures : rien ne bouge, l'éventail ne se rouvre pas.
        const cle = lot.map((s) => s.cover || s.coverThumb).join('|');
        if (cle && bloc.dataset.eventail === cle) return true;
        if (!lot.length || lot.length < minimum) {
            // La dernière série vient de partir : le signe revient.
            if (bloc.dataset.eventail) { delete bloc.dataset.eventail; bloc.querySelector('.eventail').innerHTML = ''; bloc.querySelector(':scope > .decor')?.remove(); }
            return false;
        }
        bloc.dataset.eventail = cle;
        const milieu = (lot.length - 1) / 2;
        const img = (s) => MH.brut(MH.cover(s.cover, s.coverThumb, MH.placeholderCover(s.mangaId || s.id)));
        bloc.querySelector('.eventail').innerHTML = MH.html`${lot.map((s, i) => MH.html`<span class="ev-carte" style="--ev-rang:${i - milieu};--ev-plan:${lot.length - Math.abs(i - milieu)}"><img src="${img(s)}" alt="" data-repli="cacher"></span>`)}`.toString();
        bloc.querySelector(':scope > .decor')?.remove();
        bloc.insertAdjacentHTML('afterbegin', MH.html`<span class="decor" aria-hidden="true"><img src="${img(lot[milieu])}" alt="" data-repli="cacher"></span>`.toString());
        window.MHCouleur?.teinter(bloc, bloc.querySelectorAll('.ev-carte img')[milieu]);
        return true;
    };
})();
