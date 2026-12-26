// bibliotheque.js — Bibliothèque (favoris) + Mises à jour (façon Mihon)
(function () {
    'use strict';

    let favs = [];
    let readByManga = {};
    let progressByManga = {};
    let updatesByManga = {};   // mangaId -> { unreadCount, latest, hasNew } (depuis /me/updates)
    let filter = { type: 'all', value: null };
    // Ce que les modules de cette page lisent ici : eux ne gardent rien de commun.
    const L = {
        get favs() { return favs; }, get nonVerifiee() { return nonVerifiee; }, get render() { return render; }, get rendreSorties() { return rendreSorties; },
        get unreadCount() { return unreadCount; }, get updatesByManga() { return updatesByManga; },
        get avecCachees() { return avecCachees; }, get catTab() { return catTab; }, get categoriesPerso() { return categoriesPerso; },
        get favsOfKind() { return favsOfKind; }, get renderFilters() { return renderFilters; }, get suivreCategorie() { return suivreCategorie; },
        get tri() { return tri; }, get viewMode() { return viewMode; }, set catTab(v) { catTab = v; }, set categoriesPerso(v) { categoriesPerso = v; },
        get STATUS() { return STATUS; }, get affichees() { return affichees; }, get choisirCategorie() { return choisirCategorie; },
        get loadLibrary() { return loadLibrary; }, get readByManga() { return readByManga; }, get renderCatTabs() { return renderCatTabs; },
        get renderSummary() { return renderSummary; }, get sauverCategories() { return sauverCategories; }, get selectMode() { return selectMode; },
        get selected() { return selected; }, set favs(v) { favs = v; }, set readByManga(v) { readByManga = v; }, set selectMode(v) { selectMode = v; },
        get BUDGETS() { return BUDGETS; }, get budget() { return budget; }, get favsVisibles() { return favsVisibles; }, get filter() { return filter; },
        get kindFilter() { return kindFilter; }, get minutesParChapitre() { return minutesParChapitre; }, get nomSource() { return nomSource; },
        get sourceFilter() { return sourceFilter; }, get tempsMesure() { return tempsMesure; }, get unreadOnly() { return unreadOnly; },
        get voirArchives() { return voirArchives; }, set filter(v) { filter = v; }, set kindFilter(v) { kindFilter = v; },
        set unreadOnly(v) { unreadOnly = v; }, set budget(v) { budget = v; }, set sourceFilter(v) { sourceFilter = v; },
        set voirArchives(v) { voirArchives = v; },
        get libelleRythme() { return libelleRythme; }, get progressByManga() { return progressByManga; }, get titreLisible() { return titreLisible; },
    };
    const { cardHTML, detailDe, donneesDe, totalDe } = window.MHBiblio.cartes(L);
    const { initTabs } = window.MHBiblio.onglets(L);
    const { effacerFiltres, filtresActifs, renderFilters, renderResumeFiltres, wireLibExtras, wirePopovers } = window.MHBiblio.filtres(L);
    const { agirSurLot, ajouterAUneListe, changerSelection, renderBulkBar, setSelectMode, wireSelect } = window.MHBiblio.selection(L);
    const { choisirCategorie, listeCategories, ouvrirGestionCategories, renderCatTabs, sauverCategories } = window.MHBiblio.rangement(L);
    const { bindUpdates, maybeAutoCheck, renderSummary, wireLibRefresh, wireNotifyButton } = window.MHBiblio.maj(L);
    let kindFilter = 'all';    // 'all' | 'manga' | 'novel' (sépare romans et mangas)
    let unreadOnly = false;    // n'afficher que les séries avec des chapitres non lus
    // « Ce que je peux finir ce week-end » : un budget de temps, en minutes.
    // Le temps restant d'une série = ses chapitres non lus × le temps qu'on
    // met RÉELLEMENT à lire un chapitre (temps mesuré ÷ chapitres lus), pas
    // une constante. Tant que rien n'est mesuré, 6 min par chapitre.
    let budget = null;
    let minutesParChapitre = 6, tempsMesure = false;
    const BUDGETS = [
        { min: 60,  libelle: 'Une soirée', detail: '≤ 1 h' },
        { min: 300, libelle: 'Un week-end', detail: '≤ 5 h' },
        { min: 900, libelle: 'Une semaine', detail: '≤ 15 h' },
    ];
    /** Minutes pour finir, ou null si la série n'a rien à lire. */
    function minutesPourFinir(nonLus, mpc) {
        return nonLus > 0 ? Math.round(nonLus * mpc) : null;
    }
    function tientDans(nonLus, mpc, budgetMin) {
        const m = minutesPourFinir(nonLus, mpc);
        return m !== null && m <= budgetMin;
    }
    let sourceFilter = null;   // filtrer par source d'origine

    // ── Les filtres survivent à la page ─────────────────────
    //
    // L'onglet de catégorie était mémorisé ; les quatre filtres ci-dessus ne
    // l'étaient pas. Restreindre à « non lus », ouvrir une série, revenir —
    // et tout était relâché. Sur 495 titres, c'est le filtrage entier à
    // refaire à chaque aller-retour, pour un réglage qu'on vient justement
    // de poser.
    //
    // La RECHERCHE, elle, reste volontairement éphémère : retrouver un champ
    // encore rempli d'un mot tapé la veille se lit comme une bibliothèque
    // vide, et l'on cherche le défaut ailleurs. Un filtre structurel se
    // retient, une requête de passage s'oublie.
    const CLE_FILTRES = 'libFiltres';
    function restaurerFiltres() {
        try {
            const s = JSON.parse(window.Storage?.getPref?.(CLE_FILTRES) || '{}');
            if (s.kind === 'manga' || s.kind === 'novel') kindFilter = s.kind;
            if (s.filtre && s.filtre.type === 'status' && s.filtre.value) filter = s.filtre;
            if (typeof s.source === 'string' && s.source) sourceFilter = s.source;
            if (s.nonLus === true) unreadOnly = true;
            if (BUDGETS.some(b => b.min === s.budget)) budget = s.budget;
            if (typeof s.tri === 'string' && s.tri) tri = s.tri;
            if (typeof s.groupe === 'string' && window.MHGroupes?.MODES[s.groupe]) groupe = s.groupe;
        } catch (e) { /* stockage indisponible ou illisible : on part à neuf */ }
    }
    function sauverFiltres() {
        try {
            window.Storage?.setPref?.(CLE_FILTRES, JSON.stringify({
                kind: kindFilter, filtre: filter, source: sourceFilter, nonLus: unreadOnly,
                budget, tri, groupe,
            }));
        } catch (e) { /* stockage refusé : les filtres restent valables pour la session */ }
    }

    // ── Le tri ──────────────────────────────────────────────
    // Il vivait UNIQUEMENT dans le `<select>`, lu à chaque rendu et jamais
    // retenu. Choisir « À rattraper », ouvrir une série, revenir : retour aux
    // « récemment ajoutés ». C'est le même défaut que les quatre filtres
    // ci-dessus, et il avait été manqué parce que le tri n'est pas une
    // variable de ce module mais une valeur de formulaire.
    let tri = 'recent';
    // BIB-14 : regroupement en sections repliables ('' = aucun).
    let groupe = '';
    // La valeur restaurée n'est posée dans le `<select>` qu'UNE fois : sans ce
    // drapeau, chaque rendu réécraserait le choix que l'utilisateur vient de
    // faire avec la valeur d'avant.
    let triPose = false;

    // ── Et l'état entier passe dans l'URL ───────────────────
    //
    // Deux raisons :
    //
    //   · une vue qu'on refait souvent — « mes mangas non lus, par titre » —
    //     devient une adresse qu'on met en favori ;
    //   · le bouton Précédent du navigateur retrouve la vue d'avant, au lieu
    //     de ramener à une bibliothèque dont les réglages ont changé sous les
    //     yeux.
    //
    // Effet de bord constaté sur `memoriserDefilement` (global.js), à savoir
    // pour qui touchera à l'un des deux : il mémorise la position par URL
    // complète, et fixe sa clé UNE fois, au chargement. Arriver par une
    // adresse filtrée mise en favori donne donc sa propre position mémorisée
    // — observé en session : la clé enregistrée portait bien les filtres.
    // Changer un filtre en cours de visite ne redéplace pas la clé, et c'est
    // tant mieux : le retour par le lien de navigation, qui vise
    // `bibliotheque.html` sans paramètres, retrouve la position comme avant.
    //
    // L'URL l'emporte sur le stockage quand elle porte quelque chose : un lien
    // mis en favori doit montrer ce qu'il promet, pas les derniers réglages en
    // date. Sans elle, le stockage reprend la main.
    function lireURL() {
        const q = new URLSearchParams(location.search);
        if (!q.toString()) return;
        // Dès que l'adresse dit quelque chose, elle dit TOUT : ce qu'elle ne
        // porte pas revient au défaut, au lieu de laisser remonter les
        // réglages mémorisés.
        //
        // Sans cette remise à zéro, un lien `?tri=titre` partagé ou mis en
        // favori rouvrirait avec le « non lus seulement » de la dernière
        // visite collé dessus — une vue que personne n'a demandée, et qui ne
        // ressemble ni au lien ni à ce qu'on avait laissé.
        filter = { type: 'all', value: null };
        kindFilter = 'all';
        unreadOnly = false;
        budget = null;
        sourceFilter = null;
        tri = 'recent';
        const genre = q.get('genre');
        if (genre === 'manga' || genre === 'novel') kindFilter = genre;
        const statut = q.get('statut');
        if (statut) filter = { type: 'status', value: statut };
        if (q.get('source')) sourceFilter = q.get('source');
        if (q.has('nonlus')) unreadOnly = q.get('nonlus') === '1';
        if (BUDGETS.some(b => String(b.min) === q.get('finir'))) budget = +q.get('finir');
        if (q.get('tri')) tri = q.get('tri');
    }

    // Écrite depuis `render()`, le seul point par lequel TOUT changement de
    // filtre passe — s'accrocher aux dix-sept endroits qui les modifient
    // reviendrait à en oublier un au prochain ajout.
    //
    // `replaceState` et non `pushState` : changer un filtre n'est pas une
    // navigation, et empiler dix-sept entrées d'historique ferait du bouton
    // Précédent une machine à défaire les réglages un par un.
    //
    // La recherche N'Y EST PAS, pour la même raison qu'elle n'est pas
    // mémorisée : une requête de passage s'oublie, et une adresse partagée ne
    // doit pas transporter ce qu'on tapait.
    function ecrireURL() {
        const q = new URLSearchParams();
        // Seulement ce qui s'ÉCARTE du défaut, et seulement ce que `lireURL`
        // sait relire. `genre=all` est la vue par défaut : l'écrire salirait
        // l'adresse de tout le monde pour ne rien dire, et écrire une valeur
        // qu'on refuse ensuite de relire serait pire — une adresse qui ment
        // sur ce qu'elle rouvrira.
        if (kindFilter === 'manga' || kindFilter === 'novel') q.set('genre', kindFilter);
        if (filter.type === 'status' && filter.value) q.set('statut', filter.value);
        if (sourceFilter) q.set('source', sourceFilter);
        if (unreadOnly) q.set('nonlus', '1');
        if (budget) q.set('finir', String(budget));
        if (tri && tri !== 'recent') q.set('tri', tri);
        const cible = location.pathname + (q.toString() ? '?' + q : '');
        // Ne réécrire que si l'adresse change VRAIMENT : `render()` est appelé
        // à tout bout de champ, et remplacer l'entrée courante par elle-même
        // ferait repartir la mémoire de défilement à chaque fois.
        if (cible === location.pathname + location.search) return;
        try { history.replaceState(history.state, '', cible); } catch (e) { /* adresse refusée : sans effet */ }
    }

    restaurerFiltres();
    lireURL();
    // Onglet de catégorie courant : '__all' (tout), '__none' (sans catégorie)
    // ou le nom d'une catégorie. Mémorisé : on revient là où on rangeait.
    let catTab = '__all';
    try { catTab = window.Storage?.getPref?.('libCatTab') || '__all'; } catch (e) { /* stockage indisponible */ }
    // Ordre des catégories + catégories vides (une catégorie qu'on vient de
    // créer n'a encore aucune série : elle doit exister quand même).
    let categoriesPerso = [];
    let viewMode = 'grid';     // 'grid' | 'list' (audit §10.3) | 'table' | 'dos' (BIB-19)
    let triInverse = false;    // tableau : second clic sur la même colonne
    let selectMode = false;    // mode sélection multiple (audit §10.3)
    const selected = new Set(); // mangaIds sélectionnés

    // ADA-TITRE-VIDE : un titre fait d'espaces (source mal renseignée)
    // donnait une carte muette. `||` ne le rattrapait pas : " " est vrai.
    const titreLisible = (f) => String(f.title || '').trim() || f.mangaId || 'Sans titre';

    // Le nom d'un statut et le point de couleur posé devant.
    const STATUS = {
        reading:   ['En cours',  'var(--green)'],
        completed: ['Terminé',   'var(--blue)'],
        planned:   ['À lire',    'var(--graph-4)'],
        paused:    ['En pause',  'var(--amber)'],
        dropped:   ['Abandonné', 'var(--red)'],
    };

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('bibliotheque');

        await (window.API?.ready || Promise.resolve());   // session locale auto
        if (!API.isLoggedIn()) {
            showLoggedOutLibrary();
            return;
        }

        initTabs();
        try { const v = window.Storage?.getPref?.('libView'); viewMode = window.MHTableau.VUES.includes(v) ? v : 'grid'; } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
        // ── Brancher D'ABORD, charger ENSUITE (audit UPD-01) ──
        // Les écouteurs ne dépendent que du HTML. Branchés après le chargement,
        // ils manquaient tant que le réseau n'avait pas répondu : « Mettre à
        // jour » restait sans effet de 7 à 20 s après l'ouverture de la page
        // (quatre essais mesurés), et tous les autres boutons avec lui.
        bindUpdates();
        wireNotifyButton();
        wireLibRefresh();
        wireLibRandom();
        wireArchives();
        wireLibExtras();
        wireViewToggle();
        wireSelect();
        wireGridDelegation();
        wirePopovers();
        document.getElementById('btnLibCats')?.addEventListener('click', ouvrirGestionCategories);
        chargement = loadLibrary();
        await chargement;
        maybeAutoCheck();
    });

    // ── Les couvertures mortes se réparent (audit COV-01/02) ──
    // Le navigateur signale celles qu'il n'a pas pu afficher ; on les envoie au
    // serveur par petits paquets, une fois chacune, et l'on repeint avec ce
    // qu'il a trouvé et enregistré.
    const aReparer = new Set(), dejaSignalees = new Set();
    let reparationPrevue = null;
    document.addEventListener('mh:couverture-absente', (e) => {
        const id = String(e.detail?.mangaId || '');
        if (!id || dejaSignalees.has(id)) return;
        dejaSignalees.add(id); aReparer.add(id);
        if (!reparationPrevue) reparationPrevue = setTimeout(reparerSignalees, 1500);
    });
    async function reparerSignalees() {
        reparationPrevue = null;
        await chargement;
        const lot = [...aReparer].slice(0, 20);
        lot.forEach(id => aReparer.delete(id));
        if (!lot.length || !API.me.reparerCouvertures) return;
        try {
            const r = await API.me.reparerCouvertures(lot);
            const neuves = r?.couvertures || {};
            let n = 0;
            favs.forEach(f => { if (neuves[f.mangaId]) { f.cover = proxyCouverture(neuves[f.mangaId]); n++; } });
            if (n) { window.Storage?.cacheLibrary?.(favs); render(); }
        } catch (e) { window.MH?.err?.('bibliotheque.js', e); return; }   // hub ancien ou limite atteinte : on s'arrête
        if (aReparer.size && !reparationPrevue) reparationPrevue = setTimeout(reparerSignalees, 4000);
    }
    const proxyCouverture = (u) => (API.img ? API.img(u) : u);

    // Promesse du premier chargement : « Aléatoire » l'attend au lieu de
    // conclure à une bibliothèque vide.
    let chargement = Promise.resolve();
    let seriesConnues = false;   // avant cela, « aucune série » voudrait seulement dire « pas encore »

    // Déconnecté : on affiche le miroir local de la bibliothèque (lecture seule)
    // pour que les séries ne « disparaissent » jamais. La synchro revient au login.
    function showLoggedOutLibrary() {
        // Onglets MAJ (nécessite le compte) masqués hors connexion ; Téléchargements reste local.
        document.querySelector('.lib2-tab[data-tab="updates"]')?.style.setProperty('display', 'none');
        document.getElementById('btnLibRefresh')?.style.setProperty('display', 'none');
        initTabs();
        if (afficherMiroirLocal()) return;
        // Audit N1 : message honnête (non connecté ≠ serveur en panne)
        document.getElementById('tabLibrary').innerHTML = `<div class="lib2-empty">${MH.guestNotice()}</div>`;
    }

    // ── Le miroir local, et les DEUX cas qui en ont besoin ───
    //
    // Mesuré le 9 novembre, serveur arrêté, service worker en place : la
    // coquille de la page revenait du cache — en-tête, onglets, pied — et
    // la grille affichait « 🌐 La source ne répond pas / Changer de
    // source ». Deux erreurs dans une seule phrase. Ce n'est pas la
    // SOURCE qui manque, c'est le hub, et changer de source n'y peut
    // rien. Pendant ce temps le miroir local des 495 favoris dormait dans
    // `Storage`, prêt à être affiché.
    //
    // Le mécanisme existait : `showLoggedOutLibrary` le faisait déjà,
    // avec la bonne bannière. Il n'était simplement pas appelé dans ce
    // cas-là — le même défaut que l'étape 2, pour la sixième fois cette
    // semaine. On le sort donc du cas « déconnecté », qui n'en était
    // qu'un usage.
    //
    // @returns {boolean} vrai si le miroir a été affiché.
    function afficherMiroirLocal() {
        const cache = window.Storage?.getCachedLibrary?.();
        if (!cache || !cache.favs.length) return false;

        const banner = document.createElement('div');
        banner.className = 'lib2-miroir';
        const when = MH.date(cache.at, 'jourHeure');
        banner.innerHTML = `<span>Aperçu local de ta bibliothèque${when ? ` (sauvegardé le ${when})` : ''}. Le serveur est injoignable : aperçu hors-ligne.</span>
            <button type="button" class="btn btn-primary btn-sm" id="libMiroirReessayer">Réessayer</button>`;
        const hote = document.getElementById('tabLibrary');
        hote.querySelector('.lib2-miroir')?.remove();
        hote.prepend(banner);
        banner.querySelector('#libMiroirReessayer').addEventListener('click', () => location.reload());

        favs = cache.favs.slice();
        seriesConnues = true;
        renderSummary();
        renderFilters();
        render();
        wireLibExtras();
        return true;
    }

    // UPD-07 : « Arrêter » — le serveur laisse les séries pas encore
    // commencées ; le résultat partiel s'affiche comme un scan normal.
    document.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-scan-stop]');
        if (!b) return;
        b.disabled = true; b.textContent = 'Arrêt…';
        try { await API.me.annulerScan(); MH.toast?.('Vérification arrêtée — les séries déjà vues sont à jour'); }
        catch (err) { MH.toastErreur ? MH.toastErreur(err) : MH.toast?.(err.message); b.disabled = false; b.textContent = 'Arrêter'; }
    });

    /** Vue affichée après filtres (BIB-12), ou null avant le premier rendu. */
    let vueCourante = null;
    /** Le libellé du menu dit si le tirage porte sur un filtre, et sur combien. */
    function libelleHasard(liste) {
        const txt = document.getElementById('libRandomTxt');
        if (!txt) return;
        const filtre = liste.length !== favsOfKind().length;
        txt.textContent = filtre
            ? `Au hasard dans ce filtre (${liste.length})`
            : 'Ouvrir une série au hasard';
    }

    function wireArchives() {
        document.getElementById('btnLibArchives')?.addEventListener('click', async () => {
            await chargement;
            voirArchives = !voirArchives;
            render();
        });
    }

    function wireLibRandom() {
        const btn = document.getElementById('btnLibRandom');
        if (!btn) return;
        btn.addEventListener('click', async () => {
            await chargement;   // cliqué pendant le chargement : on attend les séries
            // BIB-12 : le tirage se fait dans la vue affichée (type, statut,
            // catégorie, source, recherche, non lus…), pas dans toute la
            // bibliothèque. Sans rendu encore, on retombe sur le type courant.
            const tout = favsOfKind();
            const pool = vueCourante || tout;
            if (!tout.length) { MH.toast?.('Ta bibliothèque est vide'); return; }
            if (!pool.length) { MH.toast?.('Aucune série dans ce filtre'); return; }
            const f = pool[Math.floor(Math.random() * pool.length)];
            const prog = progressByManga[f.mangaId];
            const href = prog?.chapterId
                ? MH.readerHref(f.mangaId, prog.chapterId, f.source || prog.source)
                : `serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}`;
            MH.toast?.(`Au hasard : ${titreLisible(f)}`);
            setTimeout(() => { window.location.href = href; }, 400);
        });
    }

    // ── BIBLIOTHÈQUE ──
    async function loadLibrary() {
        const grid = document.getElementById('libGrid');
        // P1.6 : trois appels réseau se succèdent avant le premier rendu, et la
        // grille restait VIDE pendant tout ce temps — indistinguable d'une
        // bibliothèque sans rien dedans. Le squelette dit « ça arrive », et
        // occupe déjà la place que le contenu prendra.
        MH.squelette?.(grid, { n: 12 });
        await MH.loadSourceTypes();   // pour séparer mangas/romans
        await window.UserData?.ready?.();   // épingles + données perso
        try {
            const [favoris, allRead, allProg, reglages] = await Promise.all([
                API.me.favorites(),
                API.me.readChapters(),
                API.me.progress(),
                API.me.settings().catch(() => ({})),
            ]);
            favs = favoris;
            seriesConnues = true;
            readByManga = allRead;
            progressByManga = allProg;
            const lc = reglages?.libCategories ?? reglages?.data?.libCategories;
            window.MHCategories?.recevoir(reglages?.libCatReglages ?? reglages?.data?.libCatReglages);
            MH.cachees?.recevoir(reglages?.libCatMasquees ?? reglages?.data?.libCatMasquees);
            categoriesPerso = Array.isArray(lc) ? lc.filter(c => typeof c === 'string' && c.trim()) : [];
        } catch (e) {
            // Le hub ne repond pas. Avant d'annoncer une panne, on regarde
            // si on a de quoi montrer : une bibliotheque qui disparait
            // parce que le serveur est eteint, c'est la panne qu'on croit
            // avoir a la place de celle qu'on a.
            if (afficherMiroirLocal()) return;
            MH.poserEtatErreur(grid, e, { onRetry: () => { chargement = loadLibrary(); } });
            if (grid.firstChild) grid.firstChild.style.gridColumn = '1/-1';
            return;
        }
        // L'onglet « Mises à jour » a pu s'ouvrir avant l'arrivée des séries.
        if (document.querySelector('.lib2-tab[data-tab="updates"].active')) { rendreSorties(); window.MHNouveautes.categories(favsVisibles()); }

        // Rien à chercher, à trier ni à filtrer : la barre d'outils attend la première série.
        document.getElementById('tabLibrary').classList.toggle('sans-serie', !favs.length);
        for (const id of ['btnLibRefresh', 'libSummary']) document.getElementById(id).hidden = !favs.length;
        document.getElementById('btnLibRetraits').hidden = !!favs.length;   // le menu « ⋯ » est caché avec la barre
        if (!favs.length) {
            // Dans son propre bloc : la grille qui remonterait compterait comme un sursaut.
            MH.poserEtatVide(document.getElementById('libVide'), {
                signe: ['書', 65], titre: 'Ta bibliothèque est vide',
                texte: 'Ajoute une série depuis le catalogue : elle t’attendra ici, avec ses nouveaux chapitres.',
                actions: [{ libelle: 'Parcourir le catalogue', href: 'catalogue.html' }, { libelle: 'Reprendre une liste d’ailleurs', href: 'parametres.html#btnImportListe' }],
            });
            return;
        }

        // FEA-08 : une source qui ne donne plus rien depuis une semaine le dit
        // ici, avec la migration de ses séries à portée de clic. Sans attendre :
        // la grille n'a pas besoin de cette réponse pour s'afficher.
        MH.auRepos(() => MH.charger('assets/js/sources-mortes.js')
            .then(() => MH.sourcesMortes.signaler(document.getElementById('tabLibrary'), favs))
            .catch(e => window.MH?.err?.('bibliotheque.js', e)));

        // Pour les favoris sans titre/cover stockés (anciens), on complète via
        // l'API en interrogeant LA SOURCE DU FAVORI (audit N49 : l'ancien code
        // passait par la source courante de l'app — mauvais catalogue dès que le
        // favori venait d'ailleurs, échec silencieux à chaque visite).
        // On affiche TOUT DE SUITE, puis on complète en arrière-plan : avant,
        // la grille attendait que chaque fiche incomplète ait été redemandée à
        // sa source — plusieurs secondes de page vide.
        window.Storage?.cacheLibrary?.(favs);
        renderSummary();
        renderCatTabs();
        renderFilters();
        render();
        // Le contenu utile de cette page, c'est la grille des favoris.
        MH.contenuPret?.('bibliotheque');
        mesurerRythme();
        // La même œuvre suivie sur deux sources : signalée, fusion proposée.
        window.MH?.doublons?.signaler(document.getElementById('libDoublons'), favs, progressByManga);

        // Sans `await` : la page est prête, la suite se fait derrière.
        completerFiches(favs.filter(f => !f.title || !f.cover));
    }

    // ── Compléter les fiches sans titre ni couverture ───────
    //
    // Quatre à la fois, quarante au plus, et surtout : ce qu'on trouve est
    // ENREGISTRÉ (audit UPD-02 / COV-02). Avant, la même recherche repartait à
    // chaque ouverture de la bibliothèque, et la page l'attendait.
    async function completerFiches(manquantes) {
        const file = manquantes.slice(0, 40);
        if (!file.length) return;
        let trouvees = 0;
        const travailler = async () => {
            while (file.length) {
                const f = file.shift();
                try {
                    // BUG-01 : le repli « best-effort » interrogeait la source
                    // COURANTE. Il ne complétait donc pas la fiche, il y
                    // recopiait le titre et la couverture d'une AUTRE œuvre,
                    // sans que rien ne le signale. Un favori sans source reste
                    // affiché tel quel — incomplet et visiblement incomplet.
                    if (!f.source) continue;
                    const m = await API.mangas.getFrom(f.source, f.mangaId);
                    const ajout = {};
                    if (!f.title && m.title) { f.title = m.title; ajout.title = m.title; }
                    const image = m.cover || m.coverThumb;
                    if (!f.cover && image) { f.cover = image; ajout.cover = image; }
                    if (ajout.title || ajout.cover) {
                        trouvees++;
                        await API.me.completerFavori(f.mangaId, ajout).catch(e => window.MH?.err?.('bibliotheque.js', e));
                    }
                } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
            }
        };
        await Promise.all([travailler(), travailler(), travailler(), travailler()]);
        if (trouvees) {
            window.Storage?.cacheLibrary?.(favs);
            render();
        }
        // La source n'avait pas d'image : le serveur cherchera ailleurs (COV-01).
        manquantes.slice(0, 40).filter(f => !f.cover && f.title).forEach(f =>
            document.dispatchEvent(new CustomEvent('mh:couverture-absente', { detail: { mangaId: f.mangaId } })));
    }

    // Non-lus EXACTS uniquement : ceux du scan en cours, sinon ceux que le
    // serveur a gardés du dernier scan (migration 22). L'ancienne estimation
    // « dernier chapitre − chapitres lus » affichait 65 740 non-lus sur une
    // bibliothèque de 490 séries. Une série jamais vérifiée compte 0 et
    // n'affiche pas de pastille, plutôt qu'un chiffre inventé.
    function unreadCount(f) {
        const srv = updatesByManga[f.mangaId];
        if (srv && typeof srv.unreadCount === 'number') return srv.unreadCount;
        return typeof f.unreadCount === 'number' ? f.unreadCount : 0;
    }
    const nonVerifiee = (f) => !updatesByManga[f.mangaId] && typeof f.unreadCount !== 'number';

    // ── Ce qui filtre, et comment tout relâcher ─────────────
    //
    // La bibliothèque peut porter CINQ filtres en même temps — type
    // (manga/roman), statut ou catégorie, source, « non lus », et la recherche.
    // Rien ne disait lesquels étaient actifs, et rien ne permettait de tout
    // relâcher d'un geste : il fallait retrouver chaque puce allumée dans une
    // barre qui en compte parfois vingt.
    //
    // Le catalogue résout exactement ce problème depuis l'audit — un bloc
    // « Filtres actifs » avec des puces qu'on retire une à une. On reprend le
    // même geste ici : deux pages qui filtrent doivent se filtrer de la même
    // façon, sinon on réapprend à chaque écran.
    /** « À venir » et « Sorti récemment » : amenés par l'onglet Mises à jour. */
    const rendreSorties = () => MH.charger('assets/js/bibliotheque-sorties.js').then(() => window.MHSorties.rendre({
        liste: favsOfKind, unreadCount, titreLisible, libelleRythme, rendre: render, nouveautes: updatesByManga, get favs() { return favs; },
    })).catch((e) => MH.err?.('bibliotheque.js', e));

    const RYTHMES = { hebdo: [0, 'Chaque semaine'], mensuel: [1, 'Chaque mois'], irregulier: [2, 'Irrégulier'], arret: [3, 'À l’arrêt'] };
    function ordreRythme(f) { return RYTHMES[f.rythme]?.[0] ?? 4; }
    /** « Chaque semaine (tous les 7 j) » — pour l'infobulle et la vue liste. */
    function libelleRythme(f) {
        const r = RYTHMES[f.rythme];
        if (!r) return '';
        if (f.rythme === 'hebdo' && f.rythmeJours && f.rythmeJours < 5) return `Plusieurs fois par semaine (tous les ${f.rythmeJours} j)`;
        return f.rythmeJours && f.rythme !== 'arret' ? `${r[1]} (tous les ${f.rythmeJours} j)` : r[1];
    }

    // Le rythme RÉEL : temps de lecture mesuré ÷ chapitres lus. En dessous de
    // dix chapitres, la moyenne ne veut rien dire : on garde l'estimation.
    async function mesurerRythme() {
        try {
            const t = await API.me.tempsLecture(1);
            const lus = Object.values(readByManga || {}).reduce((n, l) => n + (Array.isArray(l) ? l.length : 0), 0);
            if (!t?.mesure || lus < 10) return;
            minutesParChapitre = Math.min(60, Math.max(1, Math.round(t.totalSecondes / 60 / lus)));
            tempsMesure = true;
            renderFilters();
            if (budget) render();
        } catch (e) { /* hors ligne ou ancien serveur : l'estimation reste */ }
    }

    // ── Rangée « Reprendre où j'en étais » (audit §10.3) ──
    // Les séries en cours de lecture, triées par lecture la plus récente. Remonte
    // l'info la plus utile là où l'œil regarde, au lieu de la cacher dans un onglet.
    function renderResume() {
        const box = document.getElementById('libResume');
        if (!box) return;
        // En mode sélection ou avec un filtre actif, on masque la rangée pour ne pas gêner.
        const active = selectMode || filter.type !== 'all' || unreadOnly || budget || sourceFilter || catTab !== '__all';
        const inProgress = favsOfKind()
            .filter(f => progressByManga[f.mangaId]?.chapterId)
            .sort((a, b) => new Date(progressByManga[b.mangaId]?.updatedAt || 0) - new Date(progressByManga[a.mangaId]?.updatedAt || 0))
            .slice(0, 8);
        if (active || inProgress.length < 2) { box.hidden = true; box.innerHTML = ''; return; }
        box.hidden = false;
        box.innerHTML = `
            <div class="lib2-section-head"><h2>Reprendre où j'en étais</h2></div>
            <ul class="rep-suite rep-suite--rail">${inProgress.map(f => {
                const prog = progressByManga[f.mangaId];
                const u = unreadCount(f);
                const href = MH.readerHref(f.mangaId, prog.chapterId, f.source || prog.source);
                const unit = MH.unitLabel(f.source, { short: true });
                // Un roman range son pourcentage dans `page` ; un manga, sa page sur le total.
                const pct = MH.isNovelSource(f.source) ? prog.page : prog.totalPages > 0 ? Math.round((prog.page / prog.totalPages) * 100) : 0;
                return `
                <li class="rep-ligne"><a class="rep-lien" href="${href}">
                    <span class="rep-couv"><img src="${MH.cover(f.cover, MH.placeholderCover(f.mangaId))}" alt="" loading="lazy" decoding="async" data-repli="cacher"></span>
                    <span class="rep-texte"><span class="rep-titre">${MH.esc(titreLisible(f))}</span>
                        <span class="rep-ou">${unit} ${MH.esc(MH.chapNum(prog.chapter))}${u > 0 ? ` · <b class="lib2-nonlus">${u} à lire</b>` : ''}</span>
                        ${pct > 0 ? `<span class="rep-jauge" aria-hidden="true"><span style="--part:${Math.min(100, pct)}%"></span></span>` : ''}</span>
                </a></li>`;
            }).join('')}</ul>`;
    }

    // Favoris filtrés par type (manga/roman)
    /** CPT-10 : sans les catégories cachées, tant qu'on ne les a pas montrées. */
    // BIB-20 : les séries archivées sortent des vues ; « Séries archivées »
    // les montre seules, le temps de les retrouver ou de les rendre.
    let voirArchives = false;
    const favsVisibles = () => {
        const base = MH.cachees ? favs.filter(MH.cachees.visible) : favs;
        return base.filter(f => (voirArchives ? !!f.archivedAt : !f.archivedAt));
    };
    function peindreArchives() {
        const n = favs.filter(f => f.archivedAt).length;
        const txt = document.getElementById('libArchivesTxt');
        const btn = document.getElementById('btnLibArchives');
        if (btn) btn.hidden = !n && !voirArchives;
        if (txt) txt.textContent = voirArchives ? 'Revenir à la bibliothèque' : `Séries archivées (${n})`;
    }
    async function archiverSerie(id, archive) {
        const f = favs.find(x => String(x.mangaId) === String(id));
        if (!f || !API.me.archiverFavori) return;
        try {
            const r = await API.me.archiverFavori(f.mangaId, archive);
            f.archivedAt = archive ? (r && r.archivedAt) || new Date().toISOString() : null;
        } catch (e) { MH.toastErreur?.(e); return; }
        render();
        MH.bandeau(archive
            ? `« ${titreLisible(f)} » archivée : hors des vues et des vérifications, progression gardée`
            : `« ${titreLisible(f)} » revient dans la bibliothèque`, {
            action: 'Annuler', duree: 6000,
            onAction: () => archiverSerie(f.mangaId, !archive),
        });
    }
    // Le menu des cartes (cartes-gestes.js) propose l'entrée quand la page
    // sait archiver.
    /** BIB-15 : la saga d'une série, depuis le menu de sa carte. */
    async function rangerSaga(id) {
        try {
            await MH.charger('assets/js/sagas.js');
            await MH.sagas.ouvrir({ favs, nom: favs.find(x => String(x.mangaId) === String(id))?.saga, depart: [id],
                surChangement: () => { window.Storage?.cacheLibrary?.(favs); render(); } });
        } catch (e) { MH.toastErreur?.(e); }
    }
    MH.archivage = {
        saga: rangerSaga,
        estArchivee: (id) => !!favs.find(x => String(x.mangaId) === String(id))?.archivedAt,
        basculer: (id) => archiverSerie(id, !favs.find(x => String(x.mangaId) === String(id))?.archivedAt),
    };
    function favsOfKind() {
        const base = favsVisibles();
        if (kindFilter === 'manga') return base.filter(f => !MH.isNovelSource(f.source));
        if (kindFilter === 'novel') return base.filter(f => MH.isNovelSource(f.source));
        return base;
    }

    function render() {
        const grid = document.getElementById('libGrid');
        // un clic pendant le chargement laisse le squelette en place
        if (!seriesConnues && !favs.length) return;
        // Le résumé des filtres se rafraîchit ICI, et non dans `renderFilters`
        // seul : celui-ci n'est appelé que par les puces, alors que la
        // RECHERCHE — qui est aussi un filtre — n'appelle que `render()`. Taper
        // un mot rétrécissait donc la liste sans que le résumé le dise.
        renderResumeFiltres();
        for (const [vue, classe] of [['grid', 'lib2-grid'], ['list', 'lib2-list'], ['table', 'lib2-table'], ['dos', 'lib2-etagere']]) grid.classList.toggle(classe, viewMode === vue);
        if (viewMode === 'table') grid.style.setProperty('--lt-colonnes', window.MHTableau.gabarit());
        // Même raison que le résumé ci-dessus : `render()` est le seul point
        // par lequel TOUT changement de filtre passe. S'accrocher aux dix-sept
        // endroits qui les modifient reviendrait à en oublier un au prochain
        // ajout — c'est exactement ce qui était arrivé au résumé.
        const select = document.getElementById('libSort');
        // Le `<select>` reste la commande vivante ; `tri` la suit pour que le
        // stockage et l'URL aient quelque chose à retenir. Au premier rendu
        // c'est l'inverse : la valeur restaurée est posée DANS le select.
        if (select) {
            if (!triPose) { triPose = true; if (select.value !== tri) select.value = tri; const g = document.getElementById('libGroup'); if (g) g.value = groupe; }
            tri = select.value;
        }
        const selGroupe = document.getElementById('libGroup');
        if (selGroupe && window.MHGroupes) groupe = window.MHGroupes.MODES[selGroupe.value] ? selGroupe.value : '';
        sauverFiltres();
        ecrireURL();
        window.MHVues.peindre();
        renderResume();
        const q = (document.getElementById('libSearch').value || '').toLowerCase();
        const sort = tri;
        // Set des mangas ayant au moins un signet (audit §10.3 : icône signet sur la carte)
        const bmSet = new Set((window.UserData?.getBookmarks?.() || []).map(b => b.mangaId));

        // FEA-21 : « #prêté » dans la recherche filtre sur l'étiquette.
        const tagQ = q.startsWith('#') ? q.slice(1).trim() : null;
        let list = favsOfKind().filter(f => !q || (tagQ !== null
            ? (!tagQ || (f.etiquettes || []).includes(tagQ))
            : (f.title || '').toLowerCase().includes(q)));
        if (filter.type === 'status')   list = list.filter(f => f.status === filter.value);
        if (catTab === '__none') list = list.filter(f => !f.category);
        else if (catTab !== '__all') list = list.filter(f => f.category === catTab);
        if (sourceFilter)               list = list.filter(f => (f.source || 'mangadex') === sourceFilter);
        if (unreadOnly)                 list = list.filter(f => unreadCount(f) > 0);
        if (budget)                     list = list.filter(f => tientDans(unreadCount(f), minutesParChapitre, budget));

        if (sort === 'title')    list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
        if (sort === 'unread')   list.sort((a, b) => unreadCount(b) - unreadCount(a));
        if (sort === 'progress') list.sort((a, b) => (progressByManga[b.mangaId]?.chapter || 0) - (progressByManga[a.mangaId]?.chapter || 0));
        if (sort === 'recent-read') list.sort((a, b) =>
            new Date(progressByManga[b.mangaId]?.updatedAt || 0) - new Date(progressByManga[a.mangaId]?.updatedAt || 0));
        // Audit AMEL-32 : « a rattraper ». Le tri « unread » existait deja mais
        // gardait les series a jour dans la liste ; ici on ECARTE celles sans
        // retard — une vue « a rattraper » qui montre ce qui est deja lu ne
        // sert a rien.
        if (sort === 'backlog') {
            list = list.filter(f => unreadCount(f) > 0)
                .sort((a, b) => unreadCount(b) - unreadCount(a));
        }
        // Audit AMEL-35 : derniere parution connue de la source, pour voir
        // quelles series bougent encore. Celles dont on ne sait rien passent
        // derriere plutot que devant : une absence d'information n'est pas une
        // activite recente.
        if (sort === 'activity') {
            const quand = (f) => {
                const u = updatesByManga[f.mangaId];
                const d = u?.latest?.publishedAt || f.latestAt;
                return d ? new Date(d).getTime() || 0 : 0;
            };
            list.sort((a, b) => quand(b) - quand(a));
        }
        // 'recent' = ordre par défaut (added_at desc)

        // Rythme de parution : ce qui sort chaque semaine d'abord, puis chaque
        // mois, l'irrégulier, l'arrêté ; ce qu'on ne sait pas encore derrière.
        // À rythme égal, la cadence la plus serrée devant.
        if (sort === 'rythme') list.sort((a, b) => ordreRythme(a) - ordreRythme(b)
            || (a.rythmeJours ?? 999) - (b.rythmeJours ?? 999));

        if (sort === 'status') list.sort((a, b) => Object.keys(STATUS).indexOf(a.status) - Object.keys(STATUS).indexOf(b.status));
        if (sort === 'source') list.sort((a, b) => (MH.sourceName?.(a.source) || '').localeCompare(MH.sourceName?.(b.source) || ''));
        if (viewMode === 'table' && triInverse) list.reverse();

        // Épingles toujours en tête (stable vis-à-vis du tri choisi)
        const pinned = (f) => window.UserData?.isPinned?.(f.mangaId, f.source) ? 0 : 1;
        list.sort((a, b) => pinned(a) - pinned(b));

        vueCourante = list;
        libelleHasard(list);
        peindreArchives();
        if (!list.length) {
            // La branche vide sortait AVANT l'annonce : le cas qui merite le
            // plus d'etre dit — « il n'y a plus rien » — etait le seul a ne
            // rien dire. Vu en cherchant « zzzqqq » : la grille se vidait et
            // la region live gardait « 496 series ».
            annoncerResultats(0, q);
            fenetre?.quitter();
            derniereSuite = '';
            window.MHVues.index({ liste: [], actif: false });
            // Une bibliothèque vide et un filtre trop étroit ne se soignent
            // pas pareil : le premier s'emplit depuis le catalogue, le second
            // en relâchant le filtre. Les confondre laisse sans issue.
            //
            // TROIS vides, et non deux. « Aucune série ici — ajoute une série
            // depuis le catalogue » s'affichait AUSSI quand la bibliothèque
            // était pleine et le filtre trop étroit : le message envoyait
            // chercher au catalogue une série qu'on possède déjà. C'est la
            // confusion SRC-02 appliquée aux filtres.
            const actifs = filtresActifs();
            MH.poserEtatVide(grid, unreadOnly && actifs.length === 1
                ? { signe: ['済', 150], titre: 'Tout est à jour',
                    texte: 'Aucune série suivie n\'a de chapitre non lu.',
                    actions: [{ libelle: 'Voir toute la bibliothèque', onClick: () => {
                        unreadOnly = false; render();
                    } }] }
                : actifs.length
                    ? { signe: ['探', 252], titre: 'Aucune série ne correspond',
                        texte: `Ta bibliothèque n'est pas vide : ${actifs.length} filtre(s) la réduisent à rien — ${actifs.map(f => f.l).join(', ')}.`,
                        actions: [{ libelle: 'Effacer les filtres', onClick: effacerFiltres }] }
                    : { signe: ['書', 65], titre: 'Aucune série ici',
                        texte: 'Ajoute une série depuis le catalogue pour la retrouver dans ta bibliothèque.',
                        actions: [{ libelle: 'Découvrir le catalogue', href: 'catalogue.html' }] });
            if (grid.firstChild) grid.firstChild.style.gridColumn = '1/-1';
            return;
        }

        // Même liste, même ordre : c'est un rafraîchissement (pastilles, scan), pas
        // un nouveau filtre. Repartir de la première tranche faisait perdre sa
        // place à qui avait défilé loin.
        // BIB-14 : les en-têtes de section sont des lignes de plus à peindre.
        const aPeindre = groupe && window.MHGroupes
            ? window.MHGroupes.aplatir(list, groupe, { replies: window.MHGroupes.replies(groupe), nomSource: (id) => MH.sourceName?.(id), estRoman: (id) => MH.isNovelSource(id) })
            : list;
        const suite = aPeindre.map(f => (f.__groupe ? '#' + f.cle + (f.replie ? '-' : '+') : f.mangaId)).join('\n');
        const garder = suite === derniereSuite ? { n: renderedCount, ou: window.MHVues.ancre() } : null;
        derniereSuite = suite;
        const ancienne = renderList;
        renderList = aPeindre;
        renderBmSet = bmSet;
        renderedCount = 0;
        window.MHVues.index({ liste: list, actif: sort === 'title' && !groupe, estEpingle: (f) => !pinned(f), aller: allerA });
        annoncerResultats(list.length, q);
        // Des tranches du rendu précédent peuvent encore attendre un temps mort :
        // le jeton les neutralise, sans quoi un tri rapidement suivi d'un autre
        // mélangerait les deux listes.
        const token = ++renderToken;
        const entete = viewMode === 'table' ? window.MHTableau.entete(tri, triInverse) : '';
        // BIB-01 : au-delà, la grille ne pose que les rangées proches de l'écran.
        if (aPeindre.length > SEUIL && window.MH.grilleFenetre) { poserFenetre(grid, aPeindre, { entete, garder, ancienne }); return; }
        fenetre?.quitter();
        grid.innerHTML = entete;
        appendChunk(token);
        while (garder && renderedCount < garder.n && renderedCount < renderList.length) appendChunk(token);
        if (garder) window.MHVues.reprendre(garder.ou);
    }

    /** Une bibliothèque longue : le module arrive à la première, puis tout passe par lui. */
    function poserFenetre(grid, liste, { entete, garder, ancienne }) {
        const ou = garder ? garder.ou : window.MHVues.ancre();
        fenetre = fenetre || window.MH.grilleFenetre(grid, { rendre: elementHTML, pleine: (f) => !!f.__groupe,
            largeur: (f) => window.MHTableau.epaisseur(totalDe(f)) });
        renderedCount = liste.length;
        fenetre.poser(liste, { entete, memes: !!garder, inegales: viewMode === 'dos' });
        // On revient d'une série : la même série au même endroit. Un nombre de
        // pixels ne suffit pas, les rangées jamais vues ont une hauteur estimée.
        if (!placeRendue) {
            placeRendue = true;
            const p = lirePlace(), k = p ? liste.findIndex((f) => f.mangaId === p.id) : -1;
            if (k >= 0) { window.MH.placeTenue = true; fenetre.allerA(k, p.haut); return; }
        }
        if (garder) { window.MHVues.reprendre(ou); return; }
        // Une série de moins (ou de plus) : on reste où on était. Une autre liste : on repart du début.
        const i = ou.id && voisines(ancienne, liste) ? liste.findIndex((f) => f.mangaId === ou.id) : -1;
        if (i >= 0) fenetre.allerA(i, ou.haut);
        else if (ou.id) window.scrollTo({ top: Math.max(0, grid.getBoundingClientRect().top + window.scrollY - window.innerHeight / 4), behavior: 'instant' });
    }
    let placeRendue = false;
    const CLE_PLACE = 'inko_biblio_place';
    function lirePlace() {
        try { const p = JSON.parse(sessionStorage.getItem(CLE_PLACE) || 'null'); return p?.ou === location.search ? p : null; } catch (e) { return null; }
    }
    window.addEventListener('pagehide', () => {
        const a = fenetre?.vivante ? window.MHVues.ancre() : {};
        try {
            if (a.id) sessionStorage.setItem(CLE_PLACE, JSON.stringify({ ou: location.search, id: a.id, haut: Math.round(a.haut) }));
            else sessionStorage.removeItem(CLE_PLACE);
        } catch (e) { /* stockage refusé : on repartira du haut */ }
    });
    /** Les deux listes sont-elles les mêmes à une série près ? */
    function voisines(a, b) {
        const [courte, longue] = a.length < b.length ? [a, b] : [b, a];
        if (longue.length - courte.length > 1) return false;
        let saut = 0;
        return courte.every((f, i) => f.mangaId === longue[i + saut].mangaId || (!saut && f.mangaId === longue[i + ++saut]?.mangaId));
    }

    // ── Dire combien il reste (audit : annoncer les changements de liste) ──
    //
    // Filtrer ne disait RIEN a un lecteur d'ecran : la grille se vidait ou se
    // remplissait en silence, et le seul retour — « 37 series » quelque part
    // dans l'en-tete — n'est pas annonce puisque rien ne signale qu'il a
    // change. Le catalogue et la recherche le font deja ; la bibliotheque,
    // qui est la plus grande liste de l'application, ne le faisait pas.
    //
    // Deux precautions, et chacune evite un defaut precis :
    //
    //   · on ne repete pas une annonce identique. `render()` est appele a
    //     tout bout de champ — chaque epingle, chaque retrait, chaque tranche
    //     de rendu — et reannoncer « 495 series » sans cesse rendrait la page
    //     inutilisable a la voix ;
    //   · on attend une demi-seconde. La recherche filtre a chaque touche :
    //     annoncer lettre par lettre noierait le resultat sous le bruit de la
    //     frappe. On annonce ce qu'on a trouve, une fois la frappe posee.
    let derniereAnnonce = '';
    let annonceTimer = null;
    function annoncerResultats(n, q) {
        const texte = n === 0
            ? (q ? `Aucune série pour « ${q} »` : 'Aucune série')
            : `${n} série${n > 1 ? 's' : ''}` + (q ? ` pour « ${q} »` : '');
        if (texte === derniereAnnonce) return;
        derniereAnnonce = texte;
        clearTimeout(annonceTimer);
        annonceTimer = setTimeout(() => window.MH?.announce?.(texte), 500);
    }

    // ── Rendu progressif (audit PERF-05) ─────────────────────
    // 373 séries produisaient 4 913 nœuds en un seul `innerHTML`, et chaque
    // changement de tri reconstruisait le tout (27 ms bloquants mesurés).
    //
    // Une pagination classique aurait été une régression d'usage : on parcourt
    // une bibliothèque en faisant défiler, pas en cliquant « page 4 ». Un
    // défilement infini pur, lui, fait dépendre l'accès au contenu d'un
    // déclencheur : si l'observateur ne se déclenche pas (conteneur défilant
    // inattendu, onglet en arrière-plan, recherche Ctrl+F du navigateur), la
    // bibliothèque paraît s'arrêter à 60 séries. Un défaut de performance
    // deviendrait un défaut de contenu — bien pire.
    //
    // On peint donc une première tranche tout de suite, et les suivantes se
    // posent d'elles-mêmes pendant les temps morts du navigateur. Tout finit
    // rendu, mais réparti au lieu d'être bloquant.
    //
    // BIB-01 : au-delà de SEUIL cartes, tout poser coûterait trop (26 000
    // éléments pour 2 000 séries, 16 s mesurées) : grille-fenetre.js prend la
    // suite et ne garde que ce qui est près de l'écran. S'il ne peut pas être
    // chargé, on revient aux tranches : lent, mais complet.
    // Au téléphone, six cartes tiennent à l'écran : des tranches de 60 gelaient
    // l'affichage 200 ms chacune sur Android 8 (PER-12).
    const PETIT = window.matchMedia('(max-width: 640px)').matches;
    const CHUNK = PETIT ? 18 : 60;
    const SEUIL = PETIT ? 90 : 300;
    const idle = window.requestIdleCallback
        ? (fn) => window.requestIdleCallback(fn, { timeout: 500 })
        : (fn) => setTimeout(fn, 32);
    let renderList = [];
    let renderBmSet = new Set();
    let renderedCount = 0;
    let derniereSuite = '';       // identités affichées, dans l'ordre
    let renderToken = 0;          // invalide les tranches d'un rendu abandonné
    let fenetre = null;           // la grille des grandes bibliothèques, une fois chargée
    let sansFenetre = false;      // son script n'a pas pu être chargé

    const elementHTML = (f) => (f.__groupe ? window.MHGroupes.entete(f)
        : viewMode === 'table' ? window.MHTableau.rangee(donneesDe(f))
            : viewMode === 'dos' ? window.MHTableau.dos(donneesDe(f)) : cardHTML(f, renderBmSet));

    function appendChunk(token) {
        if (token !== renderToken) return;         // un nouveau tri a eu lieu
        const grid = document.getElementById('libGrid');
        if (!grid) return;
        const slice = renderList.slice(renderedCount, renderedCount + CHUNK);
        if (!slice.length) return;
        grid.insertAdjacentHTML('beforeend', slice.map(elementHTML).join(''));
        renderedCount += slice.length;
        if (renderedCount >= renderList.length) return;
        if (renderList.length <= SEUIL || sansFenetre) { idle(() => appendChunk(token)); return; }
        MH.charger('assets/js/grille-fenetre.js').then(() => { if (token === renderToken) render(); }, (e) => {
            sansFenetre = true;
            MH.err?.('bibliotheque.js', e);
            appendChunk(token);
        });
    }

    // Le rendu est par tranches : la carte visée n'existe peut-être pas encore.
    function allerA(i) {
        if (!fenetre?.vivante) while (renderedCount <= i && renderedCount < renderList.length) appendChunk(renderToken);
        const carte = /** @type {HTMLElement|null} */ (fenetre?.vivante ? fenetre.allerA(i) : document.querySelectorAll('#libGrid .lib2-card')[i]);
        if (!carte) return;
        window.MHVues.viserCarte(carte.dataset.mangaId);
        carte.focus({ preventScroll: true });
    }

    // ── Écouteurs délégués (audit PERF-05) ───────────────────
    // Chaque carte recevait jusqu'à trois écouteurs (épingle, retrait, et le
    // clic de sélection) : ~1 100 écouteurs pour 373 séries, recréés à chaque
    // tri ou changement de filtre. Avec un rendu par tranches, il aurait fallu
    // en plus les recâbler après chaque ajout. Un seul écouteur sur la grille
    // règle les deux problèmes, et vaut pour les cartes pas encore peintes.
    function wireGridDelegation() {
        const grid = document.getElementById('libGrid');
        if (!grid) return;

        grid.addEventListener('click', async (e) => {
            const colonne = e.target.closest('.lt-tri');
            if (colonne) {
                const select = document.getElementById('libSort'), v = colonne.dataset.tri;
                triInverse = select.value === v ? !triInverse : false;
                select.value = v; tri = v;
                render(); retenirCategorie();
                document.querySelector(`#libGrid .lt-tri[data-tri="${v}"]`)?.focus({ preventScroll: true });
                return;
            }
            if (e.target.closest('.lt-colonnes')) { window.MHTableau.choisirColonnes(render); return; }
            const tag = !selectMode && e.target.closest('.lib2-tag');
            if (tag) {
                e.preventDefault(); e.stopPropagation();
                const champ = document.getElementById('libSearch');
                if (champ) { champ.value = '#' + tag.dataset.tag; render(); champ.focus(); }
                return;
            }
            // Au doigt, un seul bouton par carte : le même menu que l'appui long.
            const plus = e.target.closest('.lib2-plus');
            if (plus) {
                e.preventDefault(); e.stopPropagation();
                const g = window.MH.cartesGestes;
                if (g) g.menu(g.contexte(plus.closest('.lib2-card')));
                return;
            }
            const pin = e.target.closest('.lib2-pin');
            if (pin) {
                e.preventDefault(); e.stopPropagation();
                const nowPinned = window.UserData?.togglePin?.(pin.dataset.pin, pin.dataset.src);
                MH.toast?.(nowPinned ? 'Épinglé en haut de la bibliothèque' : 'Désépinglé');
                render();
                return;
            }

            const del = e.target.closest('.lib2-del');
            if (del) {
                e.preventDefault(); e.stopPropagation();
                if (!API.isLoggedIn()) { MH.toast?.('Connecte-toi pour modifier ta bibliothèque'); return; }
                const id = del.dataset.del;
                if (!await MH.confirm(`Retirer « ${del.dataset.title || id} » de ta bibliothèque ?`, { danger: true, okText: 'Retirer' })) return;
                try {
                    const r = await API.me.removeFavorite(id);
                    favs = favs.filter(f => f.mangaId !== id);
                    try { const set = await MH.getFavSet?.(); set?.delete(String(id)); } catch (er) { window.MH?.err?.('bibliotheque.js', er); }
                    window.Storage?.cacheLibrary?.(favs);
                    renderSummary(); renderFilters(); render();
                    // UX-09 : le retrait à l'unité s'annule comme le retrait en lot.
                    MH.annulerRetrait(r && r.lot, 'Retiré de ta bibliothèque', async () => {
                        await loadLibrary();
                        renderSummary(); renderFilters(); render();
                    });
                } catch (err) { MH.toastErreur(err, { quoi: 'La série n’a pas été retirée.' }); }
                return;
            }

            // En mode sélection : le clic sur une carte (dé)sélectionne au lieu de naviguer.
            const card = selectMode && e.target.closest('.lib2-card');
            if (card) {
                e.preventDefault();
                const id = card.dataset.mangaId;
                if (selected.has(id)) selected.delete(id); else selected.add(id);
                card.classList.toggle('selected', selected.has(id));
                const chk = card.querySelector('.lib2-check');
                chk?.classList.toggle('on', selected.has(id));
                renderBulkBar();
                return;
            }

            // UXD-22 : clic simple, grand écran → le panneau. Tout autre clic
            // (nouvel onglet, nouvelle fenêtre) reste celui d'un lien.
            const choisie = e.target.closest('.lib2-card');
            if (!choisie || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !window.MHDetail?.actif()) return;
            const f = favs.find(x => String(x.mangaId) === choisie.dataset.mangaId);
            if (!f) return;
            e.preventDefault();
            window.MHDetail.ouvrir(detailDe(f), choisie, { clavier: e.detail === 0 });
        });
        grid.addEventListener('dblclick', (e) => {
            const carte = !selectMode && !e.target.closest('button') && e.target.closest('.lib2-card');
            if (carte && window.MHDetail?.actif()) location.href = carte.href;
        });
    }

    // re-render on search (debounce, audit §2 — évite un render complet à chaque frappe) / sort
    let searchTimer = null;
    document.addEventListener('input', e => {
        if (e.target.id !== 'libSearch') return;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(render, 200);
    });
    document.addEventListener('change', e => { if (e.target.id === 'libSort') { triInverse = false; render(); retenirCategorie(); } });
    document.addEventListener('change', e => { if (e.target.id === 'libGroup') render(); });
    // Replier ou déplier une section ; le focus reste sur son en-tête.
    document.addEventListener('click', e => {
        const b = e.target.closest('.lib-groupe-tete');
        if (!b || !groupe) return;
        const cle = b.dataset.groupe;
        window.MHGroupes.basculer(groupe, cle);
        render();
        [...document.querySelectorAll('#libGrid .lib-groupe-tete')].find(x => x.dataset.groupe === cle)?.focus({ preventScroll: true });
    });

    // BIB-10 : un tri et un affichage propres à chaque catégorie, si on le veut.
    const retenirCategorie = () => window.MHCategories?.retenir(catTab, { tri, vue: viewMode });
    function suivreCategorie() {
        const r = window.MHCategories?.pour(catTab), select = document.getElementById('libSort');
        if (!r) return;
        // Un tri disparu depuis ne doit pas vider la liste déroulante.
        if (select && [...select.options].some(o => o.value === r.tri)) { select.value = r.tri; tri = r.tri; }
        viewMode = r.vue;
        peindreVue();
    }
    function peindreVue() {
        document.querySelectorAll('#libViewToggle button').forEach(b => b.classList.toggle('on', b.dataset.view === viewMode));
    }

    // ROB-04 : changé sur un autre appareil → la bibliothèque se relit
    // elle-même, sans demander de recharger la page (global.js).
    window.addEventListener('inko:changements-ailleurs', async (e) => {
        e.preventDefault();
        try {
            await loadLibrary();
            renderSummary(); renderFilters(); render();
            MH.toast?.('Bibliothèque actualisée : changements faits sur un autre appareil');
        } catch (err) { window.MH?.err?.('bibliotheque.js', err); }
    });

    // ── Vue Grille / Liste (audit §10.3) ──
    function wireViewToggle() {
        const box = document.getElementById('libViewToggle');
        if (!box) return;
        peindreVue();
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
            viewMode = b.dataset.view;
            try { window.Storage?.setPref?.('libView', viewMode); } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
            peindreVue(); render(); retenirCategorie();
        }));
    }

    /** Les séries affichées, dans l'ordre, sans les titres de section. */
    const affichees = () => renderList.filter((f) => !f.__groupe).map((f) => f.mangaId);
    window.MHSelection = {
        actif: () => selectMode,
        choisis: () => [...selected],
        basculer: (id, carte) => changerSelection(() => { if (!selected.delete(id)) selected.add(id); }, carte),
        choisir: (ids, carte) => changerSelection(() => ids.forEach((id) => selected.add(id)), carte),
        tous: () => changerSelection(() => affichees().forEach((id) => selected.add(id))),
        affichees: () => affichees(),
        quitter: () => setSelectMode(false),
        faire: (id, el) => agirSurLot(id, el),
        lister: (ids) => ajouterAUneListe(ids.map((id) => favs.find((f) => f.mangaId === id)).filter(Boolean)),
    };
    // ING-05 : à la souris seulement, et le panneau de détail sur grand écran seulement.
    const signalerManque = (e) => MH.err?.('bibliotheque.js', e);
    if (window.matchMedia('(any-pointer: fine)').matches) MH.auRepos(() => MH.charger('assets/js/selection-souris.js').catch(signalerManque));
    const grandEcran = window.matchMedia('(min-width: 1400px)');
    const amenerDetail = () => { if (grandEcran.matches) MH.auRepos(() => MH.charger('assets/js/bibliotheque-detail.js').catch(signalerManque)); };
    grandEcran.addEventListener('change', amenerDetail);
    amenerDetail();

    const nomSource = (id) => window.MH?.sourceName?.(id) || id;

    /** Un ordre de catégories visibles, les cachées remises au bout. */
    const avecCachees = (vis) => [...vis, ...listeCategories().filter(c => !vis.includes(c))];

})();
