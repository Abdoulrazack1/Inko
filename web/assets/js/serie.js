// serie.js — Page série dynamique (backend + MangaDex metadata)
(function () {
    'use strict';

    // Sans PC, on est seul à lire : ni moyenne des membres, ni commentaires.
    const SEUL = !!window.INKO_AUTONOME && !window.INKO_HUB;
    let manga       = null;
    let chapters    = [];
    // FIC-03 : la liste telle que la source la rend ; `chapters` est la
    // même, l'équipe préférée appliquée.
    let chapitresBruts = [];
    const appliquerEquipe = () => {
        const E = window.MH.equipes;
        // FIC-04 : lu dans une version, c'est lu dans toutes.
        for (const c of chapitresBruts) if (c.versions || c.source) {
            const ids = E.idsDe(c);
            if (ids.some((x) => readChapsSet.has(x)) || (c.source && numerosLus.has(Number(c.chapter)))) ids.forEach((x) => readChapsSet.add(x));
        }
        return E.appliquer(chapitresBruts, E.lire(API.sources.current, manga.id), E.langues());
    };
    /** Le chapitre qui porte cet identifiant, quelle que soit sa version. */
    const chapitreParId = (id) => (chapters || []).find((c) => window.MH.equipes.contient(c, id));
    const marquerLu = (c, oui) => window.MH.equipes.idsDe(c).forEach((x) => (oui ? readChapsSet.add(x) : readChapsSet.delete(x)));
    let readChapsSet= new Set();
    let numerosLus = new Set();   // BIB-09 : une autre source a d'autres identifiants pour les mêmes chapitres
    let liees = [];               // BIB-09 : la même série ailleurs, [{ source, id }]
    let progress    = null;
    let activeTab   = 'apercu';
    // Audit AMEL-98 : sur One Piece (1 183 chapitres), la liste brute est
    // inexploitable — et le filtre comme le tri repartaient de zero a chaque
    // ouverture de fiche. Un reglage qu'il faut reposer a chaque visite n'est
    // pas un reglage. Ils sont persistes globalement (et non par serie) : c'est
    // une habitude de lecture, pas une propriete de l'oeuvre.
    const PREF_TRI    = 'serie_chap_tri_asc';
    const PREF_TOMES  = 'serie_chap_tomes';   // BIB-16
    const PREF_FILTRE = 'serie_chap_filtre';
    let chapSortAsc = window.Storage?.getPref(PREF_TRI) === '1';
    const libelleTri = () => MH.html`${MH.brut(MH.icon(chapSortAsc ? 'haut' : 'chevron', 16))}<span>${chapSortAsc ? 'Ancien' : 'Récent'}</span>`.toString();
    let chapFilter  = '';
    let favorited   = false;
    let libStatus   = null;     // statut de lecture (library)
    let libCategory = null;     // catégorie (favorites.category)
    let persoFiche  = null;     // sa propre fiche (BIB-07), posée par-dessus celle de la source
    const vue = () => window.MHPerso.appliquer(manga, persoFiche);
    const libelleAlertes = () => (libNotify === 'groupee' ? 'Groupées' : (libNotify ? 'Immédiates' : 'En sourdine'));
    let favCheckedAt = null;    // dernière vérification par le hub (FIC-07)
    /** @type {boolean|'groupee'} */
    let libNotify   = true;     // surveillée pour les nouveaux chapitres (audit AMEL-54)
    // Ce que les modules de cette page lisent ici : eux ne gardent rien de commun.
    const L = {
        get avance() { return avance; }, get chapitresRecus() { return chapitresRecus; }, get chapters() { return chapters; },
        get couverturesConnues() { return couverturesConnues; }, get ecrire() { return ecrire; }, get faits() { return faits; },
        get favSource() { return favSource; }, get favorited() { return favorited; }, get libCategory() { return libCategory; },
        get libNotify() { return libNotify; }, get libStatus() { return libStatus; }, get libelleAlertes() { return libelleAlertes; },
        get libelleBiblio() { return libelleBiblio; }, get libellePasInteresse() { return libellePasInteresse; }, get liees() { return liees; },
        get loadChapters() { return loadChapters; }, get manga() { return manga; }, get openListPicker() { return openListPicker; },
        get ouEnEtaisTu() { return ouEnEtaisTu; }, get ouvrirSaga() { return ouvrirSaga; }, get persoFiche() { return persoFiche; },
        get poserPerso() { return poserPerso; }, get progress() { return progress; }, get proposerNotation() { return proposerNotation; },
        get rappelSerie() { return rappelSerie; }, get readChapsSet() { return readChapsSet; }, get renderTab() { return renderTab; },
        get vue() { return vue; }, set liees(v) { liees = v; }, set favorited(v) { favorited = v; }, set libStatus(v) { libStatus = v; },
        set libCategory(v) { libCategory = v; }, set libNotify(v) { libNotify = v; }, set avance(v) { avance = v; }, set rappelSerie(v) { rappelSerie = v; },
        get PREF_FILTRE() { return PREF_FILTRE; }, get PREF_TOMES() { return PREF_TOMES; }, get PREF_TRI() { return PREF_TRI; },
        get activeTab() { return activeTab; }, get appliquerEquipe() { return appliquerEquipe; }, get brancherMenus() { return brancherMenus; },
        get chapFilter() { return chapFilter; }, get chapSautId() { return chapSautId; }, get chapSortAsc() { return chapSortAsc; },
        get chapitreParId() { return chapitreParId; }, get enFichiers() { return enFichiers; }, get chapitresAilleurs() { return chapitresAilleurs; }, get chapitresBruts() { return chapitresBruts; },
        get favCheckedAt() { return favCheckedAt; }, get imagesTomes() { return imagesTomes; }, get libelleTri() { return libelleTri; },
        get ligneVerif() { return ligneVerif; }, get marquerLu() { return marquerLu; }, get mettreEnFile() { return mettreEnFile; },
        get noteAilleurs() { return noteAilleurs; }, get noteRelais() { return noteRelais; }, get recevoirImages() { return recevoirImages; },
        get renderSidebar() { return renderSidebar; }, get secourir() { return secourir; }, get surImagesTomes() { return surImagesTomes; },
        get telechargerPlage() { return telechargerPlage; }, get titreUtile() { return titreUtile; }, get updateTabsLabels() { return updateTabsLabels; },
        set chapters(v) { chapters = v; }, set chapSortAsc(v) { chapSortAsc = v; }, set chapFilter(v) { chapFilter = v; },
        set favCheckedAt(v) { favCheckedAt = v; }, set surImagesTomes(v) { surImagesTomes = v; }, set chapSautId(v) { chapSautId = v; },
        get SEUL() { return SEUL; }, get afficherScoreAniList() { return afficherScoreAniList; }, get resteALire() { return resteALire; },
    };
    const { renderRating, renderSidebar } = window.MHSerie.cote(L);
    const { bindBookmarkHandler, bindReadToggle, renderChapitres, renderChapterRow, videChapitres } = window.MHSerie.liste(L);
    const { brancherMenus, renderHero } = window.MHSerie.tete(L);

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('serie');
        const params = new URLSearchParams(location.search);
        const id = params.get('id');
        const src = params.get('source');
        if (src) API.sources.pourLaPage(src); // contexte multi-sources
        if (!id) { showError('Série introuvable'); return; }

        showSkeleton(id);
        await MH.loadSourceTypes();   // pour router les liens de lecture (manga/novel)
        // §13 : accent fonctionnel selon le type de contenu (Kakishibu manga / Ai roman)
        document.body.dataset.content = MH.isNovelSource(API.sources.current) ? 'novel' : 'manga';
        bindBookmarkHandler();        // handlers délégués actifs dès le départ
        bindReadToggle();

        try {
            manga = await API.mangas.get(id);

            // Une série inconnue ne LÈVE PAS d'erreur : la source rend un objet
            // parfaitement formé, avec tous ses champs vides. Sans ce garde-fou,
            // la page dressait une fiche fantôme — titre « — », « 0 chapitres »,
            // et le mot « null » en guise de statut — au lieu de dire que la
            // série est introuvable. Constaté à la main sur un identifiant
            // inventé : aucune exception, aucun message, une page qui a l'air
            // cassée sans qu'on sache pourquoi.
            if (!manga || !String(manga.title || '').trim()) {
                showError('Série introuvable');
                return;
            }
            document.getElementById('pageTitle').textContent = 'Inko — ' + manga.title;

            // Données user (si connecté). Sur l'ordinateur qui héberge Inko, la
            // session s'ouvre APRÈS le chargement : sans attendre, la fiche
            // s'affichait parfois comme hors favoris, sans progression.
            if (!API.isLoggedIn()) { try { await API.ready; } catch (e) { /* sans compte */ } }
            if (API.isLoggedIn()) {
                const [favs, allRead, allProg] = await Promise.all([
                    API.me.favorites(),
                    API.me.readChapters(),
                    API.me.progress(),
                ]);
                const myFav = favs.find(f => f.mangaId === manga.id);
                favorited   = !!myFav;
                libStatus   = myFav?.status || null;
                libCategory = myFav?.category || null;
                persoFiche  = myFav?.perso || null;
                rappelSerie = myFav?.rappel || null;
                if (persoFiche) document.getElementById('pageTitle').textContent = 'Inko — ' + vue().title;
                libNotify   = !myFav ? true : (myFav.notify === false ? false : (myFav.groupee ? 'groupee' : true));
                // XIII.1 : la source du FAVORI, pas celle de la session — c'est
                // elle qu'on quitte, et elle peut différer de la source courante.
                favSource   = myFav?.source || null;
                favCheckedAt = myFav?.checkedAt || null;
                readChapsSet = new Set((allRead[manga.id] || []).map(r => r.chapterId));
                numerosLus = new Set((allRead[manga.id] || []).map(r => Number(r.chapter)));
                liees = myFav?.liees || [];
                progress    = allProg[manga.id] || null;
            }

            try { sourcesConnues = (await API.sources.list()) || []; } catch (e) { sourcesConnues = []; }
            renderHero();
            renderTabs();
            renderTab('apercu');
            // La série vient d'être transportée ici : le dire, avec de quoi revenir.
            if (sessionStorage.getItem('inko_bascule')) MH.charger('assets/js/serie-secours.js').then(() => window.MHSecours.confirmer(manga.id)).catch(() => {});
            renderSidebar();

            // Chargement des chapitres async (pour ne pas bloquer l'affichage du hero)
            chargement = loadChapters();
            ouEnEtaisTu(false);
        } catch (e) {
            showError(e);
        }
    });

    // FIC-16 : les dernières planches vues, d'office après deux semaines
    // d'absence, sinon sur demande. La place est prise tout de suite : les
    // onglets ne descendent pas quand le contenu arrive.
    let chargement = Promise.resolve();
    function ouEnEtaisTu(demande) {
        const deja = document.getElementById('serieReprise');
        if (!progress?.chapterId || deja) { deja?.scrollIntoView({ block: 'center' }); return; }
        let masquees = {};
        try { masquees = JSON.parse(localStorage.getItem('mh_reprise_masquee') || '{}'); } catch (e) { /* stockage interdit */ }
        const absence = Date.now() - new Date(progress.updatedAt || Date.now()).getTime();
        if (!demande && (absence < 14 * 86400000 || masquees[manga.id] === String(progress.updatedAt))) return;
        const zone = document.createElement('section');
        zone.id = 'serieReprise'; zone.className = 'ser-reprise'; zone.innerHTML = '<div class="skeleton"></div>';
        zone.setAttribute('aria-busy', 'true');
        document.getElementById('serieHero').after(zone);
        MH.charger('assets/js/serie-reprise.js').then(() => window.MHSerieReprise.poser(zone, {
            mangaId: manga.id, source: API.sources.current, progress, demande, chapitres: async () => { await chargement; return chapters; },
        })).catch((e) => { zone.remove(); if (demande) MH.toastErreur(e); });
    }

    let avance = null;   // couverture et titre transmis par la carte touchée (UXD-08)
    // La forme de la fiche est écrite dans la page : elle s'affiche avant ce script.
    const HERO_ATTENTE = document.getElementById('serieHero')?.innerHTML || '';
    function showSkeleton(id) {
        const el = document.getElementById('serieHero');
        avance = MH.passage?.(id) || null;
        if (el && avance) {
            el.innerHTML = MH.html`<span class="decor" aria-hidden="true"><img src="${avance.src}" alt=""></span><div class="serie-hero-inner">
                <div class="serie-cover-wrap"><div class="serie-cover"><img class="img-arrivee" width="2" height="3" src="${avance.src}" alt=""></div></div>
                <div class="serie-info mh-sq-fiche">
                    <h1 class="serie-title">${avance.titre}</h1>
                    <div class="skeleton mh-sq-t2"></div><div class="skeleton mh-sq-t1"></div><div class="skeleton mh-sq-t1"></div>
                    <div class="mh-sq-boutons"><div class="skeleton"></div><div class="skeleton"></div></div>
                    <p class="mh-attente mh-attente-muette" role="status">Chargement de la fiche…</p>
                </div>
            </div>`;
            return;
        }
        if (el && HERO_ATTENTE) el.innerHTML = HERO_ATTENTE;
    }
    /**
     * L'écran d'échec de la fiche.
     *
     * Il affichait `Manga introuvable : <message>` en rouge, et RIEN d'autre :
     * ni « Réessayer », ni retour, ni explication. Mesuré par l'audit des états
     * (API coupée) : la page rendait douze caractères. Un lecteur qui ouvre une
     * série sans réseau voyait donc une page blanche avec une ligne rouge dont
     * la moitié était un code technique (« Failed to fetch »).
     *
     * On passe par la taxonomie P1.6 : elle distingue le hub injoignable de la
     * série absente, ne montre jamais de code technique, et pose la sortie.
     */
    // SRC-08 : la source ne répond pas, ou ne connaît plus la série. Si l'on
    // sait de quelle œuvre il s'agit (bibliothèque gardée sur l'appareil), on
    // propose de la chercher sur les autres sources, d'un geste.
    function proposerAilleurs(el) {
        const p = new URLSearchParams(location.search);
        const id = p.get('id') || '';
        const titre = p.get('titre') || window.Storage?.getCachedLibrary?.()?.favs?.find((f) => String(f.mangaId) === id)?.title || '';
        if (!titre) return;
        const actions = el.querySelector('.mh-vide-actions') || el.querySelector('.mh-etat-vide') || el;
        const a = document.createElement('a');
        a.className = 'btn btn-ghost btn-sm';
        a.href = 'recherche.html?q=' + encodeURIComponent(titre);
        a.textContent = `Chercher « ${titre} » sur les autres sources`;
        a.dataset.ailleurs = '1';
        actions.appendChild(a);
    }

    // FIC-08 : la source est muette, ou n'a plus la série : dire où continuer.
    // Le hub injoignable n'est pas ce cas : rien d'autre ne répondrait.
    function secourir(hote, o) {
        MH.charger('assets/js/serie-secours.js').then(() => window.MHSecours.proposer(hote, o)).catch((e) => window.MH?.err?.('serie.js', e));
    }

    function showError(err) {
        const el = document.getElementById('serieHero');
        if (!el) return;
        el.classList.remove('serie-hero--affiche');   // un message d'erreur se lit sur le fond de la page
        // `params` est local au gestionnaire DOMContentLoaded : on relit la
        // source depuis l'URL plutot que de la capturer.
        const src = new URLSearchParams(location.search).get('source') || undefined;
        const ctx = { onRetry: () => location.reload(), source: src, niveau: 1 };
        const id = new URLSearchParams(location.search).get('id');
        if (err instanceof Error) {
            MH.poserEtatErreur(el, err, ctx);
            proposerAilleurs(el);
            if (id && src && !(/** @type {any} */ (err).network) && ![401, 403, 429].includes(/** @type {any} */ (err).status)) secourir(el, { id, source: src });
            return;
        }
        // Cas sans erreur technique : un lien incomplet, par exemple.
        MH.poserEtatVide(el, {
            niveau: 1,
            titre: String(err || 'Série introuvable'),
            texte: 'Le lien est peut-être incomplet, ou la série a changé de source.',
            actions: [
                { libelle: 'Rechercher', href: 'recherche.html' },
                { libelle: 'Ma bibliothèque', href: 'bibliotheque.html' },
            ],
        });
        if (id && src) secourir(el, { id, source: src });
    }

    // Chapitres references par la source mais publies ailleurs (lecteur
    // officiel de l'editeur) : on ne peut pas les servir, et se taire
    // ferait passer la source pour vide.
    let chapitresAilleurs = 0;
    let enFichiers = false;   // un livre sans chapitres, à prendre en fichier
    // DS-07 : « pas encore reçus » et « la source n'en a aucun » se
    // confondaient — une série sans chapitre tournait en « Chargement… »
    // pour toujours.
    let chapitresRecus = false;

    /**
     * La phrase qui explique un compte étonnamment bas, seulement s'il y a
     * vraiment des chapitres ailleurs.
     */
    function noteAilleurs() {
        if (!chapitresAilleurs) return '';
        const s = chapitresAilleurs > 1 ? 's' : '';
        if (!chapters.length) return `<div class="chap-ailleurs">${chapitresAilleurs} chapitre${s} à lire sur le site de l’éditeur : Inko ne peut pas les ouvrir.</div>`;
        return `<div class="chap-ailleurs">${chapitresAilleurs} chapitre${s} de plus `
            + `${chapitresAilleurs > 1 ? 'sont référencés' : 'est référencé'} par cette source, `
            + `mais publié${s} sur le lecteur officiel de l’éditeur — elle ne peut pas les servir ici.</div>`;
    }

    let relais = null;   // BIB-09 : la source qui répond à la place de celle de la série
    const noteRelais = () => (relais ? MH.html`<p class="chap-relais" role="status">${`${MH.sourceName(API.sources.current)} ne répond pas : chapitres de ${MH.sourceName(relais)} en attendant.`}</p>` : '');

    // Rien à lire : « Commencer la lecture » n'aurait mené nulle part (MOB-15).
    const montrerDebut = () => {
        const b = document.getElementById('btnReadStart'), attente = /** @type {HTMLElement|null} */ (b?.closest('[data-lire]'));
        if (b) b.hidden = !chapters.length;
        if (attente) { delete attente.dataset.lire; if (chapters.length) b?.click(); }
    };

    async function loadChapters() {
        try {
            // Pas de limite : la liste complète, même pour les très longues séries
            const data = await API.mangas.chapters(manga.id, { lang: window.Storage?.getPref('readingLang') || 'fr,en' });
            chapitresBruts = window.MH.equipes.regrouper(data.results || []);
            chapters = appliquerEquipe();
            chapitresRecus = true;
            montrerDebut();
            // Combien de chapitres la source REFERENCE sans les heberger.
            // MangaDex pointe vers le lecteur officiel pour les series des
            // gros editeurs : mesure du 9 novembre, One Piece rend UN
            // chapitre lisible et vingt-neuf liens ailleurs. La fiche
            // affichait « 1 chapitre » sans un mot, et on en conclut que
            // l'application est cassee.
            chapitresAilleurs = Number(data.externes) || 0;
            enFichiers = !!data.enFichiers;
            relais = data.relais || null;
            if (activeTab === 'chapitres') {
                renderTab('chapitres');
            } else if (activeTab === 'apercu') {
                // Mise à jour ciblée : ne reconstruit que la liste de chapitres,
                // pour préserver les commentaires en cours de saisie et les similaires.
                const cl = document.getElementById('apercuChapsList');
                if (cl) {
                    cl.innerHTML = noteRelais() + (chapters.length ? chapters.slice(0, 5).map(c => renderChapterRow(c)).join('') : '') + noteAilleurs();
                    if (!chapters.length) cl.prepend(videChapitres());
                } else {
                    renderTab('apercu');
                }
            }
            renderSidebar();
            updateTabsLabels();
            window.MHCommentaires?.redessiner();
        } catch(e) {
            chapters = [];
            chapitresRecus = true;
            montrerDebut();
            window.MHCommentaires?.redessiner();
            if (activeTab === 'chapitres') renderTab('chapitres');
            document.getElementById('apercuChapsList')?.replaceChildren(videChapitres());
        }
    }

    // ── HERO ──
    let rappelSerie = null;    // BIB-21 : rappel posé sur la série, ou null
    let favSource = null;      // source enregistrée du favori (audit XIII.1)

    // Libellé du bouton de bibliothèque : il dit OÙ en est la série, pas
    // seulement si elle est suivie.
    const STATUT_LIB = { reading: 'En cours', completed: 'Terminé', planned: 'À lire', paused: 'En pause', dropped: 'Abandonné' };
    function libellePasInteresse() {
        return window.MH.masquage?.oeuvreMasquee(API.sources.current, manga.id) ? 'Proposer à nouveau' : 'Pas intéressé';
    }
    function libelleBiblio() {
        const caret = '<svg class="btn-lib-caret" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
        if (!favorited) return MH.html`${MH.brut(MH.icon('plus', 16))}<span>Ajouter à ma bibliothèque</span>`.toString();
        return `<span class="btn-lib-check">${MH.icon('check', 16)}</span> ${STATUT_LIB[libStatus] || 'Dans ma bibliothèque'}${caret}`;
    }

    let sourcesConnues = [];
    /** Ce que la source renseigne vraiment, à la suite de l'auteur. Un panneau
     *  Un panneau à droite répétait le statut, l'année et le nombre de chapitres. */
    function faits() {
        const src = sourcesConnues.find(x => x.id === API.sources.current);
        const artiste = manga.artist && manga.artist !== manga.author ? `Dessin : ${manga.artist}` : '';
        const demo = manga.demographic ? manga.demographic.charAt(0).toUpperCase() + manga.demographic.slice(1) : '';
        const nom = src?.name || API.sources.current || '';
        return [artiste, demo, liees.length ? `${nom} et ${liees.length} autre${liees.length > 1 ? 's' : ''}` : nom].filter(Boolean)
            .map((f) => MH.html`<span class="serie-meta-item">${f}</span>`).join('');
    }

    // ── Sélecteur "Ajouter à une liste" ──
    async function openListPicker() {
        if (!API.isLoggedIn()) { MH.toast('Connecte-toi pour utiliser les listes'); return; }
        try { await MH.charger('assets/js/ajout-liste.js'); } catch (e) { MH.toast('Listes indisponibles hors ligne'); return; }
        MH.ajouterSeriesAListe([{ id: manga.id, title: manga.title, cover: manga.cover || manga.coverThumb, source: API.sources.current }]);
    }

    // ── TABS ──
    function renderTabs() {
        const tabs = document.getElementById('serieTabs');
        if (!tabs) return;

        const tabDefs = [
            { key: 'apercu',    label: 'Aperçu' },
            { key: 'chapitres', label: `Chapitres` },
            // FIC-15 : notes et signets de la série, réunis.
            ...(API.isLoggedIn() ? [{ key: 'carnet', label: 'Carnet' }] : []),
        ];
        tabs.innerHTML = tabDefs.map(t =>
            `<button class="serie-tab ${activeTab === t.key ? 'active' : ''}" data-tab="${t.key}">${t.label}</button>`
        ).join('');

        tabs.addEventListener('click', e => {
            const btn = e.target.closest('[data-tab]');
            if (!btn) return;
            activeTab = btn.dataset.tab;
            document.querySelectorAll('.serie-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === activeTab));
            renderTab(activeTab);
        });

        majCouverture();
    }

    // « Dernier chap. : 343 » à côté de « Chapitres (53) » se lisait comme une
    // erreur. C'est en fait le nombre de chapitres PARUS, quand la source n'en
    // héberge qu'une partie (licence, retard de traduction) : on le dit ainsi,
    // et seulement dans ce cas.
    function majCouverture() {
        const right = document.getElementById('serieTabsRight');
        if (!right) return;
        const parus = parseFloat(manga.lastChapter);
        const dispo = chapters.reduce((m, c) => Math.max(m, parseFloat(c.chapter) || 0), 0);
        right.textContent = (Number.isFinite(parus) && chapters.length && parus > dispo + 0.5)
            ? `${dispo ? 'Jusqu’au chap. ' + dispo : `${chapters.length} chapitre${chapters.length > 1 ? 's' : ''}`} ici · ${parus} parus`
            : '';
        right.title = right.textContent ? 'Cette source ne propose pas tous les chapitres parus — « Changer de source » peut aider.' : '';
    }

    function updateTabsLabels() {
        const meta = document.getElementById('chapCountMeta');
        if (meta) meta.innerHTML = `<span class="serie-meta-icon"></span> ${chapters.length} chapitre${chapters.length > 1 ? 's' : ''}`;

        // « Dernière sortie : il y a 3 jours » — ou « il y a 4 ans », qui est
        // l'information la plus utile de la fiche quand elle arrive.
        //
        // On prend le maximum des dates plutôt que le premier chapitre de la
        // liste : l'ordre dépend de la source, et une seule qui trie à
        // l'envers suffirait à annoncer la sortie la plus ANCIENNE comme la
        // plus récente. Se tromper ici est pire que se taire.
        const derniere = chapters.reduce((max, c) => {
            const t = c.publishedAt ? new Date(c.publishedAt).getTime() : 0;
            return Number.isFinite(t) && t > max ? t : max;
        }, 0);
        const el = document.getElementById('lastReleaseMeta');
        if (el) {
            if (derniere > 0) {
                const iso = new Date(derniere).toISOString();
                el.hidden = false;
                el.innerHTML = `<span class="serie-meta-icon"></span> Dernière sortie ${MH.relTime(iso)}`;
                el.title = `Dernier chapitre paru le ${MH.fullDate(iso)}`;
            } else {
                // Toutes les sources ne datent pas leurs chapitres (Gutenberg
                // rend un livre entier). Mieux vaut rien qu'une date inventée.
                el.hidden = true;
            }
        }
        document.querySelectorAll('.serie-tab[data-tab="chapitres"]').forEach(b => {
            b.textContent = `Chapitres (${chapters.length})`;
        });
        majCouverture();
    }

    function renderTab(tab) {
        const main = document.getElementById('serieMain');
        if (!main) return;
        // Au téléphone, la note et l'avis se montrent avec le carnet.
        main.parentElement.dataset.onglet = tab;
        if (tab === 'chapitres') return renderChapitres(main);
        if (tab === 'carnet') {
            return MH.charger('assets/js/serie-carnet.js').then(() => window.MHCarnetSerie.rendre(main, { mangaId: manga.id, source: API.sources.current })).then((n) => {
                document.querySelectorAll('.serie-tab[data-tab="carnet"]').forEach((b) => { b.textContent = n ? `Carnet (${n})` : 'Carnet'; });
            });
        }
        renderApercu(main);
    }

    // ── Saga (BIB-15) ──
    // `sagaPossible` : les suites, préquelles et dérivés déjà suivis, d'après AniList.
    let sagaPossible = [];
    async function monterSaga() {
        const bloc = document.getElementById('sagaBlock');
        if (!bloc || !favorited || !API.isLoggedIn()) return;
        try {
            const [favs] = await Promise.all([API.me.favorites(), chargerSagas()]);
            MH.sagas.monter(bloc, favs, manga.id, monterSaga);
            const tete = document.querySelector('#relationsBlock .chapters-block-header');
            tete?.querySelector('[data-saga]')?.remove();
            if (tete && bloc.hidden && sagaPossible.length) {
                const b = document.createElement('button');
                b.type = 'button'; b.className = 'section-link'; b.dataset.saga = ''; b.textContent = 'En faire une saga';
                b.addEventListener('click', ouvrirSaga);
                tete.append(b);
            }
        } catch (e) { window.MH?.err?.('serie.js', e); }
    }
    const chargerSagas = () => MH.charger('assets/js/sagas.js');
    async function ouvrirSaga() {
        try {
            const [favs] = await Promise.all([API.me.favorites(), chargerSagas()]);
            const moi = favs.find((f) => String(f.mangaId) === String(manga.id));
            // Avant (préquelle, origine), elle, puis le reste : par année à rang égal.
            const place = (x) => ([1, 2, 3].includes(x.lien) ? 0 : 2);
            const autour = sagaPossible.filter((x) => !x.fav.saga).sort((a, b) => place(a) - place(b) || (a.annee || 9999) - (b.annee || 9999));
            const id = (x) => x.fav.mangaId;
            await MH.sagas.ouvrir({ favs, nom: moi?.saga, surChangement: monterSaga,
                depart: [...autour.filter((x) => !place(x)).map(id), manga.id, ...autour.filter(place).map(id)] });
        } catch (e) { MH.toastErreur(e); }
    }

    // ── Tomes papier (BIB-17) ──
    async function monterTomes() {
        const bloc = document.getElementById('tomesBlock');
        if (!bloc || !API.isLoggedIn()) return;
        try {
            await MH.charger('assets/js/tomes.js');
            await MH.tomes.monterFiche(bloc, { mangaId: manga.id, source: API.sources.current, title: manga.title, cover: manga.cover });
        } catch (e) { window.MH?.err?.('serie.js', e); }
    }

    // ── APERÇU ──
    function renderApercu(el) {
        // Le haut de la fiche montre déjà les 400 premiers caractères : on ne
        // répète le synopsis ici que s'il est plus long (texte complet).
        const fiche = vue(), synopsisLong = (fiche.description || '').length > 400;
        el.innerHTML = `
        ${synopsisLong ? `<div class="synopsis-block">
            <div class="synopsis-block-header"><h2 class="synopsis-block-title">Synopsis complet</h2></div>
            <div class="synopsis-text">${MH.esc(fiche.description)}</div>
        </div>` : ''}
        <div class="chapters-block" id="sagaBlock" hidden></div>
        <div class="chapters-block">
            <div class="chapters-block-header">
                <h2 class="chapters-block-title">Derniers chapitres</h2>
                <button class="section-link" data-goto="chapitres">Voir tous</button>
            </div>
            <div class="chapters-list" id="apercuChapsList">
                ${chapters.length ? chapters.slice(0, 5).map(c => renderChapterRow(c)).join('') : ''}
            </div>
        </div>
        <div class="chapters-block" id="fichiersBlock" hidden></div>
        <div class="chapters-block" id="couverturesBlock" hidden></div>
        <div class="chapters-block" id="tomesBlock" hidden></div>
        <details class="chapters-block edition-bloc" id="editionBlock">
            <summary class="chapters-block-title">Titres, auteurs et édition</summary>
            <div class="edition-corps"></div>
        </details>
        <div class="chapters-block" id="relationsBlock" hidden>
            <div class="chapters-block-header">
                <h2 class="chapters-block-title">Autour de l’œuvre</h2>
            </div>
            <div class="sim-grid"></div>
        </div>
        <div class="chapters-block" id="similarBlock" hidden>
            <div class="chapters-block-header">
                <div>
                    <h2 class="chapters-block-title">Tu aimeras aussi</h2>
                    <div class="bloc-sous" id="similarSub"></div>
                </div>
            </div>
            <div id="similarRow" class="sim-grid"></div>
        </div>
        <!-- Audit AMEL-102 : quand une source casse, l'utilisateur ne sait pas
             que le titre existe ailleurs — alors que la recherche sait déjà
             regrouper une œuvre entre plusieurs sources. -->
        <div class="chapters-block" id="autresSourcesBlock" hidden>
            <div class="chapters-block-header">
                <div>
                    <h2 class="chapters-block-title">Aussi disponible sur</h2>
                    <div class="bloc-sous">Mêmes chapitres, autre source — utile si celle-ci est indisponible</div>
                </div>
            </div>
            <div class="liens-tags" id="autresSourcesRow"></div>
        </div>
        <!-- Audit AMEL-101 : l'auteur et les tags étaient affichés sans être
             cliquables au-delà des 4 premiers genres du titre. -->
        <div class="chapters-block" id="lieesBlock" hidden>
            <div class="chapters-block-header">
                <h2 class="chapters-block-title">Explorer</h2>
            </div>
            <div class="liens-tags" id="lieesRow"></div>
        </div>
        <!-- FON-01 : publier, répondre, signaler, supprimer et paginer étaient
             écrits (ici et côté serveur), mais aucun élément ne les accueillait
             et rien ne lançait le chargement : la section n'existait sur aucune page. -->
        <section class="chapters-block" id="commentsBlock" aria-labelledby="commentsTitre">
            <div class="chapters-block-header">
                <h2 class="chapters-block-title" id="commentsTitre">Commentaires <span class="comment-count-badge" id="commentCount"></span></h2>
            </div>
            <div id="commentForm"></div>
            <div id="commentsList"></div>
        </section>`;
        if (!chapters.length && !chapitresRecus) MH.squelette('apercuChapsList', { n: 5, type: 'rang' });
        el.querySelectorAll('[data-goto="chapitres"]').forEach(btn => {
            btn.addEventListener('click', e => {
                e.preventDefault();
                activeTab = 'chapitres';
                document.querySelectorAll('.serie-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === 'chapitres'));
                renderTab('chapitres');
            });
        });
        MH.charger('assets/js/serie-edition.js').then(() => window.MHEdition.monter(document.getElementById('editionBlock'), vue()))
            .catch(e => window.MH?.err?.('serie.js', e));
        MH.charger('assets/js/serie-similaires.js').then(() => { window.MHSimilaires.charger(manga); return MH.charger('assets/js/serie-relations.js'); }).then(() => window.MHRelations.rendre({
            bloc: document.getElementById('relationsBlock'), titre: manga.title, memeTitre: window.MHSimilaires.memeTitre, verifier: window.MHSimilaires.verifier,
            suivies: (l) => { sagaPossible = l; monterSaga(); },
        })).catch(e => window.MH?.err?.('serie.js', e));
        MH.charger('assets/js/serie-couvertures.js').then(() => window.MHCouvertures.monter({
            bloc: document.getElementById('couverturesBlock'), manga, source: API.sources.current, choisir: choisirCouverture, parTome: recevoirImages,
        })).catch(e => window.MH?.err?.('serie.js', e));
        MH.charger('assets/js/serie-fichiers.js').then(() => window.MHFichiersLivre.monter({ bloc: document.getElementById('fichiersBlock'), manga, source: API.sources.current }))
            .catch(e => window.MH?.err?.('serie.js', e));
        monterSaga(); monterTomes();
        chargerAutresSources();
        rendreLiees();
        approcherCommentaires();
    }

    /** Les commentaires arrivent quand on s'en approche : la fiche se lit souvent sans eux. */
    function approcherCommentaires() {
        const bloc = document.getElementById('commentsBlock');
        if (!bloc) return;
        if (SEUL) { bloc.remove(); return; }
        const amener = () => MH.charger('assets/js/serie-commentaires.js').then(() => window.MHCommentaires.monter({
            manga, chapitreParId, lus: readChapsSet,
            get chapitres() { return chapters; }, get progression() { return progress; }, get chapitresRecus() { return chapitresRecus; },
        })).catch(e => window.MH?.err?.('serie.js', e));
        if (!('IntersectionObserver' in window)) { amener(); return; }
        const io = new IntersectionObserver((vus) => { if (vus.some((v) => v.isIntersecting)) { io.disconnect(); amener(); } }, { rootMargin: '600px' });
        io.observe(bloc);
    }

    // ── Comparaison avec AniList (audit AMEL-49) ─────────────
    async function afficherScoreAniList(maNote10) {
        const el = document.getElementById('anilistScore');
        if (!el || !window.AniList?.publicScore || !manga?.title) return;
        let s = null;
        try { s = await window.AniList.publicScore(manga.title); } catch (e) { return; }
        if (!s || !s.score100) return;
        // AniList note sur 100 ; on ramène sur 5, l'échelle affichée ici.
        const publicSur5 = s.score100 / 20;
        let comparaison = '';
        if (maNote10) {
            const mienneSur5 = maNote10 / 2;
            const ecart = mienneSur5 - publicSur5;
            const abs = Math.abs(ecart);
            comparaison = abs < 0.25
                ? ' — tu es dans la moyenne'
                : ` — tu notes ${abs.toFixed(1).replace('.', ',')} point${abs >= 2 ? 's' : ''} ${ecart > 0 ? 'au-dessus' : 'en dessous'}`;
        }
        el.hidden = false;
        el.textContent = `AniList : ${publicSur5.toFixed(1).replace('.', ',')}/5${comparaison}`;
    }

    // ── Sollicitation de notation (audit AMEL-48) ────────────
    // 0 avis enregistré pour 27 chapitres lus : la notation existait, mais
    // n'était JAMAIS demandée. On ne note pas une œuvre en allant chercher un
    // panneau — on la note quand on vient de la finir.
    //
    // Le moment retenu est le passage au statut « Terminé » : c'est là que le
    // jugement est formé. Une seule sollicitation par série, et jamais si une
    // note existe déjà — un rappel qui revient devient une nuisance.
    async function proposerNotation() {
        try {
            const data = await API.ratings.get(manga.id);
            if (data?.mine?.rating) return;              // déjà notée
        } catch (e) { return; }
        const vu = 'inko_note_demandee_' + manga.id;
        try { if (localStorage.getItem(vu)) return; } catch (e) { /* stockage indisponible */ }

        const reponse = await MH.prompt(
            `Tu viens de terminer « ${manga.title} ». Quelle note lui donnes-tu ?\n`
            + 'De 0,5 à 5, les demis sont acceptés (3,5). Laisse vide pour passer.',
            { title: 'Noter cette œuvre', placeholder: 'ex. 4,5', okText: 'Noter' });
        try { localStorage.setItem(vu, '1'); } catch (e) { /* stockage indisponible */ }
        if (!reponse) return;

        const surCinq = parseFloat(String(reponse).replace(',', '.'));
        if (!(surCinq >= 0.5 && surCinq <= 5)) { MH.toast('Note ignorée : attendu entre 0,5 et 5'); return; }
        const surDix = Math.round(surCinq * 2);
        try {
            await API.ratings.set(manga.id, { rating: surDix });
            MH.toast(`Noté ${(surDix / 2).toFixed(1).replace('.', ',')}/5`);
            // Le panneau de notation est dans la BARRE LATÉRALE, pas dans un
            // onglet : rafraîchir l'onglet courant laissait les étoiles vides
            // juste après avoir noté.
            renderRating();
        } catch (e) { MH.toastErreur(e); }
    }

    // ── Téléchargement d'une plage (audit AMEL-99) ───────────
    // Le bouton n'existait que dans le lecteur, chapitre par chapitre :
    // préparer un trajet demandait d'ouvrir chaque chapitre l'un après l'autre.
    //
    // Choix de conception : les chapitres sont téléchargés UN PAR UN, en série.
    // Les paralléliser irait plus vite mais assommerait la source scrapée — et
    // c'est exactement ce qui fait bannir une adresse IP. La progression est
    // affichée et l'opération interruptible, parce qu'une plage un peu large
    // peut durer plusieurs minutes.
    // Combien, et combien ça pèse. Avant : une invite « combien de
    // chapitres ? » avec un nombre à taper, sans « toute la série », et sans
    // la moindre idée du poids — on découvrait que la série pesait 3 Go quand
    // l'appareil était plein.
    async function choisirQuantite(nonTelecharges) {
        const total = nonTelecharges.length;
        const [poids, st] = await Promise.all([
            window.Downloads.poidsChapitre?.(manga.id) || { octets: 6 * 1048576, base: 'defaut' },
            window.Downloads.storage?.() || { usage: 0, quota: 0 },
        ]);
        return new Promise((resolve) => {
            const libre = st.quota ? Math.max(0, st.quota - st.usage) : null;
            const fmt = (o) => o >= 1073741824 ? `${(o / 1073741824).toFixed(1).replace('.', ',')} Go` : `${Math.max(1, Math.round(o / 1048576))} Mo`;
            const base = { serie: 'd’après tes chapitres déjà téléchargés de cette série', moyenne: 'd’après la moyenne de tes téléchargements', defaut: 'estimation prudente : aucun téléchargement pour comparer' }[poids.base];
            const options = [...new Set([5, 20].filter(x => x < total).concat(total))];
            let rendu = 0;
            const { boite: form, fermer } = MH.fenetre(`<form class="mh-modal dl-choix" role="dialog" aria-modal="true" aria-labelledby="dlChoixTitre">
                <div class="mh-modal-title" id="dlChoixTitre">Télécharger pour lire hors ligne</div>
                <p class="mh-modal-msg">À partir du plus ancien non téléchargé (Ch. ${MH.esc(String(MH.chapNum(nonTelecharges[0].chapter)))}).</p>
                <div class="dl-choix-options" role="radiogroup">
                    ${options.map((v, i) => `<label class="dl-choix-option"><input type="radio" name="dlN" value="${v}" ${i === 0 ? 'checked' : ''}>
                        <span>${v === total ? `Toute la série (${total} chapitre${total > 1 ? 's' : ''})` : `Les ${v} prochains`}</span>
                        <span class="dl-choix-poids" data-poids="${v}">≈ ${fmt(v * poids.octets)}</span></label>`).join('')}
                </div>
                <p class="dl-choix-note">${MH.esc(base)}${libre != null ? ` · espace libre : ${fmt(libre)}` : ''}</p>
                <p class="dl-choix-alerte" hidden></p>
                <div class="mh-modal-actions">
                    <button type="button" class="mh-modal-btn ghost" data-annuler>Annuler</button>
                    <button type="submit" class="mh-modal-btn primary">Télécharger</button>
                </div></form>`, { surFermeture: () => resolve(rendu) });
            const alerte = form.querySelector('.dl-choix-alerte');
            const valeur = () => +form.querySelector('input[name="dlN"]:checked').value;
            const verifier = () => {
                const trop = libre != null && valeur() * poids.octets > libre * 0.9;
                alerte.hidden = !trop;
                alerte.textContent = trop ? `C’est plus que l’espace libre de l’appareil : la file s’arrêtera quand il sera plein.` : '';
            };
            // DS-04 : Échap, le fond et le retour valent « Annuler » (0).
            const fin = (n) => { rendu = n; fermer(); };
            form.addEventListener('change', verifier);
            form.addEventListener('submit', (e) => { e.preventDefault(); fin(valeur()); });
            form.querySelector('[data-annuler]').addEventListener('click', () => fin(0));
            verifier();
            form.querySelector('input[name="dlN"]')?.focus();
        });
    }

    async function telechargerPlage() {
        if (!window.Downloads) { MH.toast?.('Téléchargement hors-ligne indisponible'); return; }
        if (MH.isNovelSource(API.sources.current)) {
            MH.toast?.('Pour un roman, le téléchargement se fait depuis le lecteur.');
            return;
        }
        if (!chapters.length) { MH.toast?.('Aucun chapitre à télécharger'); return; }

        // Du plus ancien au plus récent : « les 10 premiers » veut dire le début
        // de la série, pas les dix derniers parus.
        const asc = [...chapters].sort((a, b) => (+a.chapter || 0) - (+b.chapter || 0));
        const nonTelecharges = [];
        for (const c of asc) if (!(await window.Downloads.has(c.id))) nonTelecharges.push(c);
        if (!nonTelecharges.length) { MH.toast?.('Tous les chapitres sont déjà téléchargés'); return; }

        const n = await choisirQuantite(nonTelecharges);
        if (!n) return;

        mettreEnFile(nonTelecharges.slice(0, n));
    }

    function mettreEnFile(lot) {
        // La file vit DESORMAIS hors de cette page (voir `dl-file.js`).
        //
        // La boucle qui etait ici mourait en silence des qu'on quittait la
        // serie — c'est-a-dire des qu'on allait lire un chapitre, ce que
        // l'application invite a faire pendant que le reste se telecharge. On
        // lancait vingt chapitres, on revenait, il s'etait arrete a trois, et
        // rien ne le disait.
        if (!window.DlFile) { MH.toast?.('File de téléchargement indisponible'); return; }

        const ajoutes = window.DlFile.ajouter(lot.map(c => ({
            chapterId: c.id, mangaId: manga.id, chapterNum: c.chapter,
            mangaTitle: manga.title, cover: manga.cover || manga.coverThumb,
            source: API.sources.current,
        })));
        const restants = window.DlFile.liste().length;

        // « 0 ajoutés » et « 10 ajoutés » sont deux réponses différentes à la
        // même action : sans la distinction, un double clic laisse croire que
        // la seconde demande n'a pas été entendue.
        const message = ajoutes
            ? `${ajoutes} chapitre(s) en file d'attente — ${restants} au total`
            : 'Ces chapitres étaient déjà dans la file';
        // Le bandeau porte l'action : la file est sur une AUTRE page, et une
        // file qu'on ne sait pas où regarder ne vaut pas mieux qu'une boucle
        // invisible.
        if (MH.bandeau) MH.bandeau(message, { action: 'Voir la file', onAction: () => { location.href = 'downloads.html'; } });
        else MH.toast?.(message);
    }

    // ── Disponibilité sur les autres sources (audit AMEL-102) ──
    // Quand une source tombe ou retire un titre, l'utilisateur se retrouve
    // devant une fiche vide sans savoir que la même œuvre est lisible ailleurs.
    // La recherche sait déjà rapprocher un titre entre sources ; on applique le
    // même rapprochement, restreint à CETTE œuvre.
    // Le cache est une PROMESSE, pas un tableau. Première version : je posais
    // `cache = []` avant les `await`, si bien qu'un second rendu d'onglet —
    // loadChapters() en déclenche un — voyait un cache « prêt mais vide » et
    // sortait aussitôt, tandis que le premier appel écrivait dans un élément
    // déjà remplacé. Le bloc n'apparaissait donc jamais, alors que les sources
    // répondaient correctement. Avec une promesse, tout appel attend le même
    // résultat puis écrit dans le DOM COURANT.
    let autresSourcesPromesse = null;

    async function chargerAutresSources() {
        if (!manga?.title) return;

        if (!autresSourcesPromesse) {
            autresSourcesPromesse = (async () => {
                const trouves = [];
                let sources = [];
                try { sources = (await API.sources.list()) || []; } catch (e) { return trouves; }
                const courante = API.sources.current;
                const candidates = sources.filter(s => s.id !== courante
                    && (MH.isSourceEnabled ? MH.isSourceEnabled(s.id) : true)
                    && (s.capabilities || []).includes('search'));

                const norm = (t) => (t || '').toLowerCase().normalize('NFD')
                    .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
                const cible = norm(manga.title);

                // En parallèle, et chaque échec est absorbé : ce bloc est un
                // bonus, il ne doit jamais retarder ni casser la fiche.
                await Promise.all(candidates.map(async (s) => {
                    try {
                        const r = await API.mangas.searchFor(s.id, { q: manga.title, limit: 6, prio: 'low' });
                        const m = (r.results || []).find(x => norm(x.title) === cible);
                        if (m) trouves.push({ source: s.id, nom: s.name || s.id, id: m.id, cover: m.cover || m.coverThumb || '' });
                    } catch (e) { /* source muette : simplement pas listée */ }
                }));
                return trouves;
            })();
        }

        const trouves = await autresSourcesPromesse;
        if (!trouves.length) return;   // rien à dire : pas de bloc vide
        // Éléments relus APRÈS l'attente : entre-temps l'onglet a pu être
        // reconstruit, et les anciens nœuds ne sont plus dans le document.
        const block = document.getElementById('autresSourcesBlock');
        const row   = document.getElementById('autresSourcesRow');
        if (!block || !row) return;
        row.innerHTML = trouves.map(a => `
            <a class="puce"
               href="serie.html?id=${encodeURIComponent(a.id)}&source=${encodeURIComponent(a.source)}">
                ${MH.esc(a.nom)}
            </a>`).join('');
        block.hidden = false;
    }

    // BIB-08 : les couvertures qu'on connaît déjà — AniList et les autres sources.
    async function poserPerso(f) {
        persoFiche = (await API.me.definirPerso(manga.id, f)).perso || null;
        document.getElementById('pageTitle').textContent = 'Inko — ' + vue().title;
        renderHero(); renderSidebar(); updateTabsLabels();
    }
    // FIC-12 : la couverture choisie dans la galerie se pose sur la fiche personnelle.
    const choisirCouverture = () => (favorited ? async (cover) => {
        const avant = persoFiche;
        await poserPerso({ ...(avant || {}), cover });
        MH.bandeau('C’est la nouvelle couverture de ta série', { action: 'Annuler', duree: 6000, onAction: () => poserPerso(avant || {}).catch((e) => MH.toastErreur(e)) });
    } : null);

    async function couverturesConnues() {
        const [art, autres] = await Promise.all([API.art.get(manga.title).catch(() => null), Promise.resolve(autresSourcesPromesse).catch(() => null)]);
        return [...(art?.cover ? [{ nom: 'AniList', url: art.cover }] : []), ...(autres || []).filter(a => a.cover).map(a => ({ nom: a.nom, url: a.cover }))];
    }

    // ── Explorer : les genres que l'en-tête ne montre pas (AMEL-101) ──
    // Il porte déjà l'auteur et les quatre premiers genres, tous cliquables.
    function rendreLiees() {
        const block = document.getElementById('lieesBlock');
        const row   = document.getElementById('lieesRow');
        if (!block || !row) return;
        const liens = [];
        (manga.tags || []).slice(4, 16).forEach(t => {
            liens.push(`<a class="puce"
                href="genre.html?nom=${encodeURIComponent(t)}">${MH.esc(window.MHGenres.nom(t))}</a>`);
        });
        if (!liens.length) return;
        row.innerHTML = liens.join('');
        block.hidden = false;
    }

    // Beaucoup de sources titrent « Chapter 1193 » : répété à côté de
    // « Chap. 1193 », ça ne dit rien. On n'affiche que les vrais titres.
    function titreUtile(c) {
        const t = String(c.title || '').trim();
        if (!t) return '';
        const nu = t.replace(/^(vol(ume)?\.?\s*[\d.]+\s*[-–:]?\s*)?(ch(ap(ter|itre)?)?|épisode|episode|ep)?\.?\s*#?/i, '');
        if (/^[\d.]+$/.test(nu) && parseFloat(nu) === parseFloat(c.chapter)) return '';
        return t;
    }

    // UXD-28 : l'écran change au clic, l'écriture part derrière. Une par une et
    // dans l'ordre des clics : « Suivre » puis « Terminée » ne se croisent pas,
    // et un échec rend l'écran à son état d'avant.
    let ecritures = Promise.resolve();
    function ecrire(envoi, defaire) {
        const suite = ecritures.then(envoi);
        ecritures = suite.then(() => {}, () => {});
        return suite.catch((err) => { defaire(); MH.toastErreur(err); throw err; });
    }

    let imagesTomes = new Map(), surImagesTomes = null;   // BIB-16 : la couverture de chaque tome
    function recevoirImages(m) { imagesTomes = m; surImagesTomes?.(); }
    let chapSautId = null;   // FIC-06 : chapitre où mène le dernier numéro tapé

    // ── SIDEBAR ──
    /** « 12 à lire, environ 48 min » : quatre minutes par chapitre, quinze pour un roman. */
    function resteALire(n) {
        if (!n) return 'À jour';
        const mins = n * (MH.isNovelSource(API.sources.current) ? 15 : 4), h = Math.floor(mins / 60), m = mins % 60;
        return `${n} à lire, environ ${h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`}`;
    }

    /**
     * FIC-07 — la ligne « Dernière vérification » sous l'en-tête des chapitres.
     * `checkedAt` vient du hub (vérifications de fond comprises) ; `local` est
     * le dernier clic sur « Vérifier » ici, avec son résultat. Le plus récent
     * gagne : une vérification de fond plus récente que le clic n'a pas de
     * résultat connu, on n'affiche alors que sa date.
     */
    function ligneVerif(checkedAt, local, relatif = (d) => MH.relTime(d)) {
        const hub = checkedAt ? new Date(checkedAt).getTime() : NaN;
        const clic = local && Number.isFinite(local.at) ? local.at : NaN;
        if (!Number.isFinite(hub) && !Number.isFinite(clic)) return null;
        if (Number.isFinite(clic) && (!Number.isFinite(hub) || clic >= hub - 60000)) {
            return { at: clic, ko: !!local.ko, texte: `Dernière vérification ${relatif(clic)} : ${local.texte}` };
        }
        return { at: hub, ko: false, texte: `Dernière vérification ${relatif(hub)}` };
    }
})();
