// ============================================================
// vibrations.js — ce que la main sent, au téléphone (UXD-17)
// ------------------------------------------------------------
// Cinq secousses, toujours les mêmes pour la même chose :
//
//   selection       un choix change (case, liste, étoile)
//   cran            une feuille ou une page atteint un palier
//   leger           un geste est reconnu (appui long, tirer pour actualiser)
//   succes          une action est partie (marquer lu, ajouter)
//   avertissement   une question grave s'ouvre
//   erreur          une action a échoué
//
// Tout passe par MH.vibrer : c'est là que le réglage « Vibrations » coupe
// tout, et nulle part ailleurs. Dans l'application Android, natif.js donne les
// motifs du système ; sur le site, le navigateur n'en connaît que la durée.
//
// Chargé par global.js là où il n'y a pas de souris.
(function () {
    'use strict';
    if (!window.matchMedia || !matchMedia('(hover: none)').matches) return;

    /** Le repli du site : des durées, ou [vibre, pause, vibre]. */
    const DUREES = { selection: 8, cran: 10, leger: 15, lourd: 25, succes: 25, avertissement: [15, 60, 15], erreur: [20, 50, 20, 50, 20] };
    let derniere = -1e3;

    window.MH.vibrer = function (genre) {
        if (window.Storage?.getPref?.('vibrations') === 'off') return;
        // Deux secousses collées n'en font qu'une, floue : la première gagne,
        // sauf si la seconde annonce un échec.
        const t = performance.now();
        if (t - derniere < 60 && genre !== 'erreur') return;
        derniere = t;
        try {
            if (window.INKO_NATIF?.vibrer) window.INKO_NATIF.vibrer(genre);
            else navigator.vibrate?.(DUREES[genre] || DUREES.leger);
        } catch (e) { /* refusée : sans importance */ }
    };

    // Un choix fait au doigt. `isTrusted` : le code qui remet un réglage en
    // place émet aussi `change`, et personne n'a rien touché.
    document.addEventListener('change', (e) => {
        const c = /** @type {Element} */ (e.target);
        if (e.isTrusted && c.matches?.('select, input[type="checkbox"], input[type="radio"]')) window.MH.vibrer('selection');
    }, true);
    document.addEventListener('click', (e) => {
        if (e.isTrusted && /** @type {Element} */ (e.target).closest?.('.rate-hit, [role="tab"], [aria-pressed]')) window.MH.vibrer('selection');
    }, true);
})();
