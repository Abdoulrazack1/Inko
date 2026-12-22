// bibliotheque-mobile.js — UXD-14 : au téléphone, le contenu d'abord
//
// La barre d'outils prenait cinq rangées avant la première couverture. Sous
// 840 px (là où la navigation passe en bas) il en reste une : la recherche,
// « Trier et filtrer » et « ⋯ », qui s'ouvrent en feuille. Les mêmes éléments
// sont DÉPLACÉS, pas recopiés : leurs écouteurs et leur état les suivent, et
// ils reprennent leur place quand l'écran s'élargit.
(function () {
    'use strict';
    const el = (id) => document.getElementById(id);
    const bouton = el('btnLibFilters'), panneau = el('libFilterPanel'), menu = el('libMoreMenu');
    if (!bouton || !panneau || !menu || !window.matchMedia) return;

    const REGLAGES = [['libSort', 'Trier'], ['libGroup', 'Regrouper'], ['libViewToggle', 'Affichage']];
    const choisir = el('btnLibSelect');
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
        deplacer(choisir, menu, menu.firstChild);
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

    // ── En feuille ───────────────────────────────────────────
    const etroit = window.matchMedia('(max-width: 839px)');
    let ouverte = null;
    /** Au téléphone, `pop` s'ouvre dans une feuille. Sinon : faux, et la page s'en charge. */
    function ouvrir(pop, btn) {
        if (!etroit.matches || !window.MH?.feuille) return false;
        const place = document.createComment(''), role = pop.getAttribute('role'), filtres = pop === panneau;
        pop.replaceWith(place);
        if (filtres) pop.removeAttribute('role');   // la feuille est déjà le dialogue
        pop.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
        ouverte = window.MH.feuille({
            titre: pop.getAttribute('aria-label'), hauteur: 'filtres', contenu: pop,
            actions: filtres ? [{ libelle: 'Voir les séries', principal: true, onClick: ({ fermer }) => fermer() }] : [],
            onFermeture() {
                ouverte = null;
                pop.hidden = true;
                pop.setAttribute('role', role);
                place.replaceWith(pop);
                btn.setAttribute('aria-expanded', 'false');
            },
        });
        return true;
    }
    // Avant l'action elle-même : elle ouvre souvent une autre feuille.
    menu.addEventListener('click', (e) => { if (/** @type {HTMLElement} */ (e.target).closest('.lib-menu-item')) ouverte?.fermer(); }, true);
    window.MHBiblioMobile = { ouvrir };

    if (etroit.matches) serrer();
    etroit.addEventListener?.('change', () => { ouverte?.fermer(); if (etroit.matches) serrer(); else etaler(); });
})();
