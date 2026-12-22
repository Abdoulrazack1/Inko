// ============================================================
// motion.js — l'arrivée des cartes dans une grille (UXD-07)
// ------------------------------------------------------------
// Une grille qui se remplit monte en fondu, carte après carte, au lieu
// d'apparaître d'un bloc. Le navigateur anime seul (Web Animations) : rien
// n'est écrit dans le style des cartes. Une carte est donc visible par défaut,
// et le reste si ce fichier manque, si une erreur survient ou si l'onglet est
// en arrière-plan. Avec GSAP, elle était cachée d'abord, montrée ensuite.
//
// Durées et courbe : celles du système (`--transition2`, `--ease-out`).
(function () {
    'use strict';
    const GRILLES = '#resultsGrid, #libraryGrid, #latestRow, #favsGrid, .manga-grid, .card-grid, .results-grid, .up-couvs, .ad-cards, .st-cards';
    const CARTES = '.manga-card, .lib2-card, .up-couvs > li, .ad-card, .st-card';
    const PAR_VAGUE = 24;      // au-delà, on est hors de l'écran
    const ECART = 22;          // ms entre deux cartes
    const ETAPES = [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }];
    const auDoigt = () => !!window.matchMedia?.('(pointer: coarse)').matches;

    function animer(cartes) {
        if (window.MH?.mouvementReduit?.() || !Element.prototype.animate) return;
        cartes.forEach((c, i) => c.animate(ETAPES, {
            duration: 280, delay: i * ECART, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'backwards',
        }));
    }

    // Les cartes suivantes, quand le défilement les amène. À la souris
    // seulement : au doigt, rien ne doit se calculer pendant un défilement.
    let veille = null;
    function veiller(cartes) {
        if (!('IntersectionObserver' in window) || auDoigt()) return;
        veille = veille || new IntersectionObserver((entrees, obs) => {
            const vues = entrees.filter((e) => e.isIntersecting).map((e) => e.target);
            vues.forEach((c) => obs.unobserve(c));
            animer(vues);
        });
        cartes.forEach((c) => veille.observe(c));
    }

    const connues = new WeakSet();
    function reveler(racine) {
        const neuves = [...racine.querySelectorAll(CARTES)].filter((c) => !connues.has(c));
        if (!neuves.length) return;
        neuves.forEach((c) => connues.add(c));
        // Une seule lecture de mise en page, avant toute écriture.
        const bas = window.innerHeight;
        const visibles = new Set(neuves.slice(0, PAR_VAGUE).filter((c) => c.getBoundingClientRect().top < bas));
        animer([...visibles]);
        veiller(neuves.filter((c) => !visibles.has(c)));
    }

    function demarrer() {
        document.querySelectorAll(GRILLES).forEach((grille) => {
            reveler(grille);
            // En microtâche, donc avant que la carte neuve soit peinte.
            new MutationObserver(() => reveler(grille)).observe(grille, { childList: true });
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer);
    else demarrer();
})();
