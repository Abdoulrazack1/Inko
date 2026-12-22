// barre-lecteur.js — ce que les barres des lecteurs ont en commun (UXD-27)
//
// Le menu « ⋯ » et l'effacement des barres pendant qu'on lit un texte. Le
// dessin est dans barre-lecteur.css.
(function () {
    'use strict';

    /**
     * Menu « ⋯ » : fermé au clic ailleurs, par Échap, par le retour d'Android,
     * ou après une action (sauf le zoom, qu'on ajuste en plusieurs clics).
     * @param {HTMLElement} btn
     * @param {HTMLElement} pop
     */
    function menu(btn, pop) {
        if (!btn || !pop) return;
        let fermer = () => {};
        const fermerReel = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!pop.hidden) { fermer(); return; }
            pop.hidden = false;
            btn.setAttribute('aria-expanded', 'true');
            fermer = window.MH?.surcouche ? window.MH.surcouche(fermerReel) : fermerReel;
            // DS-05 : le focus entre dans le menu, qui se parcourt aux flèches.
            // Les flèches ne tournent plus la page tant qu'il est ouvert.
            window.MH?.menuClavier?.(pop, btn, () => fermer());
        });
        // En capture : le menu est rangé avant que l'action n'ouvre sa feuille.
        pop.addEventListener('click', (e) => { if (e.target.closest('.reader-pop-item')) fermer(); }, true);
        pop.addEventListener('click', (e) => e.stopPropagation());
        document.addEventListener('click', () => { if (!pop.hidden) fermer(); });
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || pop.hidden) return;
            e.stopImmediatePropagation();
            fermer();
            btn.focus();
        }, true);
    }

    const DESCENTE = 24, REMONTEE = 48, HAUT = 120;

    /**
     * Les barres s'effacent quand on descend dans le texte ; elles reviennent
     * quand on remonte, qu'on touche le centre, qu'on approche la souris du
     * haut ou qu'on y arrive au clavier.
     * @param {{zone: HTMLElement|null, occupe?: () => boolean, tourner?: (sens: number) => boolean}} o
     */
    function effacer({ zone, occupe = () => false, tourner = () => false }) {
        const corps = document.body;
        const barre = document.querySelector('.reader-toolbar');
        if (!zone || !barre) return;
        const auDoigt = !!window.matchMedia?.('(pointer: coarse)').matches;
        const nu = (oui) => {
            if (oui && (occupe() || barre.querySelector('[aria-expanded="true"]') || document.querySelector('.reader-toolbar :focus-visible, .lecteur-pied :focus'))) return;
            if (corps.classList.contains('lecteur-nu') === oui) return;
            corps.classList.toggle('lecteur-nu', oui);
            // La barre d'état d'Android suit celle de l'application.
            if (auDoigt) window.INKO_NATIF?.immersion?.(oui);
        };
        let repere = window.scrollY, avant = repere;
        window.addEventListener('scroll', () => {
            const y = window.scrollY;
            // Le repère suit le dernier changement de sens.
            if ((y > avant) !== (avant > repere)) repere = avant;
            avant = y;
            const fin = y + window.innerHeight >= document.documentElement.scrollHeight - 80;
            if (y < HAUT || fin || y < repere - REMONTEE) nu(false);
            else if (y > repere + DESCENTE) nu(true);
        }, { passive: true });
        zone.addEventListener('click', (e) => {
            // Le geste décide, pas l'appareil : un portable à écran tactile a les deux.
            const doigt = e.pointerType ? e.pointerType !== 'mouse' : auDoigt;
            if (!doigt || e.defaultPrevented || e.target.closest('a, button, input, select, mark, [role="button"]')) return;
            if (!window.getSelection?.().isCollapsed) return;
            const x = e.clientX / window.innerWidth;
            if (x < 0.3 && tourner(-1)) return;
            if (x > 0.7 && tourner(1)) return;
            nu(!corps.classList.contains('lecteur-nu'));
        });
        document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && e.clientY < 60) nu(false); }, { passive: true });
        barre.addEventListener('focusin', () => nu(false));
        window.addEventListener('pagehide', () => { if (auDoigt) window.INKO_NATIF?.immersion?.(false); });
    }

    window.MHBarre = { menu, effacer };
})();
