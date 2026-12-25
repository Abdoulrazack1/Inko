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
    /** Quand il n'y a aucun livre à montrer : cinq œuvres anciennes (UXD-131). */
    MH.oeuvresAnciennes = ['planche-guerrier', 'prunier', 'vague', 'oies', 'planche-lecteurs'].map((nom) => ({ id: nom, cover: `/assets/img/scenes/${nom}.webp` }));

    /**
     * @param {HTMLElement} bloc une `.affiche` qui contient `.eventail`
     * @param {{ cover?: string, coverThumb?: string, id?: string, mangaId?: string, href?: string, title?: string }[]} series une `href` rend la couverture cliquable
     * @param {number} [minimum] en dessous, rien n'est posé
     */
    MH.eventail = function (bloc, series, minimum = 3) {
        const avec = (series || []).filter((s) => s.cover || s.coverThumb);
        // Un nombre impair : il y a toujours une couverture droite, au milieu.
        const lot = avec.slice(0, avec.length > 4 ? 5 : avec.length > 2 ? 3 : 1);
        if (!bloc) return false;
        // Les mêmes couvertures : rien ne bouge, l'éventail ne se rouvre pas.
        const cle = lot.map((s) => `${s.cover || s.coverThumb} ${s.href || ''}`).join('|');
        if (cle && bloc.dataset.eventail === cle) return true;
        if (!lot.length || lot.length < minimum) {
            // La dernière série vient de partir : le signe revient.
            if (bloc.dataset.eventail) { delete bloc.dataset.eventail; bloc.querySelector('.eventail').innerHTML = ''; bloc.querySelector(':scope > .decor')?.remove(); }
            return false;
        }
        bloc.dataset.eventail = cle;
        const milieu = (lot.length - 1) / 2;
        const img = (s) => MH.brut(MH.cover(s.cover, s.coverThumb, MH.placeholderCover(s.mangaId || s.id)));
const carte = (s, i) => {
            const rang = i - milieu, plan = lot.length - Math.abs(rang);
            const image = MH.html`<img src="${img(s)}" alt="" data-repli="cacher">`;
            // Le bloc est caché aux lecteurs d'écran : le même geste existe à côté, en toutes lettres.
            return s.href ? MH.html`<a class="ev-carte" href="${s.href}" title="${s.title || ''}" tabindex="-1" style="--ev-rang:${rang};--ev-plan:${plan}">${image}</a>` : MH.html`<span class="ev-carte" style="--ev-rang:${rang};--ev-plan:${plan}">${image}</span>`;
        };
        bloc.querySelector('.eventail').innerHTML = MH.html`${lot.map(carte)}`.toString();
        bloc.querySelector(':scope > .decor')?.remove();
        bloc.insertAdjacentHTML('afterbegin', MH.html`<span class="decor" aria-hidden="true"><img src="${img(lot[milieu])}" alt="" data-repli="cacher"></span>`.toString());
        window.MHCouleur?.teinter(bloc, bloc.querySelectorAll('.ev-carte img')[milieu]);
        return true;
    };
})();
