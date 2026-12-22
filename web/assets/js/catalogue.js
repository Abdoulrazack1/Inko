// catalogue.js — Recherche live + filtres via API (source-aware)
(function () {
    'use strict';

    const PER_PAGE = 24;
    let currentPage   = 1;
    let lastQuery     = '';
    let lastResults   = [];
    let lastTotal     = 0;
    let allTags       = [];
    let genresLus     = false;        // la liste des genres de la source est arrivée
    let activeTags    = new Set();   // genres (multi)
    // Audit AMEL-05 : un genre a trois états — neutre, inclus, exclu. Deux
    // ensembles disjoints plutôt qu'une valeur par genre : les deux listes
    // partent telles quelles vers l'API, et « est-ce inclus ? » reste un test
    // en O(1) aux quelque quinze endroits qui le posent.
    let excludedTags  = new Set();   // genres explicitement écartés
    let activeStatus  = new Set();   // statuts (multi)
    let activeDemo    = new Set();   // démographies (multi)
    let activeSort    = 'popularity'; // popularity | latest | alpha | added | rating
    // Trois filtres que MangaDex acceptait DEJA cote source sans qu'aucune
    // interface ne les propose : annee de publication, langue de traduction
    // disponible et classification du contenu.
    let activeYear    = '';          // annee EXACTE (ce que l'API accepte)
    let activeLangs   = new Set();   // langues de traduction (multi)
    let activeRatings = new Set();   // safe | suggestive | erotica
    let viewMode      = 'grid';       // grid | list
    let inFlight      = 0;
    // Prévenu à chaque changement d'état de la recherche (départ, résultat,
    // échec). La feuille de filtres mobile s'y abonne pour dire, sur son
    // bouton, ce que donnent les filtres AVANT qu'on la referme.
    let surEtatRecherche = () => {};
    let sourceInfo    = null;         // { id, name, lang } de la source active
    let allSources    = false;        // mode « Toutes les sources » (agrégé)
    // Posee par bindEvents : l'etat vide en a besoin, et elle est definie
    // dans la portee du gestionnaire du bouton « Reinitialiser ».
    let _reinitialiserFiltres = null;
    let sourcesList   = [];           // manifest des sources installées

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('catalogue');
        restoreCtx();        // restaure le dernier contexte (filtres/tri/vue)
        readURLParams();     // l'URL (?q=, ?tag=, ?sort=) reste prioritaire
        if (location.search) filtresDuLien = JSON.stringify(filtresActuels());
        bindEvents();
        brancherRecherche();
        renderSourceBar();   // bascule source unique / toutes les sources

        // Sections annexes : chargement non bloquant, en parallèle
        filtresConnus([
            loadSourceInfo().then(renderChips).catch(() => {}),   // renseigne aussi la description
            loadTags().then(renderFilterSidebar).catch(() => {}),
        ]);
        renderTeamPicks();
        renderFocus();
        renderLatestMini();
        renderCollectionsMini();

        if (!reprendrePlace()) await runSearch();
        window.addEventListener('pagehide', garderPlace);
    });

    // ── PAGE-04 : retour arrière sans repartir du haut ──
    let resteAgrege = false;
    function garderPlace() {
        if (!lastResults.length) return;
        MEMOIRE.garderPlace({ source: API.sources.current, tout: allSources, resultats: lastResults, total: lastTotal,
            page: currentPage, charges: autoCharges, decalage: aggOffset, reste: resteAgrege, y: Math.round(window.scrollY), ancre: ancre() });
    }
    // La carte qu'on avait sous les yeux, et non une hauteur en pixels : ce
    // qui est au-dessus (sélections, filtres) ne revient pas à la même taille.
    function ancre() {
        const cartes = [...(document.getElementById('resultsGrid')?.children || [])];
        const i = cartes.findIndex(c => c.getBoundingClientRect().top >= 60);
        return i < 0 ? null : { i, haut: Math.round(cartes[i].getBoundingClientRect().top) };
    }
    function reprendrePlace() {
        const p = MEMOIRE.reprendrePlace(API.sources.current, allSources);
        if (!p) return false;
        lastResults = sansMasques(p.resultats); lastTotal = p.total; currentPage = p.page; autoCharges = p.charges;
        const grid = document.getElementById('resultsGrid'), count = document.getElementById('resultsCount');
        grid.innerHTML = allSources ? grouperParSource(lastResults) : lastResults.map(m => mangaCardHTML(m)).join('');
        if (allSources) {
            aggOffset = p.decalage;
            aggSeen = new Map(lastResults.map(m => [aggNormTitle(m.title), m]));
            if (count) count.innerHTML = `<strong>${lastResults.length}</strong> séries`;
            boutonAgrege(p.reste);
        } else {
            if (count) count.innerHTML = texteCompteur(lastResults.length, lastTotal);
            renderPagination();
        }
        renderResumeFiltres();
        MH.contenuPret?.('catalogue');
        MH.markFavorites(grid);
        if (!p.y) return true;
        const viser = () => {
            const c = p.ancre && grid.children[p.ancre.i];
            if (c) window.scrollBy({ top: c.getBoundingClientRect().top - p.ancre.haut, behavior: 'instant' });
            else window.scrollTo({ top: p.y, behavior: 'instant' });
        };
        // Les sections du haut arrivent après : on tient la carte en place
        // deux secondes, ou jusqu'au premier geste.
        const suivi = new ResizeObserver(viser);
        const lacher = () => { suivi.disconnect(); ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach(t => window.removeEventListener(t, lacher)); };
        ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach(t => window.addEventListener(t, lacher, { passive: true }));
        viser();
        suivi.observe(document.body);
        setTimeout(() => { viser(); lacher(); }, 2000);
        return true;
    }

    function readURLParams() {
        const p = new URLSearchParams(location.search);
        if (p.get('q'))    lastQuery  = p.get('q');
        if (p.get('sort')) activeSort = p.get('sort');
        // `tag` reste au singulier pour ne pas casser les liens déjà en
        // circulation (les cartes du hero pointent vers ?tag=Romance).
        if (p.get('tag'))  activeTags.add(p.get('tag'));
        p.getAll('tags').forEach(t => activeTags.add(t));
        p.getAll('sans').forEach(t => excludedTags.add(t));
        p.getAll('statut').forEach(s => activeStatus.add(s));
        p.getAll('demo').forEach(d => activeDemo.add(d));
        if (p.get('annee')) activeYear = p.get('annee');
        p.getAll('langue').forEach(l => activeLangs.add(l));
        p.getAll('classification').forEach(c => activeRatings.add(c));
        const page = parseInt(p.get('page') || '', 10);
        if (page > 0) currentPage = page;
    }

    // Audit AMEL-06 : les filtres ne vivaient que dans localStorage. Un
    // catalogue filtré ne se partageait pas, ne se mettait pas en favori, et le
    // bouton Précédent du navigateur ne ramenait pas à l'état d'avant. L'état
    // est désormais dans l'URL, qui redevient ce qu'elle doit être : l'adresse
    // de ce qu'on regarde.
    //
    // `replaceState` et non `pushState` : chaque clic sur un genre créerait
    // sinon une entrée d'historique, et il faudrait vingt « Précédent » pour
    // sortir de la page. La mémorisation locale reste, pour retrouver son
    // contexte en arrivant sans paramètres.
    function syncURL() {
        const p = new URLSearchParams();
        if (lastQuery)              p.set('q', lastQuery);
        if (activeSort && activeSort !== 'popularity') p.set('sort', activeSort);
        activeTags.forEach(t   => p.append('tags', t));
        excludedTags.forEach(t => p.append('sans', t));
        activeStatus.forEach(s => p.append('statut', s));
        activeDemo.forEach(d   => p.append('demo', d));
        if (activeYear) p.set('annee', activeYear);
        activeLangs.forEach(l   => p.append('langue', l));
        activeRatings.forEach(c => p.append('classification', c));
        if (currentPage > 1) p.set('page', String(currentPage));
        const qs = p.toString();
        const url = location.pathname + (qs ? '?' + qs : '');
        if (url !== location.pathname + location.search) {
            try { history.replaceState(null, '', url); } catch (e) { window.MH?.err?.('catalogue.js', e); }
        }
    }

    // ── Mémorisation du contexte (filtres / tri / vue) ──
    // PAGE-03 : une mémoire par source (catalogue-memoire.js).
    const MEMOIRE = window.MHCatalogueMemoire;
    const filtresActuels = () => ({
        tags: [...activeTags], excluded: [...excludedTags], status: [...activeStatus], demo: [...activeDemo],
        langs: [...activeLangs], ratings: [...activeRatings], year: activeYear, sort: activeSort,
    });
    // Un lien qui porte ses propres filtres n'écrase pas les tiens : ils ne
    // sont retenus que si on y touche.
    let filtresDuLien = null;
    function saveCtx() {
        const f = filtresActuels();
        if (filtresDuLien === JSON.stringify(f)) return;
        filtresDuLien = null;
        MEMOIRE.garder(API.sources.current, f, viewMode);
    }
    function poserFiltres(f) {
        for (const [ens, liste] of [[activeTags, f.tags], [excludedTags, f.excluded], [activeStatus, f.status],
            [activeDemo, f.demo], [activeLangs, f.langs], [activeRatings, f.ratings]]) {
            ens.clear(); liste.forEach(v => ens.add(v));
        }
        activeYear = f.year;
        activeSort = f.sort || 'popularity';
    }
    function restoreCtx() {
        const vue = MEMOIRE.vue();
        if (vue) viewMode = vue;
        // Une adresse qui dit ce qu'elle montre le dit en entier : y ajouter
        // les filtres retenus montrerait autre chose que la page partagée.
        if (!location.search) poserFiltres(MEMOIRE.filtres(API.sources.current));
    }

    // ── Source active (pour affichage honnête) ──
    async function loadSourceInfo() {
        const sources = await API.sources.list();
        sourcesList = sources || [];
        const cur = API.sources.current;
        sourceInfo = sourcesList.find(s => s.id === cur) || null;
        syncSortOptions();   // les tris dépendent de la source (audit BUG-06)
        syncSectionsFiltres();   // idem pour les filtres : rien d'inopérant à l'écran
        renderFiltresEtendus();
        renderResumeFiltres();
        renderSourceBar();   // re-rend maintenant que la liste est connue
    }

    // ── Bascule « Toutes les sources » / source par source ──────────────
    // Permet d'utiliser plusieurs extensions EN MÊME TEMPS depuis le catalogue :
    // en mode agrégé, populaires/recherche interrogent toutes les sources actives
    // en parallèle et fusionnent les résultats (dédup par titre).
    function enabledSources() {
        return sourcesList.filter(s => window.MH?.isSourceEnabled ? MH.isSourceEnabled(s.id) : true);
    }
    // Audit BUG-06 : le menu proposait « Note » quelle que soit la source. Sur
    // WeebCentral — la source par défaut — ce tri n'existe pas : la requête
    // partait avec le bon paramètre et revenait dans l'ordre de popularité,
    // sans le moindre signal. Une source déclare désormais ses tris réellement
    // honorés (`sorts`) ; on désactive les autres au lieu de mentir.
    // Une source qui ne déclare rien garde toutes les options.
    function syncSortOptions() {
        const sel = document.getElementById('sortSelect');
        if (!sel) return;
        const supported = allSources ? null : (sourceInfo && sourceInfo.sorts);
        [...sel.options].forEach(opt => {
            const ok = !supported || supported.includes(opt.value);
            opt.disabled = !ok;
            const base = opt.dataset.label || (opt.dataset.label = opt.textContent.trim());
            opt.textContent = ok ? base : `${base} — non géré par cette source`;
        });
        // Si le tri courant n'est pas géré, on retombe sur un tri valide plutôt
        // que de laisser un choix sans effet.
        if (supported && !supported.includes(sel.value)) {
            sel.value = supported[0] || 'popularity';
            activeSort = sel.value;
        }
    }

    function renderSourceBar() {
        let bar = document.getElementById('sourceBar');
        if (!bar) {
            const anchor = document.querySelector('.cat-search');
            if (!anchor) return;
            bar = document.createElement('div');
            bar.id = 'sourceBar';
            bar.className = 'cat-sourcebar';   // PER-03 : style dans catalogue.css
            anchor.parentNode.insertBefore(bar, anchor);
        }
        const chip = (label, on, data) =>
            `<button class="quick-filter-btn ${on ? 'active' : ''}" aria-pressed="${!!on}" ${data}>${MH.esc(label)}</button>`;
        bar.innerHTML =
            chip('Toutes', allSources, 'data-allsrc="1" title="Toutes les sources"') +
            enabledSources().map(s => chip(s.name, !allSources && s.id === API.sources.current, `data-src="${MH.esc(s.id)}" title="${MH.esc(s.name)}"`)).join('');
        bar.querySelectorAll('[data-allsrc]').forEach(b => b.addEventListener('click', async () => {
            allSources = true;
            try { localStorage.setItem('inko_cat_allsrc', '1'); } catch (e) { window.MH?.err?.('catalogue.js', e); }
            currentPage = 1; renderSourceBar(); renderChips();
            syncSortOptions(); syncSectionsFiltres(); filtresConnus();
            await runSearch();
        }));
        bar.querySelectorAll('[data-src]').forEach(b => b.addEventListener('click', async () => {
            const change = API.sources.current !== b.dataset.src;
            allSources = false;
            try { localStorage.setItem('inko_cat_allsrc', '0'); } catch (e) { window.MH?.err?.('catalogue.js', e); }
            API.sources.current = b.dataset.src;
            currentPage = 1;
            if (change) {
                filtresDuLien = null;
                poserFiltres(MEMOIRE.filtres(b.dataset.src));
                const tri = document.getElementById('sortSelect');
                if (tri) tri.value = activeSort;
            }
            sourceInfo = sourcesList.find(s => s.id === b.dataset.src) || null;
            renderSourceBar(); renderChips(); syncSortOptions(); syncSectionsFiltres();
            renderFiltresEtendus(); syncSidebarState();
            filtresConnus([loadTags().then(renderFilterSidebar).catch(() => {})]);
            await runSearch();
        }));
    }

    // Recherche agrégée : interroge chaque source active en parallèle et fusionne.
    function aggNormTitle(t) {
        return (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
    }
    // État du mode agrégé (audit N47) : offset PAR SOURCE + fusion cumulée —
    // avant, le mode « Toutes les sources » affichait un lot unique figé, sans
    // jamais proposer de page suivante.
    let aggOffset = 0;
    let aggSeen = new Map();

    /**
     * En mode « Toutes les sources », les résultats portent déjà leur
     * origine — mais en petit, sur chaque carte, au bout de la ligne de
     * méta. Avec neuf sources actives, savoir d'où vient une œuvre
     * demandait de lire vingt-quatre fois la même micro-étiquette.
     *
     * Ils sont pourtant DÉJÀ groupés : la fusion les insère source par
     * source dans une `Map`, qui garde l'ordre d'insertion. Il manquait
     * seulement la frontière — on voyait un seul tas là où il y avait
     * des paquets.
     *
     * Un titre par source, en pleine largeur de la grille. Pas de
     * sous-grille : `grid-column: 1 / -1` garde une seule grille, donc
     * les mêmes colonnes et les mêmes gouttières que partout ailleurs —
     * et la densité d'affichage continue de les piloter.
     *
     * Avec une seule source qui répond, le titre n'apprendrait rien et
     * ne s'affiche pas.
     */
    function grouperParSource(liste) {
        const paquets = new Map();
        for (const m of liste) {
            const cle = m._source || '?';
            if (!paquets.has(cle)) paquets.set(cle, { nom: m._sourceName || cle, items: [] });
            paquets.get(cle).items.push(m);
        }
        const groupes = [...paquets.values()];
        if (groupes.length < 2) return liste.map(mangaCardHTML).join('');
        return groupes.map(g =>
            `<h2 class="cat-src-groupe">${MH.esc(g.nom)}`
            + `<span class="cat-src-compte">${g.items.length}</span></h2>`
            + g.items.map(mangaCardHTML).join('')).join('');
    }

    async function runSearchAggregate(myReq, more = false) {
        const grid = document.getElementById('resultsGrid');
        const count = document.getElementById('resultsCount');
        const srcs = enabledSources();
        const per = Math.max(8, Math.ceil(PER_PAGE / Math.max(1, srcs.length)) * 2);
        if (!more) { aggOffset = 0; aggSeen = new Map(); }
        const settled = await Promise.allSettled(srcs.map(s => {
            const params = { limit: per, offset: aggOffset };
            if (lastQuery) { params.q = lastQuery; return API.mangas.searchFor(s.id, params); }
            return API.mangas.popularFor(s.id, params);
        }));
        if (myReq !== inFlight) return;
        // Fusion + dédup par titre (la même œuvre sur 2 sources = 1 carte, 1re source gagne)
        settled.forEach((r, i) => {
            if (r.status !== 'fulfilled') return;
            (r.value.results || []).forEach(m => {
                const key = aggNormTitle(m.title);
                if (!key || aggSeen.has(key)) return;
                m._source = srcs[i].id; m._sourceName = srcs[i].name;
                aggSeen.set(key, m);
            });
        });
        aggOffset += per;
        lastResults = sansMasques([...aggSeen.values()]);
        lastTotal = lastResults.length;
        surEtatRecherche('pret');
        const okCount = settled.filter(r => r.status === 'fulfilled').length;
        if (count) count.innerHTML = `<strong>${lastResults.length}</strong> séries · ${okCount}/${srcs.length} sources`;
        // Audit A11Y-06 : annonce le résultat aux lecteurs d'écran
        MH.announce?.(lastResults.length
            ? `${lastResults.length} séries trouvées sur ${okCount} source(s)`
            : 'Aucun résultat sur tes sources actives');
        if (!lastResults.length) {
            // Aucune source n'a rien rendu : la cause la plus probable n'est pas
            // la recherche mais l'état des sources. On propose donc les deux
            // sorties réelles — rejouer, ou aller voir qui répond.
            MH.poserEtatVide(grid, {
                icone: 'search',
                titre: 'Aucun résultat sur tes sources actives',
                texte: okCount < srcs.length
                    ? `${srcs.length - okCount} source(s) sur ${srcs.length} n'ont pas répondu — le résultat est peut-être incomplet.`
                    : 'Essaie un autre terme, ou active une source supplémentaire.',
                actions: [
                    { libelle: 'Relancer la recherche', onClick: () => runSearch() },
                    { libelle: 'Voir l\'état des sources', href: 'sources.html' },
                ],
            });
            grid.firstChild.style.gridColumn = '1/-1';
        } else {
            grid.innerHTML = grouperParSource(lastResults);
            MH.markFavorites(grid);
        }
        // « Charger plus » tant qu'au moins une source a rempli sa page
        boutonAgrege(settled.some(r => r.status === 'fulfilled' && (r.value.results || []).length >= per));
    }
    function boutonAgrege(anyMore) {
        resteAgrege = anyMore;
        const pag = document.getElementById('pagination');
        if (!pag) return;
        if (!anyMore) { pag.innerHTML = ''; return; }
        pag.innerHTML = `<button class="btn btn-ghost" id="aggMore" style="display:block;margin:16px auto">Charger plus</button>`;
        pag.querySelector('#aggMore').addEventListener('click', async () => {
            const b = pag.querySelector('#aggMore');
            b.disabled = true; b.textContent = 'Chargement…';
            inFlight++;
            try { await runSearchAggregate(inFlight, true); }
            catch (e) { b.disabled = false; b.textContent = 'Charger plus'; }
        });
    }

    // ── Chips info ──
    // Une phrase qui dit CE QU'ON REGARDE (quelle source, quelle langue),
    // à la place de quatre pastilles publicitaires.
    function renderChips() {
        const el = document.getElementById('catalogueDesc');
        if (!el) return;
        if (allSources) { el.textContent = 'Toutes tes sources à la fois, doublons fusionnés.'; return; }
        const name = sourceInfo?.name || 'la source active';
        const lang = (sourceInfo?.lang || '').toUpperCase();
        el.textContent = `${name}${lang ? ` · ${lang}` : ''}`;
    }

    // Recherche dans le catalogue : les filtres restent appliqués.
    function brancherRecherche() {
        const input = document.getElementById('catSearch');
        if (!input) return;
        input.value = lastQuery || '';
        let t = null;
        input.addEventListener('input', () => {
            clearTimeout(t);
            t = setTimeout(() => {
                const q = input.value.trim();
                if (q === lastQuery) return;
                if (q && q.length < 2) return;
                lastQuery = q; currentPage = 1;
                runSearch();
            }, 350);
        });
        input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && input.value) { input.value = ''; input.dispatchEvent(new Event('input')); } });
    }


    async function loadTags() {
        try { allTags = await API.mangas.tags() || []; }
        catch (e) { allTags = []; }
    }

    // ── Sidebar (rendu pur — les listeners sont délégués dans bindEvents) ──
    function renderTagGroup(el, items, emptyMsg) {
        if (!el) return;
        el.innerHTML = items.length
            ? items.map(g => tagButtonHTML(g)).join('')
            : (emptyMsg ? `<div style="font-size:var(--t-s);color:var(--text3);padding:8px">${emptyMsg}</div>` : '');
        replierGroupe(el);
    }

    // Audit AMEL-05 : trois états à rendre lisibles SANS s'appuyer seulement sur
    // la couleur — un daltonien doit distinguer « inclus » de « exclu ».
    // D'où le préfixe « − » et le texte barré, en plus du style.
    function tagButtonHTML(g) {
        const inclus = activeTags.has(g.id);
        const exclu  = excludedTags.has(g.id);
        const classe = inclus ? 'filter-tag active' : exclu ? 'filter-tag excluded' : 'filter-tag';
        // La phrase au-dessus de la liste dit le geste ; une bulle à chaque genre cachait ses voisins.
        return MH.html`<button type="button" class="${classe}" aria-pressed="${String(inclus)}"
            data-tag="${g.id}" data-nom="${g.name}">${exclu ? MH.html`<span class="sr-only">Écarté :</span> − ` : ''}${g.name}</button>`;
    }

    // Repeint un bouton après un changement d'état (le libellé change aussi :
    // on ne peut pas se contenter de basculer une classe).
    function peindreTag(btn) {
        const id = btn.dataset.tag;
        const zone = btn.parentElement, actif = document.activeElement === btn, rang = [...zone.children].indexOf(btn);
        btn.outerHTML = tagButtonHTML({ id, name: btn.dataset.nom });
        if (actif) zone.children[rang].focus();   // au clavier, on continue d'où l'on était
        replierGroupe(zone);
    }

    // Dans la feuille du téléphone, trente genres d'affilée repoussaient tous
    // les autres filtres sous l'écran : on en montre dix, plus ceux qui
    // filtrent, et le bouton donne les autres. Sur grand écran, chaque filtre a
    // son panneau : tout y est. Pendant une recherche, c'est elle qui décide.
    const TAGS_VISIBLES = 10;
    const EN_FEUILLE = window.matchMedia('(max-width: 900px)');
    function replierGroupe(zone) {
        if (!zone || (zone.id === 'filterGenres' && document.getElementById('filterGenreSearch')?.value.trim())) return;
        const tags = [...zone.querySelectorAll('.filter-tag')];
        zone.querySelector('.filter-plus')?.remove();
        const court = !EN_FEUILLE.matches || tags.length <= TAGS_VISIBLES + 3;
        const ouvert = zone.dataset.ouvert === '1' || court;
        tags.forEach((b, i) => { b.hidden = !ouvert && i >= TAGS_VISIBLES && !activeTags.has(b.dataset.tag) && !excludedTags.has(b.dataset.tag); });
        if (court) return;
        const plus = document.createElement('button');
        plus.type = 'button';
        plus.className = 'filter-plus';
        plus.setAttribute('aria-expanded', String(ouvert));
        plus.textContent = ouvert ? 'Moins' : `Tout voir (${tags.length})`;
        plus.addEventListener('click', (e) => {
            e.stopPropagation();
            zone.dataset.ouvert = ouvert ? '' : '1';
            replierGroupe(zone);
            zone.querySelector('.filter-plus').focus();
        });
        zone.appendChild(plus);
    }
    const NOMS_STATUT = { ongoing: 'En cours', completed: 'Terminé', hiatus: 'En pause', cancelled: 'Annulé' };
    const capitale = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    /** Une case à cocher habillée comme les autres choix : la case reste, pour le clavier et la voix. */
    const caseFiltre = (cle, valeur, nom, cochee) => MH.html`<label class="filter-case"><input type="checkbox" data-${MH.brut(cle)}="${valeur}" ${cochee ? MH.brut('checked') : ''}><span class="filter-tag">${nom}</span></label>`;
    function renderFilterSidebar() {
        // Tous les tags disponibles, répartis par groupe (genre / thème / format).
        // Plus de plafond : MangaDex expose 25 genres + 38 thèmes + 12 formats,
        // tous filtrables (includedTags accepte n'importe quel tag).
        const byGroup = (g) => allTags.filter(t => (t.group || 'genre') === g);
        const genres = allTags.filter(t => !t.group || t.group === 'genre');
        renderTagGroup(document.getElementById('filterGenres'), genres,
            'Pas de filtres par genre pour cette source.');
        // Sections thèmes/format masquées quand la source n'en fournit pas
        const themes = byGroup('theme');
        const formats = byGroup('format');
        renderTagGroup(document.getElementById('filterThemes'), themes, '');
        renderTagGroup(document.getElementById('filterFormats'), formats, '');
        toggleSection('filterThemes', themes.length);
        toggleSection('filterFormats', formats.length);
        genresLus = true;
        syncSectionsFiltres();

        const statusEl = document.getElementById('filterStatus');
        if (statusEl) {
            statusEl.innerHTML = MH.html`${Object.entries(NOMS_STATUT).map(([v, nom]) =>
                MH.html`<button type="button" class="filter-status-btn${activeStatus.has(v) ? ' active' : ''}" aria-pressed="${String(activeStatus.has(v))}" data-status="${v}">${nom}</button>`)}`;
        }

        const demoEl = document.getElementById('filterDemo');
        if (demoEl) {
            demoEl.innerHTML = MH.html`${['shounen', 'seinen', 'shoujo', 'josei'].map((d) => caseFiltre('demo', d, capitale(d), activeDemo.has(d)))}`;
        }
        // La recherche de genres se lie APRES le rendu des tags : avant, la
        // liste est vide et il n'y aurait rien a filtrer.
        initRechercheGenres();
        renderResumeFiltres();
    }

    // Masque une section de filtres (et son libellé) quand elle est vide
    function toggleSection(gridId, hasItems) {
        const grid = document.getElementById(gridId);
        const section = grid && grid.closest('.filter-section');
        if (section) section.style.display = hasItems ? '' : 'none';
    }

    // Resynchronise l'état visuel des filtres (plusieurs filtres actifs possibles)
    function syncSidebarState() {
        document.querySelectorAll('#filterStatus [data-status]').forEach(b =>
            b.classList.toggle('active', activeStatus.has(b.dataset.status)));
        document.querySelectorAll('#filterDemo [data-demo]').forEach(i =>
            { i.checked = activeDemo.has(i.dataset.demo); });
        // Audit AMEL-05 : trois états, donc un repaint complet du bouton —
        // basculer une classe ne suffit plus, le libellé porte aussi le « − ».
        document.querySelectorAll('#filterGenres [data-tag], #filterThemes [data-tag], #filterFormats [data-tag]')
            .forEach(b => peindreTag(b));
    }

    // ── Recherche ──
    async function runSearch() {
        const grid = document.getElementById('resultsGrid');
        if (!grid) return;
        // Le resume des filtres actifs se refait ICI, et non dans chaque
        // gestionnaire : cocher un genre l'oubliait, et la rangée restait vide
        // avec sept filtres en place.
        renderResumeFiltres();
        const count = document.getElementById('resultsCount');
        // Nouvelle recherche ou filtre modifie : la grille repart de zero, donc
        // le quota de defilement automatique aussi. Apres un saut de page, en
        // revanche, on ne charge rien de plus sans geste de l'utilisateur.
        reinitAutoDefilement(sautDePage);
        sautDePage = false;

        inFlight++;
        const myReq = inFlight;
        surEtatRecherche('enCours');
        grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--text3)">
            <div class="spinner-inline"></div>
            <div style="margin-top:8px;font-size:var(--t-s)">Recherche…</div>
        </div>`;
        // P1.6 : un tourniquet centré n'occupe pas la hauteur du résultat —
        // tout saute à l'arrivée des données. Le squelette tient la place
        // exacte des cartes et annonce leur forme.
        MH.squelette?.(grid, { n: 12 });

        // Mode agrégé « Toutes les sources » : chemin dédié
        if (allSources) {
            try { await runSearchAggregate(myReq); }
            catch (err) {
                if (myReq !== inFlight) return;
                surEtatRecherche('echec');
                MH.poserEtatErreur(grid, err, { onRetry: () => runSearch() });
                grid.firstChild.style.gridColumn = '1/-1';
            }
            return;
        }

        try {
            const params = {
                limit: PER_PAGE,
                offset: (currentPage - 1) * PER_PAGE,
                sort: activeSort,
            };
            if (lastQuery)        params.q            = lastQuery;
            if (activeStatus.size) params.status      = [...activeStatus];
            if (activeDemo.size)   params.demographic = [...activeDemo];
            if (activeTags.size)   params.includedTags = [...activeTags];
            if (excludedTags.size) params.excludedTags = [...excludedTags];   // audit AMEL-05
            ajouterFiltresEtendus(params);

            const data = await API.mangas.search(params);
            if (myReq !== inFlight) return; // requête plus récente en cours
            lastResults = sansMasques(data.results || []);
            lastTotal   = data.total || 0;
            surEtatRecherche('pret');
            saveCtx();   // mémorise le contexte courant pour la prochaine visite
            syncURL();   // audit AMEL-06 : l'URL décrit ce qui est affiché

            if (count) count.innerHTML = texteCompteur(lastResults.length, lastTotal);

            if (!lastResults.length) {
                // SRC-02 : une source en panne ressemblait à un catalogue vide.
                // « Modifiez les filtres » accuse le geste de l'utilisateur
                // d'une panne qui ne lui appartient pas — et le laisse tourner
                // en rond dans des réglages qui n'y changeront rien.
                //
                // Sans aucun filtre ni recherche, il n'y a RIEN à modifier :
                // une liste vide ne peut alors venir que de la source. On le
                // dit, et on propose ce qui peut réellement aider.
                // Le compte des filtres ÉTENDUS entrait déjà dans le résumé de
                // la page mais pas ici : on cherchait pourquoi le
                // catalogue restait vide alors qu'une langue ou une année
                // filtrait encore, sans que ce message le mentionne.
                const noms = [];
                const nomDuTag = (id) => (allTags.find(t => t.id === id) || {}).name || id;
                activeTags.forEach(t => noms.push(nomDuTag(t)));
                excludedTags.forEach(t => noms.push('sans ' + nomDuTag(t)));
                activeStatus.forEach(v => noms.push(v));
                activeDemo.forEach(v => noms.push(v));
                activeLangs.forEach(v => noms.push(v));
                activeRatings.forEach(v => noms.push(v));
                if (activeYear) noms.push(String(activeYear));
                if (lastQuery) noms.push('« ' + lastQuery + ' »');

                if (noms.length) {
                    // « Modifiez les filtres » n'était qu'une phrase : aucun
                    // geste, et pas un mot sur CE QUI filtre. Le bouton
                    // « Réinitialiser » existait pourtant, dans la barre
                    // latérale — c'est-à-dire pas là où l'on est quand on
                    // constate le vide.
                    MH.poserEtatVide(grid, {
                        icone: 'search',
                        titre: 'Aucune série ne correspond',
                        texte: `${noms.length} filtre(s) actif(s) : ${noms.slice(0, 6).join(', ')}`
                            + (noms.length > 6 ? '…' : '') + '.',
                        actions: [
                            { libelle: 'Effacer les filtres', onClick: () => _reinitialiserFiltres?.() },
                            { libelle: 'Voir l\'état des sources', href: 'sources.html' },
                        ],
                    });
                    if (grid.firstChild) grid.firstChild.style.gridColumn = '1/-1';
                } else {
                    grid.innerHTML = MH.blocSourceMuette(API.sources.current);
                }
            } else {
                grid.innerHTML = lastResults.map(m => mangaCardHTML(m)).join('');
                MH.contenuPret?.('catalogue');
                MH.markFavorites(grid);
                enrichSparseCards(lastResults, myReq);   // complète auteur/statut si la liste est pauvre
            }
            renderPagination();
        } catch(err) {
            if (myReq !== inFlight) return;
            surEtatRecherche('echec');
            // `source` sert à nommer le coupable : « WeebCentral ne répond
            // pas » situe la panne EN AMONT, là où « Erreur : HTTP 504 »
            // laissait croire à un défaut d'Inko ou de la connexion.
            MH.poserEtatErreur(grid, err, {
                source: API.sources.current,
                onRetry: () => runSearch(),
            });
            grid.firstChild.style.gridColumn = '1/-1';
        }
    }

    // DEC-05 : ce qu'on a écarté (« Pas intéressé », genre masqué) ne
    // revient pas dans la grille — sauf le genre qu'on est en train de
    // filtrer : on le demande, on le voit.
    function sansMasques(liste) {
        const M = window.MH?.masquage;
        if (!M || !Array.isArray(liste)) return liste;
        const sauf = [...activeTags].map(t => (allTags.find(x => x.id === t) || {}).name || t);
        return M.filtrer(liste, null, { sauf });
    }

    const STATUS_LABELS = { ongoing: 'En cours', completed: 'Terminé', hiatus: 'En pause', cancelled: 'Annulé' };

    // Bloc info (titre + sous-titre + méta) — réutilisé par le rendu et l'enrichissement
    function cardInfoHTML(m) {
        const src = m._source || API.sources.current;
        const isNovel = MH.isNovelSource(src);
        const tags = (m.tags || []).filter(Boolean).slice(0, 3);
        const statusLabel = STATUS_LABELS[m.status] || '';
        const sub = m.author || (tags.length ? tags.join(' · ') : (isNovel ? 'Roman' : ''));
        // Trois pastilles en capitales étaient posées sur la couverture :
        // ROMAN, TERMINÉ, PAUSE. Les deux dernières répétaient MOT POUR MOT
        // le .mc-status de la ligne juste en dessous — la même donnée deux
        // fois sur la même carte, dont une par-dessus l’œuvre. La première
        // descend ici, comme dans la bibliothèque.
        // MESURÉ avant de couper. Le pied d'une carte fait 144 px ; les
        // deux actions en prennent 54, et la ligne de méta en demandait
        // 135 pour se poser. Il en manquait 53 : l'année s'affichait
        // « 201… ». Rapetisser les boutons n'en rendait que 14.
        //
        // Donc on enlève, et on enlève ce qui dit le moins. Toujours sur
        // cette page : la démographie annonce « Shounen » sur 19 cartes
        // des 24, et la colonne de gauche la filtre déjà — c'est le seul
        // des trois faits qui ne distingue presque rien. Le statut reste,
        // parce qu'il est le seul qui change ce qu'on FAIT : une série
        // terminée se commence sans risque, une série en pause attend.
        // L'année reste, parce qu'elle situe l'œuvre.
        //
        // « Roman » reste aussi : lui ne se répète pas, il dit qu'on va
        // lire du texte et non des planches. La fiche série, elle, montre
        // toujours la démographie — là, il y a la place.
        const metaBits = [];
        // L'année vient du site scrapé : échappée comme le reste. Le statut,
        // lui, n'est écrit que s'il fait partie des statuts connus (statusLabel).
        if (statusLabel) metaBits.push(`<span class="mc-status mc-${m.status}">${statusLabel}</span>`);
        if (m.year) metaBits.push(`<span class="mc-year">${MH.esc(m.year)}</span>`);
        if (isNovel) metaBits.push('<span class="mc-demo">Roman</span>');
        if (m._sourceName && allSources) metaBits.push(`<span class="mc-demo">${MH.esc(m._sourceName)}</span>`);
        // La légende REND AUSSI ses deux actions, et c'est une correction
        // de fond : `enrichSparseCards` remplace le contenu de
        // `.manga-card-info` par le retour de cette fonction. Tant qu'elle
        // ne rendait que du texte, l'enrichissement d'arrière-plan
        // SUPPRIMAIT le cœur et le « + » de la carte — vérifié dans la
        // page. Les œuvres concernées sont précisément celles dont la
        // source ne donne ni auteur ni statut (SushiScan, Chireads) : les
        // cartes les plus pauvres perdaient aussi leurs boutons.
        return `<div class="manga-card-title">${MH.esc(m.title)}</div>
                ${sub ? `<div class="manga-card-author">${MH.esc(sub)}</div>` : ''}
                <div class="manga-card-pied">
                    ${metaBits.length ? `<div class="manga-card-meta">${metaBits.join('')}</div>` : '<span></span>'}
                    ${cardActionsHTML(m, src)}
                </div>`;
    }

    // Audit AMEL-39 : l'ajout à une liste n'était possible que depuis la
    // fiche série — il fallait donc ouvrir chaque titre pour le ranger,
    // alors qu'on constitue une liste EN parcourant le catalogue.
    function cardActionsHTML(m, src) {
        return `<div class="manga-card-actions">
            <button class="card-list-btn" data-addlist="${MH.esc(m.id)}" data-src="${MH.esc(src)}"
                    data-title="${MH.esc(m.title || '')}" data-cover="${MH.esc(m.cover || '')}"
                    title="Ajouter à une liste" aria-label="Ajouter « ${MH.esc(m.title)} » à une liste">+</button>
            <button class="card-fav-btn" data-fav="${MH.esc(m.id)}" title="Ajouter aux favoris" aria-pressed="false"
                    aria-label="Ajouter « ${MH.esc(m.title)} » aux favoris">${MH.heartIcon(false)}</button>
        </div>`;
    }

    // Une œuvre est "pauvre" si sa liste ne fournit ni auteur, ni statut, ni genres
    function isSparse(m) { return !m.author && !m.status && !(m.tags || []).length; }

    function mangaCardHTML(m) {
        const src = m._source || API.sources.current;
        const srcNsfw = (sourcesList.find(s => s.id === src) || {}).nsfw;
        // Audit C3 : lien « étendu » + cœur en frère (plus de bouton dans un lien)
        return `
        <div class="manga-card" data-manga-id="${MH.esc(m.id)}">
            <a href="serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(src)}" class="manga-card-link" aria-label="${MH.esc(m.title)}"${MH.nsfwCardAttrs(m, srcNsfw)}></a>
            <div class="manga-card-cover">
                <img src="${MH.cover(m.cover)}" alt="${MH.esc(m.title)}" loading="lazy" decoding="async"
                     data-repli="${MH.placeholderCover(m.id)}">
            </div>
            <div class="manga-card-info">${cardInfoHTML(m)}</div>
        </div>`;
    }

    // Enrichit en arrière-plan les cartes "pauvres" via getManga (sources dont la
    // liste n'expose pas l'auteur/statut, ex. SushiScan, Chireads). Throttlé + caché serveur.
    async function enrichSparseCards(list, reqId) {
        const src = API.sources.current;
        // Plafond (audit N48) : sans lui, jusqu'à 24 requêtes getManga
        // supplémentaires partaient par page affichée vers des sites de
        // scraping déjà fragiles (SushiScan + Cloudflare). 8 suffisent à
        // enrichir le haut de la grille ; le reste s'affine à l'ouverture
        // de la fiche.
        const need = list.filter(isSparse).slice(0, 8);
        if (!need.length) return;
        let i = 0;
        const worker = async () => {
            while (i < need.length) {
                if (reqId !== inFlight) return;          // une recherche plus récente a pris le relais
                const m = need[i++];
                try {
                    const full = await API.mangas.getFrom(src, m.id);
                    if (reqId !== inFlight || !full || isSparse(full)) continue;
                    const card = [...document.querySelectorAll('#resultsGrid .manga-card')]
                        .find(c => c.dataset.mangaId === String(m.id));
                    const info = card?.querySelector('.manga-card-info');
                    if (info) {
                        info.innerHTML = cardInfoHTML(full);
                        // Le cœur est reconstruit : il repart de l'état
                        // « pas en favori ». On le remet à ce qu'il est.
                        MH.markFavorites?.(card);
                    }
                } catch (e) { window.MH?.err?.('catalogue.js', e); }
            }
        };
        await Promise.all([worker(), worker(), worker()]);   // 3 requêtes en parallèle max
    }

    function renderPagination() {
        const el = document.getElementById('pagination');
        if (!el) return;
        const pages = Math.ceil(lastTotal / PER_PAGE);
        if (pages <= 1) { el.innerHTML = ''; return; }
        let html = `<button class="page-btn" data-page="${currentPage - 1}" aria-label="Page précédente" ${currentPage === 1 ? 'disabled' : ''}>‹</button>`;
        const visible = [];
        for (let i = Math.max(1, currentPage - 2); i <= Math.min(pages, currentPage + 2); i++) visible.push(i);
        if (visible[0] > 1) { html += `<button class="page-btn" data-page="1" aria-label="Page 1">1</button>`; if (visible[0] > 2) html += `<span class="page-sep">…</span>`; }
        visible.forEach(i => { html += `<button class="page-btn ${i === currentPage ? 'active' : ''}" data-page="${i}" aria-label="Page ${i}"${i === currentPage ? ' aria-current="page"' : ''}>${i}</button>`; });
        if (visible[visible.length-1] < pages) { if (visible[visible.length-1] < pages - 1) html += `<span class="page-sep">…</span>`; html += `<button class="page-btn" data-page="${pages}" aria-label="Page ${pages}">${pages}</button>`; }
        html += `<button class="page-btn" data-page="${currentPage + 1}" aria-label="Page suivante" ${currentPage === pages ? 'disabled' : ''}>›</button>`;
        el.innerHTML = html;
        renderLoadMore(pages);
    }


    // Compteur honnete (defaut releve avec le blocage a 48 series).
    // Beaucoup de sources ne connaissent pas la taille de leur catalogue et
    // renvoient un total « page pleine » : une borne BASSE valant exactement
    // « ce qui est charge + une page de plus ». Affiche tel quel, ca donnait
    // « 168 sur 192 series » sur un catalogue de plusieurs MILLIERS de titres —
    // un chiffre faux, qui laisse croire qu'on touche au bout.
    //
    // On ne peut pas deviner le vrai total. On peut, en revanche, ne pas
    // affirmer ce qu'on ne sait pas : quand le total porte cette signature, on
    // dit ce qui est charge et qu'il y en a d'autres.
    // Quand tout est chargé, le total est exact : « 1 sur 1 » tombait dans
    // la signature de la borne basse et s'affichait « d'autres sont
    // disponibles » sous un résultat unique.
    function estBorneBasse(charges, total) {
        return charges < total && total <= charges + PER_PAGE;
    }

    // Le même constat, en libellé de bouton : on ne promet un nombre que
    // quand on le connaît.
    function libelleVoirResultats(etat) {
        if (etat === 'enCours') return 'Recherche…';
        if (etat === 'echec') return 'Voir les résultats';
        // Nombre entier, pas `MH.fmt` : « Voir 1k résultats » sur un bouton
        // qui doit dire ce qu'on va trouver est trop vague.
        const n = (v) => Number(v).toLocaleString((typeof MH !== 'undefined' && MH.locale ? MH.locale() : 'fr-FR'));
        const charges = lastResults.length;
        if (!charges) return 'Aucun résultat';
        if (estBorneBasse(charges, lastTotal) && !allSources) return `Voir les résultats (${n(charges)}+)`;
        const total = Math.max(lastTotal, charges);
        return total === 1 ? 'Voir 1 résultat' : `Voir ${n(total)} résultats`;
    }

    function texteCompteur(charges, total) {
        const n = (v) => (MH.fmt ? MH.fmt(v) : String(v));
        if (!charges) return 'Aucune série';
        if (estBorneBasse(charges, total)) return `Plus de <strong>${n(charges)}</strong> séries`;
        if (total <= charges) return `<strong>${n(charges)}</strong> ${charges > 1 ? 'séries' : 'série'}`;
        return `<strong>${n(charges)}</strong> sur <strong>${n(total)}</strong> séries`;
    }


    // ── Filtres étendus (année, langue, classification) ──────
    // On n'envoie QUE ce que la source déclare honorer. Envoyer un filtre
    // qu'elle ignore ne casse rien, mais laisse croire qu'il agit — et c'est
    // exactement le défaut qu'on corrige ici : `year` et `contentRating`
    // étaient acceptés par MangaDex depuis le début, sans aucune interface.
    function sourceGere(cle) {
        if (allSources) return true;            // agrégé : au moins une source peut gérer
        const dec = sourceInfo && sourceInfo.filters;
        return !dec || dec.includes(cle);       // pas de déclaration = on ne préjuge pas
    }
    function ajouterFiltresEtendus(params) {
        if (activeYear && sourceGere('year')) params.year = activeYear;
        if (activeLangs.size && sourceGere('lang')) params.lang = [...activeLangs];
        if (activeRatings.size && sourceGere('contentRating')) params.contentRating = [...activeRatings];
    }

    // Masque les sections que la source courante n'honore pas. Un filtre visible
    // qui ne change rien est pire qu'un filtre absent : on le coche, le résultat
    // ne bouge pas, et on croit le catalogue cassé.
    function syncSectionsFiltres() {
        if (!allSources && !sourceInfo) return;
        document.querySelectorAll('.filter-section[data-filter]').forEach(sec => {
            // Thèmes et formats dépendent aussi de la liste des genres : tant
            // qu'elle n'est pas lue, ils restent comme la dernière fois.
            if (!genresLus && ['themes', 'formats'].includes(sec.dataset.groupe)) return;
            sec.hidden = !sourceGere(sec.dataset.filter);
        });
    }

    // ── Quels filtres montrer, avant que le hub ait répondu ──
    const rangeeFiltres = document.getElementById('filtersSidebar');
    const cleFiltres = () => (allSources ? '*' : API.sources.current);
    function filtresMemorises() {
        const l = MEMOIRE.montres(cleFiltres());
        if (!l || !rangeeFiltres) return;
        for (const s of rangeeFiltres.querySelectorAll('.filter-section')) s.hidden = !l.includes(s.dataset.groupe);
        rangeeFiltres.removeAttribute('data-attente');
    }
    async function filtresConnus(attendre = []) {
        const cle = cleFiltres();
        await Promise.all(attendre);
        if (!rangeeFiltres || cle !== cleFiltres()) return;
        rangeeFiltres.removeAttribute('data-attente');
        if (sourceInfo) MEMOIRE.garderMontres(cle, [...rangeeFiltres.querySelectorAll('.filter-section')].filter(s => !s.hidden && s.style.display !== 'none').map(s => s.dataset.groupe));
    }

    const LANGUES = [
        ['fr', 'Français'], ['en', 'Anglais'], ['es', 'Espagnol'], ['es-la', 'Espagnol (LatAm)'],
        ['pt-br', 'Portugais (BR)'], ['de', 'Allemand'], ['it', 'Italien'], ['ru', 'Russe'],
        ['ja', 'Japonais'], ['ko', 'Coréen'], ['zh', 'Chinois'],
    ];
    const CLASSIFICATIONS = [
        ['safe', 'Tout public'], ['suggestive', 'Suggestif'], ['erotica', 'Érotique'],
    ];

    function renderFiltresEtendus() {
        // Année : liste déroulante plutôt que saisie libre. L'API attend une
        // année EXACTE ; un champ texte inviterait à taper « 2020-2024 », qui
        // ne renverrait rien sans expliquer pourquoi.
        const selY = document.getElementById('filterYear');
        if (selY && selY.options.length <= 1) {
            const courante = new Date().getFullYear();
            for (let a = courante; a >= 1960; a--) {
                const o = document.createElement('option');
                o.value = String(a); o.textContent = String(a);
                selY.appendChild(o);
            }
        }
        if (selY) {
            selY.value = activeYear || '';
            if (!selY.dataset.lie) {
                selY.dataset.lie = '1';
                selY.addEventListener('change', () => {
                    activeYear = selY.value;
                    currentPage = 1; runSearch(); renderResumeFiltres();
                });
            }
        }

        const zoneL = document.getElementById('filterLang');
        if (zoneL && !zoneL.dataset.lie) {
            zoneL.dataset.lie = '1';
            zoneL.innerHTML = LANGUES.map(([c, n]) =>
                '<button type="button" class="filter-tag" data-lang="' + c + '" aria-pressed="false">' + MH.esc(n) + '</button>').join('');
            zoneL.addEventListener('click', (e) => {
                const b = e.target.closest('[data-lang]'); if (!b) return;
                const c = b.dataset.lang;
                if (activeLangs.has(c)) activeLangs.delete(c); else activeLangs.add(c);
                majEtatChips(zoneL, 'lang', activeLangs);
                currentPage = 1; runSearch(); renderResumeFiltres();
            });
        }
        if (zoneL) majEtatChips(zoneL, 'lang', activeLangs);

        const zoneR = document.getElementById('filterRating');
        if (zoneR && !zoneR.dataset.lie) {
            zoneR.dataset.lie = '1';
            zoneR.innerHTML = MH.html`${CLASSIFICATIONS.map(([c, n]) => caseFiltre('rating', c, n, false))}`;
            zoneR.addEventListener('change', (e) => {
                const i = e.target.closest('[data-rating]'); if (!i) return;
                if (i.checked) activeRatings.add(i.dataset.rating); else activeRatings.delete(i.dataset.rating);
                currentPage = 1; runSearch(); renderResumeFiltres();
            });
        }
        if (zoneR) {
            zoneR.querySelectorAll('[data-rating]').forEach(i => { i.checked = activeRatings.has(i.dataset.rating); });
        }
    }
    function majEtatChips(zone, attr, ens) {
        zone.querySelectorAll('[data-' + attr + ']').forEach(b => {
            const on = ens.has(b.dataset[attr]);
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', String(on));
        });
    }

    // ── Résumé des filtres actifs ────────────────────────────
    // Ce qui filtre se voit au-dessus des couvertures — au téléphone aussi, la
    // feuille refermée — et se retire d'un geste. Le bouton de chaque filtre
    // dit en plus ce qu'il retient.
    function renderResumeFiltres() {
        const bloc = document.getElementById('filterSummary');
        const zone = document.getElementById('filterActiveChips');
        if (!bloc || !zone) return;
        // MangaDex identifie ses genres par UUID : le resume affichait
        // « ea2bc92d-1c26-4930-9b7c-d5c0dc1b6869 » la ou l'utilisateur avait
        // coche « Historical ». Illisible, et impossible a retirer sciemment.
        const nomTag = (id) => (allTags.find(t => t.id === id) || {}).name || id;
        const nomLangue = (v) => (LANGUES.find(x => x[0] === v) || [null, v])[1];
        const nomClasse = (v) => (CLASSIFICATIONS.find(x => x[0] === v) || [null, v])[1];
        const actifs = [];
        activeTags.forEach(t    => actifs.push({ k: 'tag', v: t, l: nomTag(t) }));
        excludedTags.forEach(t  => actifs.push({ k: 'sans', v: t, l: 'sans ' + nomTag(t) }));
        activeStatus.forEach(v  => actifs.push({ k: 'statut', v, l: NOMS_STATUT[v] || v }));
        activeDemo.forEach(v    => actifs.push({ k: 'demo', v, l: capitale(v) }));
        activeLangs.forEach(v   => actifs.push({ k: 'langue', v, l: nomLangue(v) }));
        activeRatings.forEach(v => actifs.push({ k: 'classification', v, l: nomClasse(v) }));
        if (activeYear) actifs.push({ k: 'annee', v: activeYear, l: activeYear });

        bloc.hidden = !actifs.length;
        const groupeDe = (id) => ({ theme: 'themes', format: 'formats' })[(allTags.find(t => t.id === id) || {}).group] || 'genres';
        const noms = {};
        for (const a of actifs) {
            const g = a.k === 'tag' || a.k === 'sans' ? groupeDe(a.v) : a.k === 'demo' ? 'public' : a.k;
            (noms[g] = noms[g] || []).push(a.l);
        }
        window.MHCatFiltres?.peindre(document.getElementById('filtersSidebar'), noms);
        zone.innerHTML = actifs.map(a =>
            '<button type="button" class="filter-active-chip" data-off="' + MH.esc(a.k) + '" data-val="' + MH.esc(a.v) + '"'
            + ' aria-label="Retirer le filtre ' + MH.esc(a.l) + '">' + MH.esc(a.l) + ' <span aria-hidden="true">×</span></button>').join('');
        if (!zone.dataset.lie) {
            zone.dataset.lie = '1';
            zone.addEventListener('click', (e) => {
                const b = e.target.closest('[data-off]'); if (!b) return;
                const off = b.dataset.off, val = b.dataset.val;
                if (off === 'tag')                 activeTags.delete(val);
                else if (off === 'sans')           excludedTags.delete(val);
                else if (off === 'statut')         activeStatus.delete(val);
                else if (off === 'demo')           activeDemo.delete(val);
                else if (off === 'langue')         activeLangs.delete(val);
                else if (off === 'classification') activeRatings.delete(val);
                else if (off === 'annee')          activeYear = '';
                currentPage = 1;
                renderFiltresEtendus();
                renderFilterSidebar();
                runSearch();
                renderResumeFiltres();
            });
        }
    }

    // Recherche dans la liste des genres : des dizaines de tags, sans quoi
    // trouver « Psychological » demande de parcourir toute la liste.
    function initRechercheGenres() {
        const inp = document.getElementById('filterGenreSearch');
        const zone = document.getElementById('filterGenres');
        if (!inp || !zone || inp.dataset.lie) return;
        inp.dataset.lie = '1';
        inp.addEventListener('input', () => {
            const q = inp.value.trim().toLowerCase();
            let visibles = 0;
            const plus = zone.querySelector('.filter-plus');
            if (plus) plus.hidden = !!q;
            zone.querySelectorAll('.filter-tag').forEach(b => {
                const ok = !q || b.textContent.toLowerCase().includes(q);
                b.hidden = !ok;
                if (ok) visibles++;
            });
            let vide = zone.querySelector('.filter-empty');
            if (!visibles) {
                if (!vide) {
                    vide = document.createElement('div');
                    vide.className = 'filter-empty';
                    vide.textContent = 'Aucun genre ne correspond';
                    zone.appendChild(vide);
                }
                vide.hidden = false;
            } else if (vide) { vide.hidden = true; }
            if (!q) replierGroupe(zone);
        });
    }

    // ── Chargement de la suite (audit AMEL-09) ───────────────
    // 24 séries par page pour parcourir un catalogue de plusieurs dizaines de
    // milliers de titres : la pagination oblige à repartir du haut à chaque
    // clic, et fait perdre le fil.
    //
    // Choix : la pagination RESTE (elle permet d'aller directement page 40 et
    // rend l'état adressable, cf. AMEL-06), et un bouton « Charger la suite »
    // ajoute la page suivante à la fin de la grille. Un observateur le
    // déclenche quand on approche du bas — mais ce n'est qu'un raccourci :
    // le bouton existe, il est focusable au clavier, et rien ne dépend du
    // déclenchement de l'observateur. Même principe que le rendu progressif de
    // la bibliothèque (PERF-05) : un défaut de confort ne doit jamais devenir
    // un contenu inatteignable.
    let loadMoreObserver = null;
    let chargementEnCours = false;

    // Le raccourci avait mange la fonctionnalite. L'observateur se declenche
    // 400 px AVANT le bas : la grille grandissait donc toujours plus vite
    // qu'on ne descendait, et la barre de pagination — qui se trouve sous le
    // bouton — restait hors d'atteinte. Sur MangaDex elle annonce 3 483 pages
    // que personne ne pouvait atteindre autrement qu'en modifiant l'URL.
    //
    // Le chargement automatique est donc BORNE. Passe ce seuil, le bouton
    // « Charger la suite » reste (rien ne devient inatteignable) et la
    // pagination redevient accessible. Le compteur est remis a zero a chaque
    // nouvelle recherche, chaque changement de filtre et chaque saut de page :
    // la borne vaut par serie de defilement, pas pour la session.
    const AUTO_MAX = 2;
    let autoCharges = 0;
    // Un saut de page est une demande EXPLICITE : « montre-moi la page 3 ».
    // Y ajouter d'office la page 4 — ce que faisait l'observateur, la grille
    // etant courte apres un saut — repondait a cote et rendait le numero de
    // page actif faux (on cliquait 3, l'URL affichait 4).
    let sautDePage = false;
    function reinitAutoDefilement(desactive) { autoCharges = desactive ? AUTO_MAX : 0; }

    function renderLoadMore(pages) {
        const zone = document.getElementById('pagination');
        if (!zone) return;
        document.getElementById('catLoadMore')?.remove();
        loadMoreObserver?.disconnect();
        if (currentPage >= pages) return;

        const btn = document.createElement('button');
        btn.id = 'catLoadMore';
        btn.className = 'btn btn-secondary';
        btn.style.cssText = 'display:block;margin:18px auto 0';
        btn.textContent = 'Charger la suite';
        zone.parentNode.insertBefore(btn, zone);
        btn.addEventListener('click', () => chargerSuite(btn, pages));

        if (autoCharges < AUTO_MAX) {
            loadMoreObserver = new IntersectionObserver((entries) => {
                if (!entries.some(e => e.isIntersecting)) return;
                if (autoCharges >= AUTO_MAX) { loadMoreObserver?.disconnect(); return; }
                autoCharges += 1;
                chargerSuite(btn, pages);
            }, { rootMargin: '400px' });
            loadMoreObserver.observe(btn);
        }
    }

    async function chargerSuite(btn, pages) {
        if (chargementEnCours || currentPage >= pages) return;
        chargementEnCours = true;
        btn.disabled = true;
        btn.textContent = 'Chargement…';
        const grid = document.getElementById('catalogueGrid') || document.getElementById('resultsGrid');
        try {
            const params = { limit: PER_PAGE, offset: currentPage * PER_PAGE, sort: activeSort };
            if (lastQuery)         params.q            = lastQuery;
            if (activeStatus.size) params.status       = [...activeStatus];
            if (activeDemo.size)   params.demographic  = [...activeDemo];
            if (activeTags.size)   params.includedTags = [...activeTags];
            if (excludedTags.size) params.excludedTags = [...excludedTags];
            ajouterFiltresEtendus(params);

            const data = await API.mangas.search(params);
            const nouveaux = sansMasques(data.results || []);
            // Le total DOIT etre relu a chaque page. Plusieurs sources ne
            // connaissent pas la taille de leur catalogue et renvoient un
            // total « page pleine » : une borne BASSE qui grandit a mesure
            // qu'on avance (48, puis 72, puis 96…). Fige au premier appel, il
            // faisait croire a 2 pages et le bouton « Charger la suite »
            // disparaissait apres 48 series — sur un catalogue de plusieurs
            // milliers de titres.
            //
            // On prend la NOUVELLE valeur, jamais le maximum : sur la derniere
            // page, une source honnete renvoie un total plus PETIT que la borne
            // precedente (offset + ce qui reste). Garder le maximum proposerait
            // alors une page qui n'existe pas.
            if (Number.isFinite(data.total) && data.total > 0) lastTotal = data.total;
            currentPage += 1;
            if (grid && nouveaux.length) {
                grid.insertAdjacentHTML('beforeend', nouveaux.map(m => mangaCardHTML(m)).join(''));
                MH.markFavorites(grid);
                lastResults = lastResults.concat(nouveaux);
            }
            const count = document.getElementById('resultsCount');
            if (count) count.innerHTML = texteCompteur(lastResults.length, lastTotal);
            saveCtx(); syncURL();
            renderPagination();   // recrée le bouton pour la page d'après, ou le retire
        } catch (e) {
            btn.disabled = false;
            btn.textContent = 'Réessayer';
            MH.toast?.('Chargement interrompu : ' + e.message);
        } finally {
            chargementEnCours = false;
        }
    }

    // ══ Sections annexes ══════════════════════════════════════

    // Les incontournables (top populaires du moment)
    async function renderTeamPicks() {
        const el = document.getElementById('teamPicksGrid');
        if (!el) return;
        try {
            const data = await API.mangas.popular({ limit: 3 });
            const picks = (data.results || []).slice(0, 3);
            if (!picks.length) { el.closest('.team-picks-section')?.remove(); return; }
            el.innerHTML = picks.map((m, i) => `
                <div class="team-pick-card" data-href="serie.html?id=${encodeURIComponent(m.id)}" role="link" tabindex="0">
                    <div class="team-pick-bg" style="background-image:url('${m.cover || ''}')"></div>
                    <div class="team-pick-content">
                        <span class="badge badge-orange team-pick-badge">#${i + 1} POPULAIRE</span>
                        <div class="team-pick-title">${MH.esc(m.title)}</div>
                        <div class="team-pick-subtitle">${MH.esc((m.tags || []).slice(0, 3).join(' · ') || m.author || '')}</div>
                    </div>
                </div>`).join('');
        } catch (e) { el.closest('.team-picks-section')?.remove(); }
    }

    // Focus du moment (une série mise en avant)
    async function renderFocus() {
        const el = document.getElementById('catalogueFocus');
        if (!el) return;
        try {
            const data = await API.mangas.popular({ limit: 10 });
            const list = data.results || [];
            if (!list.length) { el.remove(); return; }
            // Audit CAT2 : « du moment » = stable sur la journée (seed = date),
            // plus un tirage aléatoire différent à chaque rechargement.
            const daySeed = Math.floor(Date.now() / 86400000);
            const m = list[daySeed % list.length];
            el.innerHTML = `
                <div class="focus-label">Focus du moment</div>
                <div class="focus-cover"><img src="${MH.cover(m.cover)}" alt="${MH.esc(m.title)}" loading="lazy" decoding="async"></div>
                <div class="focus-title">${MH.esc(m.title)}</div>
                <div class="focus-stats">
                    <div class="focus-stat"><div class="focus-stat-label">Statut</div><div class="focus-stat-value">${m.status === 'completed' ? 'Terminé' : m.status === 'hiatus' ? 'En pause' : 'En cours'}</div></div>
                    <div class="focus-stat"><div class="focus-stat-label">Année</div><div class="focus-stat-value">${MH.esc(m.year || '—')}</div></div>
                </div>
                <a class="btn btn-primary btn-sm" style="width:100%;margin-top:10px;justify-content:center" href="serie.html?id=${encodeURIComponent(m.id)}">Voir la fiche</a>`;
        } catch (e) { el.remove(); }
    }

    // Dernières sorties (sidebar)
    async function renderLatestMini() {
        const el = document.getElementById('weekCalendar');
        if (!el) return;
        el.innerHTML = '<div class="latest-mini-loading"><span class="spinner-inline" style="width:12px;height:12px;border-width:1px"></span></div>';
        try {
            const data = await API.mangas.latest({ limit: 6 });
            const list = (data.results || []).slice(0, 6);
            const src = API.sources.current;
            if (!list.length) { MH.poserEtatVide(el, { titre: 'Rien pour l’instant', densite: 'compact' }); return; }
            el.innerHTML = `<div class="latest-mini">` + list.map((m, i) => `
                <a class="latest-mini-row" href="serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(src)}" title="${MH.esc(m.title)}">
                    <span class="latest-mini-rank">${i + 1}</span>
                    <span class="latest-mini-cover">
                        <img src="${MH.cover(m.coverThumb, m.cover)}" alt="" loading="lazy" decoding="async" data-repli="noimg" data-repli-parent=".latest-mini-cover">
                    </span>
                    <span class="latest-mini-info">
                        <span class="latest-mini-title">${MH.esc(m.title)}</span>
                        <span class="latest-mini-sub">${m.lastChapter ? 'Ch. ' + m.lastChapter : (m.status === 'completed' ? 'Terminé' : 'Mis à jour')}</span>
                    </span>
                </a>`).join('') + `</div>`;
        } catch (e) { el.innerHTML = '<div class="latest-mini-empty">Indisponible.</div>'; }
    }

    // Mes collections (mini)
    async function renderCollectionsMini() {
        const el = document.getElementById('collectionsMiniGrid');
        const section = el?.closest('.catalogue-collections');
        if (!el) return;
        await (API.ready || Promise.resolve());   // arrivée directe : la session s'ouvre à peine
        if (!API.isLoggedIn()) return;
        try {
            const lists = await API.me.lists();
            if (!lists || !lists.length) return;   // la section reste masquée
            // Les listes remplies d'abord : une liste vide n'a rien à montrer ici.
            const vues = lists.filter((l) => l.items?.length).slice(0, 3);
            if (!vues.length) return;
            el.innerHTML = vues.map((l) => MH.html`<a class="collection-mini-card" href="collection-detail.html?id=${l.id}">
                <span class="collection-mini-cover" aria-hidden="true">${l.items.slice(0, 3).map((i) => {
        const repli = MH.placeholderCover(i.id);
        return MH.html`<span><img src="${MH.brut(MH.cover(i.cover, repli))}" alt="" loading="lazy" data-repli="${MH.brut(repli)}"></span>`;
    })}</span>
                <span class="collection-mini-info"><span class="collection-mini-title">${l.name}</span>
                    <span class="collection-mini-meta">${l.items.length} série${l.items.length > 1 ? 's' : ''}</span></span></a>`.toString()).join('');
            if (section) section.hidden = false;
        } catch (e) { window.MH?.err?.('catalogue.js', e); }
    }

    // ══ Événements (tous bindés UNE fois) ═════════════════════
    function bindEvents() {
        // Tags (genres, thèmes, formats — même set activeTags, délégation)
        // Audit AMEL-05 : cycle à trois temps sur un même bouton —
        // neutre → inclus → EXCLU → neutre. Un second clic est le geste
        // naturel pour dire « pas celui-là » ; l'alternative (clic droit)
        // n'existe pas au toucher et reste invisible tant qu'on ne l'a pas
        // découverte.
        const cycleTag = (id) => {
            if (activeTags.has(id))        { activeTags.delete(id); excludedTags.add(id); }
            else if (excludedTags.has(id)) { excludedTags.delete(id); }
            else                           { activeTags.add(id); }
        };
        const onTagClick = async e => {
            const btn = e.target.closest('[data-tag]');
            if (!btn) return;
            cycleTag(btn.dataset.tag);
            peindreTag(btn);
            currentPage = 1;
            await runSearch();
        };
        ['filterGenres', 'filterThemes', 'filterFormats'].forEach(id =>
            document.getElementById(id)?.addEventListener('click', onTagClick));

        // Statut (multi : on ajoute/retire du set)
        document.getElementById('filterStatus')?.addEventListener('click', async e => {
            const btn = e.target.closest('[data-status]');
            if (!btn) return;
            const v = btn.dataset.status;
            activeStatus.has(v) ? activeStatus.delete(v) : activeStatus.add(v);
            syncSidebarState();
            currentPage = 1;
            await runSearch();
        });

        // Démographie (multi)
        document.getElementById('filterDemo')?.addEventListener('change', async e => {
            const inp = e.target.closest('[data-demo]');
            if (!inp) return;
            inp.checked ? activeDemo.add(inp.dataset.demo) : activeDemo.delete(inp.dataset.demo);
            syncSidebarState();
            currentPage = 1;
            await runSearch();
        });

        // Reset
        document.getElementById('filtersReset')?.addEventListener('click', reinitialiserFiltres);
        async function reinitialiserFiltres() {
            activeTags.clear(); excludedTags.clear(); activeStatus.clear(); activeDemo.clear();
            // Les filtres étendus doivent partir aussi : une réinitialisation
            // qui en laisse trois en place n'en est pas une, et l'utilisateur
            // cherche ensuite pourquoi le catalogue reste filtré.
            activeLangs.clear(); activeRatings.clear(); activeYear = '';
            const inpG = document.getElementById('filterGenreSearch');
            if (inpG) { inpG.value = ''; inpG.dispatchEvent(new Event('input')); }
            lastQuery = ''; currentPage = 1; activeSort = 'popularity';
            const sortSel = document.getElementById('sortSelect'); if (sortSel) sortSel.value = 'popularity';
            renderFilterSidebar();
            renderFiltresEtendus();
            renderResumeFiltres();
            await runSearch();
        }
        // Exposee au module : l'etat "aucun resultat" doit pouvoir la
        // proposer, et non se contenter de dire « Modifiez les filtres ».
        _reinitialiserFiltres = reinitialiserFiltres;

        // Pagination (délégation — bindé une seule fois)
        document.getElementById('pagination')?.addEventListener('click', async e => {
            const b = e.target.closest('[data-page]');
            if (!b || b.disabled) return;
            const p = +b.dataset.page;
            const pages = Math.ceil(lastTotal / PER_PAGE);
            if (p < 1 || p > pages || p === currentPage) return;
            currentPage = p;
            sautDePage = true;
            window.scrollTo({ top: 0, behavior: 'smooth' });
            await runSearch();
        });

        // Tri
        const sortSel = document.getElementById('sortSelect');
        if (sortSel) {
            syncSortOptions();
            sortSel.value = activeSort;
            if (sortSel.value !== activeSort) sortSel.value = 'popularity'; // valeur inconnue
            sortSel.addEventListener('change', async () => {
                activeSort = sortSel.value;
                currentPage = 1;
                await runSearch();
            });
        }

        // Vue grille / liste
        document.querySelectorAll('.view-btn').forEach(b => b.addEventListener('click', () => {
            viewMode = b.dataset.view;
            document.querySelectorAll('.view-btn').forEach(x => x.classList.toggle('active', x === b));
            document.getElementById('resultsGrid')?.classList.toggle('list-view', viewMode === 'list');
            MEMOIRE.garderVue(viewMode);
        }));
        // Applique la vue restauree au chargement
        document.querySelectorAll('.view-btn').forEach(x => x.classList.toggle('active', x.dataset.view === viewMode));
        document.getElementById('resultsGrid')?.classList.toggle('list-view', viewMode === 'list');

        // Lecture aléatoire
        document.getElementById('btnRandom')?.addEventListener('click', async () => {
            const btn = document.getElementById('btnRandom');
            if (btn) { btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = 'Tirage…'; }
            try {
                const data = await API.mangas.popular({ limit: 100 });
                const list = data.results || [];
                if (!list.length) { MH.toast?.('Aucun manga à tirer'); return; }
                const m = list[Math.floor(Math.random() * list.length)];
                window.location.href = `serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(API.sources.current || '')}`;
            } catch (e) {
                MH.toast?.('Erreur : ' + e.message);
            } finally {
                if (btn) { btn.disabled = false; if (btn.dataset.label) btn.textContent = btn.dataset.label; }
            }
        });

        // Le toggle des favoris (cœurs de cartes) est géré globalement dans global.js.

        // URL query (entrée via header search)
        if (lastQuery) {
            const input = document.getElementById('headerSearch');
            if (input) input.value = lastQuery;
        }
    }

    // ── IX.6 : les filtres passent dans une feuille montante ──
    // Sur téléphone, la rangée de filtres repousserait le catalogue hors de
    // l'écran. On ouvre donc les mêmes filtres dans une feuille.
    //
    // Le nœud est DÉPLACÉ, pas recopié. Recopier le balisage aurait dupliqué
    // dix-huit contrôles et tous leurs gestionnaires — deux jeux de filtres à
    // tenir synchronisés, et le premier écart passe inaperçu. Déplacer garde
    // un seul état, celui qui marche déjà.
    function initFeuilleFiltres() {
        const barre = document.getElementById('filtersSidebar');
        if (!barre || !window.MH?.feuille) return;

        // `matchMedia` plutôt qu'un écouteur `resize` : `resize` se déclenche à
        // chaque pixel (et pas du tout quand la fenêtre change autrement —
        // rotation, mode fenêtré, outils de développement). La requête média,
        // elle, prévient exactement quand on FRANCHIT la frontière, une seule
        // fois. Vérifié : avec `resize`, passer de 375 à 1274 px laissait la
        // rangée masquée et le bouton affiché.
        const mq = window.matchMedia('(max-width: 900px)');
        const surTelephone = () => mq.matches;
        const bouton = document.getElementById('btnFiltresFeuille');
        const nombre = document.getElementById('catFiltresN');
        window.MHCatFiltres?.monter(barre);
        if (!bouton || !nombre) return;

        // Le compteur sur le bouton dit ce qui est actif SANS ouvrir la
        // feuille : sans lui, il faut ouvrir pour savoir si on filtre.
        const compter = () => activeTags.size + excludedTags.size + activeStatus.size + activeDemo.size
            + activeLangs.size + activeRatings.size + (activeYear ? 1 : 0);
        const majBouton = () => {
            const n = compter();
            nombre.textContent = String(n);
            nombre.hidden = !n;
        };

        let ouverte = null;
        // « Voir les résultats » ne disait pas CE QU'on allait voir : on
        // réglait trois filtres à l'aveugle, on refermait, et l'on découvrait
        // une grille vide. Les filtres s'appliquent déjà en direct derrière la
        // feuille ; le bouton en rapporte maintenant le compte.
        let etatRecherche = 'pret';
        surEtatRecherche = (etat) => {
            etatRecherche = etat;
            ouverte?.majPied(0, libelleVoirResultats(etat));
        };
        const placer = () => {
            ['filterGenres', 'filterThemes', 'filterFormats'].forEach((id) => replierGroupe(document.getElementById(id)));
            if (surTelephone()) {
                bouton.style.display = '';
                barre.style.display = ouverte ? '' : 'none';
            } else {
                bouton.style.display = 'none';
                barre.style.display = '';
                if (ouverte) { ouverte.fermer(); ouverte = null; }
            }
            majBouton();
        };

        bouton.addEventListener('click', () => {
            if (ouverte) return;
            const parent = barre.parentElement;
            const suivant = barre.nextSibling;
            barre.style.display = '';
            ouverte = window.MH.feuille({
                titre: 'Filtres',
                hauteur: 'filtres',
                contenu: barre,
                actionTete: { libelle: 'Effacer', onClick: () => {
                    // On réutilise le bouton d'effacement DÉJÀ câblé plutôt que
                    // de réécrire la remise à zéro : deux implémentations de la
                    // même chose finissent toujours par diverger.
                    document.getElementById('filtersReset')?.click();
                    majBouton();
                } },
                actions: [{ libelle: libelleVoirResultats(etatRecherche), principal: true, onClick: ({ fermer }) => fermer() }],
                onFermeture: () => {
                    // Le nœud RETOURNE à sa place : la feuille ne le possède
                    // pas, elle l'emprunte. Sans ça, revenir en mode bureau
                    // laisserait la page sans ses filtres.
                    if (suivant) parent.insertBefore(barre, suivant); else parent.appendChild(barre);
                    ouverte = null;
                    placer();
                },
            });
        });

        // Deux déclencheurs, pour la même raison que le repli de `feuille.js` :
        // ce qui décide de CE QUE VOIT l'utilisateur ne doit pas dépendre d'un
        // seul mécanisme.
        //   · `matchMedia change` — l'API juste, qui prévient exactement au
        //     franchissement de la frontière ;
        //   · `resize` — filet, pour les environnements qui redimensionnent
        //     sans émettre l'événement de média. Constaté : un changement de
        //     fenêtre piloté par l'outil de test fait bien basculer
        //     `mq.matches`, sans jamais déclencher `change` — la barre restait
        //     alors dans l'état de la largeur précédente.
        if (mq.addEventListener) mq.addEventListener('change', placer);
        else if (mq.addListener) mq.addListener(placer);   // WebView ancien
        let _tempoPlacer = null;
        window.addEventListener('resize', () => {
            // Groupé : `resize` se déclenche à chaque pixel, et replacer la
            // barre cinquante fois pendant un glissé de fenêtre ne sert à rien.
            clearTimeout(_tempoPlacer);
            _tempoPlacer = setTimeout(placer, 120);
        });
        placer();
        // Le compteur suit les changements de filtre, quelle qu'en soit
        // l'origine (clic, URL, contexte restauré).
        document.addEventListener('change', majBouton, true);
        document.addEventListener('click', () => setTimeout(majBouton, 0), true);
    }
    initFeuilleFiltres();

    // Tout de suite, sans attendre DOMContentLoaded : la page peut se peindre avant.
    try { allSources = localStorage.getItem('inko_cat_allsrc') === '1'; } catch (e) { window.MH?.err?.('catalogue.js', e); }
    filtresMemorises();

})();
