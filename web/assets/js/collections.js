// collections.js — Gestionnaire de listes de lecture (réel, via API)
(function () {
    'use strict';

    let lists = [];
    let outils = null;   // recherche, tri, fusion (listes-outils.js)
    let editId = null;   // id de la liste en cours d'édition (null = création)

    document.addEventListener('DOMContentLoaded', () => {
        MH.initPage('collections');
        wireModal();
        outils = window.MHListes.brancher({ listes: () => lists, peindre: renderGrid, recharger: load });
        document.getElementById('btnNewList')?.addEventListener('click', () => openModal());
        load();
        window.addEventListener('auth:change', load);
    });

    async function load() {
        const state = document.getElementById('listsState');
        const grid = document.getElementById('listsGrid');
        if (!grid || !state) return;
        await (window.API?.ready || Promise.resolve());   // sinon « Connecte-toi » passait un instant

        if (!API.isLoggedIn()) {
            grid.innerHTML = '';
            MH.poserEtatVide(state, {
                icone: 'folder', titre: 'Connecte-toi pour créer tes listes',
                texte: 'Garde tes séries organisées en collections personnalisées, synchronisées sur tous tes appareils.',
                actions: [{ libelle: 'Se connecter', href: 'connexion.html' }],
            });
            return;
        }

        afficherSuivies();   // PAGE-18 : sans attendre, et même sans liste à soi
        document.getElementById('listsOutils').hidden = true;
        if (!state.querySelector('.mh-sq')) MH.squelette(state, { n: 2, type: 'bloc' });
        grid.innerHTML = '';
        try {
            lists = await API.me.lists();
        } catch (e) {
            MH.poserEtatErreur(state, e, { onRetry: () => load() });
            return;
        }

        // Une seule invitation à créer quand il n'y a rien : celle du milieu.
        document.querySelector('.lists-head')?.classList.toggle('sans-liste', !lists.length);
        if (!lists.length) {
            MH.poserEtatVide(state, {
                icone: 'folder', titre: "Aucune liste pour l'instant",
                texte: 'Crée ta première collection pour ranger tes séries comme tu veux.',
                actions: [{ libelle: '+ Créer une liste', onClick: () => openModal() }],
            });
            return;
        }

        state.innerHTML = '';
        renderGrid();
    }

    // ── Listes suivies (PAGE-18) ─────────────────────────────
    async function afficherSuivies() {
        const zone = document.getElementById('listesSuivies'), ul = document.getElementById('listesSuiviesListe');
        if (!zone || !ul || !API.listes?.suivies) return;
        let suivies;
        try { suivies = await API.listes.suivies(); } catch (e) { zone.hidden = true; return; }
        zone.hidden = !suivies.length;
        ul.innerHTML = suivies.map((l) => MH.html`<li class="ls-suivie" data-liste="${String(l.id)}">
            <a href="liste.html?id=${encodeURIComponent(l.id)}"><b>${l.name}</b>
                <span>par ${l.owner} · ${l.items} série${l.items > 1 ? 's' : ''}</span></a>
            <button type="button" class="btn btn-ghost btn-sm" data-ne-plus-suivre aria-label="Ne plus suivre : ${l.name}">Ne plus suivre</button></li>`).join('');
        ul.onclick = async (e) => {
            const b = e.target.closest('[data-ne-plus-suivre]');
            if (!b) return;
            const li = b.closest('[data-liste]');
            b.disabled = true;
            try {
                await API.listes.nePlusSuivre(li.dataset.liste);
                li.remove();
                zone.hidden = !ul.children.length;
                MH.toast?.('Tu ne suis plus cette liste');
            } catch (err) { b.disabled = false; MH.toastErreur(err); }
        };
    }

    function renderGrid() {
        const grid = document.getElementById('listsGrid');
        if (!grid) return;
        const visibles = outils.visibles();
        if (!visibles.length) { MH.poserEtatVide(grid, { titre: 'Aucune liste ne correspond', densite: 'compact' }); return; }
        grid.innerHTML = visibles.map(l => {
            const items = l.items || [];
            const covers = items.filter(it => it.cover).slice(0, 4);
            const mosaic = covers.length
                ? covers.map(it => `<img src="${MH.cover(it.cover)}" alt="" loading="lazy" data-repli="cacher">`).join('')
                : `<div class="list-cover-empty">Liste vide</div>`;
            return `
            <div class="list-card">
                <a href="collection-detail.html?id=${l.id}" class="list-card-cover ${covers.length ? 'has-' + covers.length : 'is-empty'}" aria-label="Ouvrir la collection ${MH.esc(l.name)} — ${items.length} œuvre(s)">
                    ${mosaic}
                    <span class="list-card-count">${items.length}</span>
                </a>
                <div class="list-card-body">
                    <a href="collection-detail.html?id=${l.id}" class="list-card-title">${MH.esc(l.name)}</a>
                    ${l.description ? `<div class="list-card-desc">${MH.esc(l.description)}</div>` : ''}
                    <div class="list-card-footer">
                        <span class="list-card-vis">${l.isPublic ? 'Publique' : 'Privée'}${
    /* Audit AMEL-38 : une liste intelligente doit se distinguer d'une liste
       ordinaire — on n'y ajoute pas de titre à la main, son contenu change
       tout seul. Sans marqueur, on croirait à une liste qui se vide. */
    l.smart ? ' · <span class="list-card-smart">Intelligente</span>' : ''}</span>
                        <div class="list-card-actions">
                            <button class="list-icon-btn" data-edit="${l.id}" title="Modifier">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="15" height="15"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                            </button>
                            <button class="list-icon-btn" data-copie="${l.id}" title="Dupliquer">${MH.icon('copy', 15)}</button>
                            <button class="list-icon-btn" data-del="${l.id}" title="Supprimer">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="15" height="15"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                            </button>
                        </div>
                    </div>
                </div>
            </div>`;
        }).join('');

        grid.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
            const l = lists.find(x => String(x.id) === b.dataset.edit);
            if (l) openModal(l);
        }));
        grid.querySelectorAll('[data-copie]').forEach(b => b.addEventListener('click', async () => {
            b.disabled = true;
            try { await window.MHListes.dupliquer(lists.find(x => String(x.id) === b.dataset.copie)); load(); } catch (e) { b.disabled = false; MH.toastErreur(e); }
        }));
        grid.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => deleteList(b.dataset.del)));
    }

    async function deleteList(id) {
        const l = lists.find(x => String(x.id) === String(id));
        if (!l) return;
        // UX-01 : la question « définitive ? » laisse place à « Annuler » :
        // la liste est recréée avec ses réglages et son contenu, dans l'ordre.
        // (Une liste intelligente n'a pas de contenu propre : ses règles suffisent.)
        try {
            await API.me.deleteList(id);
            load();
            if (!MH.annuler) { MH.toast?.('Liste supprimée'); return; }
            MH.annuler(`Liste « ${l.name} » supprimée`, {
                surAnnulation: async () => {
                    const r = await API.me.createList({ name: l.name, description: l.description || '', isPublic: !!l.isPublic, rules: l.rules || undefined });
                    if (!l.smart && r && r.id && Array.isArray(l.items)) {
                        for (const it of l.items) {
                            // (le serveur retire lui-même l'enveloppe du proxy d'images)
                            await API.me.addToList(r.id, it.id, { source: it.source, title: it.title, cover: it.cover });
                        }
                        if (l.items.length > 1) await API.me.reorderList(r.id, l.items.map(it => it.id));
                    }
                    load();
                },
            });
        } catch (e) { MH.toastErreur ? MH.toastErreur(e) : MH.toast?.('Erreur : ' + e.message); }
    }

    // ── Modale ──
    function openModal(list) {
        if (!modale) return;
        if (!fenetreListe) {
            fenetreListe = MH.fenetre(modale, {
                voile: 'list-modal-backdrop',
                surFermeture: () => { fenetreListe = null; editId = null; },
            });
            fenetreListe.veil.style.display = 'flex';
        }
        editId = list ? list.id : null;
        document.getElementById('listModalTitle').textContent = list ? 'Modifier la liste' : 'Nouvelle liste';
        document.getElementById('listName').value = list ? (list.name || '') : '';
        document.getElementById('listDesc').value = list ? (list.description || '') : '';
        document.getElementById('listPublic').checked = list ? !!list.isPublic : false;
        // Audit AMEL-38 : etat des regles, si la liste en a.
        const regles = list?.rules || null;
        document.getElementById('listSmart').checked = !!regles;
        document.getElementById('listRules').hidden = !regles;
        document.querySelectorAll('#listRuleStatus input').forEach(i => {
            i.checked = !!(regles?.status || []).includes(i.value);
        });
        document.getElementById('listRuleCategory').value = regles?.category || '';
        document.getElementById('listRuleRating').value = regles?.minRating ? String(regles.minRating) : '';
        document.getElementById('listRuleInactif').value = regles?.inactifJours ? String(regles.inactifJours) : '';
        document.getElementById('listRuleNonLus').value = regles?.nonLusMin ? String(regles.nonLusMin) : '';
        document.getElementById('listRuleSourceActive').checked = !!regles?.sourceActive;
        apercu?.ouvrir(regles);
        setTimeout(() => document.getElementById('listName')?.focus(), 50);
    }
    function closeModal() { fenetreListe?.fermer(); }
    // DS-04 : la boîte écrite dans la page passe par la fenêtre commune. Elle
    // n'était pas un dialogue : ni Échap, ni piège, et Tab partait dans la
    // page derrière le voile.
    let modale = null, fenetreListe = null, apercu = null;
    function wireModal() {
        const fond = document.getElementById('listModal');
        modale = fond?.querySelector('.list-modal');
        if (!modale) return;
        modale.setAttribute('role', 'dialog');
        modale.querySelector('#listModalTitle')?.setAttribute('data-titre', '');
        modale.querySelector('#listModalClose')?.addEventListener('click', closeModal);
        modale.querySelector('#listCancel')?.addEventListener('click', closeModal);
        modale.querySelector('#listSave')?.addEventListener('click', save);
        modale.querySelector('#listSmart')?.addEventListener('change', (e) => {
            modale.querySelector('#listRules').hidden = !e.target.checked;
            apercu?.rafraichir();
        });
        apercu = window.MHListesApercu?.brancher(modale, reglesSaisies);
        fond.remove();
    }
    /** Les règles du formulaire, telles que le hub les attend. */
    function reglesSaisies() {
        const statuts = [...document.querySelectorAll('#listRuleStatus input:checked')].map(i => i.value);
        const cat = document.getElementById('listRuleCategory').value.trim();
        const source = document.getElementById('listRuleSource').value;
        const etiquette = document.getElementById('listRuleEtiquette').value;
        const note = document.getElementById('listRuleRating').value;
        const inactif = document.getElementById('listRuleInactif').value;
        const nonLus = document.getElementById('listRuleNonLus').value;
        const regles = {};
        if (statuts.length) regles.status = statuts;
        if (cat) regles.category = cat;
        if (source) regles.source = source;
        if (etiquette) regles.etiquette = etiquette;
        if (note) regles.minRating = +note;
        if (inactif) regles.inactifJours = +inactif;
        if (nonLus) regles.nonLusMin = +nonLus;
        if (document.getElementById('listRuleSourceActive').checked) regles.sourceActive = true;
        return regles;
    }
    async function save() {
        const champNom = document.getElementById('listName');
        const name = champNom.value.trim();
        // Le message va SOUS le champ, pas dans un toast : il nomme ainsi
        // le champ fautif, il ne s’efface pas tout seul, et il est annoncé.
        if (!name) { MH.champErreur?.(champNom, 'Donne un nom à ta liste'); return; }
        MH.champValide?.(champNom);
        const payload = {
            name,
            description: document.getElementById('listDesc').value.trim() || null,
            isPublic: document.getElementById('listPublic').checked,
        };
        // Audit AMEL-38 : `rules: null` retire les regles et rend la liste
        // ordinaire — le champ est donc TOUJOURS envoye, sinon decocher la case
        // n'aurait aucun effet.
        if (document.getElementById('listSmart').checked) {
            const regles = reglesSaisies();
            if (!Object.keys(regles).length) {
                MH.toast?.('Choisis au moins un critère, sinon la liste prendrait toute ta bibliothèque');
                return;
            }
            payload.rules = regles;
        } else {
            payload.rules = null;
        }
        const btn = document.getElementById('listSave');
        btn.disabled = true;
        try {
            if (editId) { await API.me.updateList(editId, payload); MH.toast?.('Liste mise à jour'); }
            else        { await API.me.createList(payload);        MH.toast?.('Liste créée'); }
            closeModal();
            load();
        } catch (e) { MH.toast?.('Erreur : ' + e.message); }
        finally { btn.disabled = false; }
    }
})();
