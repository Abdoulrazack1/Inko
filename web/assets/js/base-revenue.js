// ============================================================
// base-revenue.js — la base du PC était arrêtée, elle revient
// ------------------------------------------------------------
// L'écran d'erreur attendait qu'on appuie sur « Réessayer ». Il sonde
// /api/health tant qu'il est affiché, et rejoue la demande tout seul.
// ============================================================
(function () {
    'use strict';
    const PAS = 4000;
    let guetteurs = [], minuteur = null;

    async function sonder() {
        minuteur = null;
        guetteurs = guetteurs.filter((g) => g.ecran.isConnected);
        if (!guetteurs.length) return;
        if (!document.hidden) {
            const sante = await fetch('/api/health', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
            if (sante?.ok) {
                const prets = guetteurs.filter((g) => g.ecran.isConnected);
                guetteurs = [];
                prets.forEach((g) => g.rejouer());
                return;
            }
        }
        minuteur = setTimeout(sonder, PAS);
    }

    /** @param {HTMLElement} ecran l'état d'erreur affiché @param {() => void} rejouer */
    window.MH.quandLaBaseRevient = function (ecran, rejouer) {
        guetteurs.push({ ecran, rejouer });
        if (!minuteur) minuteur = setTimeout(sonder, PAS);
    };
})();
