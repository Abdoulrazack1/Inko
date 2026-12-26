// bibliotheque-selection.js — choisir plusieurs séries, puis agir sur le lot
window.MHBiblio = window.MHBiblio || {};
window.MHBiblio.selection = function (L) {
    'use strict';
    const MH = window.MH;

    // ── Sélection multiple + actions groupées (audit §10.3) ──
    // `barre` : dans la barre ; « large » : seulement quand elle a la place.
    // Tout ce qui n'y est pas visible se retrouve derrière « Plus ».
    const ACTIONS_LOT = [
        { id: 'lu', ico: 'coches', libelle: 'Marquer lu', barre: true, act: () => surLot('lu') },                          // BIB-06
        { id: 'telecharger', ico: 'download', libelle: 'Télécharger', barre: true, act: () => surLot('telecharger') },
        { id: 'liste', ico: 'bookmark', libelle: 'Ajouter à une liste', mot: 'Liste', barre: true, act: () => ajouterAUneListe(seriesChoisies()) },   // UXD-76
        { id: 'categorie', ico: 'folder', libelle: 'Ranger dans une catégorie', mot: 'Catégorie', barre: 'large', act: () => surLot('categorie') },      // AMEL-33
        { id: 'statut', ico: 'book', libelle: 'Changer le statut', act: (el) => surLot('statut', el) },
        { id: 'etiquettes', ico: 'pin', libelle: 'Étiquettes', act: () => surLot('etiquettes') },                          // FEA-21
        { id: 'exporter', ico: 'upload', libelle: 'Exporter en tableau', act: () => surLot('exporter') },
        // Une source qui meurt emporte des dizaines de séries.
        { id: 'migrer', ico: 'refresh', libelle: 'Changer de source', act: () => bulkMigrer() },
        { id: 'retirer', ico: 'corbeille', libelle: 'Retirer', danger: true, barre: true, act: () => surLot('retirer') },
    ];
    /** L'action elle-même arrive au premier geste (bibliotheque-actions.js). */
    async function surLot(quoi, el) {
        try { await MH.charger('assets/js/bibliotheque-actions.js'); } catch (e) { MH.toastErreur(e); return; }
        await window.MHActionsLot({
            selected: L.selected, STATUS: L.STATUS, menuPres, seriesChoisies, setSelectMode, render: L.render, renderFilters: L.renderFilters, renderCatTabs: L.renderCatTabs, renderSummary: L.renderSummary, renderBulkBar, loadLibrary: L.loadLibrary, choisirCategorie: L.choisirCategorie,
            get favs() { return L.favs; }, set favs(l) { L.favs = l; }, get lus() { return L.readByManga; }, set lus(l) { L.readByManga = l; },
            garderCategorie(nom) { if (!L.categoriesPerso.includes(nom)) { L.categoriesPerso.push(nom); L.sauverCategories(); } },
        })[quoi](el);
    }
    async function agirSurLot(id, el) {
        if (!L.selected.size) { MH.toast('Choisis d’abord des séries'); return; }
        if (id !== 'plus') return ACTIONS_LOT.find((a) => a.id === id)?.act(el);
        const cachees = ACTIONS_LOT.filter((a) => !document.querySelector(`#bulkActions [data-lot="${a.id}"]`)?.offsetParent);
        menuPres(el, `${L.selected.size} série${L.selected.size > 1 ? 's' : ''}`, cachees.map((a) => ({ ico: a.ico, libelle: a.libelle, danger: a.danger, act: () => a.act(el) })));
    }
    /** Un menu posé au-dessus ou au-dessous de son bouton. */
    async function menuPres(el, titre, entrees) {
        try { if (!MH.menuContexte) await MH.charger('assets/js/menu-contexte.js'); } catch (e) { MH.toastErreur(e); return; }
        const r = el.getBoundingClientRect();
        MH.menuContexte({ x: r.left, y: r.bottom + 6, declencheur: el, titre, entrees });
    }
    async function bulkMigrer() {
        try { await MH.charger('assets/js/migration.js'); } catch (e) { MH.toastErreur(e); return; }
        MH.migrerEnMasse(seriesChoisies().map(f => ({ source: f.source, mangaId: f.mangaId, titre: f.title || '' })));
    }
    function wireSelect() {
        const btn = document.getElementById('btnLibSelect');
        const quitter = document.getElementById('bulkCancel');
        if (!quitter) return;
        quitter.innerHTML = MH.icon('fermer', 20);
        quitter.addEventListener('click', () => setSelectMode(false));
        const barre = document.getElementById('bulkActions');
        barre.innerHTML = [...ACTIONS_LOT.filter((a) => a.barre), { id: 'plus', ico: 'points', mot: 'Plus' }].map((a) => MH.html`<button type="button" class="bulk-act${a.barre === 'large' ? ' bulk-large' : ''}${a.danger ? ' bulk-danger' : ''}" data-lot="${a.id}"${a.id === 'plus' ? MH.brut(' aria-haspopup="menu"') : ''}>${MH.brut(MH.icon(a.ico, 20))}<span>${a.mot || a.libelle}</span></button>`.toString()).join('');
        barre.addEventListener('click', (e) => { const b = e.target.closest('[data-lot]'); if (b) agirSurLot(b.dataset.lot, b); });
        document.getElementById('bulkAll')?.addEventListener('click', () => {
            // Tout ce qui est affiché (filtres + onglet), pas toute la bibliothèque.
            const tous = L.affichees();
            const dejaTout = tous.length && tous.every(id => L.selected.has(id));
            if (dejaTout) tous.forEach(id => L.selected.delete(id)); else tous.forEach(id => L.selected.add(id));
            L.render(); renderBulkBar();
        });
        btn?.addEventListener('click', () => setSelectMode(!L.selectMode));
    }

    function setSelectMode(on) {
        L.selectMode = on;
        if (!on) L.selected.clear();
        const btn = document.getElementById('btnLibSelect');
        if (btn) btn.classList.toggle('btn-primary', on);
        L.render();
        renderBulkBar();
    }
    // UXD-23 : ce que la souris et le menu du clic droit savent de la sélection.
    // Entrer en sélection masque la rangée du haut : la série touchée doit
    // rester sous la souris, on rattrape donc le décalage.
    function changerSelection(changer, carte) {
        const id = carte?.dataset.mangaId, avant = carte?.getBoundingClientRect().top;
        changer();
        if (!L.selected.size) setSelectMode(false);
        else if (!L.selectMode) setSelectMode(true);
        else { L.render(); renderBulkBar(); }
        const apres = id && document.querySelector(`#libGrid [data-manga-id="${CSS.escape(id)}"]`)?.getBoundingClientRect().top;
        if (apres != null && apres !== '') window.scrollBy({ top: apres - avant, behavior: 'instant' });
    }

    function renderBulkBar() {
        const bar = document.getElementById('libBulkBar');
        if (!bar) return;
        bar.classList.toggle('hidden', !L.selectMode);
        // La barre du bas s'efface derrière elle, et la page garde de quoi défiler.
        document.body.classList.toggle('choix-en-cours', L.selectMode);
        const n = L.selected.size, c = document.getElementById('bulkCount');
        if (c) c.textContent = n ? `${n} série${n > 1 ? 's' : ''}` : 'Choisis des séries';
        document.querySelectorAll('#bulkActions [data-lot]').forEach((b) => b.setAttribute('aria-disabled', String(!n)));
        const all = document.getElementById('bulkAll');
        if (all) { const ids = L.affichees(); all.textContent = ids.length && ids.every(id => L.selected.has(id)) ? 'Aucune' : `Tout (${ids.length})`; }
    }
    function seriesChoisies() {
        return [...L.selected].map(id => L.favs.find(f => f.mangaId === id)).filter(Boolean);
    }
    async function ajouterAUneListe(series) {
        if (!series.length) { MH.toast?.('Rien de sélectionné'); return; }
        try { await MH.charger('assets/js/ajout-liste.js'); } catch (e) { MH.toast('Listes indisponibles hors ligne'); return; }
        MH.ajouterSeriesAListe(series.map((f) => ({ id: f.mangaId, source: f.source, title: f.title, cover: f.cover })));
    }

    return { agirSurLot, ajouterAUneListe, changerSelection, renderBulkBar, setSelectMode, wireSelect };
};
