// bibliotheque-mobile.js — UXD-14 : au téléphone, le contenu d'abord
//
// La barre d'outils prenait cinq rangées avant la première couverture. Sous
// 640 px il en reste une : la recherche, « Trier et filtrer » et « ⋯ ». Les
// mêmes éléments sont DÉPLACÉS, pas recopiés : leurs écouteurs et leur état
// les suivent, et ils reprennent leur place quand l'écran s'élargit.
(function () {
    'use strict';
    const el = (id) => document.getElementById(id);
    const bouton = el('btnLibFilters'), panneau = el('libFilterPanel'), menu = el('libMoreMenu');
    if (!bouton || !panneau || !menu || !window.matchMedia) return;

    const REGLAGES = [['libSort', 'Trier'], ['libGroup', 'Regrouper'], ['libViewToggle', 'Affichage']];
    const choisir = el('btnLibSelect'), verifier = el('btnLibRefresh')?.closest('.lib-maj');
    const reperes = new Map();   // élément déplacé → repère laissé à sa place
    let groupes = [];

    function deplacer(noeud, vers, avant) {
        if (!noeud) return;
        const repere = document.createComment('');
        noeud.replaceWith(repere);
        reperes.set(noeud, repere);
        vers.insertBefore(noeud, avant || null);
    }
    function nommer(texte) {
        bouton.setAttribute('aria-label', texte);
        panneau.setAttribute('aria-label', texte);
    }

    function serrer() {
        const premier = panneau.firstChild;
        groupes = REGLAGES.map(([id, nom]) => {
            const groupe = document.createElement('div');
            groupe.className = 'lib-filter-group';
            const titre = document.createElement('div');
            titre.className = 'lib-filter-label';
            titre.textContent = nom;
            groupe.append(titre);
            panneau.insertBefore(groupe, premier);
            deplacer(el(id), groupe);
            return groupe;
        });
        const tete = menu.firstChild;
        deplacer(verifier, menu, tete);
        deplacer(choisir, menu, tete);
        choisir?.classList.add('lib-menu-item');
        nommer('Trier et filtrer');
    }
    function etaler() {
        reperes.forEach((repere, noeud) => repere.replaceWith(noeud));
        reperes.clear();
        groupes.forEach((g) => g.remove());
        choisir?.classList.remove('lib-menu-item');
        bouton.removeAttribute('aria-label');
        panneau.setAttribute('aria-label', 'Filtres');
    }

    const etroit = window.matchMedia('(max-width: 640px)');
    if (etroit.matches) serrer();
    etroit.addEventListener?.('change', () => (etroit.matches ? serrer() : etaler()));
})();
