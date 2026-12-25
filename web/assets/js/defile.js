// ============================================================
// defile.js — une rangée qui défile, à la souris aussi
// ------------------------------------------------------------
// Windows dessine un ascenseur de 17 px : sur une rangée de puces, il
// passait par-dessus. Il disparaît (catalogue.css, `.defile-cadre`), donc la
// rangée dit autrement qu'il y a une suite : un bord fondu, une flèche de
// chaque côté, et la molette. Au clavier, Tab fait déjà défiler.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;

    const suivies = new WeakMap();   // rangée → relire ses bords

    /** @param {HTMLElement} rangee l'élément qui défile, posé dans un `.defile-cadre` */
    MH.defile = function (rangee) {
        const cadre = rangee?.parentElement;
        if (!cadre?.classList.contains('defile-cadre')) return;
        if (suivies.has(rangee)) { suivies.get(rangee)(); return; }

        const fleche = (sens, nom) => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = `defile-fleche defile-fleche--${nom}`;
            b.tabIndex = -1; b.setAttribute('aria-hidden', 'true');
            b.innerHTML = MH.icon('chevron', 16);
            b.addEventListener('click', () => rangee.scrollBy({ left: sens * rangee.clientWidth * .7, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
            cadre.append(b);
        };
        fleche(-1, 'avant'); fleche(1, 'apres');

        const dire = () => {
            const reste = rangee.scrollWidth - rangee.clientWidth;
            cadre.classList.toggle('a-avant', reste > 1 && rangee.scrollLeft > 1);
            cadre.classList.toggle('a-apres', reste > 1 && rangee.scrollLeft < reste - 1);
        };
        suivies.set(rangee, dire);
        rangee.addEventListener('scroll', dire, { passive: true });
        // La molette descend la page dès que la rangée est au bout.
        rangee.addEventListener('wheel', (ev) => {
            if (ev.ctrlKey || ev.shiftKey || Math.abs(ev.deltaY) <= Math.abs(ev.deltaX)) return;
            const avant = rangee.scrollLeft;
            rangee.scrollLeft += ev.deltaMode === 1 ? ev.deltaY * 32 : ev.deltaY;
            if (rangee.scrollLeft !== avant) ev.preventDefault();
        }, { passive: false });
        if (window.ResizeObserver) new ResizeObserver(dire).observe(rangee);
        dire();
    };
})();
