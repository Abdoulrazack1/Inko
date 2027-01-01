// introuvable.js — la page 404 (HUB-04) : proposer de chercher ce que l'adresse disait, et revenir.
(function () {
    'use strict';
    const champ = document.getElementById('introQ'), retour = document.getElementById('introRetour');
    // « /serie/one-piece » : le dernier morceau est souvent le titre cherché.
    try {
        const mots = decodeURIComponent(location.pathname.split('/').filter(Boolean).pop() || '')
            .replace(/\.\w+$/, '').replace(/[-_+]+/g, ' ').trim();
        if (/[a-zà-ÿ]{3}/i.test(mots) && mots.length <= 80) champ.value = mots;
    } catch (e) { /* adresse mal encodée : champ vide */ }
    // Seulement si l'on vient d'Inko : ailleurs, « précédente » sortirait de l'app.
    if (document.referrer && new URL(document.referrer).origin === location.origin && history.length > 1) {
        retour.hidden = false;
        retour.addEventListener('click', () => history.back());
    }
})();

// Application Windows : la fenêtre est sans cadre, la page dessine sa barre (barre-fenetre.js).
if (window.__TAURI__) {
    const barre = document.createElement('script');
    barre.src = '/assets/js/barre-fenetre.js';
    document.head.append(barre);
}
