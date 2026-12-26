// bibliotheque-rangement.js — les catégories : onglets, choix pour une série, gestion
window.MHBiblio = window.MHBiblio || {};
window.MHBiblio.rangement = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;

    // ── Catégories ─────────────────────────────────────────
    /** Rend le nom choisi, null pour « sans catégorie », undefined si annulé. */
    function choisirCategorie(nb) {
        return new Promise((resoudre) => {
            let rendu = undefined, f = null;
            const corps = document.createElement('div');
            corps.className = 'lib-catpick';
            const cats = categoriesVisibles();
            corps.innerHTML = `
                <p class="lib-catpick-sub">Ranger ${nb} série${nb > 1 ? 's' : ''} dans :</p>
                <div class="lib-catpick-list">
                    ${cats.map(c => `<button type="button" class="lib-catpick-opt" data-v="${MH.esc(c)}">${MH.esc(c)}</button>`).join('')}
                    <button type="button" class="lib-catpick-opt lib-catpick-none" data-none="1">Sans catégorie</button>
                </div>
                <form class="lib-catmgr-add" id="catPickNew">
                    <input type="text" maxlength="60" placeholder="…ou une nouvelle catégorie" aria-label="Nouvelle catégorie">
                    <button type="submit" class="btn btn-primary btn-sm">Créer et ranger</button>
                </form>`;
            const finir = (v) => { rendu = v; f?.fermer?.(); };
            corps.querySelectorAll('.lib-catpick-opt').forEach(b => b.addEventListener('click', () => finir(b.dataset.none ? null : b.dataset.v)));
            corps.querySelector('#catPickNew').addEventListener('submit', (e) => {
                e.preventDefault();
                const champ = e.target.querySelector('input');
                const v = champ.value.trim().replace(/\s+/g, ' ').slice(0, 60);
                if (!v) { MH.champErreur?.(champ, 'Donne un nom à la catégorie'); return; }
                MH.champValide?.(champ);
                finir(v);
            });
            f = MH.feuille({ titre: 'Catégorie', hauteur: 'filtres', contenu: corps, onFermeture: () => resoudre(rendu) });
        });
    }

    /** Toutes les catégories, dans l'ordre choisi par l'utilisateur. */
    function listeCategories() {
        const utilisees = [...new Set(L.favs.map(f => f.category).filter(Boolean))];
        const ordre = L.categoriesPerso.filter(c => c);
        const reste = utilisees.filter(c => !ordre.includes(c)).sort((a, b) => a.localeCompare(b, 'fr'));
        return [...ordre, ...reste];
    }

    /** CPT-10 : celles qu'on voit en ce moment. */
    const categoriesVisibles = () => listeCategories().filter(c => MH.cachees?.voit(c) ?? true);

    function sauverCategories() {
        API.me.saveSettings({ libCategories: L.categoriesPerso }).catch(e => window.MH?.err?.('bibliotheque.js', e));
    }

    function renderCatTabs() {
        const el = document.getElementById('libCats');
        if (!el) return;
        const cats = categoriesVisibles();
        if (L.catTab !== '__all' && L.catTab !== '__none' && !cats.includes(L.catTab)) L.catTab = '__all';
        const base = L.favsOfKind();
        const n = (pred) => base.filter(pred).length;
        const sansCat = n(f => !f.category);
        // Pas de catégorie du tout : les onglets n'ont rien à ranger.
        if (!cats.length) {
            el.textContent = '';   // « Gérer les catégories… » est dans le menu « Actions »
            return;
        }
        const cachee = (val) => MH.cachees?.estCachee(val) ? `<span class="lib-cat-cachee" title="Catégorie cachée" aria-label="(cachée)">${MH.icon?.('lock', 12) || ''}</span>` : '';
        const tab = (val, label, count) => `<button type="button" role="tab" class="lib-cat${L.catTab === val ? ' on' : ''}" aria-selected="${L.catTab === val}" data-cat="${MH.esc(val)}">${cachee(val)}${MH.esc(label)}<span class="cnt">${count}</span></button>`;
        // A11Y : une liste d'onglets ne contient que des onglets. Le bouton
        // « Gérer » vit à côté, hors du tablist (display: contents garde la
        // mise en page d'origine).
        el.innerHTML = '<div class="lib-cats-onglets" role="tablist" aria-label="Catégories">'
            + tab('__all', 'Tout', base.length)
            + cats.map(c => tab(c, c, n(f => f.category === c))).join('')
            + (sansCat && sansCat !== base.length ? tab('__none', 'Sans catégorie', sansCat) : '')
            + '</div>'
            + `<button type="button" class="lib-cat-edit" id="libCatEdit" title="Gérer les catégories" aria-label="Gérer les catégories">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>`;
        el.querySelectorAll('[data-cat]').forEach(b => b.addEventListener('click', () => {
            L.catTab = b.dataset.cat;
            try { window.Storage?.setPref?.('libCatTab', L.catTab); } catch (e) { /* stockage indisponible */ }
            L.suivreCategorie();
            renderCatTabs(); L.render();
        }));
        el.querySelector('#libCatEdit')?.addEventListener('click', ouvrirGestionCategories);
        el.querySelector('.lib-cat.on')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }

    // Une fenêtre qu'on ouvre rarement : son fichier n'arrive qu'avec elle.
    let gestion = null;
    const ouvrirGestionCategories = () => MH.charger('assets/js/bibliotheque-categories-gestion.js').then(() => {
        gestion = gestion || window.MHBiblio.gestionCategories(L, { categoriesVisibles, listeCategories, renderCatTabs, sauverCategories });
        gestion.ouvrirGestionCategories();
    }).catch((e) => MH.toastErreur(e));

    return { choisirCategorie, listeCategories, ouvrirGestionCategories, renderCatTabs, sauverCategories };
};
