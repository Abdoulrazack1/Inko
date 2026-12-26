// ============================================================
// parametres-telephone.js — les Paramètres, dans l'application Android
// ------------------------------------------------------------
// Chargé par parametres.js quand l'app porte sa propre bibliothèque. Ce qui
// n'a de sens que sur un hub disparaît tant qu'aucun PC n'est relié, et chaque
// rubrique concernée finit par une carte « Avec un PC » : ce qu'il apporte en
// plus, et comment le relier (MOB-26).
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    const carte = (id) => document.getElementById(id);

    const appareils = carte('cardAppareils');
    if (appareils) {
        appareils.querySelector('h2').textContent = 'Ce téléphone';
        appareils.querySelector('.sub').textContent = 'Gestes, vibrations et alertes, sur cet appareil seulement.';
    }
    // Les fichiers sont sur le téléphone, avec ou sans PC : la page se garde d'ici.
    if (carte('cardKoreader')) MH.charger('assets/js/koreader-regles.js').then(() => MH.charger('assets/js/koreader-seul.js')).then(() => MH.charger('assets/js/koreader-reglage.js')).catch(() => { /* la carte reste masquée */ });
    if (window.INKO_HUB) return;

    // Un foyer et des sessions : il faut un hub.
    for (const id of ['cardFoyer', 'sessionsCard']) carte(id).hidden = true;
    // « Tout passe par le hub » couperait toutes les sources. Déjà activé, il
    // doit pouvoir se retirer : la carte reste.
    if (!MH.modeStrict?.()) carte('strictCard').hidden = true;
    for (const c of document.querySelectorAll('.set-card[data-avec-pc]')) /** @type {HTMLElement} */ (c).hidden = false;
})();
