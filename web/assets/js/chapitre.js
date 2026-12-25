// chapitre.js — Lecteur de chapitre dynamique (vraies pages MangaDex)
(function () {
    'use strict';

    let manga        = null;
    let chapters     = [];      // tous les chapitres du manga, triés desc
    let currentChap  = null;    // chapitre courant
    let pages        = [];      // [{ url, urlSaver }]
    let currentPage  = 1;
    let totalPages   = 0;
    let zoom         = 100;
    let readMode     = 'page';
    let doubleBase   = 1;       // 1re page de la planche affichée en mode double

    // ── Modules du lecteur (ARC-02) ───────────────────────────
    // Ils consultent l'état par ces accesseurs, sans pouvoir l'écrire.
    const L = {
        get CROP_KEY() { return CROP_KEY; },
        get RATIO_DEFAUT() { return RATIO_DEFAUT; },
        get RATIO_BANDE() { return RATIO_BANDE; },
        get READER_BG() { return READER_BG; },
        get afficherEchec() { return afficherEchec; },
        get annoncerSecours() { return annoncerSecours; },
        get annulerEnchainement() { return annulerEnchainement; },
        get appliquerPivot() { return appliquerPivot; },
        get appliquerZoom() { return appliquerZoom; },
        get armerEnchainement() { return armerEnchainement; },
        get autoCropActif() { return autoCropActif; },
        get autoDoubleDesarme() { return autoDoubleDesarme; },
        set autoDoubleDesarme(v) { autoDoubleDesarme = v; },
        get autoNextActif() { return autoNextActif; },
        get autoTimer() { return autoTimer; },
        get basculerTiroir() { return basculerTiroir; },
        get bumpAutoSpeed() { return bumpAutoSpeed; },
        get chapitresTries() { return chapitresTries; },
        get chapters() { return chapters; },
        get cropCache() { return cropCache; },
        get currentChap() { return currentChap; },
        get currentPage() { return currentPage; },
        get demi() { return demi; },
        set demi(v) { demi = v; },
        get doubleBase() { return doubleBase; },
        set doubleBase(v) { doubleBase = v; },
        get enqueueLoad() { return enqueueLoad; },
        get goChapter() { return goChapter; },
        get lirePositionFine() { return lirePositionFine; },
        get manga() { return manga; },
        get markAllManga() { return markAllManga; },
        get markChapterRead() { return markChapterRead; },
        get markUpToHere() { return markUpToHere; },
        get neighborChapter() { return neighborChapter; },
        get notesContext() { return notesContext; },
        get openNotes() { return openNotes; },
        get ouvrirGrille() { return ouvrirGrille; },
        get pageRatios() { return pageRatios; },
        get pageSrc() { return pageSrc; },
        get pages() { return pages; },
        get quitterZoomCase() { return quitterZoomCase; },
        get readMode() { return readMode; },
        set readMode(v) { readMode = v; },
        get reagir() { return reagir; }, get lirePage() { return lirePage; }, get boutonLire() { return boutonLire; }, get nettete() { return nettete; },   // A11-07
        get refreshBookmarkBtn() { return refreshBookmarkBtn; },
        get renderModebar() { return renderModebar; },
        get renderThumbnails() { return renderThumbnails; },
        get remplacerPages() { return remplacerPages; },
        get noterPage() { return noterPage; },
        get chargerLus() { return chargerLus; },
        get suiteChangee() { return () => { annulerEnchainement(); renderToolbar(); renderNextChapter(); refreshBookmarkBtn(); }; },
        get rerender() { return rerender; },
        get rs() { return rs; },
        get scrollOrStep() { return scrollOrStep; },
        get shareChapter() { return shareChapter; },
        get sleepEchu() { return sleepEchu; },
        set sleepEchu(v) { sleepEchu = v; },
        get sleepMins() { return sleepMins; },
        set sleepMins(v) { sleepMins = v; },
        get sleepTimerId() { return sleepTimerId; },
        set sleepTimerId(v) { sleepTimerId = v; },
        get stopAutoScroll() { return stopAutoScroll; },
        get toggleAutoScroll() { return toggleAutoScroll; },
        get toggleBookmark() { return toggleBookmark; },
        get toggleImmersive() { return toggleImmersive; },
        get toggleReaderSettings() { return toggleReaderSettings; },
        get totalPages() { return totalPages; },
        get updateAutoBtn() { return updateAutoBtn; },
        get decalDouble() { return decalDouble; },
        get decalerDouble() { return decalerDouble; },
        get enregistrerReglage() { return enregistrerReglage; },
        get appliquerFiltres() { return appliquerFiltres; },
        get majHeure() { return majHeure; },
        get urlChapitre() { return urlChapitre; },
        get wireDownloadBtn() { return wireDownloadBtn; },
        get zoom() { return zoom; },
        set zoom(v) { zoom = v; },
        get duo() { return duo; },
        get aDeux() { return aDeux; },
        get zoomCaseActif() { return zoomCaseActif; },
        get zoomerSurCase() { return zoomerSurCase; },
    };
    const { appliquerFiltres, enregistrerReglage, estLu, garderPourSerie, majHeure, reglagesSerie } = window.MHLecteur.confort(L);
    const { planHtml, presenterZones, zonesHtml } = window.MHLecteur.zones(L);
    const { CROP_KEY, armerRecadrage, autoCropActif, cropCache } = window.MHLecteur.recadrage(L);
    const { afficherReseau, fenetrePrechargement, preloadNextChapter, preloadPage } = window.MHLecteur.prechargement(L);
    const { afficherEchec, imageDePage, installer: installerMenuPlanche, reagir, lirePage, boutonLire, pageTournee, nettete } = window.MHLecteur.planche(L);
    const bandes = window.MHLecteur.bandes(L);
    const { annoncerSecours, lireAilleurs, markAllManga, markUpToHere, proposerAutreAppareil, refreshBookmarkBtn, shareChapter, toggleBookmark, wireDownloadBtn } = window.MHLecteur.annexes(L);
    const { renderToolbar, showError, showLoader, couvrirAttente } = window.MHLecteur.barres(L);
    const { basculerTiroir } = window.MHLecteur.tiroir(L);
    const { debouncedSave, lirePositionFine, markChapterRead, saveProgress } = window.MHLecteur.reprise(L);
    const { applyInitialScroll, armerBarreProgression, centerActiveThumb, ouvrirGrille, renderNavigation, renderThumbnails } = window.MHLecteur.reperes(L);
    const { bindKeyboard, chapitresTries, chargerLus, goChapter, neighborChapter, retenirChapitreVide, urlChapitre } = window.MHLecteur.clavier(L);
    const { renderNextChapter, showChapterTransition } = window.MHLecteur.fin(L);
    const { ancrerZoomSur, appliquerZoom, bindTouch, quitterZoomCase, zoomCaseActif, zoomerSurCase } = window.MHLecteur.zoom(L);
    const { afficherRappelMinuteur, appliquerOrientation, applyReaderSettings, appliquerPaysage, armerMinuteur, estTablette, formatPlanches, lireMinuteur, ratiosConnus, requestWakeLock, saveReaderSetting, setSleepTimer, surRotation, toggleImmersive } = window.MHLecteur.reglages(L);
    const { toggleReaderSettings } = window.MHLecteur.panneau(L, { applyReaderSettings, garderPourSerie, planHtml, reglagesSerie, saveReaderSetting, setSleepTimer, surRotation });

    // ── Réglages lecteur (persistés) ──
    // « Hauteur » par défaut : la planche entière tient à l'écran, comme dans
    // Mihon. « Original » la faisait déborder et obligeait à défiler dans la page.
    const rs = { bg: 'dark', brightness: 100, gap: 8, fit: 'height', direction: 'rtl', autospeed: 1.4, warm: 0,
        // IX.8 : « libre » par defaut, et c'est deliberе. Verrouiller
        // d'autorite priverait de la double page en paysage ceux qui la
        // preferent — le verrou repond a une gene reelle (se retourner dans
        // son lit recompose la planche et fait perdre sa place), mais c'est
        // une gene que tout le monde n'a pas.
        orientation: 'libre',
        // P3.3 : une planche double affichee en entier sur un ecran de 375 px
        // donne deux pages de 187 px de large. On les lit l'une apres l'autre.
        decouper: '0',
        // Passer en double page quand l'ecran devient large : c'est le seul
        // moment ou deux planches tiennent sans devenir illisibles. D'office
        // sur une tablette (UXD-20) ; ailleurs, c'est un choix.
        autoDouble: estTablette() ? '1' : '0',
        paysage: '1',                                               // UXD-20
        gris: '0', inverse: '0', contraste: 100, saturation: 100,   // LEC-07
        zones: 'cotes', zonesInverse: '0',                          // LEC-02
        seuilLu: 'fin', avance: 'auto', heure: '1',                 // LEC-09, LEC-10, LEC-06
        transition: 'aucune' };                                     // LEC-20
    function loadReaderSettings() {
        // `orientation`, `decouper` et `autoDouble` étaient enregistrés mais
        // jamais relus : cochés, ils retombaient à leur défaut à l'ouverture
        // du chapitre suivant.
        ['bg', 'brightness', 'gap', 'fit', 'direction', 'autospeed', 'warm', 'orientation', 'decouper', 'autoDouble', 'paysage',
            'gris', 'inverse', 'contraste', 'saturation', 'seuilLu', 'avance', 'heure', 'zones', 'zonesInverse', 'transition'].forEach(k => {
            const v = window.Storage?.getPref('reader_' + k);
            if (v !== undefined && v !== null && v !== '') rs[k] = v;
        });
        rs.brightness = +rs.brightness || 100;
        rs.gap = +rs.gap; if (isNaN(rs.gap)) rs.gap = 8;
        rs.autospeed = +rs.autospeed || 1.4;
        rs.warm = +rs.warm; if (isNaN(rs.warm)) rs.warm = 0;
        rs.pivoter = window.Storage?.getPref('reader_pivoter') === '1' ? '1' : '0';
        rs.continu = window.Storage?.getPref('reader_continu') === '0' ? '0' : '1';
        rs.nuitAuto = window.Storage?.getPref('reader_nuitAuto') === '1' ? '1' : '0';
    }
    // SOC-08 : la même page sur deux écrans, chargé quand il sert.
    let duo = null;
    const aDeux = () => MH.charger('assets/js/lecteur-a-deux.js').then(() => (duo = duo || window.MHLecteur.aDeux(L)));
    let autoTimer = null;
    let autoDoubleDesarme = false;
    let sleepMins = 0;       // minuteur de lecture (0 = off)
    let sleepTimerId = null;
    let sleepEchu = false;
    const READER_BG = { dark: '#0d0d0f', black: '#000000', gray: '#26262b', sepia: '#f1e7d0', light: '#ffffff' };

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('chapitre');
        const params    = new URLSearchParams(location.search);
        const mangaId   = params.get('manga');
        const chapterId = params.get('chapter');
        const src       = params.get('source');
        if (src && API.sources.current !== src) API.sources.current = src; // contexte multi-sources

        if (!mangaId || !chapterId) {
            showError('Lien invalide.');
            return;
        }

        // Source de romans → lecteur texte (toutes les entrées passent par ici)
        try {
            const sources = await API.sources.list();
            const cur = (sources || []).find(s => s.id === API.sources.current);
            if (cur?.type === 'novel') { location.replace('lecture.html' + location.search); return; }
        } catch (e) { /* hors-ligne : on tente la lecture image */ }

        // Préférences UI — le mode de lecture est mémorisé PAR SÉRIE
        // (un webtoon se lit en défilement, un manga en page/page)
        const prefs = window.Storage?.getPrefs() || {};
        if (prefs.readMode) readMode = prefs.readMode;
        if (prefs['readMode_' + mangaId]) readMode = prefs['readMode_' + mangaId];
        // Le zoom suit la MEME logique que le mode de lecture, et pour la
        // meme raison : un scan de magazine se lit confortablement a 60 % sur
        // un grand ecran, un webtoon a 100 %. Un seul zoom global obligeait a
        // le refaire a chaque changement de serie - et jusqu'a ce qu'on y
        // pense, le reglage d'une autre serie restait applique a celle-ci.
        if (prefs.zoom)               zoom = prefs.zoom;
        if (prefs['zoom_' + mangaId]) zoom = prefs['zoom_' + mangaId];
        loadReaderSettings();
        if (prefs.readingDir) rs.direction = prefs.readingDir;
        Object.assign(rs, reglagesSerie(mangaId) || {});   // FIC-09 : la série l'emporte
        decalDouble = prefs['decal_' + mangaId] === '1';
        // Nuit progressive : réévaluée chaque minute (armée ici, à l'entrée du
        // lecteur, et non au chargement du module).
        setInterval(() => { if (rs.nuitAuto === '1') applyReaderSettings(); }, 60 * 1000);

        // IX.8 : orientation et double page automatique. Le verrou est posé
        // ICI, à l'entrée du lecteur, et relâché en le quittant — verrouiller
        // toute l'application pour un confort de lecture serait un effet de
        // bord que personne ne relierait à ce réglage.
        appliquerOrientation();

        // Temps passé à lire : temps-lecture.js, commun aux trois lecteurs.
        MH.compterLaLecture({ mangaId, source: src || API.sources.current });

        // A11Y-01 : le titre lu (invisible) porte la serie et le chapitre.
        // Sans ca il annoncerait « Lecture » sur les 268 series.
        const hA11y = document.getElementById('readerTitreA11y');
        if (hA11y) {
            hA11y.textContent = (manga?.title || 'Lecture')
                + (currentChap?.chapter ? ` — chapitre ${currentChap.chapter}` : '');
        }

        // ── P3.1 : cet écran devient pilotable ──────────────
        // On branche les commandes sur les fonctions QUI EXISTENT DÉJÀ. Le
        // relais ne sait rien de l'état du lecteur : c'est ici, et seulement
        // ici, qu'une commande devient une action — donc impossible de
        // désynchroniser quoi que ce soit à distance.
        MH.auRepos(() => MH.charger('assets/js/telecommande.js').then(() => MH.telecommande.ecouter({
            'page-suivante':     () => window.navStep(1),
            'page-precedente':   () => window.navStep(-1),
            'chapitre-suivant':  () => goChapter(1),
            'chapitre-precedent':() => goChapter(-1),
            'aller-a-la-page':   (n) => { if (n) window.goToPage(n); },
            'plein-ecran':       () => window.toggleFullscreen(),
            'defilement-auto':   () => toggleAutoScroll(),
            'reglages':          () => toggleReaderSettings(),
        })).catch((e) => window.MH?.err?.('chapitre.js', e)));

        // IX.8 : les touches de volume tournent les pages. On ne les réclame
        // QUE dans le lecteur — les confisquer ailleurs ferait passer
        // l'application pour cassée, sans que rien ne le rattache à un réglage.
        window.INKO_NATIF?.toucherVolume?.(true);
        window.INKO_toucheVolume = (sens) => {
            // Le sens de lecture ne s'applique PAS ici : « suivant » veut dire
            // la suite du récit, quel que soit le côté vers lequel on tourne.
            // Inverser les touches en RTL ferait reculer ceux qui lisent des
            // mangas, c'est-à-dire la majorité des lecteurs de cette app.
            tourner(sens === 'suivant' ? 1 : -1, () => window.goToPage?.(currentPage + (sens === 'suivant' ? 1 : -1)));
        };

        window.addEventListener('pagehide', () => {
            window.INKO_NATIF?.orientation?.(null);
            window.INKO_NATIF?.toucherVolume?.(false);
        });
        // `orientationchange` n'existe pas partout et `resize` seul confond une
        // rotation avec l'ouverture du clavier virtuel. Les deux, débruités
        // ensemble : la bascule ne coûte rien quand le mode est déjà le bon.
        let _tempoRot = null;
        const rotation = () => { clearTimeout(_tempoRot); _tempoRot = setTimeout(() => { surRotation(); appliquerPivot(); }, 150); };
        window.addEventListener('orientationchange', rotation);
        window.addEventListener('resize', rotation);
        surRotation();
        // La décision dépend du format RÉEL des planches : on la reprend dès
        // que la première est mesurée (avant, on ne connaît que la fenêtre).
        document.addEventListener('load', (e) => {
            const im = e.target;
            if (!im.classList?.contains('reader-page-img') || !im.naturalWidth) return;
            const idx = +im.dataset.idx;
            if (!Number.isInteger(idx) || pageRatios.has(idx)) return;
            const premiere = !ratiosConnus();
            pageRatios.set(idx, im.naturalHeight / im.naturalWidth);
            if (premiere) rotation();
        }, true);

        showLoader('Chargement…');
        // Source momentanément saturée : api.js réessaie seul ; on le dit.
        const surReessai = (ev) => {
            const sec = Math.round((ev.detail?.attente || 0) / 1000);
            showLoader(`Source occupée — nouvel essai dans ${sec} s…`);
        };
        window.addEventListener('api:retry', surReessai);

        try {
            // Récupère manga + chapitres + pages en parallèle (repli hors-ligne si échec)
            let m, chapsData, pagesData;
            try {
                const serie = API.mangas.get(mangaId);
                serie.then(couvrirAttente).catch(() => {});   // UXD-131
                [m, chapsData, pagesData] = await Promise.all([
                    serie,
                    API.mangas.chapters(mangaId, { lang: window.Storage?.getPref('readingLang') || 'fr,en' }),
                    API.mangas.pages(chapterId),
                ]);
            } catch (netErr) {
                const dl = window.Downloads ? await window.Downloads.get(chapterId) : null;
                if (!dl) {
                    // Ni réseau vers cette source, ni copie hors ligne : le même
                    // chapitre, ailleurs (source-secours.js). Rattaché à la série
                    // d'ORIGINE — la progression continue au même endroit.
                    showLoader('La source ne répond pas — recherche du chapitre ailleurs…');
                    const s = await lireAilleurs(mangaId, chapterId);
                    if (!s) throw netErr;
                    ({ m, chapsData, pagesData } = s);
                } else {
                m = { id: mangaId, title: dl.mangaTitle || 'Chapitre', cover: dl.cover, coverThumb: dl.cover, tags: [], description: '', status: null, langs: [] };
                chapsData = { results: [{ id: chapterId, chapter: dl.chapterNum }] };
                // P2.3 : la copie de sûreté PASSE AVANT l'URL d'origine.
                // `srcPage` rend le fichier privé de l'application quand il
                // existe, et l'URL sinon. Sans ça, un Cache API évincé par
                // Android renverrait la planche sur le réseau — c'est-à-dire
                // sur rien, dans la seule situation où l'on ne peut plus rien
                // faire pour la récupérer.
                pagesData = { pages: (dl.pages || []).map((u, i) => ({
                    url: (window.Downloads?.srcPage ? window.Downloads.srcPage(dl, i) : null) || u,
                })) };
                MH.toast?.('Lecture hors-ligne');
                }
            }
            window.removeEventListener('api:retry', surReessai);
            manga    = m;
            // Une entrée par chapitre, dans l'exemplaire ouvert : sans quoi une
            // version choisie sur la fiche n'avait ni numéro ni suite (FIC-04).
            chapters = MH.equipes.pourLecture(chapsData.results || [], chapterId, MH.equipes.lire(API.sources.current, mangaId), MH.equipes.langues());
            currentChap = chapters.find(c => c.id === chapterId);
            if (!currentChap) {
                // Fallback : objet minimal
                currentChap = { id: chapterId, chapter: '?', pages: pagesData.pages?.length || 0 };
            }
            pages = pagesData.pages || [];
            totalPages = pages.length;

            // SRC-08 : la source a bien répondu, mais sans aucune page. Le même
            // chapitre ailleurs vaut mieux qu'un écran d'erreur ; s'il n'existe
            // nulle part, on retombe sur le traitement d'un chapitre vide.
            if (totalPages === 0) {
                showLoader('Chapitre vide à la source — recherche ailleurs…');
                const s = await lireAilleurs(mangaId, chapterId, 'vide').catch(() => null);
                if (s && (s.pagesData.pages || []).length) {
                    pages = s.pagesData.pages;
                    totalPages = pages.length;
                }
            }

            // Zéro page n'est PAS un succès.
            //
            // La source rend un objet parfaitement formé, avec une liste de
            // pages vide — aucune exception n'est levée. Le lecteur poursuivait
            // donc son montage, ne dessinait rien, et laissait « Chargement… »
            // à l'écran pour toujours. Constaté à la main sur un identifiant de
            // chapitre inventé : zéro image, zéro erreur, un spinner éternel.
            // C'est le pire des états — l'utilisateur attend quelque chose qui
            // n'arrivera jamais, et rien ne lui dit d'abandonner.
            if (!totalPages) {
                // Une entrée vide ne doit pas devenir un cul-de-sac. On la
                // retient pour la session (neighborChapter la sautera), et si
                // l'on arrive en tournant les chapitres, on poursuit dans le
                // même sens au lieu d'arrêter la lecture sur un écran d'erreur.
                retenirChapitreVide(chapterId);
                const saut = +params.get('saut');
                const suite = (saut === 1 || saut === -1) ? neighborChapter(saut) : null;
                if (suite) {
                    MH.toast?.(`Chapitre ${currentChap.chapter} vide à la source — on passe au ${saut > 0 ? 'suivant' : 'précédent'}`);
                    location.replace(urlChapitre(suite, saut));
                    return;
                }
                showError('Ce chapitre ne contient aucune page', neighborChapter(1));
                return;
            }

            document.getElementById('pageTitle').textContent =
                `${manga.title} — ${MH.unitLabel(API.sources.current, { short: true })} ${currentChap.chapter}`;

            // Reprise à la page sauvegardée
            if (API.isLoggedIn()) {
                try {
                    const allProg = await API.me.progress();
                    const prog = allProg[manga.id];
                    if (prog && prog.chapterId === chapterId && prog.page > 1) {
                        currentPage = Math.min(prog.page, totalPages);
                    }
                } catch (e) { window.MH?.err?.('chapitre.js', e); }
            }
            // Audit AMEL-114 : une position explicite dans l'URL prime sur la
            // progression enregistrée. C'est ce qui permet à une ligne
            // d'historique de rouvrir EXACTEMENT là où on s'était arrêté, y
            // compris sur un chapitre qui n'est plus le chapitre courant.
            const pageDemandee = parseInt(new URLSearchParams(location.search).get('page') || '', 10);
            if (pageDemandee >= 1) currentPage = Math.min(pageDemandee, totalPages);

            doubleBase = currentPage;   // ancre de la planche double (reprise correcte)
            renderToolbar();
            renderModebar();
            applyReaderSettings();
            renderPage(currentPage);
            renderThumbnails();
            renderNavigation();
            renderNextChapter();
            renderDetails();
            bindKeyboard();
            bindWheel();
            bindTouch();
            presenterZones();
            installerMenuPlanche(document.getElementById('readerPagesArea'));
            chargerLus();
            applyInitialScroll();
            setTimeout(() => reagir(false), 1500);   // SOC-07 : après les planches
            proposerAutreAppareil();   // AVANT d'écrire notre propre position
            saveProgress();
            preloadNextChapter();
            if (params.has('avec') || sessionStorage.getItem('inko_a_deux')) aDeux().then((d) => d.reprendre()).catch((e) => MH.err?.('chapitre.js', e));
            requestWakeLock();
            armerMinuteur(lireMinuteur(), true);   // le minuteur survit au changement de chapitre
        } catch (e) {
            showError(e);
        }
    });

    // ── Modebar ──
    function renderModebar() {
        const el = document.getElementById('readerModebar');
        if (!el) return;
        const modes = [
            { id: 'page',   label: 'Page' },
            { id: 'scroll', label: 'Défilement' },
            { id: 'double', label: 'Double' },
        ];
        el.innerHTML = modes.map(m => `
            <button class="modebar-btn ${m.id === readMode ? 'active' : ''}" data-mode="${m.id}">${m.label}</button>`
        ).join('') + `<span class="modebar-info">
            ${totalPages} pages · <span class="modebar-pct">0% lu</span>
        </span><span class="modebar-reseau" role="status" hidden></span>`;
        el.addEventListener('click', e => {
            const btn = e.target.closest('[data-mode]');
            if (!btn) return;
            const pageAvant = currentPage;   // le rendu va la remettre a 1
            readMode = btn.dataset.mode;
            // Choix EXPLICITE de l'utilisateur : la bascule automatique
            // paysage/portrait se tait pour cette session. Sans ce desarmement,
            // remettre « page » en paysage serait annule dans la seconde, et on
            // perdrait la main sur son propre lecteur.
            autoDoubleDesarme = true;
            window.Storage?.setPref('readMode', readMode);                  // défaut global
            window.Storage?.setPref('readMode_' + manga.id, readMode);     // mémorisé pour cette série
            el.querySelectorAll('.modebar-btn').forEach(b => b.classList.toggle('active', b === btn));
            if (readMode === 'double') doubleBase = currentPage;            // ancre la planche sur la page courante
            // Les bornes du zoom dépendent du mode : passer en défilement avec
            // 150 % en mémoire afficherait une planche à 100 % sous une
            // étiquette « 150 % ». On renormalise avant de redessiner.
            appliquerPaysage();
            appliquerZoom(zoom);
            renderPage(currentPage);
            // Changer de mode ramenait en haut du chapitre. Mesure sur
            // Blue Lock, 73 pages : page 20 en mode page, bascule en
            // defilement, scrollY = 0 et « 1 % lu » — dix-neuf pages en
            // arriere, sans un mot. Le sens inverse marchait deja, parce
            // que l'observateur de defilement tient `currentPage`.
            //
            // `applyInitialScroll` fait exactement ce travail a l'ouverture
            // d'un chapitre repris : on l'appelle plutot que d'en ecrire une
            // seconde version qui derivera.
            if (readMode === 'scroll') applyInitialScroll(pageAvant);
            else resetPagedScroll(1);
        });
    }

    // ── Rendering pages ──
    // Audit PERF-08 — reste de constat, à corriger ici : la bibliothèque et
    // les couvertures passaient bien par /api/img, mais LE LECTEUR chargeait
    // ses pages en direct depuis le site scrapé. C'est pourtant là que le
    // volume est : une session de lecture, c'est des centaines d'images.
    //
    // Trois conséquences, dans l'ordre d'importance :
    //   · l'adresse IP de l'utilisateur est envoyée au site source à chaque
    //     page tournée, alors que l'application annonce ne rien exposer ;
    //   · les hôtes qui refusent le hotlink rendent des images cassées ;
    //   · le canvas est « teinté », ce qui interdit toute analyse locale de
    //     l'image (c'est ce qui a fait échouer AMEL-17, et c'est ce qui l'a
    //     révélé).
    function pageSrc(p) {
        const quality = window.Storage?.getPref('quality') || 'high';
        const brute = quality === 'saver' ? (p.urlSaver || p.url) : p.url;
        return MH.proxify ? MH.proxify(brute) : brute;
    }

    // ── Écouteurs délégués : le lecteur ne dépend d'AUCUN attribut ──────
    //
    // L'app desktop applique `script-src-attr 'none'` (défaut de helmet, la CSP
    // du serveur ne déclarant pas `scriptSrcAttr`). Les gestionnaires écrits en
    // ATTRIBUT n'y sont donc jamais exécutés. Comme `.reader-page-img` part à
    // `opacity: 0` et n'est révélée que par la classe `loaded`, les planches se
    // téléchargeaient normalement et restaient INVISIBLES : chapitre blanc.
    // Le zoom, le plein écran et les zones de changement de page étaient morts
    // pour la même raison.
    //
    // Mesuré sur l'app installée 2.5.7, chapitre de One Piece :
    //   1 balise · 1 téléchargée (naturalWidth > 0) · classe `loaded` absente
    //   opacité 0 · violation « script-src-attr | inline »
    //
    // `load` et `error` ne remontent PAS dans l'arbre : on les écoute en phase
    // de CAPTURE. Cela couvre toutes les planches quelle que soit la façon dont
    // elles ont été insérées — y compris celles que le chargement paresseux
    // crée plus tard.
    document.addEventListener('load', (e) => {
        const t = e.target;
        if (t && t.tagName === 'IMG' && t.classList.contains('reader-page-img')) {
            arrivee(t);
        }
    }, true);
    document.addEventListener('error', (e) => {
        const t = e.target;
        if (t && t.tagName === 'IMG' && t.classList.contains('reader-page-img')) {
            window.imgFail?.(t);
        }
    }, true);

    // Un seul écouteur pour toutes les commandes de navigation : zones latérales,
    // vignettes, boutons de bas de page. `data-act` remplace `onclick`.
    document.addEventListener('click', (e) => {
        const el = e.target.closest?.('[data-act]');
        if (!el) return;
        const arg = Number(el.dataset.arg);
        if (!Number.isFinite(arg)) return;
        if (el.dataset.act === 'page') {
            if (el.classList.contains('page-zone')) tourner(arg > currentPage ? 1 : -1, () => window.goToPage?.(arg));
            else window.goToPage?.(arg);
        } else if (el.dataset.act === 'step') window.navStep?.(arg);
    });

    // Markup d'une image de page : fade-in au chargement + retry en cas d'échec
    function pageImg(idx, extra = '', lazy = false) {
        const p = pages[idx];
        // Sa place l'attend : son format s'il est connu, sinon celui des autres
        // planches. Sans cela, tout ce qui suit la page sautait à son arrivée.
        const connu = formatPlanches([...pageRatios.values()]);
        const h = Math.round(1000 * (pageRatios.get(idx) || (connu ? 1 / connu : RATIO_DEFAUT)));
        return `<img class="reader-page-img" width="1000" height="${h}" style="--format:${h / 1000}" data-idx="${idx}" src="${MH.esc(pageSrc(p))}" alt="Page ${idx + 1}"
                 decoding="async" loading="${lazy ? 'lazy' : 'eager'}" ${extra}>`;
    }

    // ── Défilement virtualisé (chapitres longs ET volumes entiers) ──
    // Avant : toutes les pages étaient créées sans hauteur, tombaient donc
    // toutes dans la marge de préchargement et partaient EN MÊME TEMPS —
    // supportable sur 18 pages, intenable sur un volume de 300-500 pages
    // (autant de requêtes d'un coup sur une source de scraping + autant
    // d'images décodées en mémoire → trous, blocages, crash mobile).
    // Maintenant : hauteur réservée d'emblée, fenêtre glissante de chargement,
    // déchargement des pages lointaines et concurrence bornée.
    const RATIO_DEFAUT = 1.45;              // hauteur/largeur typique d'une planche
    const pageRatios   = new Map();         // idx -> ratio réel une fois connu
    const LOAD_NEAR    = 3;                 // pages chargées de part et d'autre
    const KEEP_LOADED  = 10;                // au-delà : on décharge (mémoire)
    const MAX_PARALLEL = 3;                 // requêtes simultanées max
    // LEC-11 : plus haute que deux fois sa largeur, une planche est une bande
    // de webtoon. En défilement, elle prend toute la largeur de la colonne au
    // lieu d'être bornée à 88 % de l'écran (lecteur-bandes.js).
    const RATIO_BANDE  = 2;
    // Pixels décodés gardés au plus, toutes planches confondues : compter les
    // planches ne bornait rien quand chacune fait 10 000 px de haut.
    const BUDGET_PX    = (navigator.deviceMemory || 4) >= 4 ? 80e6 : 32e6;
    let   loadQueue = [], loadActive = 0, scrollObservers = [], scrollImgs = [];

    function ratioOf(idx) { return pageRatios.get(idx) || RATIO_DEFAUT; }

    // La place qu'une planche occupera vraiment, en pixels.
    //
    // `width:100%` + `aspect-ratio` ne reservait presque rien. Dans une colonne
    // flex en `align-items:center`, la largeur de la ligne est INDEFINIE : un
    // pourcentage n'a rien contre quoi se resoudre, la largeur repasse en auto,
    // et c'est alors le `min-height:120px` de la feuille qui pilote la boite —
    // par l'aspect-ratio, en sens inverse. Mesure sur Blue Lock, 73 pages,
    // fenetre 1100x900 :
    //
    //     marque-place    84 x 120 px
    //     planche chargee 559 x 796 px
    //
    // La barre de defilement annoncait donc 20 000 px pour un chapitre qui en
    // fait trois fois plus, et toute reprise de position visait a cote.
    //
    // La hauteur reelle est bornee par `max-height: 88vh` (feuille), et
    // `object-fit: contain` ramene la largeur a hauteur/ratio : c'est
    // exactement ce que la planche chargee mesure.
    const PLAFOND_VH = 0.88;            // .reader-page-img { max-height: 88vh }
    function boiteReservee(idx) { return boitePour(ratioOf(idx)); }
    function boitePour(ratio) {
        const area = document.getElementById('readerPagesArea');
        const pct = Math.max(20, Math.min(100, zoom)) / 100;
        const largeurColonne = (area ? area.clientWidth : window.innerWidth) * pct;
        const h = Math.min(largeurColonne * ratio, window.innerHeight * PLAFOND_VH);
        return { w: Math.round(h / ratio), h: Math.round(h) };
    }

    // Marque-place : une image SANS src mais avec sa hauteur réservée
    function placeholderImg(idx) {
        if (estBande(ratioOf(idx))) {
            return `<img class="reader-page-img reader-page-haute" data-idx="${idx}" data-page="${idx + 1}"
                 alt="Page ${idx + 1}" decoding="async"
                 style="${styleBande(ratioOf(idx))}"
                 >`;
        }
        const b = boiteReservee(idx);
        return `<img class="reader-page-img" data-idx="${idx}" data-page="${idx + 1}"
                 alt="Page ${idx + 1}" decoding="async"
                 style="width:${b.w}px;height:${b.h}px"
                 >`;
    }
    function estBande(ratio) { return readMode === 'scroll' && ratio > RATIO_BANDE; }
    const styleBande = (ratio) => `width:100%;height:auto;aspect-ratio:1/${Number(ratio).toFixed(4)}`;
    /** La boîte d'une planche chargée : pleine largeur pour une bande, sinon la boîte réservée. */
    function poserBoite(img, ratio, boite) {
        img.style.aspectRatio = `1/${ratio}`;
        if (estBande(ratio)) {
            img.classList.add('reader-page-haute');
            img.style.width = '100%';
            img.style.height = 'auto';
            return;
        }
        img.classList.remove('reader-page-haute');
        img.style.width = boite.w + 'px';
        img.style.height = boite.h + 'px';
    }

    function enqueueLoad(img) {
        if (img.dataset.state === 'loading' || img.dataset.state === 'loaded') return;
        if (img.classList.contains('reader-bande')) return;   // ses tuiles se gèrent seules
        img.dataset.state = 'loading';
        loadQueue.push(img);
        pumpQueue();
    }
    function pumpQueue() {
        while (loadActive < MAX_PARALLEL && loadQueue.length) {
            const img = loadQueue.shift();
            if (!img.isConnected) continue;
            const idx = +img.dataset.idx;
            const p = pages[idx];
            if (!p) continue;
            loadActive++;
            const done = () => { loadActive--; pumpQueue(); };
            img.onload = () => {
                img.classList.add('loaded');
                img.dataset.state = 'loaded';
                if (img.naturalWidth) {
                    // Hauteur exacte mémorisée : le déchargement ne fera plus sauter la page
                    const r = img.naturalHeight / img.naturalWidth;
                    pageRatios.set(idx, r);
                    // La boite reservee suit le ratio reel : au dechargement,
                    // la page gardera exactement la place qu'elle occupait.
                    poserBoite(img, r, boiteReservee(idx));
                    if (img.isConnected && bandes.aDecouper(img)) {
                        const { bande, observateur } = bandes.decouper(img);
                        const k = scrollImgs.indexOf(img);
                        if (k >= 0) scrollImgs[k] = bande;
                        scrollObservers.push(observateur);
                    }
                }
                done();
            };
            img.addEventListener('error', done, { once: true });
            img.src = pageSrc(p);   // échange explicite : déclenche vraiment le fetch
        }
    }
    function unloadImg(img) {
        if (img.dataset.state !== 'loaded' || img.classList.contains('reader-bande')) return;
        img.dataset.state = '';
        img.classList.remove('loaded');
        img.removeAttribute('src');      // libère l'image décodée, la hauteur reste réservée
    }
    // Les images déjà en cache peuvent être "complete" avant le binding
    /** La planche est là : sa vraie taille remplace la place gardée. */
    function arrivee(im) {
        im.removeAttribute('width');
        im.removeAttribute('height');
        im.classList.add('loaded');
    }
    function armImages(root) {
        (root || document).querySelectorAll('.reader-page-img').forEach(im => {
            if (im.complete && im.naturalWidth) arrivee(im);
            armerRecadrage(im);
        });
    }

    // ── P3.3 : la moitie affichee, ou null pour la planche entiere ──
    //
    // Une planche double est UNE image qui contient DEUX pages. Affichee telle
    // quelle sur un ecran de 375 px, chaque page fait 187 px de large : le
    // texte des bulles devient illisible, et il faut zoomer puis se deplacer
    // pour chacune. La decouper rend la lecture normale.
    //
    // On ne peut pas savoir a l'avance qu'une planche est double : c'est
    // l'image chargee qui le dit (largeur > hauteur). La decoupe s'applique
    // donc APRES le chargement, ce qui evite aussi de couper une planche
    // simple un peu large.
    let demi = null;

    // Le sens de lecture compte ICI, et seulement ici. En lecture japonaise on
    // commence par la moitie DROITE : commencer a gauche ferait lire la
    // planche a l'envers, ce qu'un lecteur de manga voit immediatement.
    function premiereMoitie() { return rs.direction === 'rtl' ? 1 : 0; }
    function secondeMoitie()  { return rs.direction === 'rtl' ? 0 : 1; }

    function estDouble(img) {
        return !!(img && img.naturalWidth && img.naturalHeight
            && img.naturalWidth > img.naturalHeight * 1.2);
    }

    /** La planche affichee est-elle decoupable, et l'est-elle en ce moment ? */
    function planhceDecoupable() {
        if (rs.decouper !== '1' || readMode !== 'page') return false;
        const img = document.querySelector('#readerPagesArea .reader-page-img');
        return estDouble(img);
    }

    // Applique (ou retire) la decoupe sur l'image affichee.
    function appliquerDecoupe() {
        const enveloppe = document.querySelector('#readerPagesArea .reader-page-wrapper');
        const img = enveloppe && enveloppe.querySelector('.reader-page-img');
        if (!enveloppe || !img) return;

        if (rs.decouper !== '1' || readMode !== 'page' || !estDouble(img)) {
            enveloppe.classList.remove('mh-demi');
            enveloppe.removeAttribute('data-demi');
            demi = null;
            return;
        }
        if (demi === 'fin') demi = secondeMoitie();      // planche atteinte en reculant
        if (demi === null) demi = premiereMoitie();
        enveloppe.classList.add('mh-demi');
        enveloppe.setAttribute('data-demi', String(demi));
        // Le compteur doit dire ou l'on est DANS la planche : sans ca, deux
        // ecrans successifs affichent « Page 12 / 40 » et l'on croit que le
        // geste n'a pas pris.
        const badge = document.querySelector('#readerPagesArea .page-counter-badge');
        if (badge) {
            badge.innerHTML = `Page <strong>${currentPage}</strong> / ${totalPages}`
                + ` <span class="demi">(${demi === premiereMoitie() ? '1' : '2'}/2)</span>`;
        }
    }

    // ── LEC-20 : transition entre deux pages ─────────────────
    // Aucune par défaut (la page change d'un coup, comme avant). « Glisser »
    // fait venir la page du côté où l'on lit : de la droite en LTR, de la
    // gauche en RTL, et l'inverse en reculant. Jamais quand les animations
    // sont réduites (réglage de l'appareil ou d'Inko).
    let derniereRendue = 0;
    /** D'où vient la page, en % de sa largeur (0 : pas de glissement). */
    function origineGlisse(sens, direction) {
        if (!sens) return 0;
        return (sens > 0 ? 1 : -1) * (direction === 'rtl' ? -1 : 1) * 30;
    }
    function animerTransition(el, num) {
        const sens = derniereRendue ? Math.sign(num - derniereRendue) : 0;
        derniereRendue = num;
        const t = rs.transition;
        if (!sens || (t !== 'glisser' && t !== 'fondu') || MH.mouvementReduit?.()) return;
        const w = el.querySelector('.reader-page-wrapper');
        if (!w) return;
        if (t === 'glisser') w.style.setProperty('--glisse-de', origineGlisse(sens, rs.direction) + '%');
        w.classList.add('reader-anim-' + t);
        el.classList.add('reader-en-transition');   // la page qui glisse ne fait pas déborder l'écran
        w.addEventListener('animationend', () => { w.classList.remove('reader-anim-' + t); el.classList.remove('reader-en-transition'); }, { once: true });
    }
    L.origineGlisse = origineGlisse;

    function renderPage(num) {
        const el = document.getElementById('readerPagesArea');
        if (!el) return;
        if (readMode === 'scroll') return renderScroll();
        if (readMode === 'double') return renderDouble(doubleBase || num);

        const p = pages[num - 1];
        if (!p) return;
        el.classList.remove('reader-scrollmode');   // retour en mode paginé
        el.classList.add('paged');   // défilement interne quand la page dépasse l'écran
        el.innerHTML = `
        ${MH.brut(zonesHtml((sens) => ({ acte: 'page', arg: num + sens })))}
        <div class="reader-page-wrapper" style="--zoom:${zoom / 100}">
            ${pageImg(num - 1)}
        </div>
        <div class="page-counter-badge">Page <strong>${num}</strong> / ${totalPages}</div>`;

        armImages(el);
        animerTransition(el, num);
        window.MH?.eclairEncre?.();   // LEC-19
        updateUIPage(num);

        // Apres chargement : c'est l'image qui dit si la planche est double.
        const img = el.querySelector('.reader-page-img');
        if (img) {
            const apresChargement = () => { appliquerDecoupe(); appliquerPivot(); };
            if (img.complete) apresChargement();
            else img.addEventListener('load', apresChargement, { once: true });
        }
    }

    // ── Planche paysage sur un écran en portrait ─────────────
    // Une planche panoramique dans un chapitre en portrait, lue sur un
    // téléphone tenu droit, s'affiche sur un tiers de l'écran : 390 px de
    // large pour 269 de haut, le reste vide. Retourner le téléphone pour UNE
    // planche, puis le remettre, c'est précisément le geste qu'on évite.
    // Avec l'option, la planche pivote d'un quart de tour pour occuper
    // l'écran — dans le sens de lecture : en japonais (droite à gauche) on
    // tourne vers la gauche, pour que la moitié lue en premier arrive EN HAUT.
    // La découpe en deux moitiés, si elle est active, garde la priorité.
    function taillePivot(largeurDispo, hauteurDispo, ratioLH) {
        // Une fois pivotée, la LARGEUR affichée de l'image devient sa hauteur
        // à l'écran : elle est bornée par la hauteur disponible, et sa
        // hauteur affichée par la largeur disponible.
        const l = Math.min(hauteurDispo, largeurDispo * ratioLH);
        return { l: Math.round(l), h: Math.round(l / ratioLH) };
    }
    function appliquerPivot() {
        const img = document.querySelector('#readerPagesArea .reader-page-wrapper .reader-page-img');
        if (!img) return;
        const zone = document.getElementById('readerPagesArea');
        const portrait = window.innerHeight > window.innerWidth;
        const voulu = rs.pivoter === '1' && readMode === 'page' && portrait && estDouble(img)
            && !(rs.decouper === '1');
        img.classList.toggle('pivotee', voulu);
        if (!voulu) { img.style.removeProperty('--pivot-l'); img.style.removeProperty('--pivot-h'); return; }
        const hauteurDispo = window.innerHeight - Math.max(0, zone.getBoundingClientRect().top) - 16;
        const t = taillePivot(zone.clientWidth - 8, hauteurDispo, img.naturalWidth / img.naturalHeight);
        img.style.setProperty('--pivot-l', t.l + 'px');
        img.style.setProperty('--pivot-h', t.h + 'px');
        img.style.setProperty('--pivot-sens', rs.direction === 'rtl' ? '-90deg' : '90deg');
    }

    function renderScroll() {
        const el = document.getElementById('readerPagesArea');
        if (!el) return;
        el.classList.remove('paged');
        el.classList.add('reader-scrollmode');   // block + overflow visible : la fenêtre scrolle, jamais de coupe
        // Le zoom passe par la LARGEUR (pas transform:scale, qui laisserait le
        // bas du chapitre déborder sous la zone scrollable et inatteignable).
        const widthPct = Math.max(20, Math.min(100, zoom));
        // Toutes les pages sont créées en marque-place (hauteur réservée, pas de
        // src) : la barre de défilement est juste dès le départ, même sur un
        // volume de 500 pages, et seules les pages proches sont réellement
        // téléchargées (voir enqueueLoad / unloadImg plus haut).
        scrollObservers.forEach(o => { try { o.disconnect(); } catch (e) { /* déjà libéré */ } });
        scrollObservers = [];
        loadQueue = []; loadActive = 0;
        suite = null;   // la suite accrochée vivait dans le contenu qu'on remplace
        el.innerHTML = `
        <div class="reader-page-wrapper reader-scroll-wrapper" style="--ecart:${rs.gap}px;--large:${widthPct}%">
            ${pages.map((p, i) => placeholderImg(i)).join('')}
        </div>
        <div class="page-counter-badge"><strong>${totalPages}</strong> pages — défilement</div>`;

        // Une bande découpée remplace son image DANS ce tableau (pumpQueue).
        const imgs = scrollImgs = [...el.querySelectorAll('.reader-page-img')];

        // Recalcule la fenêtre : charge autour de la page visible, décharge loin.
        function refreshWindow(centerIdx) {
            const gardees = [];
            for (const im of imgs) {
                const d = Math.abs(+im.dataset.idx - centerIdx);
                if (d <= LOAD_NEAR) enqueueLoad(im);
                else if (d > KEEP_LOADED) unloadImg(im);
                else if (im.dataset.state === 'loaded' && im.naturalWidth) gardees.push([d, im]);
            }
            // Puis le budget de pixels décodés : les plus lointaines partent d'abord.
            let total = gardees.reduce((n, [, im]) => n + im.naturalWidth * im.naturalHeight, 0);
            gardees.sort((a, b) => b[0] - a[0]);
            for (const [, im] of gardees) {
                if (total <= BUDGET_PX) break;
                total -= im.naturalWidth * im.naturalHeight;
                unloadImg(im);
            }
        }

        if ('IntersectionObserver' in window) {
            // Déclenche le chargement des pages qui approchent (~1 écran avant)
            const near = new IntersectionObserver((ents) => {
                ents.forEach(en => { if (en.isIntersecting) enqueueLoad(en.target); });
            }, { rootMargin: '150% 0px' });
            imgs.forEach(im => near.observe(im));
            scrollObservers.push(near);

        } else {
            imgs.forEach(im => enqueueLoad(im));   // repli : navigateurs sans IO
        }

        // Suit la planche sous le MILIEU de l'écran (avance ET retours) et
        // pilote la fenêtre. C'était un IntersectionObserver au seuil 0,3 :
        // la dernière entrée traitée gagnait, quelle que soit la planche
        // réellement lue. Mesuré dans Chromium, 20 planches, fenêtre 900 px :
        //     planches de 796 px    30 positions fausses sur 111
        //     planches de 4000 px  551 sur 579 — « page 20/20 » dès l'ouverture
        // Un webtoon a justement des planches plus hautes que l'écran. Les
        // boîtes sont réservées d'emblée et dans l'ordre vertical : une
        // recherche dichotomique par image d'animation suffit.
        let rafSuivi = 0;
        const suivrePage = () => {
            rafSuivi = 0;
            if (!imgs.length || !imgs[0].isConnected) return;
            const milieu = window.innerHeight / 2;
            let lo = 0, hi = imgs.length - 1, idx = imgs.length - 1;
            while (lo <= hi) {
                const m = (lo + hi) >> 1;
                if (imgs[m].getBoundingClientRect().bottom < milieu) lo = m + 1;
                else { idx = m; hi = m - 1; }
            }
            // En bas du document, la dernière planche est lue même si elle
            // est trop courte pour atteindre le milieu de l'écran.
            const enBas = window.innerHeight + Math.ceil(window.scrollY) >= document.documentElement.scrollHeight - 2;
            if (enBas) idx = imgs.length - 1;
            const p = idx + 1;
            if (p !== currentPage) { currentPage = p; updateUIPage(p); }
            refreshWindow(idx);
            // La barre avance DANS la planche : sur une bande de webtoon de
            // 4000 px, elle restait figée le temps de dix écrans.
            const r = imgs[idx].getBoundingClientRect();
            const dans = enBas ? 1 : Math.max(0, Math.min(1, (milieu - r.top) / (r.height || 1)));
            const fill = document.getElementById('readerProgressFill');
            if (fill) fill.style.width = `${((idx + dans) / totalPages) * 100}%`;
        };
        const surDefilement = () => { if (!rafSuivi) rafSuivi = requestAnimationFrame(suivrePage); };
        window.addEventListener('scroll', surDefilement, { passive: true });
        window.addEventListener('resize', surDefilement, { passive: true });
        // Une planche qui arrive prend sa vraie hauteur et décale tout ce qui
        // suit, sans qu'aucun `scroll` ne parte : la page annoncée restait
        // celle d'avant le décalage.
        if ('ResizeObserver' in window) {
            const ro = new ResizeObserver(surDefilement);
            ro.observe(el.querySelector('.reader-scroll-wrapper'));
            scrollObservers.push(ro);
        }
        scrollObservers.push({ disconnect() {
            window.removeEventListener('scroll', surDefilement);
            window.removeEventListener('resize', surDefilement);
            if (rafSuivi) cancelAnimationFrame(rafSuivi);
        } });

        refreshWindow(Math.max(0, currentPage - 1));   // amorce autour de la position courante
        updateUIPage(currentPage);
    }

    // ── Pages doubles en mode double ─────────────────────────
    // Une planche panoramique (deux pages imprimées d'un seul tenant) était
    // collée à sa voisine. Mesuré sur 1600 px : panoramique 1114 px + page
    // 557 px = 1671 px, la planche déborde et la voisine n'a rien à voir avec
    // le dessin d'un seul tenant qu'on regarde. Une panoramique
    // s'affiche donc SEULE, et la page qui la précède aussi — sinon on
    // l'apparierait à une page qui n'est pas sa vraie voisine d'impression.
    // Le format vient de `pageRatios`, rempli au chargement et au
    // préchargement : en général connu avant qu'on arrive sur la page.
    function pageLarge(n) {
        const r = pageRatios.get(n - 1);   // hauteur / largeur
        return !!r && r < 1 / 1.2;         // même seuil que estDouble()
    }
    /** Combien de pages afficher à partir de `num` : 1 ou 2. */
    // LEC-12 : quand la couverture compte comme une page, toutes les paires
    // sont décalées d'une. `seule` laisse la page 1 sans voisine.
    let decalDouble = false;
    function uniteDouble(num, total, large, seule = false) {
        if (num >= total || large(num) || large(num + 1)) return 1;
        if (num === 1 && seule) return 1;
        return 2;
    }
    /** Début de l'unité qui précède `num`, sans jamais réafficher `num`. */
    function uniteAvant(num, large) {
        const s = num - 1;
        if (s < 1) return null;
        if (large(s) || s - 1 < 1 || large(s - 1)) return { base: s, n: 1 };
        return { base: s - 1, n: 2 };
    }
    let doubleCount = 2;   // pages affichées par la planche courante

    /** Décale les paires d'une page, ici et pour les prochains chapitres de la série. */
    function decalerDouble() {
        decalDouble = !decalDouble;
        window.Storage?.setPref('decal_' + manga?.id, decalDouble ? '1' : '0');
        if (readMode !== 'double') return decalDouble;
        // La paire lue reste à l'écran : on avance d'une page, ou on revient.
        const base = decalDouble ? (doubleBase === 1 ? 1 : doubleBase + 1) : doubleBase - 1;
        renderDouble(Math.min(Math.max(1, base), totalPages));
        return decalDouble;
    }

    function renderDouble(num, n) {
        const el = document.getElementById('readerPagesArea');
        if (!el) return;
        if (num < 1) num = 1;
        doubleBase = num;              // ancre de la planche
        doubleCount = n || uniteDouble(num, totalPages, pageLarge, decalDouble);
        el.classList.remove('reader-scrollmode');
        el.classList.add('paged');     // défilement interne si la planche dépasse l'écran
        const cur  = pages[num - 1];   // page courante (num)
        const next = doubleCount === 2 ? pages[num] : null;   // page suivante (num+1)
        if (!cur) return;
        const rtl = rs.direction === 'rtl';
        // Planche collée : en RTL la page la plus récente est à GAUCHE
        const curImg  = pageImg(num - 1);
        const nextImg = next ? pageImg(num) : '';
        const spread  = (rtl && next) ? (nextImg + curImg) : (curImg + nextImg);
        el.innerHTML = `
        ${MH.brut(zonesHtml((sens) => ({ acte: 'step', arg: sens })))}
        <div class="reader-page-wrapper reader-spread" style="--zoom:${zoom / 100}">
            ${spread}
        </div>
        <div class="page-counter-badge">Pages <strong>${num}${next ? '–' + (num+1) : ''}</strong> / ${totalPages}${rtl && next ? ' · de droite à gauche' : ''}</div>`;
        armImages(el);
        animerTransition(el, num);
        window.MH?.eclairEncre?.();   // LEC-19
        // Une planche affichée se révèle panoramique au chargement : on refait
        // l'appariement (une seule fois, l'unité ne change plus ensuite).
        el.querySelectorAll('.reader-page-img').forEach(im => im.addEventListener('load', () => {
            if (!im.naturalWidth) return;
            pageRatios.set(+im.dataset.idx, im.naturalHeight / im.naturalWidth);
            if (readMode === 'double' && doubleBase === num && n !== 1
                && uniteDouble(num, totalPages, pageLarge, decalDouble) !== doubleCount) renderDouble(num);
        }, { once: true }));
        updateUIPage(next ? num + 1 : num);
    }

    // Au-delà du seuil, chaque page tournée repasse ici : un seul envoi par chapitre.
    let dernierLu = null;
    function marquerUneFois() {
        if (dernierLu === currentChap?.id) return;
        dernierLu = currentChap?.id;
        markChapterRead();
    }

    function updateUIPage(p) {
        currentPage = p;   // MAJ immédiate → l'affichage (numéro, barre) est toujours juste
        MH.gesteDeLecture(); duo?.page(); pageTournee();
        // Audit AMEL-14 : fenêtre ajustée à la vitesse réellement mesurée.
        const fenetre = fenetrePrechargement();
        for (let i = 1; i <= fenetre; i++) preloadPage(p + i);
        // À l'approche de la fin, on prépare VRAIMENT le chapitre suivant.
        // C'est ici qu'il sert, pas au chargement de la page — où l'on est à
        // la planche 1 et où le cache mémoire a tout le temps d'évincer.
        if (totalPages && p >= totalPages - 2) preloadNextChapter({ profond: true });
        afficherReseau(fenetre);
        document.querySelectorAll('.reader-thumb').forEach((t, i) => t.classList.toggle('active', i + 1 === p));
        centerActiveThumb();   // recentre la miniature SANS jamais bouger la fenêtre
        const pct = document.querySelector('.modebar-pct');
        if (pct) {
            const remaining = Math.max(0, totalPages - p);
            const secs = remaining * 8;   // ~8 s par page
            const tleft = secs >= 60 ? `${Math.round(secs / 60)} min` : `${secs} s`;
            pct.textContent = `${Math.round((p / totalPages) * 100)}% lu` + (remaining ? ` · ~${tleft}` : ' · terminé');
        }
        const fill = document.getElementById('readerProgressFill');
        if (fill) fill.style.width = `${(p / totalPages) * 100}%`;
        armerBarreProgression();
        renderNavigation();

        if (sleepEchu && p >= totalPages) afficherRappelMinuteur();
        // Sauvegarde progression (debounce)
        if (estLu(p, totalPages, rs.seuilLu) && API.isLoggedIn()) marquerUneFois();
        majHeure();
        debouncedSave();

        // Audit AMEL-15 : c'est ICI que la fin du chapitre est constatée.
        // Quitter la dernière page (retour en arrière) annule l'enchaînement —
        // sinon on serait emmené au chapitre suivant après avoir explicitement
        // fait demi-tour.
        if (readMode === 'scroll' && rs.continu === '1' && p >= totalPages - 1) preparerSuite();
        if (p >= totalPages) reagir(true);   // SOC-07
        if (p >= totalPages && autoNextActif() && !sleepEchu && !(readMode === 'scroll' && rs.continu === '1')) armerEnchainement(chapitreSuivant());
        else if (p < totalPages) annulerEnchainement();
    }

    // ── Enchaînement automatique (audit AMEL-15) ─────────────
    // Arriver au bout d'un chapitre et vouloir le suivant est le geste le plus
    // fréquent d'une session de lecture ; il fallait pourtant repasser par le
    // sélecteur ou viser un bouton.
    //
    // Deux garde-fous délibérés, parce qu'une navigation qu'on n'a pas demandée
    // est pire que pas de raccourci du tout :
    //   · c'est une OPTION, décochée par défaut, et son état est mémorisé ;
    //   · même activée, elle laisse un délai visible et annulable — arriver à
    //     la dernière page ne veut pas toujours dire « continue », on peut
    //     vouloir relire la double page ou simplement s'arrêter là.
    let minuterieEnchainement = null;
    const AUTONEXT_MS = 4000;

    function autoNextActif() {
        return window.Storage?.getPref('reader_autonext') === '1';
    }

    // Le chapitre suivant, calculé à la demande. renderNextChapter le connaît
    // déjà mais dans sa portée locale, et updateUIPage en a besoin AUSSI :
    // c'est en arrivant à la dernière page que l'enchaînement doit s'armer, pas
    // au chargement (où l'on n'y est jamais). Sans ça, l'option était cochable
    // mais ne se déclenchait pour personne.
    function chapitreSuivant() {
        if (!chapters || !currentChap) return null;
        return neighborChapter(1);
    }
    // ── Lecture continue en défilement ───────────────────────
    // En défilement, la fin d'un chapitre était un mur : un bloc « Chapitre
    // suivant », un clic, un rechargement complet du lecteur, et on
    // repartait en haut d'une page vide le temps que la première planche
    // arrive. Sur un webtoon, c'est une coupure toutes les trois minutes.
    //
    // À l'avant-dernière planche, on va chercher les pages du chapitre suivant
    // et on les accroche SOUS le chapitre courant, avec son titre. Quand ce
    // titre passe au-dessus de l'écran, le lecteur bascule sur place : le
    // chapitre suivant devient le chapitre courant (adresse, titre,
    // progression, barre), sans rechargement. La planche sous les yeux reste
    // au même pixel : les marque-places reçoivent les formats déjà mesurés.
    let suite = null;   // { chap, pages, ratios, el } une fois accrochée
    let suiteEcoute = false;
    async function preparerSuite() {
        if (suite || readMode !== 'scroll') return;
        const chap = chapitreSuivant();
        if (!chap) return;
        const pourChap = currentChap.id;
        suite = { chap, pages: null, ratios: [], el: null };
        let data;
        try { data = await API.mangas.pages(chap.id); } catch (e) { suite = null; return; }
        // Entre-temps : mode changé, chapitre changé, ou rendu refait.
        if (readMode !== 'scroll' || currentChap.id !== pourChap || !suite || suite.chap !== chap) return;
        const liste = data?.pages || [];
        if (!liste.length) { suite = null; return; }
        suite.pages = liste;
        const zone = document.getElementById('readerPagesArea');
        const colonne = zone?.querySelector('.reader-scroll-wrapper');
        if (!colonne) { suite = null; return; }
        const widthPct = Math.max(20, Math.min(100, zoom));
        const el = document.createElement('section');
        el.className = 'reader-suite';
        el.setAttribute('aria-label', `Suite : chapitre ${chap.chapter}`);
        el.innerHTML = `<div class="reader-suite-tete">${MH.esc(MH.unitLabel(API.sources.current, { short: true }))} ${MH.esc(String(chap.chapter))}${chap.title ? ' · ' + MH.esc(chap.title) : ''}</div>
            <div class="reader-scroll-wrapper" style="--ecart:${rs.gap}px;--large:${widthPct}%">
            ${liste.map((p, i) => { const b = boitePour(RATIO_DEFAUT); return `<img class="reader-page-img reader-suite-img" data-i="${i}" alt="Page ${i + 1}" loading="lazy" decoding="async"
                style="width:${b.w}px;height:${b.h}px" src="${MH.esc(pageSrc(p))}">`; }).join('')}
            </div>`;
        el.querySelectorAll('.reader-suite-img').forEach(im => im.addEventListener('load', () => {
            if (!im.naturalWidth) return;
            im.classList.add('loaded');   // même fondu que les planches du chapitre
            const r = im.naturalHeight / im.naturalWidth;
            suite && (suite.ratios[+im.dataset.i] = r);
            poserBoite(im, r, boitePour(r));
        }, { once: true }));
        colonne.after(el);
        suite.el = el;
        if (!suiteEcoute) {
            suiteEcoute = true;
            let prevu = false;
            window.addEventListener('scroll', () => {
                if (prevu) return;
                prevu = true;
                requestAnimationFrame(() => { prevu = false; surveillerSuite(); });
            }, { passive: true });
        }
    }
    function surveillerSuite() {
        if (!suite?.el || readMode !== 'scroll') return;
        const tete = suite.el.querySelector('.reader-suite-tete');
        if (tete && tete.getBoundingClientRect().bottom <= 0) basculerSurSuite();
    }
    function basculerSurSuite() {
        const s = suite;
        // La planche sous le haut de l'écran : c'est elle qui ne doit pas bouger.
        // (Les images de la suite portent aussi `reader-page-img` : même CSS,
        // donc même boîte que les marque-places qui vont les remplacer.)
        const imgs = [...s.el.querySelectorAll('.reader-suite-img')];
        const ancre = imgs.find(im => im.getBoundingClientRect().bottom > 0) || imgs[0];
        const k = +ancre.dataset.i, haut = ancre.getBoundingClientRect().top;

        currentChap = s.chap;
        pages = s.pages;
        totalPages = pages.length;
        pageRatios.clear();
        s.ratios.forEach((r, i) => { if (r) pageRatios.set(i, r); });
        currentPage = k + 1;
        suite = null;
        annulerEnchainement();
        history.replaceState(null, '', `chapitre.html?manga=${encodeURIComponent(manga.id)}&chapter=${encodeURIComponent(currentChap.id)}&source=${encodeURIComponent(API.sources.current)}`);
        document.getElementById('pageTitle').textContent =
            `${manga.title} — ${MH.unitLabel(API.sources.current, { short: true })} ${currentChap.chapter}`;
        renderToolbar();
        renderModebar();
        renderPage(currentPage);
        renderThumbnails();
        renderNavigation();
        renderNextChapter();
        renderDetails();
        const img = document.querySelector(`.reader-page-img[data-page="${k + 1}"]`);
        // `instant` : le document défile en douceur (scroll-behavior: smooth),
        // et une compensation animée se verrait glisser.
        if (img) window.scrollBy({ top: img.getBoundingClientRect().top - haut, behavior: 'instant' });
        saveProgress();
        reagir(false);
        preloadNextChapter();
        const hA11y = document.getElementById('readerTitreA11y');
        if (hA11y) hA11y.textContent = `${manga.title} — chapitre ${currentChap.chapter}`;
        MH.announce?.(`Chapitre ${currentChap.chapter}`);
    }

    function annulerEnchainement() {
        clearTimeout(minuterieEnchainement);
        minuterieEnchainement = null;
        document.getElementById('autoNextCountdown')?.remove();
    }
    function armerEnchainement(next) {
        annulerEnchainement();
        if (!next || currentPage < totalPages) return;   // seulement à la fin

        // En bas de l'écran, pas dans le bloc « À suivre » : en pages, il est
        // sous la planche, et l'on partait sans avoir vu le seul bouton qui
        // l'empêche.
        const info = document.createElement('div');
        info.id = 'autoNextCountdown';
        info.className = 'fin-delai';
        info.setAttribute('role', 'status');
        let reste = Math.round(AUTONEXT_MS / 1000);
        info.innerHTML = MH.html`<span>Chapitre ${next.chapter}</span> <b>${reste} s</b>
            <button type="button" class="btn btn-secondary btn-sm">Annuler</button>`.toString();
        info.style.setProperty('--fin-delai', AUTONEXT_MS + 'ms');
        info.querySelector('button').addEventListener('click', () => { annulerEnchainement(); MH.toast?.('Enchaînement annulé'); });
        const peindre = () => { info.querySelector('b').textContent = `${reste} s`; };
        document.body.appendChild(info);

        const tic = setInterval(() => {
            reste -= 1;
            if (reste <= 0) { clearInterval(tic); return; }
            if (document.getElementById('autoNextCountdown')) peindre(); else clearInterval(tic);
        }, 1000);

        minuterieEnchainement = setTimeout(() => {
            clearInterval(tic);
            if (!document.getElementById('autoNextCountdown')) return;   // annulé entre-temps
            window.location.href = urlChapitre(next);
        }, AUTONEXT_MS);
    }

    function renderDetails() {
        const el = document.getElementById('readerDetails');
        if (!el) return;
        const genres = (manga.tags || []).slice(0, 8);
        // Les noms français arrivent après la page : on la redessine une fois.
        if (genres.length && !window.MHGenres) MH.charger('assets/js/genres.js').then(renderDetails).catch(() => {});
        el.innerHTML = MH.html`<h2 class="fin-titre-serie"><a href="serie.html?id=${encodeURIComponent(manga.id)}&source=${encodeURIComponent(API.sources.current)}">${manga.title}${MH.brut(MH.icon('chevron'))}</a></h2>
            ${genres.length ? MH.html`<div class="detail-tags">${genres.map((g) => MH.html`<span class="tag">${window.MHGenres?.nom(g) || g}</span>`)}</div>` : ''}
            ${manga.description ? MH.html`<p class="detail-summary">${manga.description}</p>` : ''}`.toString();
    }

    // ── Controls globaux ──
    window.goToPage = function (p) {
        if (!pages.length) return;
        // Avant la première page → chapitre précédent ; après la dernière → transition
        if (p < 1) { if (neighborChapter(-1)) showChapterTransition(-1); return; }
        if (p > totalPages) { showChapterTransition(1); return; }
        if (readMode === 'scroll') {
            // En défilement : on saute à l'image, sans tout re-rendre
            currentPage = p;
            const img = document.querySelector(`.reader-page-img[data-page="${p}"]`);
            if (img) { img.scrollIntoView({ behavior: 'smooth', block: 'start' }); updateUIPage(p); return; }
            return;
        }
        if (readMode === 'double') {
            // Affiche la planche commençant à p (utilisé par le scrub / miniatures)
            renderDouble(p);
            resetPagedScroll(1);
            return;
        }
        currentPage = p;
        renderPage(currentPage);
        resetPagedScroll(1);
    };

    // Avance/recule d'une UNITÉ de lecture (1 page, ou 1 planche en mode double)
    window.navStep = function (dir) {   // dir : +1 = suivant, -1 = précédent
        if (readMode === 'scroll') { window.goToPage(currentPage + dir); return; }
        if (readMode === 'double') {
            const avant = dir < 0 ? uniteAvant(doubleBase, pageLarge) : null;
            const target = dir > 0 ? doubleBase + doubleCount : (avant ? avant.base : 0);
            if (target < 1) { if (neighborChapter(-1)) showChapterTransition(-1); return; }
            if (target > totalPages) { showChapterTransition(1); return; }
            renderDouble(target, avant?.n);
            resetPagedScroll(dir);
            return;
        }
        // P3.3 : sur une planche decoupee, un pas change de MOITIE avant de
        // changer de page. Sans ca, la seconde moitie ne serait jamais
        // atteignable autrement qu'en zoomant.
        if (planhceDecoupable()) {
            const versLaSuite = dir > 0;
            const surLaPremiere = demi === premiereMoitie();
            if (versLaSuite && surLaPremiere) { demi = secondeMoitie(); appliquerDecoupe(); return; }
            if (!versLaSuite && !surLaPremiere) { demi = premiereMoitie(); appliquerDecoupe(); return; }
            // On sort de la planche : la suivante s'ouvre sur SA premiere
            // moitie, la precedente sur sa SECONDE — c'est le sens de lecture,
            // pas une preference.
            demi = versLaSuite ? null : 'fin';
        }
        window.goToPage(currentPage + dir);
    };

    // Remet le défilement interne de la page en haut (ou en bas si retour arrière)
    function resetPagedScroll(dir) {
        const area = document.getElementById('readerPagesArea');
        if (!area) return;
        // D'un coup : la page qui arrive ne se déroule pas depuis le bas.
        requestAnimationFrame(() => area.scrollTo({ top: dir < 0 ? area.scrollHeight : 0, behavior: 'instant' }));
    }

    // UXD-20 : téléphone couché, la page dépasse l'écran. « Suite » descend d'un
    // écran, et ne tourne la page qu'une fois en bas.
    function tourner(dir, autrement) {
        if (document.body.classList.contains('lecteur-paysage')) scrollOrStep(dir);
        else autrement();
    }

    // Molette / flèches verticales : défile DANS la page si elle dépasse, sinon tourne la page
    function scrollOrStep(dir) {
        const area = document.getElementById('readerPagesArea');
        if (!area) { window.navStep(dir); return; }
        const canScroll = area.scrollHeight > area.clientHeight + 2;
        const atBottom  = area.scrollTop + area.clientHeight >= area.scrollHeight - 2;
        const atTop     = area.scrollTop <= 2;
        if (canScroll && ((dir > 0 && !atBottom) || (dir < 0 && !atTop))) {
            area.scrollBy({ top: dir * area.clientHeight * 0.9, behavior: 'smooth' });
            return;
        }
        window.navStep(dir);
    }

    // Liaison molette (page/double) — défilement natif dans la page, tourne aux extrémités
    let wheelLock = 0;
    function bindWheel() {
        const area = document.getElementById('readerPagesArea');
        if (!area) return;
        area.addEventListener('wheel', (e) => {
            // Ctrl + molette → zoom (ergonomie demandée en issue #4), dans tous
            // les modes. On empêche le zoom natif du navigateur/page.
            if (e.ctrlKey) {
                e.preventDefault();
                // Audit AMEL-18 : le zoom se faisait depuis le haut de la page,
                // si bien qu'agrandir ÉLOIGNAIT du détail visé — il fallait
                // ensuite faire défiler pour le retrouver. On ancre au curseur :
                // le point sous la souris reste sous la souris.
                ancrerZoomSur({ x: e.clientX, y: e.clientY });
                window.changeZoom(e.deltaY < 0 ? 10 : -10);
                return;
            }
            if (readMode === 'scroll') return;   // défilement natif des images empilées
            const down = e.deltaY > 0;
            const canScroll = area.scrollHeight > area.clientHeight + 2;
            const atBottom  = area.scrollTop + area.clientHeight >= area.scrollHeight - 2;
            const atTop     = area.scrollTop <= 2;
            // Page haute non terminée → on laisse le défilement natif
            if (canScroll && ((down && !atBottom) || (!down && !atTop))) return;
            // Sinon (extrémité atteinte, ou page qui tient à l'écran) → on tourne la page
            e.preventDefault();
            const now = Date.now();
            if (now - wheelLock < 360) return;   // anti-rebond (1 cran = 1 page)
            wheelLock = now;
            window.navStep(down ? 1 : -1);
        }, { passive: false });
    }

    // ── Notes de lecture (journal) ──
    function notesContext() {
        return {
            mangaId: manga.id, source: API.sources.current,
            mangaTitle: manga.title, cover: manga.cover || manga.coverThumb,
            chapterId: currentChap.id, chapterNum: currentChap.chapter, page: currentPage,
        };
    }
    const ouvrirNotes = (contexte) => MH.charger('assets/js/notes-ui.js').then(() => window.NotesUI.open(contexte)).catch((e) => MH.toastErreur(e));
    function openNotes() { ouvrirNotes({ ...notesContext(), capturer: () => imageDePage(currentPage) }); }
    // STA-08 : « Noter cette page », dans le menu d'une planche.
    function noterPage(page) {
        const capturer = () => imageDePage(page);
        ouvrirNotes({ ...notesContext(), page, capturer, capture: true });
    }

    // Re-render selon le mode courant (utilisé après changement de réglage)
    /** Les planches du même chapitre, venues d'une autre source. */
    function remplacerPages(liste) {
        pages = liste;
        totalPages = liste.length;
        pageRatios.clear();
        currentPage = Math.min(currentPage, totalPages);
        rerender();
        renderThumbnails();
    }
    function rerender() {
        if (readMode === 'scroll') renderScroll();
        else if (readMode === 'double') renderDouble(doubleBase);
        else renderPage(currentPage);
    }

    // ── Défilement automatique (webtoon) ──
    function setMode(mode) {
        readMode = mode;
        window.Storage?.setPref('readMode', mode);
        renderModebar();
        renderPage(currentPage);
    }
    function updateAutoBtn() {
        const b = document.getElementById('btnAutoScroll');
        if (b) b.classList.toggle('on', !!autoTimer);
    }
    function stopAutoScroll() {
        if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
        updateAutoBtn();
    }
    function toggleAutoScroll() {
        if (autoTimer) { stopAutoScroll(); MH.toast?.('Défilement auto arrêté'); return; }
        if (readMode !== 'scroll') setMode('scroll');
        let acc = 0;
        autoTimer = setInterval(() => {
            acc += (+rs.autospeed || 1.4);
            const step = Math.floor(acc);
            if (step >= 1) { window.scrollBy(0, step); acc -= step; }
            if (window.innerHeight + Math.ceil(window.scrollY) >= document.body.scrollHeight - 2) {
                stopAutoScroll();
                if (neighborChapter(1)) setTimeout(() => goChapter(1), 700);
            }
        }, 16);
        updateAutoBtn();
        MH.toast?.('Défilement auto · A pour arrêter, [ ] vitesse');
    }
    function bumpAutoSpeed(delta) {
        let v = Math.round(((+rs.autospeed || 1.4) + delta) * 10) / 10;
        v = Math.max(0.4, Math.min(8, v));
        rs.autospeed = v;
        window.Storage?.setPref('reader_autospeed', v);
        const lbl = document.getElementById('rsAutoVal'); if (lbl) lbl.textContent = v.toFixed(1) + '×';
        const rng = document.getElementById('rsAuto');    if (rng) rng.value = v;
        if (autoTimer) MH.toast?.('Vitesse : ' + v.toFixed(1) + '×');
    }

    // DEC-12 : de quoi retrouver une planche plus tard, quand la page est calme.
    window.addEventListener('load', () => setTimeout(async () => {
        try {
            await MH.charger('assets/js/empreinte-image.js');
            await MH.charger('assets/js/images-vues.js');
            window.MHImagesVues.suivre(L);
        } catch (e) { /* hors ligne : lire n'en dépend pas */ }
    }, 3000));
})();
