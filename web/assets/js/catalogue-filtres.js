// ============================================================
// catalogue-filtres.js — la rangée de filtres du catalogue (UXD-68)
// ------------------------------------------------------------
// Sur grand écran, les filtres prenaient une colonne entière, à côté de celle
// de la navigation. Ils tiennent maintenant sur une rangée : chaque bouton dit
// ce qu'il filtre déjà, et ouvre ses choix dessous. Un seul est ouvert à la
// fois ; Échap et un clic ailleurs le referment.
//
// Au téléphone, le même bloc est déplacé dans une feuille (catalogue.js,
// `initFeuilleFiltres`) où tout est déplié : ces boutons n'y sont pas montrés.
// ============================================================
(function () {
    'use strict';
    const MARGE = 16;

    /** @param {HTMLElement} rangee */
    function monter(rangee) {
        const ouverte = () => rangee.querySelector('.filter-section.ouvert');
        const bouton = (s) => s.querySelector('.filtre-ouvre');
        function fermer(rendre) {
            const s = ouverte();
            if (!s) return;
            s.classList.remove('ouvert');
            bouton(s).setAttribute('aria-expanded', 'false');
            if (rendre) bouton(s).focus();
        }
        function ouvrir(s) {
            fermer(false);
            const corps = s.querySelector('.filter-corps');
            s.classList.add('ouvert');
            corps.style.left = '0px';
            bouton(s).setAttribute('aria-expanded', 'true');
            // Un choix près du bord droit s'ouvre vers la gauche, sans sortir de la page.
            const trop = corps.getBoundingClientRect().right - (document.documentElement.clientWidth - MARGE);
            if (trop > 0) corps.style.left = `${-Math.ceil(trop)}px`;
            // Chercher un genre se fait au clavier : le champ est prêt.
            corps.querySelector('input[type="search"]')?.focus({ preventScroll: true });
        }
        rangee.addEventListener('click', (e) => {
            const b = e.target.closest('.filtre-ouvre');
            if (!b) return;
            const s = b.closest('.filter-section');
            if (s.classList.contains('ouvert')) fermer(false); else ouvrir(s);
        });
        document.addEventListener('pointerdown', (e) => { const s = ouverte(); if (s && !s.contains(e.target)) fermer(false); });
        document.addEventListener('focusin', (e) => { const s = ouverte(); if (s && !s.contains(e.target)) fermer(false); });
        rangee.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ouverte()) { e.preventDefault(); e.stopPropagation(); fermer(true); } });
    }

    /**
     * Ce que chaque filtre retient, écrit sur son bouton : le nom seul, ou leur nombre.
     * @param {HTMLElement} rangee
     * @param {Record<string, string[]>} noms  par groupe (`data-groupe`)
     */
    function peindre(rangee, noms) {
        for (const s of rangee.querySelectorAll('[data-groupe]')) {
            const l = noms[s.dataset.groupe] || [], b = s.querySelector('.filtre-ouvre b');
            s.classList.toggle('pose', l.length > 0);
            if (b) b.textContent = l.length > 1 ? String(l.length) : l[0] || '';
        }
    }

    window.MHCatFiltres = { monter, peindre };
})();
