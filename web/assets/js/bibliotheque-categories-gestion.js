// bibliotheque-categories-gestion.js — la fenêtre « Catégories » de la bibliothèque
// Chargée par bibliotheque-rangement.js, quand on l'ouvre.
window.MHBiblio = window.MHBiblio || {};
window.MHBiblio.gestionCategories = function (L, rangement) {
    'use strict';
    const MH = window.MH, API = window.API;
    const { categoriesVisibles, listeCategories, renderCatTabs, sauverCategories } = rangement;

    // Créer, renommer, réordonner, supprimer — au même endroit.
    function ouvrirGestionCategories() {
        const corps = document.createElement('div');
        corps.className = 'lib-catmgr';
        let besoinCode = false;   // CPT-10 : on a voulu cacher sans code sur l'appareil
        const peindre = () => {
            const cats = categoriesVisibles();
            const nbCachees = listeCategories().length - cats.length;
            const montrees = MH.cachees?.montrees() && MH.cachees.liste().some(c => listeCategories().includes(c));
            corps.innerHTML = `
                <form class="lib-catmgr-add" id="catAddForm">
                    <input type="text" id="catAddInput" maxlength="60" placeholder="Nouvelle catégorie (ex. Shōnen en cours, Favoris…)" aria-label="Nom de la nouvelle catégorie">
                    <button type="submit" class="btn btn-primary btn-sm">Créer</button>
                </form>
                ${cats.length ? `<ul class="lib-catmgr-list">${cats.map((c, i) => {
                    const nb = L.favs.filter(f => f.category === c).length;
                    return `<li data-i="${i}">
                        <span class="lib-catmgr-poignee" aria-hidden="true" title="Glisser pour ranger">⠿</span>
                        <span class="lib-catmgr-name">${MH.esc(c)}</span>
                        <span class="lib-catmgr-count">${nb} série${nb > 1 ? 's' : ''}</span>
                        <button type="button" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Monter">${MH.icon('haut', 16)}</button>
                        <button type="button" data-act="down" ${i === cats.length - 1 ? 'disabled' : ''} aria-label="Descendre">${MH.icon('chevron', 16)}</button>
                        <button type="button" data-act="rename">Renommer</button>
                        <button type="button" data-act="cacher" aria-pressed="${!!MH.cachees?.estCachee(c)}">${MH.cachees?.estCachee(c) ? 'Ne plus cacher' : 'Cacher'}</button>
                        <button type="button" data-act="delete" class="danger">Supprimer</button>
                    </li>`;
                }).join('')}</ul>
                <label class="lib-catmgr-propre"><input type="checkbox" id="catPropre" ${window.MHCategories?.actif() ? 'checked' : ''}><span>Retenir le tri et l’affichage de chaque catégorie</span></label>` : nbCachees ? '' : '<p class="lib-catmgr-empty">Aucune catégorie pour l’instant. Crée-en une, puis range tes séries avec « Sélectionner ».</p>'}
                ${nbCachees ? `<p class="lib-catmgr-cachees">${MH.esc(String(nbCachees))} catégorie${nbCachees > 1 ? 's' : ''} cachée${nbCachees > 1 ? 's' : ''}. <button type="button" class="btn btn-secondary btn-sm" id="catMontrer">Afficher avec le code</button></p>`
                    : besoinCode ? '<p class="lib-catmgr-cachees" role="status">Pour cacher une catégorie, choisis d’abord un code pour cet appareil. <a class="btn btn-secondary btn-sm" href="parametres.html#cardVerrou">Choisir un code</a></p>'
                    : montrees ? '<p class="lib-catmgr-cachees">Les catégories cachées sont affichées jusqu’au prochain verrouillage. <button type="button" class="btn btn-secondary btn-sm" id="catRecacher">Cacher à nouveau</button></p>' : ''}`;
            // BIB-22 : proposer un rangement d'après les genres, à valider.
            if (L.favs.some(f => !f.category)) {
                const p = document.createElement('p');
                p.className = 'lib-catmgr-proposer';
                p.innerHTML = '<button type="button" class="btn btn-secondary btn-sm" id="catProposer">Proposer un rangement…</button> <span>d’après les genres de tes séries, à valider</span>';
                corps.append(p);
                p.querySelector('#catProposer').addEventListener('click', async () => {
                    feuilleCat?.fermer?.();
                    if (!window.MHRangement) await MH.charger('assets/js/rangement-propose.js');
                    window.MHRangement.ouvrir({
                        favs: L.favs, categories: listeCategories(),
                        appliquer: async (cat, ids) => {
                            await API.me.setCategoryBulk(ids, cat);
                            ids.forEach(id => { const f = L.favs.find(x => x.mangaId === id); if (f) f.category = cat; });
                            if (!L.categoriesPerso.includes(cat)) { L.categoriesPerso.push(cat); sauverCategories(); }
                        },
                        termine: () => { window.Storage?.cacheLibrary?.(L.favs); renderCatTabs(); L.renderFilters(); L.render(); },
                    });
                });
            }
            corps.querySelector('#catAddForm').addEventListener('submit', (e) => {
                e.preventDefault();
                const champCat = corps.querySelector('#catAddInput');
                const v = champCat.value.trim().replace(/\s+/g, ' ').slice(0, 60);
                // Avant : un nom vide ne produisait RIEN. On appuyait sur
                // Entrée, la feuille restait là, et rien n’expliquait pourquoi.
                if (!v) { MH.champErreur?.(champCat, 'Donne un nom à la catégorie'); return; }
                if (listeCategories().includes(v)) { MH.champErreur?.(champCat, 'Cette catégorie existe déjà'); return; }
                MH.champValide?.(champCat);
                L.categoriesPerso = [...listeCategories(), v];
                sauverCategories();
                peindre(); renderCatTabs();
                corps.querySelector('#catAddInput')?.focus();
            });
            const liste = corps.querySelector('.lib-catmgr-list');
            corps.querySelector('#catMontrer')?.addEventListener('click', async () => {
                if (!(await MH.cachees.montrer())) return;
                peindre(); renderCatTabs(); L.renderFilters(); L.render();
            });
            corps.querySelector('#catRecacher')?.addEventListener('click', () => {
                MH.cachees.recacher();
                peindre(); renderCatTabs(); L.renderFilters(); L.render();
            });
            if (liste) window.MHCategories?.glisser(liste, (ordre) => {
                const l = categoriesVisibles();
                L.categoriesPerso = L.avecCachees(ordre.map(i => l[i])); sauverCategories();
                peindre(); renderCatTabs();
            });
            corps.querySelector('#catPropre')?.addEventListener('change', (e) => window.MHCategories?.activer(e.target.checked, L.catTab, { tri: L.tri, vue: L.viewMode }));
            corps.querySelectorAll('li [data-act]').forEach(b => b.addEventListener('click', async () => {
                const cats2 = categoriesVisibles();
                const i = +b.closest('li').dataset.i;
                const c = cats2[i];
                const act = b.dataset.act;
                if (act === 'up' || act === 'down') {
                    const j = act === 'up' ? i - 1 : i + 1;
                    [cats2[i], cats2[j]] = [cats2[j], cats2[i]];
                    L.categoriesPerso = L.avecCachees(cats2); sauverCategories();
                } else if (act === 'cacher') {
                    // Cacher la catégorie qu'on regarde la fait disparaître tout
                    // de suite : on le dit, sinon elle semble supprimée.
                    const cacher = !MH.cachees?.estCachee(c);
                    if (cacher && !MH.cachees?.avecCode()) { besoinCode = true; peindre(); return; }
                    try { await MH.cachees.basculer(c, cacher); } catch (e) { MH.toastErreur?.(e); return; }
                    if (cacher && !MH.cachees.montrees()) MH.toast?.(`« ${c} » est cachée. « Afficher avec le code » la montre.`);
                } else if (act === 'rename') {
                    const nv = await MH.prompt('Renommer la catégorie', { value: c, okText: 'Renommer' });
                    const v = (nv || '').trim().replace(/\s+/g, ' ').slice(0, 60);
                    if (!v || v === c) return;
                    try {
                        await API.me.renameCategory(c, v);
                        L.favs.forEach(f => { if (f.category === c) f.category = v; });
                        L.categoriesPerso = L.avecCachees(cats2.map(x => x === c ? v : x).filter((x, k, a) => a.indexOf(x) === k));
                        sauverCategories();
                        window.MHCategories?.renommer(c, v);
                        MH.cachees?.renommer(c, v);
                        if (L.catTab === c) L.catTab = v;
                    } catch (e) { MH.toastErreur?.(e); return; }
                } else if (act === 'delete') {
                    const nb = L.favs.filter(f => f.category === c).length;
                    const ok = await MH.confirm(nb
                        ? `Supprimer « ${MH.esc(c)} » ? Rien ne quitte ta bibliothèque : ${nb} série(s) simplement sans catégorie.`
                        : `Supprimer la catégorie vide « ${MH.esc(c)} » ?`, { okText: 'Supprimer', title: 'Supprimer la catégorie' });
                    if (!ok) return;
                    try {
                        if (nb) await API.me.deleteCategory(c);
                        L.favs.forEach(f => { if (f.category === c) f.category = null; });
                        L.categoriesPerso = L.avecCachees(cats2.filter(x => x !== c)).filter(x => x !== c);
                        sauverCategories();
                        window.MHCategories?.renommer(c, null);
                        MH.cachees?.renommer(c, null);
                        if (L.catTab === c) L.catTab = '__all';
                    } catch (e) { MH.toastErreur?.(e); return; }
                }
                window.Storage?.cacheLibrary?.(L.favs);
                peindre(); renderCatTabs(); L.renderFilters(); L.render();
            }));
        };
        let feuilleCat = null;
        peindre();
        if (MH.feuille) {
            feuilleCat = MH.feuille({ titre: 'Catégories', hauteur: 'filtres', contenu: corps,
                actions: [{ libelle: 'Terminé', principal: true, onClick: (f) => f?.fermer?.() }] });
        }
        setTimeout(() => corps.querySelector('#catAddInput')?.focus(), 60);
    }

    return { ouvrirGestionCategories };
};
