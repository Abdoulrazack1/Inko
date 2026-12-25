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
     * @param {{ cover?: string, coverThumb?: string, id?: string, mangaId?: string, href?: string }[]} series une `href` rend la couverture cliquable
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
            return s.href ? MH.html`<a class="ev-carte" href="${s.href}" data-serie="${s.mangaId || s.id}" tabindex="-1" style="--ev-rang:${rang};--ev-plan:${plan}">${image}</a>` : MH.html`<span class="ev-carte" style="--ev-rang:${rang};--ev-plan:${plan}">${image}</span>`;
        };
        bloc.querySelector('.eventail').innerHTML = MH.html`${lot.map(carte)}`.toString();
        bloc.querySelector(':scope > .decor')?.remove();
        bloc.insertAdjacentHTML('afterbegin', MH.html`<span class="decor" aria-hidden="true"><img src="${img(lot[milieu])}" alt="" data-repli="cacher"></span>`.toString());
        window.MHCouleur?.teinter(bloc, bloc.querySelectorAll('.ev-carte img')[milieu]);
        return true;
    };

    /**
     * Le bloc suit la carte survolée : elle passe devant, et donne son décor et
     * sa teinte ; `dire` écrit le reste. Au doigt, un appui montre, le suivant ouvre.
     * @param {HTMLElement} bloc
     * @param {(id: string | null) => boolean} dire null : retour à la carte du milieu ; faux : rien à dire de cette carte
     */
    MH.eventailSuivre = function (bloc, dire) {
        const main = bloc.querySelector('.eventail');
        const cartes = () => /** @type {HTMLElement[]} */ ([...main.querySelectorAll('.ev-carte')]);
        /** @type {HTMLElement | null} */
        let montree = null;
        /** @type {any} */
        let attente = 0;
        /** @type {any} */
        let retour = 0;
        const montrer = (carte) => {
            clearTimeout(attente); clearTimeout(retour);
            const liste = cartes(), milieu = liste[(liste.length - 1) / 2];
            const cible = carte || milieu;
            if (!cible || cible === (montree?.isConnected ? montree : milieu)) return;
            if (!dire(cible === milieu ? null : cible.dataset.serie)) return;
            montree = cible;
            liste.forEach((c) => c.classList.toggle('devant', c === cible && c !== milieu));
            main.classList.toggle('suit', cible !== milieu);
            const image = cible.querySelector('img'), decor = bloc.querySelector(':scope > .decor > img');
            if (decor && image) decor.replaceWith(image.cloneNode());   // une copie : l'image déjà là, sans la redemander
            window.MHCouleur?.teinter(bloc, image);
        };
        // La souris se pose : on montre. Elle traverse en allant vers les boutons : on ne
        // change rien, même lentement.
        let x = 0, y = 0;
        main.addEventListener('pointermove', (ev) => {
            const carte = ev.target.closest('.ev-carte');
            if (ev.pointerType !== 'mouse' || !carte) return;
            const pas = Math.hypot(ev.clientX - x, ev.clientY - y);
            x = ev.clientX; y = ev.clientY;
            if (attente && pas < 3) return;
            clearTimeout(attente);
            attente = setTimeout(() => { attente = 0; montrer(carte); }, 90);
        });
        main.addEventListener('pointerleave', () => { clearTimeout(attente); attente = 0; });
        bloc.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') { clearTimeout(attente); retour = setTimeout(() => montrer(null), 400); } });
        bloc.addEventListener('pointerenter', () => clearTimeout(retour));
        let doigt = false;
        main.addEventListener('pointerdown', (ev) => { doigt = ev.pointerType !== 'mouse'; });
        main.addEventListener('click', (ev) => {
            const carte = ev.target.closest('.ev-carte'), liste = cartes();
            const devant = montree?.isConnected ? montree : liste[(liste.length - 1) / 2];
            if (!doigt || !carte || carte === devant) return;
            ev.preventDefault();
            montrer(carte);
        });
    };
})();
