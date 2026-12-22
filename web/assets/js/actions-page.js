// actions-page.js — au téléphone, les actions secondaires d'une page dans « ⋯ » (UXD-33)
//
// Quatre boutons puis un panneau de réglages poussaient le contenu sous le
// premier écran. La page le dit dans son HTML, sans script à elle :
//   data-actions        la rangée de boutons
//   data-second         un bouton secondaire (sa valeur : un autre libellé)
//   data-actions-plus   le bouton « ⋯ » (sa valeur : le titre du menu)
//   data-actions="toujours"   « ⋯ » à toutes les largeurs (un menu à la souris)
//   data-ouvre-panneau  un bouton visible qui montre ce panneau-là
//   data-panneau        un bloc de réglages, ouvert depuis le menu
// coquille.css range `data-second` et `data-panneau` sous 641 px. Le menu
// presse les vrais boutons ; un panneau y vient entier, puis reprend sa place.
(function () {
    'use strict';

    /** Montre `noeud` dans une feuille, et le remet où il était à la fermeture. */
    function ouvrirPanneau(noeud, titre) {
        const place = document.createComment('panneau');
        noeud.before(place);
        window.MH.feuille({ titre, hauteur: 'filtres', contenu: noeud, onFermeture: () => { place.replaceWith(noeud); } });
    }

    function entrees(zone) {
        const boutons = [...zone.querySelectorAll('[data-second]')].filter((b) => !b.hidden && !b.disabled).map((b) => ({
            ico: b.dataset.ico, coche: b.getAttribute('aria-pressed'), act: () => b.click(),
            libelle: b.dataset.second || b.textContent.trim(),
        }));
        const panneaux = [...document.querySelectorAll('main [data-panneau]')].filter((p) => !p.hidden && !document.querySelector(`[data-ouvre-panneau="${p.id}"]`))
            .map((p) => ({ ico: 'gear', coche: null, libelle: p.dataset.panneau, act: () => ouvrirPanneau(p, p.dataset.panneau) }));
        return [...boutons, ...panneaux];
    }

    async function ouvrir(btn) {
        const zone = btn.closest('[data-actions]'), aLaSouris = window.matchMedia('(min-width: 641px)').matches;
        try {
            if (aLaSouris && !window.MH.menuContexte) await window.MH.charger('assets/js/menu-contexte.js');
            if (!aLaSouris && !window.MH.feuille) await window.MH.charger('assets/js/feuille.js');
        } catch (e) { window.MH.toastErreur?.(e); return; }
        if (aLaSouris) {
            const r = btn.getBoundingClientRect();
            window.MH.menuContexte({ x: r.right, y: r.bottom, declencheur: btn, entrees: entrees(zone) });
            return;
        }
        const boite = document.createElement('div');
        boite.className = 'actions-menu';
        boite.setAttribute('role', 'menu');
        const f = window.MH.feuille({ titre: btn.dataset.actionsPlus || 'Actions', hauteur: 'rapide', contenu: boite });
        for (const e of entrees(zone)) {
            const b = document.createElement('button');
            b.type = 'button';
            b.setAttribute('role', e.coche === null ? 'menuitem' : 'menuitemcheckbox');
            if (e.coche !== null) b.setAttribute('aria-checked', e.coche);
            b.innerHTML = MH.html`${MH.brut(MH.icon(e.ico || 'points', 20))}<span>${e.libelle}</span>${e.coche === 'true' ? MH.brut(MH.icon('check', 18)) : ''}`;
            b.addEventListener('click', () => { f.fermer(); e.act(); });
            boite.append(b);
        }
        window.MH.menuClavier?.(boite, null, () => f.fermer());
    }

    document.addEventListener('click', (e) => {
        const btn = /** @type {HTMLElement} */ (e.target).closest?.('[data-actions-plus], [data-ouvre-panneau]');
        if (!btn) return;
        const panneau = document.getElementById(btn.dataset.ouvrePanneau);
        if (panneau) ouvrirPanneau(panneau, panneau.dataset.panneau); else ouvrir(btn);
    });
})();
