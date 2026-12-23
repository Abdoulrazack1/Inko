// serie.js — Page série dynamique (backend + MangaDex metadata)
(function () {
    'use strict';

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
    let chapFilter  = '';
    let favorited   = false;
    let libStatus   = null;     // statut de lecture (library)
    let libCategory = null;     // catégorie (favorites.category)
    let persoFiche  = null;     // sa propre fiche (BIB-07), posée par-dessus celle de la source
    const vue = () => window.MHPerso.appliquer(manga, persoFiche);
    const libelleAlertes = () => (libNotify === 'groupee' ? 'Groupées' : (libNotify ? 'Immédiates' : 'En sourdine'));
    let favCheckedAt = null;    // dernière vérification par le hub (FIC-07)
    let libNotify   = true;     // surveillée pour les nouveaux chapitres (audit AMEL-54)

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('serie');
        const params = new URLSearchParams(location.search);
        const id = params.get('id');
        const src = params.get('source');
        if (src && API.sources.current !== src) API.sources.current = src; // contexte multi-sources
        if (!id) { showError('ID manquant.'); return; }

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
        const ctx = { onRetry: () => location.reload(), source: src };
        const id = new URLSearchParams(location.search).get('id');
        if (err instanceof Error) {
            MH.poserEtatErreur(el, err, ctx);
            proposerAilleurs(el);
            if (id && src && !(/** @type {any} */ (err).network) && ![401, 403, 429].includes(/** @type {any} */ (err).status)) secourir(el, { id, source: src });
            return;
        }
        // Cas sans erreur technique : un lien incomplet, par exemple.
        MH.poserEtatVide(el, {
            icone: 'search',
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
    // DS-07 : « pas encore reçus » et « la source n'en a aucun » se
    // confondaient — une série sans chapitre tournait en « Chargement… »
    // pour toujours.
    let chapitresRecus = false;

    /**
     * La phrase qui explique un compte etonnamment bas. Elle ne s'affiche
     * que s'il y a vraiment des chapitres ailleurs : une note qui
     * apparait toujours ne se lit plus.
     */
    function noteAilleurs() {
        if (!chapitresAilleurs) return '';
        const s = chapitresAilleurs > 1 ? 's' : '';
        return `<div class="chap-ailleurs">${chapitresAilleurs} chapitre${s} de plus `
            + `${chapitresAilleurs > 1 ? 'sont référencés' : 'est référencé'} par cette source, `
            + `mais publié${s} sur le lecteur officiel de l’éditeur — elle ne peut pas les servir ici.</div>`;
    }

    let relais = null;   // BIB-09 : la source qui répond à la place de celle de la série
    const noteRelais = () => (relais ? MH.html`<p class="chap-relais" role="status">${`${MH.sourceName(API.sources.current)} ne répond pas : chapitres de ${MH.sourceName(relais)} en attendant.`}</p>` : '');

    async function loadChapters() {
        try {
            // Pas de limite : la liste complète, même pour les très longues séries
            const data = await API.mangas.chapters(manga.id, { lang: window.Storage?.getPref('readingLang') || 'fr,en' });
            chapitresBruts = window.MH.equipes.regrouper(data.results || []);
            chapters = appliquerEquipe();
            chapitresRecus = true;
            // Combien de chapitres la source REFERENCE sans les heberger.
            // MangaDex pointe vers le lecteur officiel pour les series des
            // gros editeurs : mesure du 9 novembre, One Piece rend UN
            // chapitre lisible et vingt-neuf liens ailleurs. La fiche
            // affichait « 1 chapitre » sans un mot, et on en conclut que
            // l'application est cassee.
            chapitresAilleurs = Number(data.externes) || 0;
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
            redessinerCommentaires();
        } catch(e) {
            chapters = [];
            chapitresRecus = true;
            redessinerCommentaires();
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
        if (!favorited) return '＋ Ajouter à ma bibliothèque';
        return `<span class="btn-lib-check" aria-hidden="true">✓</span> ${STATUT_LIB[libStatus] || 'Dans ma bibliothèque'}${caret}`;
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

    // Menus déroulants de la fiche : un seul ouvert à la fois, fermés par un
    // clic ailleurs ou Échap, focus rendu au bouton qui les a ouverts.
    let menusBranches = false;
    // UX-10 : un menu ouvert est une surcouche — le bouton Retour du
    // téléphone le ferme au lieu de quitter la fiche. Une seule à la fois,
    // partagée par toutes les passes de `renderHero`.
    let rendreMenu = null;
    function brancherMenus(root) {
        // Partout dans la page : la barre des chapitres a son menu, comme l'en-tête.
        const masquerTout = (sauf) => document.querySelectorAll('.serie-pop').forEach(pop => {
            if (pop === sauf) return;
            pop.hidden = true;
            pop.closest('[data-pop-wrap]')?.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', 'false');
        });
        const fermerTout = (sauf) => {
            if (rendreMenu && !sauf) { const r = rendreMenu; rendreMenu = null; r(); }
            masquerTout(sauf);
        };
        const ouvrir = (btn, pop) => {
            if (!btn || !pop) return;
            const deja = !pop.hidden;
            fermerTout();
            if (deja) return;
            pop.hidden = false;
            btn.setAttribute('aria-expanded', 'true');
            const fermerReel = () => { rendreMenu = null; masquerTout(); };
            rendreMenu = window.MH?.surcouche ? MH.surcouche(fermerReel) : fermerReel;
            // DS-05 : flèches, Début/Fin, une lettre ; Échap et Tab referment.
            if (MH.menuClavier) MH.menuClavier(pop, btn, () => fermerTout());
            else pop.querySelector('button:not([hidden])')?.focus({ preventScroll: true });
        };
        root.querySelector('#btnMore')?.addEventListener('click', (e) => { e.stopPropagation(); ouvrir(e.currentTarget, root.querySelector('#moreMenu')); });
        // Un choix dans « ⋯ » referme le menu ; ceux du menu bibliothèque le
        // laissent ouvert (on règle souvent statut puis catégorie d'affilée).
        root.querySelector('#moreMenu')?.addEventListener('click', (e) => { if (e.target.closest('.serie-pop-item')) fermerTout(); });
        if (!menusBranches) {
            menusBranches = true;
            document.addEventListener('click', (e) => { if (!e.target.closest('[data-pop-wrap]') && !e.target.closest('.modal, .mh-modal, [role="dialog"]')) fermerTout(); });
            document.addEventListener('keydown', (e) => {
                if (e.key !== 'Escape') return;
                const ouvert = document.querySelector('.serie-pop:not([hidden])');
                if (!ouvert) return;
                fermerTout();
                ouvert.closest('[data-pop-wrap]')?.querySelector('[aria-haspopup]')?.focus();
            });
        }
        return { ouvrir, fermerTout };
    }

    function renderHero() {
        const el = document.getElementById('serieHero');
        if (!el) return;
        // Le repli etait `|| manga.status`, c'est-a-dire la valeur BRUTE. Quand
        // la source ne renseigne pas le statut, elle vaut `null`, et le gabarit
        // ecrivait litteralement « null » a l'ecran — constate sur une fiche
        // dont l'identifiant n'existe pas. Sans statut, pas de pastille.
        const STATUTS = { ongoing: 'En cours', completed: 'Terminé', hiatus: 'En pause', cancelled: 'Annulé' };
        const statusLabel = STATUTS[manga.status] || (manga.status ? String(manga.status) : '');
        const enFile = !!window.UserData?.dansLaFile?.(manga.id, API.sources.current);
        const resumeChap = progress?.chapterId;
        // Libellé du bouton Reprendre : numéro de chapitre si connu, sinon générique
        const resumeLabel = (progress?.chapter != null && progress.chapter !== '')
            ? `↻ Reprendre Ch.${progress.chapter}` : '↻ Reprendre la lecture';

        const fiche = vue();
        const arrivee = el.querySelector('.img-arrivee');
        el.classList.add('serie-hero--affiche');
        el.innerHTML = `
        <span class="decor" aria-hidden="true">${fiche.cover || fiche.coverLarge ? `<img src="${MH.cover(fiche.cover || fiche.coverLarge, MH.placeholderCover(manga.id))}" alt="" data-repli="cacher">` : ''}</span>
        <div class="serie-hero-inner">
            <div class="serie-cover-wrap">
                <!-- Le statut était dit DEUX FOIS dans ce hero : une pastille
                     posée sur la couverture, et le même mot dans la ligne de
                     méta à côté. Celle du dessus part : rien ne se pose sur
                     l’œuvre. -->
                <div class="serie-cover">
                    <!-- width/height : la place d'une couverture 2:3 avant qu'elle arrive, sa vraie forme ensuite. -->
                    <img width="2" height="3" src="${MH.cover(fiche.coverLarge, fiche.cover)}" alt="${MH.esc(fiche.title)}"
                         data-repli="${MH.placeholderCover(manga.id)}">
                </div>
                ${manga.rating?.bayesian ? `<div class="serie-cover-rating">${manga.rating.bayesian.toFixed(2)}</div>` : ''}
            </div>
            <div class="serie-info">
                <div class="serie-title-tags">
                    ${(fiche.tags || []).slice(0, 4).map(g => `<a href="genre.html?nom=${encodeURIComponent(g)}" class="tag tag-link">${MH.esc(g)}</a>`).join('')}
                </div>
                <h1 class="serie-title">${MH.esc(fiche.title)}</h1>
                ${fiche.titleAlt ? `<div class="serie-title-jp">${MH.esc(fiche.titleAlt)}</div>` : ''}
                <div class="serie-meta-row">
                    ${fiche.author ? `<a class="serie-meta-item serie-auteur" href="auteur.html?nom=${encodeURIComponent(manga.author || fiche.author)}">${MH.esc(fiche.author)}</a>` : ''}
                    <span class="serie-meta-item" id="chapCountMeta"><span class="serie-meta-icon"></span> <span class="spinner-inline" style="width:10px;height:10px;border-width:1px"></span> chapitres</span>
                    <!-- La date de la DERNIERE parution répond à la seule
                         question qu'on se pose devant une fiche inconnue :
                         est-ce que ça sort encore ? Le statut annoncé par la
                         source ne le dit pas — « En cours » couvre aussi bien
                         une sortie hebdomadaire qu'un abandon de trois ans.
                         Remplie par updateTabsLabels(), avec les chapitres. -->
                    <span class="serie-meta-item" id="lastReleaseMeta" hidden></span>
                    ${manga.year ? `<span class="serie-meta-item"><span class="serie-meta-icon"></span> ${MH.esc(manga.year)}</span>` : ''}
                    ${!statusLabel ? '' : `<span class="serie-meta-item"><span class="status-badge status-${MH.esc(manga.status)}">${statusLabel}</span></span>`}
                    ${faits()}
                    ${(manga.langs || []).length ? `<span class="serie-meta-item">${manga.langs.slice(0, 6).map(l => `<span class="lang-badge">${MH.esc(String(l).toUpperCase())}</span>`).join('')}</span>` : ''}
                </div>
                <p class="serie-desc-short">${MH.esc((fiche.description || '').slice(0, 400))}${fiche.description?.length > 400 ? '…' : ''}</p>
                <div class="serie-actions">
                    <!-- Trois éléments, pas quinze. L'action principale est
                         unique et nommée d'après la situation (reprendre ou
                         commencer) ; le bouton de bibliothèque dit où en est la
                         série et range tout ce qui la concerne ; « ⋯ » regroupe
                         le reste. Les identifiants des anciens boutons sont
                         conservés : leurs gestionnaires n'ont pas changé. -->
                    ${resumeChap
                        ? `<button class="btn btn-primary btn-reprise" id="btnResume">
                               <span class="reprise-rond" aria-hidden="true">${MH.icon('play', 16)}</span>
                               <span class="reprise-label">${resumeLabel.replace(/^↻s*/, '')}</span>
                               <span class="reprise-sub">Reprendre où tu t'es arrêté·e</span>
                           </button>`
                        : `<button class="btn btn-primary btn-reprise" id="btnReadStart">
                               <span class="reprise-rond" aria-hidden="true">${MH.icon('play', 16)}</span>
                               <span class="reprise-label">Commencer la lecture</span>
                               <span class="reprise-sub">Premier chapitre disponible</span>
                           </button>`}
                    <div class="serie-lib" data-pop-wrap>
                        <button class="btn btn-lib ${favorited ? 'is-in' : ''}" id="btnFavorite" aria-haspopup="menu" aria-expanded="false">${libelleBiblio()}</button>
                        <div class="serie-pop" id="libMenu" role="menu" hidden>
                            <div class="serie-pop-title">Statut de lecture</div>
                            <div class="serie-status-grid" role="group" aria-label="Statut de lecture">
                                ${[['reading','En cours'],['planned','À lire'],['completed','Terminé'],['paused','En pause'],['dropped','Abandonné']]
                                    .map(([v, l]) => `<button type="button" class="serie-status-opt${libStatus === v ? ' on' : ''}" data-status="${v}" aria-pressed="${libStatus === v}">${l}</button>`).join('')}
                            </div>
                            <select id="serieStatus" hidden aria-hidden="true" tabindex="-1">
                                <option value="">Sans statut</option>
                                <option value="reading"   ${libStatus==='reading'  ?'selected':''}>En cours</option>
                                <option value="completed" ${libStatus==='completed'?'selected':''}>Terminé</option>
                                <option value="planned"   ${libStatus==='planned'  ?'selected':''}>À lire</option>
                                <option value="paused"    ${libStatus==='paused'   ?'selected':''}>En pause</option>
                                <option value="dropped"   ${libStatus==='dropped'  ?'selected':''}>Abandonné</option>
                            </select>
                            <div class="serie-pop-sep"></div>
                            <button class="serie-pop-item" id="btnCategory" role="menuitem">
                                <span>Catégorie</span><span class="serie-pop-val">${libCategory ? MH.esc(libCategory) : 'Aucune'}</span></button>
                            <button class="serie-pop-item" id="btnAddList" role="menuitem"><span>Ajouter à une liste…</span></button>
                            ${API.isLoggedIn() ? '<button class="serie-pop-item" id="btnNoter" role="menuitem"><span>Noter et donner mon avis…</span></button>' : ''}
                            ${favorited ? `<button class="serie-pop-item" id="btnNotify" role="menuitem" 
                                title="Immédiates, groupées dans le résumé du jour, ou en sourdine">
                                <span>Alertes nouveaux chapitres</span><span class="serie-pop-val">${libelleAlertes()}</span></button>` : ''}
                            ${favorited && !MH.isNovelSource(favSource || API.sources.current) ? `<button class="serie-pop-item" id="btnDlAuto" role="menuitem" aria-pressed="${!!window.MHDl?.serieAuto(manga.id)}"
                                title="Garder les prochains chapitres sur cet appareil"><span>Téléchargement automatique</span><span class="serie-pop-val">${window.MHDl?.serieAuto(manga.id) ? 'Activé' : 'Désactivé'}</span></button>` : ''}
                            ${favorited && window.MHRappelSerie ? `<button class="serie-pop-item" id="btnRappel" role="menuitem"
                                title="Reprendre à une date, ou quand assez de chapitres attendent"><span>Me le rappeler…</span><span class="serie-pop-val">${MH.esc(window.MHRappelSerie.libelle(rappelSerie))}</span></button>` : ''}
                            ${favorited ? `<button class="serie-pop-item" id="btnPerso" role="menuitem"><span>Modifier la fiche et la couverture…</span></button>
                                <button class="serie-pop-item" id="btnSaga" role="menuitem"><span>Saga et ordre de lecture…</span></button>` : ''}
                            ${favorited ? '<button class="serie-pop-item" id="btnSources" role="menuitem"><span>Sources de la série…</span></button>' : ''}
                            ${favorited ? `<button class="serie-pop-item" role="menuitem" data-migrer="${MH.esc(manga.id)}"
                                data-migrer-source="${MH.esc(favSource || API.sources.current || '')}" data-migrer-titre="${MH.esc(manga.title || '')}"
                                title="Suivre cette série depuis une autre source, en gardant ta progression"><span>Changer de source…</span></button>` : ''}
                            ${favorited ? `<div class="serie-pop-sep"></div>
                                <button class="serie-pop-item serie-pop-danger" id="btnUnfav" role="menuitem"><span>Retirer de la bibliothèque</span></button>` : ''}
                        </div>
                    </div>
                    <div class="serie-more" data-pop-wrap>
                        <button class="btn btn-ghost btn-icon" id="btnMore" aria-haspopup="menu" aria-expanded="false" title="Plus d'actions" aria-label="Plus d'actions">${MH.icon('points', 20)}</button>
                        <div class="serie-pop serie-pop--right" id="moreMenu" role="menu" hidden>
                            ${resumeChap ? `<button class="serie-pop-item" id="btnReadStart" role="menuitem"><span>Lire depuis le début</span></button>` : ''}
                            <button class="serie-pop-item" id="btnNextUnread" role="menuitem"><span>Premier chapitre non lu</span></button>
                            ${resumeChap ? '<button class="serie-pop-item" id="btnOuEnEtais" role="menuitem"><span>Où en étais-je ?</span></button>' : ''}
                            <button class="serie-pop-item" id="btnFile" role="menuitem"><span>${enFile ? 'Retirer de « À lire ensuite »' : 'Mettre dans « À lire ensuite »'}</span></button>
                            ${!favorited && window.MH.masquage ? `<button class="serie-pop-item" id="btnPasInteresse" role="menuitem"><span>${MH.esc(libellePasInteresse())}</span></button>` : ''}
                            <div class="serie-pop-sep"></div>
                            <button class="serie-pop-item" id="btnPrive" role="menuitem" aria-pressed="false"><span>Lire en privé</span></button>
                            ${favorited ? `<button class="serie-pop-item" id="btnPin" role="menuitem" aria-pressed="false"><span>Épingler sur mon profil</span></button>` : ''}
                            <button class="serie-pop-item" id="btnAniList" role="menuitem" title="Pousse ta progression, ton statut et ta note vers AniList (clic droit : changer la fiche liée)"><span>Synchroniser avec AniList</span></button>
                            ${window.MH.suiviFiche ? `<button class="serie-pop-item" id="btnSuivi" role="menuitem"><span>Suivi sur les services</span></button>` : ''}
                            ${window.MHRecommander && API.isLoggedIn() ? `<button class="serie-pop-item" id="btnRecommander" role="menuitem" title="Envoyer cette série, avec un mot, à un autre compte de ce hub"><span>Recommander à quelqu’un du foyer…</span></button>` : ''}
                            <button class="serie-pop-item" id="btnShare" role="menuitem"><span>Partager le lien</span></button>
                        </div>
                    </div>
                </div>
            </div>
        </div>`;

        // La grande couverture remplace celle de la carte une fois chargée :
        // sans ça, l'image disparaissait le temps de la télécharger. On garde
        // l'image déjà affichée au lieu de recopier son adresse.
        const couv = el.querySelector('.serie-cover img');
        if (arrivee && couv && !couv.complete) {
            const poser = (e) => { arrivee.replaceWith(couv); if (e.type === 'error') couv.dispatchEvent(new Event('error')); };
            couv.addEventListener('load', poser, { once: true });
            couv.addEventListener('error', poser, { once: true });
            couv.replaceWith(arrivee);
        }
        avance = null;
        window.MHCouleur?.teinter(el, couv);   // UXD-09

        // Bouton "Lire depuis le début" — attendre le chargement des chapitres
        document.getElementById('btnReadStart')?.addEventListener('click', async () => {
            if (!chapters.length) {
                MH.toast('Chargement des chapitres en cours…');
                return;
            }
            const first = [...chapters].sort((a, b) => a.chapter - b.chapter)[0];
            if (!first) return;
            window.location.href = MH.readerHref(manga.id, first.id, API.sources.current);
        });

        document.getElementById('btnResume')?.addEventListener('click', () => {
            if (progress?.chapterId) {
                window.location.href = MH.readerHref(manga.id, progress.chapterId, API.sources.current);
            }
        });

        document.getElementById('btnSources')?.addEventListener('click', () => MH.sourcesLiees.gerer({
            manga, source: favSource || API.sources.current, titre: manga.title, liees,
            surChangement: async (nouvelles) => {
                liees = nouvelles;
                await API.me.favorites().catch(() => {});   // le miroir local, où la liste des chapitres lit les liens
                renderHero();
                loadChapters();
            },
        }));
        document.getElementById('btnOuEnEtais')?.addEventListener('click', () => ouEnEtaisTu(true));
        document.getElementById('btnNextUnread')?.addEventListener('click', () => {
            if (!chapters.length) { MH.toast('Chargement des chapitres en cours…'); return; }
            const asc = [...chapters].sort((a, b) => a.chapter - b.chapter);
            const next = asc.find(c => !readChapsSet.has(c.id));
            if (!next) { MH.toast('Tous les chapitres sont lus ✓'); return; }
            window.location.href = MH.readerHref(manga.id, next.id, API.sources.current);
        });

        document.getElementById('btnFile')?.addEventListener('click', () => {
            const b = document.getElementById('btnFile');
            const dedans = window.UserData?.basculerFile?.({
                id: manga.id, source: API.sources.current,
                title: manga.title, cover: manga.coverThumb || manga.cover,
            });
            b.innerHTML = `<span>${dedans ? 'Retirer de « À lire ensuite »' : 'Mettre dans « À lire ensuite »'}</span>`;
            MH.toast?.(dedans ? 'Ajouté à « À lire ensuite »' : 'Retiré de la file');
        });

        // DEC-05 : « Pas intéressé » retire la série des propositions
        // (catalogue, recherche, accueil) ; un second geste l'y remet.
        document.getElementById('btnPasInteresse')?.addEventListener('click', () => {
            const M = window.MH.masquage;
            const src = API.sources.current;
            const avant = M.oeuvreMasquee(src, manga.id);
            if (avant) M.retablirOeuvre(src, manga.id);
            else M.masquerOeuvre({ source: src, id: manga.id, titre: manga.title });
            const b = document.getElementById('btnPasInteresse');
            b.replaceChildren(Object.assign(document.createElement('span'), { textContent: libellePasInteresse() }));
            MH.toast?.(avant ? 'De nouveau proposée' : 'Elle ne sera plus proposée');
        });

        const menus = brancherMenus(el);

        // Pas encore suivie : un clic l'ajoute (statut « En cours ») et ouvre
        // le menu pour ajuster. Déjà suivie : un clic ouvre le menu. Retirer
        // n'est plus jamais un clic accidentel sur le même bouton.
        document.getElementById('btnFavorite')?.addEventListener('click', async (e) => {
            e.stopPropagation();
            const btn = e.currentTarget;
            if (favorited) { menus.ouvrir(btn, document.getElementById('libMenu')); return; }
            if (!API.isLoggedIn()) { MH.toast('Connecte-toi pour suivre une série'); return; }
            MH.vibrer?.('succes');
            const neuve = !libStatus;
            favorited = true;
            if (neuve) libStatus = 'reading';
            renderHero();   // fait apparaître alertes, épingle, changement de source
            const b2 = document.getElementById('btnFavorite');
            const m2 = document.getElementById('libMenu');
            if (b2 && m2) menus.ouvrir(b2, m2);   // UX-10 : même chemin, donc fermable par Retour
            try {
                await ecrire(async () => {
                    await API.me.addFavorite(manga.id, { title: manga.title, cover: manga.cover || manga.coverThumb });
                    if (neuve) await API.me.setLibrary(manga.id, 'reading').catch((er) => window.MH?.err?.('serie.js', er));
                }, () => { favorited = false; if (neuve) libStatus = null; renderHero(); });
                // FEA-22 : déjà suivie sur une autre source ? On le dit tout de suite.
                if (!MH.signalerDoublonAjout(manga.title, API.sources.current, manga.id)) MH.toast('Ajoutée à ta bibliothèque');
            } catch (err) { window.MH?.err?.('serie.js', err); }
        });

        document.getElementById('btnNoter')?.addEventListener('click', () => {
            const carte = document.getElementById('ratingCard');
            if (carte && !carte.offsetParent) document.querySelector('.serie-tab[data-tab="carnet"]')?.click();
            carte?.scrollIntoView({ block: 'center' });
            carte?.querySelector('.rate-hit-full')?.focus({ preventScroll: true });
        });
        document.getElementById('btnUnfav')?.addEventListener('click', async () => {
            const ok = await MH.confirm(`Retirer « ${manga.title} » de ta bibliothèque ? Ta progression et tes chapitres lus sont conservés.`,
                { okText: 'Retirer', title: 'Retirer de la bibliothèque' });
            if (!ok) return;
            try {
                const r = await API.me.removeFavorite(manga.id);
                const statutAvant = libStatus;
                favorited = false; libStatus = null;
                renderHero();
                // UX-09 : annulable, comme le retrait en lot de la bibliothèque.
                MH.annulerRetrait(r && r.lot, 'Retirée de ta bibliothèque', () => {
                    favorited = true; libStatus = statutAvant;
                    renderHero();
                });
            } catch (err) { MH.toastErreur(err); }
        });

        // Les pastilles de statut pilotent le <select> d'origine : son
        // gestionnaire (ajout aux favoris, AniList, notation) reste le seul.
        el.querySelectorAll('.serie-status-opt').forEach(b => b.addEventListener('click', () => {
            const sel = document.getElementById('serieStatus');
            if (!sel) return;
            sel.value = b.classList.contains('on') ? '' : b.dataset.status;
            sel.dispatchEvent(new Event('change'));
        }));

        function updateFavBtn() {
            const b = document.getElementById('btnFavorite');
            if (b) { b.classList.toggle('is-in', favorited); b.innerHTML = libelleBiblio(); }
            el.querySelectorAll('.serie-status-opt').forEach(o => {
                const on = o.dataset.status === libStatus;
                o.classList.toggle('on', on);
                o.setAttribute('aria-pressed', String(on));
            });
        }

        document.getElementById('serieStatus')?.addEventListener('change', async (e) => {
            if (!API.isLoggedIn()) { MH.toast('Connecte-toi pour suivre ta lecture'); e.target.value = libStatus || ''; return; }
            const status = e.target.value, libelle = e.target.options[e.target.selectedIndex].text;
            const avant = { favorited, libStatus };
            if (status) favorited = true;
            libStatus = status || null;
            updateFavBtn();
            try {
                await ecrire(async () => {
                    if (status && !avant.favorited) await API.me.addFavorite(manga.id, { title: manga.title, cover: manga.cover || manga.coverThumb });
                    await API.me.setLibrary(manga.id, status || null);
                }, () => {
                    ({ favorited, libStatus } = avant);
                    e.target.value = libStatus || '';
                    updateFavBtn();
                });
                if (status) { try { window.AniList?.syncByTitle(manga.title, { status }); } catch (e) { window.MH?.err?.('serie.js', e); } }
                MH.toast(status ? 'Statut : ' + libelle : 'Statut retiré');
                if (status === 'completed') proposerNotation();
            } catch (err) { window.MH?.err?.('serie.js', err); }
        });

        // Audit AMEL-54 : bascule de surveillance. On ne recharge pas la fiche
        // — seul le libellé du bouton change, et un rechargement complet ferait
        // perdre l'onglet et la position de lecture en cours.

        // Audit AMEL-108 : portee par serie, memorisee pour la session comme
        // le mode global. Aucun appel reseau : c'est un etat local qui change
        // seulement ce que les autres appels ont le droit d'enregistrer.
        const btnPrive = document.getElementById('btnPrive');
        if (btnPrive) {
            const majPrive = (on) => {
                btnPrive.innerHTML = `<span>Lire en privé</span><span class="serie-pop-val">${on ? 'Activé' : ''}</span>`;
                btnPrive.setAttribute('aria-pressed', String(on));
                btnPrive.title = on
                    ? 'Cette série ne laisse aucune trace — cliquer pour réactiver le suivi'
                    : 'Lire cette série sans laisser de trace';
            };
            majPrive(!!MH.isSeriePrivee?.(manga.id));
            btnPrive.addEventListener('click', () => {
                const on = MH.toggleSeriePrivee(manga.id);
                majPrive(on);
                MH.toast(on
                    ? 'Lecture privée pour cette série — ni progression, ni activité'
                    : 'Suivi réactivé pour cette série');
            });
        }

        // Épingle : purement locale (UserData se synchronise tout seul), donc
        // aucun appel réseau et un retour immédiat.
        const btnPin = document.getElementById('btnPin');
        if (btnPin) {
            const src = API.sources.current;
            const majPin = (on) => {
                btnPin.innerHTML = `<span>Épingler sur mon profil</span><span class="serie-pop-val">${on ? 'Épinglée' : ''}</span>`;
                btnPin.setAttribute('aria-pressed', String(on));
                btnPin.title = on ? 'Retirer de la vitrine de ton profil' : 'Mettre en avant sur ton profil public';
            };
            window.UserData?.ready?.().then(() => majPin(!!UserData.isPinned(manga.id, src)));
            btnPin.addEventListener('click', () => {
                const on = UserData.togglePin(manga.id, src);
                majPin(on);
                MH.toast(on ? 'Épinglée sur ton profil' : 'Retirée de ta vitrine');
            });
        }

        document.getElementById('btnNotify')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true;
            try {
                // MAJ-03 : immédiates → groupées → en sourdine. Sans hub, pas de résumé.
                const suivant = libNotify === true ? (window.INKO_AUTONOME ? false : 'groupee') : libNotify === false;
                await API.notifications.watch(manga.id, suivant);
                libNotify = suivant;
                btn.querySelector('.serie-pop-val').textContent = libelleAlertes();
                MH.toast(suivant === 'groupee' ? 'Annoncés une fois par jour, dans le résumé' : (suivant ? 'Tu seras averti des nouveaux chapitres' : 'Série mise en sourdine'));
            } catch (err) { MH.toastErreur(err); }
            finally { btn.disabled = false; }
        });

        document.getElementById('btnDlAuto')?.addEventListener('click', async (e) => {
            const b = e.currentTarget, actif = window.MHDl.basculerSerie(manga.id);
            b.setAttribute('aria-pressed', String(actif));
            b.querySelector('.serie-pop-val').textContent = actif ? 'Activé' : 'Désactivé';
            if (!actif) { MH.toast('Téléchargement automatique désactivé'); return; }
            const r = await MH.prechauffe?.lancer({ force: true }).catch(() => null);
            MH.toast(r?.ajoutes ? `${r.ajoutes} chapitre(s) mis en file` : 'Les prochains chapitres seront gardés sur cet appareil');
        });

        document.getElementById('btnRappel')?.addEventListener('click', () => {
            const peindre = () => {
                const v = document.querySelector('#btnRappel .serie-pop-val');
                if (v) v.textContent = window.MHRappelSerie.libelle(rappelSerie);
            };
            window.MHRappelSerie.ouvrir({
                rappel: rappelSerie, titre: vue().title,
                enregistrer: async (choix) => {
                    rappelSerie = (await API.me.definirRappel(manga.id, choix)).rappel || null;
                    peindre();
                    MH.toast(`Rappel posé : ${window.MHRappelSerie.libelle(rappelSerie).toLowerCase()}`);
                },
                retirer: async () => {
                    await API.me.retirerRappel(manga.id);
                    rappelSerie = null;
                    peindre();
                    MH.toast('Rappel retiré');
                },
            });
        });

        document.getElementById('btnSaga')?.addEventListener('click', ouvrirSaga);
        document.getElementById('btnPerso')?.addEventListener('click', () => window.MHPerso.ouvrir({
            manga, perso: persoFiche, couvertures: couverturesConnues,
            enregistrer: async (f) => {
                await poserPerso(f);
                renderTab('apercu');
                MH.toast(persoFiche ? 'Fiche enregistrée' : 'Fiche de la source rétablie');
            },
        }));

        document.getElementById('btnCategory')?.addEventListener('click', async () => {
            if (!API.isLoggedIn()) { MH.toast('Connecte-toi'); return; }
            const name = await MH.prompt('Catégorie', { message: 'Laisse vide pour aucune.', value: libCategory || '', okText: 'Enregistrer' });
            if (name === null) return;
            const cat = name.trim();
            try {
                await API.me.setCategory(manga.id, { category: cat || null, title: manga.title, cover: manga.cover || manga.coverThumb, source: API.sources.current });
                libCategory = cat || null; favorited = true; updateFavBtn();
                const v = document.querySelector('#btnCategory .serie-pop-val'); if (v) v.textContent = libCategory || 'Aucune';
                MH.toast(libCategory ? 'Catégorie : ' + libCategory : 'Catégorie retirée');
            } catch (err) { MH.toastErreur(err); }
        });

        document.getElementById('btnRecommander')?.addEventListener('click', () => {
            window.MHRecommander.ouvrir({ mangaId: manga.id, source: favSource || API.sources.current, titre: vue().title, cover: manga.cover || manga.coverThumb || '' });
        });
        document.getElementById('btnShare')?.addEventListener('click', async () => {
            const url = window.location.href;
            try {
                if (navigator.share) { await navigator.share({ title: manga.title, url }); return; }
                await navigator.clipboard.writeText(url);
                MH.toast('Lien copié !');
            } catch(e) { MH.toast(url); }
        });

        document.getElementById('btnAddList')?.addEventListener('click', openListPicker);

        // SUI-03 : la fenêtre de suivi, pour chaque service connecté.
        document.getElementById('btnSuivi')?.addEventListener('click', async () => {
            let chapitre = null;
            for (const c of chapters) if (readChapsSet.has(c.id) && Number.isFinite(+c.chapter)) chapitre = Math.max(chapitre ?? 0, +c.chapter);
            let note = null;
            try { const r = await API.ratings.get(manga.id); if (r?.mine?.rating) note = Number(r.mine.rating); } catch (e) { /* sans note : notes sur 10 depuis AMEL-47 */ }
            MH.suiviFiche.ouvrir({ manga, source: API.sources.current || '', inko: { statut: libStatus || null, chapitre, note } });
        });

        // ── Suivi AniList (façon Mihon) : lie le compte au besoin puis pousse
        //    progression (dernier chapitre lu) + statut + note vers AniList ──
        const alBtn = document.getElementById('btnAniList');

        alBtn?.addEventListener('click', async () => {
            if (!window.AniList) { MH.toast('AniList indisponible'); return; }
            const label = alBtn.innerHTML;
            try {
                if (!AniList.isLinked()) {
                    alBtn.textContent = 'Redirection vers AniList…';
                    await AniList.connect();   // redirige la page ; au retour, re-cliquer synchronise
                    return;
                }
                alBtn.disabled = true;
                alBtn.textContent = 'Synchronisation…';
                let mid = await AniList.mediaId(manga.title);
                if (!mid) throw new Error('œuvre introuvable sur AniList');
                // Audit N56 : si le rattachement vient d'une correspondance
                // APPROXIMATIVE (pas de titre exact), on le fait valider une fois
                // — sinon la progression peut partir vers la mauvaise fiche sans
                // que rien ne le signale.
                const link = await AniList.getLink(manga.title);
                if (link && link.exact === false) {
                    const info = await AniList.mediaInfo(mid);
                    const name = info?.title?.romaji || info?.title?.english || ('fiche #' + mid);
                    const ok = await MH.confirm(
                        `Inko a lié cette série à « ${MH.esc(name)} » sur AniList (correspondance approximative). Est-ce la bonne fiche ?`,
                        { okText: 'Oui, c\'est elle', cancelText: 'Choisir la bonne', title: 'Rattachement AniList' });
                    if (ok) {
                        await AniList.setLink(manga.title, mid);   // confirme le lien
                    } else {
                        const chosen = await pickAniListMedia();
                        if (!chosen) { MH.toast('Synchronisation annulée'); return; }
                        mid = chosen;
                    }
                }
                let prog = null;
                for (const c of chapters) {
                    if (readChapsSet.has(c.id) && Number.isFinite(+c.chapter)) prog = Math.max(prog ?? 0, +c.chapter);
                }
                let score = null;
                try { const r = await API.ratings.get(manga.id); if (r.mine?.rating) score = r.mine.rating * 20; } catch (e) { window.MH?.err?.('serie.js', e); }
                const payload = { status: libStatus || 'reading' };
                if (prog != null) payload.progress = prog;
                if (score != null) payload.score = score;
                await AniList.syncEntry(mid, payload);
                MH.toast('Synchronisé avec AniList ✓');
            } catch (err) {
                MH.toast('AniList : ' + (err?.message || 'erreur'));
            } finally {
                alBtn.disabled = false;
                alBtn.innerHTML = label;
            }
        });
        // Clic droit sur le bouton AniList : voir / corriger le rattachement (audit N56)
        alBtn?.addEventListener('contextmenu', async (e) => {
            e.preventDefault();
            if (!window.AniList) return;
            const link = await AniList.getLink(manga.title);
            if (!link) { MH.toast('Pas encore de fiche AniList liée — lance une synchro d\'abord.'); return; }
            const info = await AniList.mediaInfo(link.id);
            const name = info?.title?.romaji || info?.title?.english || ('fiche #' + link.id);
            const keep = await MH.confirm(
                `Cette série est liée à « ${MH.esc(name)} » sur AniList${link.exact === false ? ' (correspondance approximative)' : ''}. Garder ce rattachement ?`,
                { okText: 'Garder', cancelText: 'Changer de fiche', title: 'Rattachement AniList' });
            if (!keep) await pickAniListMedia();
        });
    }

    // Sélecteur de fiche AniList (audit N56) : liste les meilleurs résultats,
    // l'utilisateur choisit, le lien est persisté pour toutes les synchros à venir.
    async function pickAniListMedia() {
        const media = await AniList.searchMedia(manga.title);
        if (!media.length) { MH.toast('Aucun résultat AniList pour ce titre'); return null; }
        const lines = media.map((m, i) => `${i + 1}. ${m.title?.romaji || m.title?.english || ('#' + m.id)}`).join('\n');
        const ans = await MH.prompt('Quelle est la bonne fiche AniList ?', {
            message: lines, placeholder: `Numéro 1-${media.length}`, okText: 'Lier' });
        const idx = parseInt(ans, 10) - 1;
        if (isNaN(idx) || idx < 0 || idx >= media.length) return null;
        await AniList.setLink(manga.title, media[idx].id);
        MH.toast(`Liée à « ${media[idx].title?.romaji || media[idx].title?.english} » ✓`);
        return media[idx].id;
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
            ...(window.MHCarnetSerie && API.isLoggedIn() ? [{ key: 'carnet', label: 'Carnet' }] : []),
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
            ? `${dispo ? 'Jusqu’au chap. ' + dispo : chapters.length + ' chapitres'} ici · ${parus} parus`
            : '';
        right.title = right.textContent ? 'Cette source ne propose pas tous les chapitres parus — « Changer de source » peut aider.' : '';
    }

    function updateTabsLabels() {
        const meta = document.getElementById('chapCountMeta');
        if (meta) meta.innerHTML = `<span class="serie-meta-icon"></span> ${chapters.length} chapitres`;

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
        if (tab === 'carnet' && window.MHCarnetSerie) {
            return window.MHCarnetSerie.rendre(main, { mangaId: manga.id, source: API.sources.current }).then((n) => {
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
                <button class="section-link" data-goto="chapitres">Voir tous →</button>
            </div>
            <div class="chapters-list" id="apercuChapsList">
                ${chapters.length ? chapters.slice(0, 5).map(c => renderChapterRow(c)).join('') : ''}
            </div>
        </div>
        <div class="chapters-block" id="couverturesBlock" hidden></div>
        <div class="chapters-block" id="tomesBlock" hidden></div>
        <details class="chapters-block edition-bloc" id="editionBlock">
            <summary class="chapters-block-title">Titres, auteurs et édition</summary>
            <div class="edition-corps"></div>
        </details>
        <div class="chapters-block" id="relationsBlock" style="display:none">
            <div class="chapters-block-header">
                <h2 class="chapters-block-title">Autour de l’œuvre</h2>
            </div>
            <div class="sim-grid"></div>
        </div>
        <div class="chapters-block" id="similarBlock" style="display:none">
            <div class="chapters-block-header">
                <div>
                    <h2 class="chapters-block-title">Tu aimeras aussi</h2>
                    <div id="similarSub" style="font-size:var(--t-s);color:var(--text3);margin-top:2px"></div>
                </div>
            </div>
            <div id="similarRow" class="sim-grid"></div>
        </div>
        <!-- Audit AMEL-102 : quand une source casse, l'utilisateur ne sait pas
             que le titre existe ailleurs — alors que la recherche sait déjà
             regrouper une œuvre entre plusieurs sources. -->
        <div class="chapters-block" id="autresSourcesBlock" style="display:none">
            <div class="chapters-block-header">
                <div>
                    <h2 class="chapters-block-title">Aussi disponible sur</h2>
                    <div style="font-size:var(--t-s);color:var(--text3);margin-top:2px">Mêmes chapitres, autre source — utile si celle-ci est indisponible</div>
                </div>
            </div>
            <div id="autresSourcesRow" style="display:flex;gap:8px;flex-wrap:wrap;padding:4px 2px 8px"></div>
        </div>
        <!-- Audit AMEL-101 : l'auteur et les tags étaient affichés sans être
             cliquables au-delà des 4 premiers genres du titre. -->
        <div class="chapters-block" id="lieesBlock" style="display:none">
            <div class="chapters-block-header">
                <h2 class="chapters-block-title">Explorer</h2>
            </div>
            <div id="lieesRow" style="display:flex;gap:8px;flex-wrap:wrap;padding:4px 2px 8px"></div>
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
        MH.charger('assets/js/serie-relations.js').then(() => window.MHRelations.rendre({
            bloc: document.getElementById('relationsBlock'), titre: manga.title, memeTitre: titleMatch, verifier: verifyExistence,
            suivies: (l) => { sagaPossible = l; monterSaga(); },
        })).catch(e => window.MH?.err?.('serie.js', e));
        MH.charger('assets/js/serie-couvertures.js').then(() => window.MHCouvertures.monter({
            bloc: document.getElementById('couverturesBlock'), manga, source: API.sources.current, choisir: choisirCouverture,
        })).catch(e => window.MH?.err?.('serie.js', e));
        monterSaga(); monterTomes();
        loadSimilar();
        chargerAutresSources();
        rendreLiees();
        loadComments().catch(e => window.MH?.err?.('serie.js', e));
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
            <a class="tag tag-link" style="padding:7px 13px;font-size:var(--t-s)"
               href="serie.html?id=${encodeURIComponent(a.id)}&source=${encodeURIComponent(a.source)}">
                ${MH.esc(a.nom)}
            </a>`).join('');
        block.style.display = '';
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
            liens.push(`<a class="tag tag-link" style="padding:7px 13px;font-size:var(--t-s)"
                href="genre.html?nom=${encodeURIComponent(t)}">${MH.esc(t)}</a>`);
        });
        if (!liens.length) return;
        row.innerHTML = liens.join('');
        block.style.display = '';
    }

    // ── Commentaires ──
    function commentTimeAgo(d) {
        const t = new Date(d).getTime();
        if (isNaN(t)) return '';
        const s = Math.floor((Date.now() - t) / 1000);
        if (s < 60) return "à l'instant";
        const m = Math.floor(s / 60); if (m < 60) return `il y a ${m} min`;
        const h = Math.floor(m / 60); if (h < 24) return `il y a ${h} h`;
        const j = Math.floor(h / 24); if (j < 30) return `il y a ${j} j`;
        return MH.date(d);
    }
    // ── Portée, spoiler, ancrage (audit AMEL-50/51/52) ───────
    // La portée par défaut est `instance` : c'est ce que faisait le code
    // jusqu'ici pour un utilisateur connecté. Un défaut plus fermé aurait
    // change le sens des commentaires deja publiés ; un défaut plus ouvert
    // aurait publié sur le web des textes écrits pour des membres.
    const PREF_PORTEE = 'comment_portee';
    const PORTEES = ['private', 'instance', 'public'];
    const PORTEE_LABEL = { private: 'Moi seul', instance: 'Membres', public: 'Public' };
    function lirePortee() {
        const v = window.Storage?.getPref(PREF_PORTEE);
        return PORTEES.includes(v) ? v : 'instance';
    }
    function ecrirePortee(v) { if (PORTEES.includes(v)) window.Storage?.setPref(PREF_PORTEE, v); }
    function chapLabel(c) {
        const num = c.chapter != null && c.chapter !== '' ? `Ch. ${c.chapter}` : '';
        const t = (c.title || '').trim();
        return [num, t && t !== num ? t : ''].filter(Boolean).join(' — ') || c.id;
    }
    // Étiquette d'un commentaire ancré : on rattache l'id au chapitre chargé
    // pour afficher un numéro plutôt qu'un slug d'URL.
    function chapLabelParId(id) {
        const c = chapitreParId(id);
        return c ? chapLabel(c) : id;
    }

    // SOC-02 : les commentaires déjà affichés, revus une fois la liste des chapitres connue.
    function redessinerCommentaires() {
        const l = document.getElementById('commentsList');
        if (l && commentItems.length) renderCommentTree(l, commentItems);
    }
    // SOC-02 : jusqu'où la personne a lu — chapitres marqués lus et reprise.
    function chapitreEnAvance(c) {
        if (!c.chapterId || readChapsSet.has(c.chapterId) || progress?.chapterId === c.chapterId) return false;
        if (!chapitresRecus) return true;   // la liste arrive : replié en attendant, redessiné ensuite
        const ch = chapitreParId(c.chapterId);
        if (!ch) return false;   // chapitre inconnu ici : rien pour juger, on montre
        const n = parseFloat(ch.chapter);
        let lu = parseFloat(progress?.chapter);
        for (const x of chapters || []) if (readChapsSet.has(x.id) && Number.isFinite(parseFloat(x.chapter))) lu = Math.max(Number.isFinite(lu) ? lu : -Infinity, parseFloat(x.chapter));
        return !(Number.isFinite(n) && Number.isFinite(lu) && n <= lu);
    }

    // Pagination par fil (audit N51) : on garde en mémoire les fils déjà chargés,
    // et « Voir les commentaires précédents » va chercher les fils plus anciens.
    const COMMENTS_PAGE = 50;
    let commentItems = [];      // commentaires chargés (racines + réponses)
    let commentHasMore = false;
    let commentTotal = 0;

    async function loadComments(opts = {}) {
        const more = !!opts.more;
        const listEl = document.getElementById('commentsList');
        const formEl = document.getElementById('commentForm');
        const countEl = document.getElementById('commentCount');
        if (!listEl) return;
        if (!more && formEl) {
            if (API.isLoggedIn()) {
                // Audit AMEL-50/51/52 : la portée, le marqueur de spoiler et
                // l'ancrage se décident À LA PUBLICATION. Reléguer ces choix
                // dans un réglage global reviendrait à ne jamais les faire —
                // ils dépendent du commentaire, pas de l'utilisateur.
                const portee = lirePortee();
                const chapsAncrables = (chapters || []).slice(0, 200);
                formEl.innerHTML = `
                    <div class="comment-compose">
                        <textarea id="commentInput" class="comment-textarea" rows="2" maxlength="1000" aria-label="Ton commentaire sur cette serie" placeholder="Partage ton avis sur ${MH.esc(manga.title || 'cette série')}…"></textarea>
                        <div class="comment-compose-opts">
                            <label class="comment-opt" title="Qui pourra lire ce commentaire">
                                <span>Visible par</span>
                                <select id="commentVis" class="champ">
                                    <option value="private"  ${portee === 'private'  ? 'selected' : ''}>Moi seul</option>
                                    <option value="instance" ${portee === 'instance' ? 'selected' : ''}>Les membres</option>
                                    <option value="public"   ${portee === 'public'   ? 'selected' : ''}>Tout le monde</option>
                                </select>
                            </label>
                            ${chapsAncrables.length ? `
                            <label class="comment-opt" title="Rattacher ce commentaire à un chapitre">
                                <span>Chapitre</span>
                                <select id="commentChap">
                                    <option value="">Toute la série</option>
                                    ${chapsAncrables.map(c => `<option value="${MH.esc(c.id)}">${MH.esc(chapLabel(c))}</option>`).join('')}
                                </select>
                            </label>` : ''}
                            <label class="comment-opt comment-opt-check" title="Masquer le texte derrière un avertissement">
                                <input type="checkbox" id="commentSpoiler"> <span>Spoiler</span>
                            </label>
                        </div>
                        <div class="comment-compose-foot">
                            <span class="comment-len" id="commentLen">0 / 1000</span>
                            <button class="btn btn-primary btn-sm" id="commentSend">Publier</button>
                        </div>
                    </div>`;
                const ta = formEl.querySelector('#commentInput');
                const len = formEl.querySelector('#commentLen');
                ta.addEventListener('input', () => { len.textContent = `${ta.value.length} / 1000`; });
                // La portée est le seul des trois choix qui relève d'une
                // habitude : on la retient, pas le spoiler ni le chapitre.
                formEl.querySelector('#commentVis')?.addEventListener('change', e => ecrirePortee(e.target.value));
                // Pré-sélectionne le chapitre en cours de lecture : c'est
                // presque toujours celui dont on veut parler.
                const selChap = formEl.querySelector('#commentChap');
                const enCours = progress?.chapterId;
                if (selChap && enCours && [...selChap.options].some(o => o.value === enCours)) selChap.value = enCours;
                const send = async () => {
                    const text = ta.value.trim();
                    if (!text) return;
                    const btn = formEl.querySelector('#commentSend');
                    btn.disabled = true;
                    try {
                        await API.comments.add(manga.id, {
                            text,
                            visibility: formEl.querySelector('#commentVis')?.value || 'instance',
                            chapterId: selChap?.value || null,
                            spoiler: !!formEl.querySelector('#commentSpoiler')?.checked,
                        });
                        ta.value = ''; len.textContent = '0 / 1000';
                        const sp = formEl.querySelector('#commentSpoiler'); if (sp) sp.checked = false;
                        await loadComments();
                        MH.toast?.('Commentaire publié');
                    } catch (e) { MH.toast?.('Erreur : ' + e.message); }
                    finally { btn.disabled = false; }
                };
                formEl.querySelector('#commentSend').addEventListener('click', send);
                ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
            } else {
                formEl.innerHTML = `<div class="comment-login-hint">Connecte-toi pour laisser un commentaire.</div>`;
            }
        }
        const rootsLoaded = commentItems.filter(c => !c.parentId).length;
        let res;
        try {
            res = more
                ? await API.comments.list(manga.id, { limit: COMMENTS_PAGE, offset: rootsLoaded })
                // rafraîchissement : on recharge autant de fils qu'affichés pour ne pas rétrécir la vue
                : await API.comments.list(manga.id, { limit: Math.max(COMMENTS_PAGE, rootsLoaded) });
        } catch (e) { res = { items: [], total: 0, hasMore: false }; }
        // Tolère l'ancien format tableau (réponse encore en cache Service Worker)
        const items = Array.isArray(res) ? res : (res.items || []);
        commentHasMore = Array.isArray(res) ? false : !!res.hasMore;
        commentTotal   = Array.isArray(res) ? items.length : (res.total || 0);
        if (more) {
            const seen = new Set(commentItems.map(c => c.id));
            commentItems = commentItems.concat(items.filter(c => !seen.has(c.id)));
        } else {
            commentItems = items;
        }
        if (countEl) countEl.textContent = commentTotal ? `· ${commentTotal}` : '';
        if (!commentItems.length) {
            MH.poserEtatVide(listEl, {
                titre: 'Aucun commentaire', densite: 'compact',
                texte: 'Sois le premier à donner ton avis.',
            });
            return;
        }
        renderCommentTree(listEl, commentItems);
    }

    // Transforme @username en lien vers le profil public (sur texte déjà échappé)
    function linkifyMentions(escapedText) {
        return escapedText.replace(/@([A-Za-z0-9_]{2,50})/g,
            '<a href="u.html?u=$1" class="comment-user" style="font-weight:600">@$1</a>');
    }

    function renderCommentTree(listEl, comments) {
        const me      = API.user || {};
        const myName  = me.username;
        const isAdmin = me.role === 'admin';
        const loggedIn = API.isLoggedIn();

        // Regroupe chaque commentaire sous son ancêtre racine (2 niveaux visuels)
        const byId = new Map(comments.map(c => [c.id, c]));
        const rootOf = (c) => { let cur = c, guard = 0; while (cur.parentId && byId.get(cur.parentId) && guard++ < 50) cur = byId.get(cur.parentId); return cur; };
        const roots = comments.filter(c => !c.parentId);
        const repliesByRoot = new Map();
        comments.filter(c => c.parentId).forEach(c => {
            const r = rootOf(c).id;
            (repliesByRoot.get(r) || repliesByRoot.set(r, []).get(r)).push(c);
        });
        roots.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)); // récents en haut

        // SOC-02 : un commentaire rattaché à un chapitre que l'on n'a pas encore
        // atteint reste replié, même sans marque de spoiler — ses réponses aussi.
        const voiles = new Set(roots.filter(r => r.user !== myName && chapitreEnAvance(r)).map(r => r.id));

        const one = (c, isReply, enAvance = false) => {
            const canDel = loggedIn && (c.user === myName || isAdmin);
            const flagged = isAdmin && c.reports > 0 ? `<span title="${c.reports} signalement(s)" style="color:#ef4444;font-size:var(--t-xs)">⚑ ${c.reports}</span>` : '';
            // Audit AMEL-50 : la portée n'est affichée que quand elle s'écarte
            // du défaut — signaler « membres » sur chaque commentaire serait du
            // bruit, signaler « privé » ou « public » est une information.
            const badgePortee = c.visibility && c.visibility !== 'instance'
                ? `<span class="comment-vis comment-vis-${c.visibility}">${PORTEE_LABEL[c.visibility] || c.visibility}</span>` : '';
            // Audit AMEL-52 : sans étiquette, un commentaire sur le chapitre 3
            // et un sur le 300 se ressemblent — et le second gâche le premier.
            const badgeChap = c.chapterId
                ? `<a class="comment-chap" href="${MH.esc(MH.readerHref(manga.id, c.chapterId, API.sources.current))}">${MH.esc(chapLabelParId(c.chapterId))}</a>` : '';
            // Audit AMEL-51 : masqué par défaut, révélé au clic. Le texte reste
            // dans le DOM (il est déjà arrivé du serveur) mais n'est pas
            // lisible : c'est un avertissement, pas un contrôle d'accès.
            const corps = linkifyMentions(MH.esc(c.text || ''));
            const voile = enAvance
                ? (isReply ? 'Réponse à un commentaire sur un chapitre que tu n’as pas encore lu — afficher' : `Sur ${chapLabelParId(c.chapterId)}, que tu n’as pas encore lu — afficher`)
                : c.spoiler ? 'Spoiler — cliquer pour afficher' : '';
            const texte = voile
                ? `<div class="comment-text comment-spoiler${enAvance ? ' comment-avance' : ''}" data-spoiler="${c.id}" role="button" tabindex="0"
                        aria-label="${MH.esc(enAvance ? 'Commentaire masqué : chapitre pas encore lu — afficher' : 'Spoiler masqué — afficher')}"><span class="comment-spoiler-veil">${MH.esc(voile)}</span><span class="comment-spoiler-body">${corps}</span></div>`
                : `<div class="comment-text">${corps}</div>`;
            return `
            <div class="comment-item" id="comment-${c.id}" data-cid="${c.id}" style="${isReply ? 'margin-left:42px;' : ''}">
                <div class="comment-avatar">${MH.esc((c.user || '?').slice(0, 1).toUpperCase())}</div>
                <div class="comment-body">
                    <div class="comment-head">
                        <a class="comment-user" href="u.html?u=${encodeURIComponent(c.user || '')}">${MH.esc(c.user || 'Anonyme')}</a>
                        <span class="comment-date">${commentTimeAgo(c.createdAt)}</span>
                        ${badgeChap}${badgePortee}${flagged}
                    </div>
                    ${texte}
                    <div class="comment-actions" style="display:flex;gap:14px;margin-top:5px;font-size:var(--t-xs);color:var(--text3)">
                        ${loggedIn ? `<button type="button" data-reply="${c.id}" data-replyuser="${MH.esc(c.user || '')}" class="comment-act" style="background:none;border:none;color:var(--text3);cursor:pointer;padding:0">Répondre</button>` : ''}
                        ${loggedIn && c.user !== myName ? `<button type="button" data-report="${c.id}" class="comment-act" style="background:none;border:none;color:var(--text3);cursor:pointer;padding:0">Signaler</button>` : ''}
                        ${canDel ? `<button type="button" data-del="${c.id}" class="comment-act" style="background:none;border:none;color:#ef4444;cursor:pointer;padding:0">Supprimer</button>` : ''}
                    </div>
                    <div class="comment-replybox" data-replybox="${c.id}"></div>
                </div>
            </div>`;
        };

        listEl.innerHTML = roots.map(r => {
            const replies = (repliesByRoot.get(r.id) || []).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
            const enAvance = voiles.has(r.id);
            return one(r, false, enAvance) + replies.map(rep => one(rep, true, enAvance)).join('');
        }).join('');

        if (commentHasMore) {
            const moreBtn = document.createElement('button');
            moreBtn.type = 'button';
            moreBtn.className = 'btn btn-sm';
            moreBtn.style.cssText = 'display:block;margin:12px auto 0';
            moreBtn.textContent = 'Voir les commentaires précédents';
            moreBtn.onclick = () => { moreBtn.disabled = true; loadComments({ more: true }); };
            listEl.appendChild(moreBtn);
        }

        // Interactions (handler unique, ré-assigné à chaque rendu)
        listEl.onclick = async (e) => {
            const spoil     = e.target.closest('[data-spoiler]');
            const replyBtn  = e.target.closest('[data-reply]');
            const reportBtn = e.target.closest('[data-report]');
            const delBtn    = e.target.closest('[data-del]');
            // Le dévoilement passe avant : un lien @mention à l'intérieur d'un
            // spoiler ne doit pas être cliquable tant qu'il est masqué.
            if (spoil && !spoil.classList.contains('revealed')) {
                e.preventDefault(); spoil.classList.add('revealed');
                spoil.setAttribute('aria-label', 'Spoiler affiché'); return;
            }
            if (replyBtn)  return openReplyBox(replyBtn.dataset.reply, replyBtn.dataset.replyuser);
            if (reportBtn) return reportComment(reportBtn.dataset.report);
            if (delBtn)    return deleteComment(delBtn.dataset.del);
        };
        // Accessible au clavier : le voile est un `role=button`, il doit
        // répondre à Entrée et Espace comme n'importe quel bouton.
        listEl.onkeydown = (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const spoil = e.target.closest('[data-spoiler]');
            if (!spoil || spoil.classList.contains('revealed')) return;
            e.preventDefault(); spoil.classList.add('revealed');
            spoil.setAttribute('aria-label', 'Spoiler affiché');
        };
    }

    function openReplyBox(parentId, replyUser) {
        const box = document.querySelector(`[data-replybox="${parentId}"]`);
        if (!box) return;
        if (box.dataset.open) { box.innerHTML = ''; box.dataset.open = ''; return; }
        box.dataset.open = '1';
        box.innerHTML = `
            <div style="margin-top:8px">
                <textarea class="comment-textarea" rows="2" maxlength="1000" aria-label="Ta réponse" placeholder="Répondre à @${MH.esc(replyUser)}…"></textarea>
                <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;align-items:center">
                    <label class="comment-opt comment-opt-check" style="margin-right:auto">
                        <input type="checkbox" data-replyspoiler="${parentId}"> <span>Spoiler</span>
                    </label>
                    <button class="btn btn-ghost btn-sm" data-replycancel="${parentId}">Annuler</button>
                    <button class="btn btn-primary btn-sm" data-replysend="${parentId}">Répondre</button>
                </div>
            </div>`;
        // Audit S3 : le préfixe « @pseudo » est posé via .value (DOM), jamais
        // interpolé dans le HTML — un pseudo contenant </textarea> cassait le
        // parsing RCDATA et injectait un élément réel (XSS stocké).
        const ta = box.querySelector('textarea');
        ta.value = `@${replyUser} `;
        ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
        box.querySelector('[data-replycancel]').onclick = () => { box.innerHTML = ''; box.dataset.open = ''; };
        box.querySelector('[data-replysend]').onclick = async (ev) => {
            const text = ta.value.trim(); if (!text) return;
            ev.target.disabled = true;
            // La portée n'est pas proposée ici : le serveur ramène de toute
            // façon la réponse à celle du parent (on ne peut pas rendre plus
            // visible un fil en y répondant). Proposer un choix sans effet
            // serait pire que de ne rien proposer.
            const spoiler = !!box.querySelector('[data-replyspoiler]')?.checked;
            try { await API.comments.reply(manga.id, +parentId, text, { spoiler }); await loadComments(); MH.toast?.('Réponse publiée'); }
            catch (e2) { MH.toast?.('Erreur : ' + e2.message); ev.target.disabled = false; }
        };
    }

    async function reportComment(id) {
        const reason = await MH.prompt('Signaler ce commentaire', { message: 'Raison (optionnel)', placeholder: 'Spam, spoiler…', okText: 'Signaler' });
        if (reason === null) return; // annulé
        try { await API.comments.report(+id, reason || ''); MH.toast?.('Commentaire signalé. Merci.'); }
        catch (e) { MH.toast?.('Erreur : ' + e.message); }
    }

    async function deleteComment(id) {
        if (!await MH.confirm('Supprimer ce commentaire ?', { danger: true, okText: 'Supprimer' })) return;
        try { await API.comments.remove(+id); await loadComments(); MH.toast?.('Commentaire supprimé'); }
        catch (e) { MH.toast?.('Erreur : ' + e.message); }
    }

    // ── Similaires (AniList) — refonte audit §12 (v2) ──
    // Chaque suggestion est cliquable DÈS LE DÉPART (vers la recherche améliorée,
    // qui dédoublonne par titre et affiche des vrais résultats) : jamais de carte
    // morte « pas sur tes sources ». En arrière-plan on cherche la correspondance
    // sur les sources installées (comparaison souple) et, si trouvée, on fait
    // pointer la carte directement sur la fiche + un badge « ✓ source ».
    let similarItems = null;   // null = pas encore chargé
    function normTitle(t) {
        return (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
    }
    // Comparaison souple : égalité normalisée, ou l'un contient l'autre (sous-titres,
    // éditions, saisons) — plus tolérant que l'égalité stricte qui ne matchait presque rien.
    function titleMatch(a, b) {
        const na = normTitle(a), nb = normTitle(b);
        if (!na || !nb) return false;
        if (na === nb) return true;
        if (na.length >= 5 && nb.length >= 5 && (na.includes(nb) || nb.includes(na))) return true;
        return false;
    }
    async function loadSimilar() {
        const block = document.getElementById('similarBlock');
        const row = document.getElementById('similarRow');
        const sub = document.getElementById('similarSub');
        if (!block || !row || !manga?.title) return;
        if (similarItems === null) {
            try { similarItems = (await API.art.similar(manga.title)).items || []; }
            catch (e) { similarItems = []; }
        }
        if (!similarItems.length) return;   // rien de pertinent : on ne montre pas un bloc vide
        // Même règle que l'accueil : le contenu adulte n'est pas suggéré tant
        // qu'il n'est pas autorisé dans les Paramètres.
        // DEC-05 : ni les genres masqués.
        const items = similarItems.filter((m) => (MH.nsfwAllowed() || !MH.isAdultManga(m)) && !MH.masquage?.masque(m, 'anilist')).slice(0, 12);
        if (!items.length) return;
        if (sub) sub.textContent = `Parce que tu lis « ${manga.title} »`;

        row.innerHTML = items.map((m, i) => `
            <a class="sim-card" data-idx="${i}" href="recherche.html?q=${encodeURIComponent(m.title)}">
                <div class="sim-vignette">
                    <img src="${MH.esc(MH.proxify(m.cover || ''))}" alt="" loading="lazy" data-repli="cacher">
                </div>
                <div class="sim-nom">${MH.esc(m.title)}</div>
                <div class="sim-badge" data-badge="${i}"></div>
            </a>`).join('');
        block.style.display = '';

        // La vérification interroge toutes les sources pour chaque carte : on
        // ne la lance que si le bloc est réellement vu, et en priorité basse
        // (le serveur fait passer le lecteur devant).
        if ('IntersectionObserver' in window) {
            const io = new IntersectionObserver((es) => {
                if (!es.some(e => e.isIntersecting)) return;
                io.disconnect();
                verifyExistence(items, row);
            }, { rootMargin: '200px' });
            io.observe(block);
        } else verifyExistence(items, row);
    }

    // Recherche silencieuse : si une correspondance existe sur une source installée,
    // on surclasse la carte en lien direct vers la fiche. Jamais de rétrogradation.
    async function verifyExistence(items, row) {
        let next = 0;
        const CONC = 2;
        const worker = async () => {
            while (next < items.length) {
                const i = next++;
                const card = row.querySelector(`.sim-card[data-idx="${i}"]`);
                if (!card) continue;
                try {
                    const data = await API.mangas.searchAll(items[i].title, 12, { fond: true });
                    for (const g of (data.groups || [])) {
                        if (g.error || !g.items) continue;
                        const hit = g.items.find(m => titleMatch(items[i].title, m.title));
                        if (hit) { upgradeSimCard(card, { source: g.source, sourceName: g.sourceName, id: hit.id }); break; }
                    }
                } catch (e) { /* la carte garde son lien de recherche : toujours utile */ }
            }
        };
        await Promise.all(Array.from({ length: Math.min(CONC, items.length) }, worker));
    }

    function upgradeSimCard(card, match) {
        card.setAttribute('href', `serie.html?id=${encodeURIComponent(match.id)}&source=${encodeURIComponent(match.source)}`);
        const badge = card.querySelector('.sim-badge');
        if (badge) { badge.style.display = ''; badge.textContent = '✓ ' + (match.sourceName || match.source); }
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

    // DS-07 : la source ne sert aucun chapitre. Le dire, et mener ailleurs :
    // la même série est souvent sur une autre source.
    function videChapitres() {
        const boite = document.createElement('div');
        boite.append(MH.etatVide({
            titre: 'Aucun chapitre sur cette source',
            texte: chapitresAilleurs ? '' : 'Elle ne répond peut-être plus, ou ne publie pas cette série dans ta langue de lecture.',
            densite: 'compact', niveau: 3,
            actions: [
                { libelle: 'Chercher ce titre ailleurs', href: 'recherche.html?q=' + encodeURIComponent(manga?.title || '') },
                { libelle: 'Réessayer', onClick: () => loadChapters() },
            ],
        }));
        if (!chapitresAilleurs) secourir(boite, { id: manga.id, source: API.sources.current, titre: manga.title });
        return boite;
    }

    // ── Équipe de traduction (FIC-03) ──
    // Montré seulement quand la source nomme au moins deux équipes : avec une
    // seule, il n'y a rien à choisir.
    function blocEquipe() {
        const liste = window.MH.equipes.lister(chapitresBruts);
        if (liste.length < 2) return '';
        const pref = window.MH.equipes.lire(API.sources.current, manga.id) || { equipe: '', masquer: false };
        return MH.html`<select id="chapEquipeChoix" class="chap-sort-btn" title="Équipe de traduction préférée" aria-label="Équipe de traduction préférée">
                <option value="">Toutes les équipes</option>
                ${liste.map((e) => MH.html`<option value="${e.nom}" ${pref.equipe === e.nom && 'selected'}>${e.nom} · ${e.chapitres}</option>`)}
            </select>
            ${pref.equipe ? MH.html`<label class="chap-equipe-seule"><input type="checkbox" id="chapEquipeSeule" ${pref.masquer && 'checked'}> Masquer les autres</label>` : ''}`;
    }
    function brancherEquipe(el) {
        const choix = el.querySelector('#chapEquipeChoix');
        const seule = el.querySelector('#chapEquipeSeule');
        if (!choix) return;
        const changer = () => {
            window.MH.equipes.ecrire(API.sources.current, manga.id, { equipe: choix.value, masquer: !!choix.value && !!seule?.checked });
            chapters = appliquerEquipe();
            renderTab('chapitres');
            renderSidebar();
            updateTabsLabels();
        };
        // La liste est redessinée : le focus revient sur le contrôle touché.
        choix.addEventListener('change', () => { changer(); document.getElementById('chapEquipeChoix')?.focus(); });
        seule?.addEventListener('change', () => { changer(); document.getElementById('chapEquipeSeule')?.focus(); });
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

    let chapSautId = null;   // FIC-06 : chapitre où mène le dernier numéro tapé
    function renderChapterRow(c) {
        const isRead = readChapsSet.has(c.id);
        const isBm = window.UserData?.hasBookmark?.(manga.id, c.id);
        return `
        <a href="${MH.readerHref(manga.id, c.id, API.sources.current)}" data-chap="${MH.esc(c.id)}" class="chapter-row${isRead ? ' chapter-row--read' : ''}${c.id === chapSautId ? ' chapter-row--saut' : ''}">
            <div class="chapter-num">${MH.unitLabel(API.sources.current, { short: true })} ${c.chapter}</div>
            <div class="chapter-title-text">${MH.esc(titreUtile(c))}</div>
            <div class="chapter-meta">
                <span class="chapter-date" title="${c.publishedAt ? MH.fullDate(c.publishedAt) : ''}">${c.publishedAt ? MH.relTime(c.publishedAt) : ''}</span>
                <span class="chapter-time">${c.pages ? c.pages + ' p.' : ''}</span>
                <span class="chapter-time">${(c.lang || '').toUpperCase()}</span>
                ${c.source ? `<span class="chapter-time chapter-equipe" title="Lu sur une autre source de la série">${MH.esc(MH.sourceName(c.source))}</span>`
        : c.scanlator ? `<span class="chapter-time chapter-equipe" title="Équipe de traduction">${MH.esc(c.scanlator)}</span>` : ''}
                ${window.MH.equipes.versionsDe(c).length > 1 ? `<button type="button" class="chapter-versions" data-versions="${MH.esc(c.id)}" aria-haspopup="menu" aria-label="${window.MH.equipes.versionsDe(c).length} versions" title="Choisir une autre version de ce chapitre">${MH.icon('copy', 12)}${window.MH.equipes.versionsDe(c).length}</button>` : ''}
                <button class="chapter-bm${isBm ? ' on' : ''}" title="${isBm ? 'Retirer le signet' : 'Ajouter un signet'}"
                    data-bm="${MH.esc(c.id)}" data-bmnum="${MH.esc(c.chapter)}" data-bmtitle="${MH.esc(c.title || '')}">${MH.icon('bookmark', 14)}</button>
                <button class="chapter-read-dot ${isRead ? 'is-read' : ''}" title="${isRead ? 'Lu — clic pour marquer non lu' : 'Non lu — clic pour marquer lu'}"
                    data-read="${MH.esc(c.id)}" data-readnum="${MH.esc(c.chapter)}"></button>
            </div>
        </a>`;
    }

    // Handler délégué unique pour les signets de chapitre
    let _bmBound = false;
    function bindBookmarkHandler() {
        if (_bmBound) return; _bmBound = true;
        document.addEventListener('click', (e) => {
            const btn = e.target.closest('.chapter-bm');
            if (!btn) return;
            e.preventDefault(); e.stopPropagation();
            const chapterId = btn.dataset.bm;
            const exists = window.UserData?.hasBookmark?.(manga.id, chapterId);
            if (exists) {
                UserData.removeBookmark(manga.id, chapterId);
                btn.classList.remove('on'); btn.title = 'Ajouter un signet';
                MH.toast?.('Signet retiré');
            } else {
                UserData.addBookmark({
                    mangaId: manga.id, source: API.sources.current,
                    title: manga.title, cover: manga.cover || manga.coverThumb,
                    chapterId, chapterNum: btn.dataset.bmnum, label: btn.dataset.bmtitle,
                });
                btn.classList.add('on'); btn.title = 'Retirer le signet';
                MH.toast?.('Signet ajouté — retrouvé dans ta bibliothèque');
            }
        });
    }

    // FIC-04 : les autres exemplaires du chapitre, à un clic de la rangée.
    let _versionsBound = false;
    function bindVersions() {
        if (_versionsBound) return; _versionsBound = true;
        document.addEventListener('click', async (e) => {
            const b = e.target.closest('.chapter-versions'), c = b && !b.closest('.en-selection') && chapitreParId(b.dataset.versions);
            if (!c) return;
            e.preventDefault(); e.stopPropagation();
            const r = b.getBoundingClientRect();
            try { await MH.charger('assets/js/menu-contexte.js'); } catch (err) { MH.err('serie.js', err); return; }
            MH.menuContexte({
                titre: `Chapitre ${c.chapter}`, x: r.left, y: r.bottom + 4, declencheur: b,
                entrees: window.MH.equipes.versionsDe(c).map((v) => ({
                    ico: v.id === c.id ? 'check' : 'book',
                    libelle: [(v.lang || '').toUpperCase(), v.source && MH.sourceName(v.source), v.scanlator || (v.title && v.title !== c.title ? v.title : ''), v.publishedAt ? MH.relTime(v.publishedAt) : ''].filter(Boolean).join(' · ') || 'Autre version',
                    act: () => { window.location.href = MH.readerHref(manga.id, v.id, API.sources.current); },
                })),
            });
        });
    }

    // Handler délégué : marquer un chapitre lu / non lu en un clic
    let _readBound = false;
    function bindReadToggle() {
        if (_readBound) return; _readBound = true;
        document.addEventListener('click', async (e) => {
            const btn = e.target.closest('.chapter-read-dot[data-read]');
            if (!btn) return;
            e.preventDefault(); e.stopPropagation();
            if (!API.isLoggedIn()) { MH.toast?.('Connecte-toi pour suivre ta lecture'); return; }
            const chapterId = btn.dataset.read;
            const willRead = !readChapsSet.has(chapterId);
            // MAJ optimiste de l'UI
            const chap = chapitreParId(chapterId) || { id: chapterId };
            marquerLu(chap, willRead);
            btn.classList.toggle('is-read', willRead);
            btn.title = willRead ? 'Lu — clic pour marquer non lu' : 'Non lu — clic pour marquer lu';
            btn.closest('.chapter-row')?.classList.toggle('chapter-row--read', willRead);
            renderSidebar();
            try {
                if (!willRead && chap.versions) await API.me.unmarkChaptersBulk(manga.id, window.MH.equipes.idsDe(chap));
                else await API.me.markChapter({ mangaId: manga.id, chapterId, chapter: btn.dataset.readnum, read: willRead });
            } catch (err) {
                // rollback
                marquerLu(chap, !willRead);
                btn.classList.toggle('is-read', !willRead);
                renderSidebar();
                MH.toast?.('Erreur : ' + err.message);
            }
        });
    }

    // ── CHAPITRES ──
    function renderChapitres(el) {
        bindBookmarkHandler();
        bindReadToggle();
        bindVersions();
        if (!chapters.length) {
            el.innerHTML = `
            <div class="chapters-block">
                <div class="chapters-block-header"><h2 class="chapters-block-title">Tous les chapitres</h2></div>
                <div class="chapters-list" id="chapsList">
                </div>
            </div>`;
            if (chapitresRecus) el.querySelector('#chapsList').replaceChildren(videChapitres());
            else MH.squelette('chapsList', { n: 8, type: 'rang' });
            return;
        }

        // Repris des preferences (audit AMEL-98). Une valeur inconnue —
        // preference ecrite par une version anterieure — retombe sur 'all'
        // plutot que de filtrer sur rien.
        const filtreEnregistre = window.Storage?.getPref(PREF_FILTRE);
        let readFilter = ['all', 'unread', 'read', 'signets', 'telecharges'].includes(filtreEnregistre) ? filtreEnregistre : 'all';
        el.innerHTML = `
        <div class="chapters-block">
            <div class="chapters-block-header">
                <h2 class="chapters-block-title">Tous les chapitres · <span id="chapCount">${chapters.length}</span></h2>
                <div class="chapters-controls">
                    <input type="search" id="chapSearch" class="chap-search-input" placeholder="Chercher, ou n° + Entrée" enterkeyhint="go" aria-label="Chercher un chapitre ; un numéro suivi d’Entrée y mène" aria-describedby="chapSautInfo">
                    <button class="chap-sort-btn" id="chapSortBtn" title="Inverser l’ordre">${chapSortAsc ? '↑ Ancien' : '↓ Récent'}</button>
                    <button class="chap-sort-btn ic-btn" id="chapSelect" aria-pressed="false" title="Choisir plusieurs chapitres (Maj pour une plage)">${MH.icon('coches', 14)}<span class="chap-mot">Sélectionner</span></button>
                    <!-- Ce qu'on fait de temps en temps : dans un menu, plus en
                         pastilles sur trois rangées. -->
                    <div class="chap-plus" data-pop-wrap>
                        <button class="chap-sort-btn chap-plus-btn" id="chapPlus" aria-haspopup="menu" aria-expanded="false" aria-label="Autres actions sur les chapitres">${MH.icon('points', 16)}</button>
                        <div class="serie-pop serie-pop--right" id="chapPlusMenu" role="menu" aria-label="Autres actions sur les chapitres" hidden>
                            <button class="serie-pop-item" role="menuitem" id="chapCheckNew">Vérifier les chapitres</button>
                            <button class="serie-pop-item" role="menuitem" id="chapMarkAll">Tout marquer comme lu</button>
                            <button class="serie-pop-item" role="menuitem" id="chapDlRange">Télécharger…</button>
                            <button class="serie-pop-item" role="menuitem" id="chapRandom">Un chapitre au hasard</button>
                            <button class="serie-pop-item" role="menuitemcheckbox" id="chapParTome" aria-checked="true" hidden>Ranger par tomes</button>
                        </div>
                    </div>
                </div>
            </div>
            <p class="chap-verif" id="chapVerif" aria-live="polite" hidden></p>
            <p class="chap-verif" id="chapSautInfo" aria-live="polite"></p>
            <div class="chap-filters" id="chapFilters">
                <button class="chap-filter ${readFilter === 'all' ? 'on' : ''}" data-rf="all">Tous</button>
                <button class="chap-filter ${readFilter === 'unread' ? 'on' : ''}" data-rf="unread">Non lus</button>
                <button class="chap-filter ${readFilter === 'read' ? 'on' : ''}" data-rf="read">Lus</button>
                <button class="chap-filter ${readFilter === 'signets' ? 'on' : ''}" data-rf="signets">Avec signet</button>
                <button class="chap-filter ${readFilter === 'telecharges' ? 'on' : ''}" data-rf="telecharges">Téléchargés</button>
                <select id="chapLang" class="chap-sort-btn" title="Langue des chapitres" aria-label="Langue des chapitres">
                    ${[['fr,en','Toutes les langues'],['fr','Français'],['en','Anglais'],['fr,en,ja','+ 日本語']].map(([v,l]) =>
                        `<option value="${v}" ${(window.Storage?.getPref('readingLang')||'fr,en')===v?'selected':''}>${l}</option>`).join('')}
                </select>
                ${MH.html`${blocEquipe()}`}
            </div>
            ${noteRelais()}
            <p class="chap-manquants" id="chapManquants" hidden></p>
            <div class="chapters-list" id="chapsList"></div>
            ${noteAilleurs()}
        </div>`;

        brancherEquipe(el);
        const menuPlus = el.querySelector('#chapPlusMenu'), menus = brancherMenus(el);
        el.querySelector('#chapPlus').addEventListener('click', (e) => { e.stopPropagation(); menus.ouvrir(e.currentTarget, menuPlus); });
        menuPlus.addEventListener('click', () => menus.fermerTout());
        const input   = el.querySelector('#chapSearch');
        const sortBtn = el.querySelector('#chapSortBtn');
        const markAll = el.querySelector('#chapMarkAll');
        const randBtn = el.querySelector('#chapRandom');

        // Langue des chapitres (issue #3) : choisir FR / EN / toutes sur les
        // sources multilingues. Persiste readingLang puis recharge la liste.
        el.querySelector('#chapLang')?.addEventListener('change', (e) => {
            window.Storage?.setPref('readingLang', e.target.value);
            if (API.isLoggedIn()) API.me.saveSettings?.({ readingLang: e.target.value }).catch(() => {});
            MH.toast('Langue : ' + e.target.options[e.target.selectedIndex].text.replace(/^[^\s]+\s/, ''));
            chapters = [];
            renderTab('chapitres');   // spinner
            loadChapters();           // recharge avec la nouvelle langue
        });

        // §15.4-4 : vérification de CETTE série seulement (pas de cooldown côté serveur)
        // FIC-07 : le résultat reste écrit sous l'en-tête, avec sa date, au
        // lieu de passer dans un toast qu'on n'a pas forcément vu.
        const cleVerif = 'inko_verif:' + (favSource || API.sources.current || '') + ':' + manga.id;
        const peindreVerif = () => {
            const p = el.querySelector('#chapVerif');
            if (!p) return;
            let local = null;
            try { local = JSON.parse(localStorage.getItem(cleVerif) || 'null'); } catch (e) { local = null; }
            const l = ligneVerif(favCheckedAt, local);
            p.hidden = !l;
            if (!l) return;
            p.textContent = l.texte;
            p.classList.toggle('ko', l.ko);
            p.title = MH.fullDate ? MH.fullDate(l.at) : '';
        };
        peindreVerif();
        el.querySelector('#chapCheckNew')?.addEventListener('click', async (e) => {
            if (!API.isLoggedIn()) { MH.toast('Connecte-toi pour vérifier tes séries'); return; }
            const b = e.currentTarget; b.disabled = true;
            // Le menu s'est refermé : l'attente se lit là où viendra le résultat.
            const p = el.querySelector('#chapVerif');
            p.hidden = false; p.classList.remove('ko'); p.textContent = 'Vérification…';
            let resultat = null;
            try {
                const d = await API.me.updates({ manga: manga.id, lang: window.Storage?.getPref('readingLang') || 'fr,en' });
                const u = (d.updates || [])[0];
                const f = (d.failures || [])[0];
                if (f) resultat = { ko: true, texte: 'échec : ' + (f.error || 'source en échec') };
                else if (u?.hasNew) resultat = { ko: false, texte: `nouveau chapitre, dernier : Ch. ${u.latest?.chapter}` };
                else if (u) resultat = { ko: false, texte: u.unreadCount > 0 ? `${u.unreadCount} chapitre(s) non lu(s)` : 'série à jour' };
                else MH.toast('Ajoute la série en favori pour la suivre');
            } catch (err) {
                MH.toastErreur(err);
                resultat = { ko: true, texte: 'échec : ' + (err.network ? 'pas de réseau' : (err.data && err.data.error) || err.message) };
            }
            finally { b.disabled = false; }
            if (!resultat) { peindreVerif(); return; }
            const majuscule = resultat.texte.charAt(0).toUpperCase() + resultat.texte.slice(1);
            MH.toast(resultat.ko ? 'Vérification impossible : ' + resultat.texte.replace(/^échec : /, '') : majuscule);
            if (!resultat.ko) favCheckedAt = new Date().toISOString();
            try { localStorage.setItem(cleVerif, JSON.stringify({ at: Date.now(), ...resultat })); } catch (er) { /* stockage plein */ }
            peindreVerif();
        });
        const list    = el.querySelector('#chapsList');
        const countEl = el.querySelector('#chapCount');

        el.querySelector('#chapDlRange')?.addEventListener('click', telechargerPlage);

        el.querySelectorAll('.chap-filter').forEach(b => b.addEventListener('click', () => {
            readFilter = b.dataset.rf;
            window.Storage?.setPref(PREF_FILTRE, readFilter);   // audit AMEL-98
            el.querySelectorAll('.chap-filter').forEach(x => x.classList.toggle('on', x === b));
            render();
        }));

        if (randBtn) randBtn.addEventListener('click', () => {
            if (!chapters.length) return;
            const c = chapters[Math.floor(Math.random() * chapters.length)];
            window.location.href = MH.readerHref(manga.id, c.id, API.sources.current);
        });

        if (markAll) markAll.addEventListener('click', () => marquerLot(chapters, true).catch(() => {}));

        const VIDES = { unread: 'Tout est lu ✓', read: 'Aucun chapitre lu', signets: 'Aucun signet dans cette série', telecharges: 'Aucun chapitre téléchargé sur cet appareil' };
        // L'appareil répond après le premier affichage : la liste n'attend pas.
        let telecharges = new Set();
        window.Downloads?.list?.().then(l => {
            telecharges = new Set(l.filter(c => c.mangaId === manga.id).map(c => c.chapterId));
            if (readFilter === 'telecharges') render();
        }).catch(() => {});
        const trous = window.MHChapitres.decrireManquants(chapters), ligne = el.querySelector('#chapManquants');
        ligne.hidden = !trous;
        ligne.textContent = trous ? `Absents de cette source : ${trous}` : '';
        // DS-06 : au-delà de 150 chapitres, seules les rangées proches de
        // l'écran existent. Les choix de la sélection vivent dans les
        // données (`affiches`), pas dans les rangées posées.
        let affiches = [], rangees = [];
        const vl = MH.listeVirtuelle?.(list, {
            rendre: rendreRangee,
            hauteur: 43,
            apresRendu: () => { choix?.peindre(); garderFocusSaut(); },
        });
        // FIC-06 : la liste repose ses rangées pendant le défilement qui suit
        // un saut ; la rangée visée garde le focus pendant ce temps.
        let focusSaut = null;
        function garderFocusSaut() {
            if (!focusSaut || Date.now() > focusSaut.jusqua) { focusSaut = null; return; }
            const r = list.querySelector(`[data-chap="${CSS.escape(String(focusSaut.id))}"]`);
            if (r && document.activeElement !== r) r.focus({ preventScroll: true });
        }
        const choix = window.MHChapitres.selection(el, {
            chapitres: () => chapters,
            affiches: () => affiches.map(c => String(c.id)),
            telecharger: window.DlFile && !MH.isNovelSource(API.sources.current) ? mettreEnFile : null,
            marquer: marquerLot,
        });

        // Marquer lu ou non lu, d'un chapitre à toute la série (AMEL-40, UXD-28).
        async function marquerLot(lot, lu) {
            if (!API.isLoggedIn()) { MH.toast?.('Connecte-toi pour suivre ta lecture'); return; }
            // Seuls les chapitres qui changent vraiment : c'est eux qu'« Annuler » rendra.
            const change = lot.filter(c => readChapsSet.has(c.id) !== lu);
            if (!change.length) { MH.toast?.(lu ? 'Ces chapitres étaient déjà lus' : 'Ces chapitres étaient déjà non lus'); return; }
            const poser = async (oui) => {
                const peindre = (v) => {
                    change.forEach(c => marquerLu(c, v));
                    renderSidebar();
                    // Revenu sur l'onglet entre-temps : la liste d'ici n'est plus à l'écran.
                    if (activeTab === 'chapitres') { if (el.contains(list)) render(); else renderTab('chapitres'); }
                };
                peindre(oui);
                await ecrire(() => (oui
                    ? API.me.markChaptersBulk(manga.id, change.map(c => ({ chapterId: c.id, chapter: c.chapter })))
                    : API.me.unmarkChaptersBulk(manga.id, change.flatMap(c => window.MH.equipes.idsDe(c)))), () => { MH.fermerAnnulation(); peindre(!oui); });
            };
            const s = change.length > 1 ? 's' : '';
            MH.annuler(`${change.length} chapitre${s} marqué${s} ${lu ? `comme lu${s}` : `non lu${s}`}.`, { surAnnulation: () => poser(!lu) });
            MH.vibrer?.('succes');
            return poser(lu);
        }

        // BIB-16 : rangés par tomes quand la source les donne.
        const tomes = window.MHChapitres.tomesDe(chapters), replis = new Map();
        let papier = new Set();
        const parTomeActif = () => window.Storage?.getPref(PREF_TOMES) !== '0';
        function rendreRangee(x) {
            if (!x.entete) return renderChapterRow(x);
            const nums = x.chapitres.map(c => parseFloat(c.chapter)).filter(Number.isFinite), de = Math.min(...nums), a = Math.max(...nums);
            const n = x.chapitres.length, titre = x.tome === null ? 'Pas encore en tome' : `Tome ${x.tome}`;
            return MH.html`<div class="chap-tome${x.lus === n ? ' lu' : ''}" data-entete role="heading" aria-level="3"><button type="button" data-tome="${x.tome ?? ''}" aria-expanded="${x.ouvert ? 'true' : 'false'}">
                ${MH.brut(MH.icon('chevron', 16))}<b>${titre}</b><span class="chap-tome-ch">${nums.length ? (de === a ? `ch. ${de}` : `ch. ${de}–${a}`) : ''}</span>
                ${papier.has(Number(x.tome)) && x.tome !== null ? MH.html`<span class="chap-tome-papier">Sur ton étagère</span>` : ''}
                <span class="chap-tome-lus">${x.lus === n ? 'Lu' : x.lus ? `${x.lus} sur ${n} lus` : `${n} à lire`}</span></button></div>`.toString();
        }
        if (tomes.size) {
            const choixTome = el.querySelector('#chapParTome');
            choixTome.hidden = false;
            choixTome.setAttribute('aria-checked', String(parTomeActif()));
            choixTome.addEventListener('click', () => {
                window.Storage?.setPref(PREF_TOMES, parTomeActif() ? '0' : '1');
                choixTome.setAttribute('aria-checked', String(parTomeActif()));
                render();
            });
            list.addEventListener('click', (e) => {
                const b = e.target.closest('[data-tome]');
                if (!b) return;
                const g = rangees.find(x => x.entete && String(x.tome ?? '') === b.dataset.tome);
                if (choix.actif()) { choix.basculerLot(g.chapitres.map(c => String(c.id))); return; }
                replis.set(g.tome, !g.ouvert);
                render();
                list.querySelector(`[data-tome="${CSS.escape(b.dataset.tome)}"]`)?.focus({ preventScroll: true });
            });
            if (API.isLoggedIn()) API.me.tomesSerie(manga.id).then((s) => {
                papier = new Set(s.tomes.map(t => t.numero));
                if (papier.size && el.contains(list)) render();
            }).catch((e) => window.MH?.err?.('serie.js', e));
        }

        function render() {
            const q = chapFilter.toLowerCase();
            let filtered = chapters.filter(c =>
                !q || String(c.chapter).includes(q) || (c.title || '').toLowerCase().includes(q)
            );
            if (readFilter === 'unread') filtered = filtered.filter(c => !readChapsSet.has(c.id));
            else if (readFilter === 'read') filtered = filtered.filter(c => readChapsSet.has(c.id));
            else if (readFilter === 'signets') filtered = filtered.filter(c => window.UserData?.hasBookmark?.(manga.id, c.id));
            else if (readFilter === 'telecharges') filtered = filtered.filter(c => window.MH.equipes.idsDe(c).some(x => telecharges.has(x)));
            if (chapSortAsc) filtered = [...filtered].reverse();
            if (countEl) countEl.textContent = filtered.length;
            // Une recherche rend une liste à plat : on veut le chapitre, pas son tome.
            const range = tomes.size && parTomeActif() && !q;
            const groupes = range ? window.MHChapitres.parTome(filtered, tomes) : [];
            if (range) filtered = groupes.flatMap(g => g.chapitres);
            affiches = filtered;
            const toutLu = groupes.every(g => g.chapitres.every(c => readChapsSet.has(c.id)));
            rangees = range ? groupes.flatMap(g => {
                const lus = g.chapitres.filter(c => readChapsSet.has(c.id)).length;
                // Un tome fini se replie de lui-même : la liste s'ouvre là où l'on en est.
                const ouvert = replis.get(g.tome) ?? (toutLu || lus < g.chapitres.length || readFilter !== 'all');
                return [{ ...g, entete: true, lus, ouvert }, ...(ouvert ? g.chapitres : [])];
            }) : filtered;
            if (vl) { if (!vl.poser(rangees)) poserVide(); }
            else if (filtered.length) list.innerHTML = rangees.map(rendreRangee).join('');
            else poserVide();
            choix?.peindre();
        }
        // DS-07 : une liste vide dit quoi faire. Sans aucun chapitre, chercher
        // la série ailleurs ; avec un filtre, le retirer.
        function poserVide() {
            if (!chapters.length) { list.replaceChildren(videChapitres()); return; }
            list.innerHTML = MH.html`<div class="chapters-empty">${VIDES[readFilter] || 'Aucun chapitre ne correspond à « ' + chapFilter + ' »'}
                <div><button type="button" class="btn btn-ghost btn-sm" data-chap-raz>Voir tous les chapitres</button></div></div>`;
            list.querySelector('[data-chap-raz]').addEventListener('click', () => {
                readFilter = 'all'; chapFilter = '';
                if (input) input.value = '';
                window.Storage?.setPref(PREF_FILTRE, 'all');
                el.querySelectorAll('.chap-filter').forEach(x => x.classList.toggle('on', x.dataset.rf === 'all'));
                render();
            });
        }

        if (input) {
            input.value = chapFilter;
            input.addEventListener('input', () => { chapFilter = input.value; render(); });
            // FIC-06 : un numéro suivi d'Entrée MÈNE au chapitre, dans la
            // liste entière, au lieu de la filtrer (« 12 » gardait 12, 112,
            // 120…). Le filtre est retiré, la rangée est mise en évidence.
            input.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter') return;
                const saisie = input.value;
                if (window.MHChapitres.indexNumero(chapters, saisie) < 0) return;
                e.preventDefault();
                chapFilter = ''; input.value = '';
                if (readFilter !== 'all') {
                    readFilter = 'all';
                    el.querySelectorAll('.chap-filter').forEach(x => x.classList.toggle('on', x.dataset.rf === 'all'));
                }
                // La marque vit dans les données : une liste virtualisée
                // repose ses rangées en défilant.
                const visees = chapSortAsc ? [...chapters].reverse() : chapters;
                const c = visees[window.MHChapitres.indexNumero(visees, saisie)];
                chapSautId = c ? c.id : null;
                if (c && tomes.size) replis.set(tomes.get(c.id) ?? null, true);
                render();
                const i = rangees.findIndex(x => x.id === chapSautId);
                // Deux visées : la première pose des rangées dont la hauteur
                // n'est connue qu'une fois mesurée, ce qui décale la cible ;
                // la seconde, une image plus tard, tombe juste et y met le focus.
                const viser = (focus) => {
                    if (vl && vl.virtuelle) return vl.allerA(i, focus ? { focus: 'premier' } : {});
                    const r = list.children[i];
                    r?.scrollIntoView({ block: 'center' });
                    if (focus) r?.focus?.({ preventScroll: true });
                    return r;
                };
                const visee = chapSautId;
                focusSaut = { id: visee, jusqua: Date.now() + 1500 };
                // Un geste de la personne reprend la main tout de suite.
                const lacher = () => { focusSaut = null; };
                setTimeout(() => ['pointerdown', 'keydown', 'wheel', 'touchmove'].forEach(g => window.addEventListener(g, lacher, { once: true, capture: true })), 0);
                viser(false);
                requestAnimationFrame(() => requestAnimationFrame(() => { viser(true); garderFocusSaut(); }));
                // Un défilement encore en route (la page remontée au champ, un
                // bloc qui arrive au-dessus) peut l'emporter : on revise.
                [150, 500, 1200].forEach((t) => setTimeout(() => {
                    if (!focusSaut || focusSaut.id !== visee) return;
                    const r = list.querySelector(`[data-chap="${CSS.escape(String(visee))}"]`)?.getBoundingClientRect();
                    if (!r || r.bottom <= 0 || r.top >= window.innerHeight) viser(true);
                }, t));
                const info = el.querySelector('#chapSautInfo');
                if (info && c) {
                    const exact = parseFloat(c.chapter) === parseFloat(saisie.replace(',', '.'));
                    info.textContent = exact ? `Chapitre ${c.chapter}` : `Pas de chapitre ${saisie.trim()} : le plus proche est le ${c.chapter}`;
                }
            });
        }
        if (sortBtn) {
            sortBtn.addEventListener('click', () => {
                chapSortAsc = !chapSortAsc;
                window.Storage?.setPref(PREF_TRI, chapSortAsc ? '1' : '0');
                sortBtn.textContent = chapSortAsc ? '↑ Ancien' : '↓ Récent';
                render();
            });
        }
        render();
    }

    // ── SIDEBAR ──
    /** « 12 à lire, environ 48 min » : quatre minutes par chapitre, quinze pour un roman. */
    function resteALire(n) {
        if (!n) return 'À jour ✓';
        const mins = n * (MH.isNovelSource(API.sources.current) ? 15 : 4), h = Math.floor(mins / 60), m = mins % 60;
        return `${n} à lire, environ ${h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`}`;
    }

    function renderSidebar() {
        const el = document.getElementById('serieSidebar');
        if (!el) return;
        // La note et l'avis en cours de frappe survivent à un chapitre marqué lu.
        const noteAvant = el.querySelector('#ratingBody:has(.rate-stars)');
        const chapRead = chapters.length ? chapters.filter(c => readChapsSet.has(c.id)).length : readChapsSet.size;
        // Zéro chapitre connu : on ne sait pas ce qu'il reste. L'écran annonçait
        // « 0 / 1, 1 restant, 4 min » pour une série sans chapitre.
        const total = chapters.length || parseInt(manga.lastChapter) || 0;
        const compteLus = total ? chapRead + ' / ' + total : String(chapRead);
        const pct = total ? Math.min(100, Math.round((chapRead / total) * 100)) : 0;

        el.innerHTML = `
        <div class="sidebar-progress">
            <div class="sidebar-progress-header"><h2 class="sidebar-block-title">Ma progression</h2><span class="progress-val">${compteLus}</span></div>
            <div class="progress-bar-big"><div class="progress-fill" style="width:${pct}%"></div></div>
            ${total ? `<p class="progress-reste">${resteALire(Math.max(0, total - chapRead))}</p>` : ''}
            <details class="positions" id="positions" hidden><summary>Positions précédentes</summary><ol id="positionsListe"></ol></details>
        </div>

        <!-- Notes -->
        <div class="sidebar-rating" id="ratingCard">
            <div class="sidebar-block-header"><h2 class="sidebar-block-title">Note</h2></div>
            <div id="ratingBody" style="margin-top:8px;color:var(--text3);font-size:var(--t-s)">Chargement…</div>
        </div>

        <!-- Notes personnelles (privées, synchronisées) -->
        <div class="sidebar-note" id="noteCard">
            <div class="sidebar-block-header"><h2 class="sidebar-block-title">Ma note perso</h2>
                <span id="noteStatus" style="font-size:var(--t-xs);color:var(--text3)"></span></div>
            <textarea id="noteArea" class="champ" aria-label="Ta note privée sur cette série" placeholder="Note privée : où j'en suis, mon avis, à retenir…"
                style="width:100%;margin-top:8px;min-height:78px;resize:vertical;font-family:inherit;line-height:1.5"></textarea>
        </div>`;

        if (noteAvant) el.querySelector('#ratingBody').replaceWith(noteAvant); else renderRating();
        renderNote();
        renderPositions();
    }

    // ── POSITIONS PRÉCÉDENTES (FON-05) ──
    // Un chapitre ouvert par erreur déplace la position : le serveur garde les
    // vingt dernières, mais rien ne permettait de les retrouver.
    async function renderPositions() {
        const bloc = document.getElementById('positions');
        if (!bloc || !API.isLoggedIn()) return;
        const histo = await API.me.progressHistory(manga.id).catch(() => null);
        // Le plus récent d'abord ; un aller-retour ne répète pas le chapitre.
        const vus = new Set([progress?.chapterId]);
        const avant = (Array.isArray(histo) ? histo : []).filter((h) => !vus.has(h.chapterId) && vus.add(h.chapterId));
        if (!avant.length) return;
        document.getElementById('positionsListe').innerHTML = avant.map((h) => `<li>
            <a href="${MH.esc(MH.readerHref(manga.id, h.chapterId, h.source || API.sources.current))}">${h.chapter != null && h.chapter !== '' ? `Chapitre ${MH.esc(String(h.chapter))}` : 'Chapitre'}</a>
            <span>${MH.esc(MH.date(h.at, 'courte'))}</span></li>`).join('');
        bloc.hidden = false;
    }

    // ── NOTE PERSONNELLE (UserData : sync + miroir local) ──
    async function renderNote() {
        const area = document.getElementById('noteArea');
        const status = document.getElementById('noteStatus');
        if (!area || !window.UserData) return;
        await UserData.ready();
        const src = API.sources.current;
        area.value = UserData.getNote(manga.id, src);
        let t = null;
        area.addEventListener('input', () => {
            if (status) status.textContent = 'Enregistrement…';
            clearTimeout(t);
            t = setTimeout(() => {
                UserData.setNote(manga.id, src, area.value);
                if (status) { status.textContent = 'Enregistré ✓'; setTimeout(() => { status.textContent = ''; }, 1500); }
            }, 500);
        });
    }

    // ── NOTES / RATINGS ──
    async function renderRating() {
        const body = document.getElementById('ratingBody');
        if (!body) return;
        let data = { average: null, count: 0, mine: null };
        try { data = await API.ratings.get(manga.id); } catch (e) { window.MH?.err?.('serie.js', e); }
        if (!body.isConnected) return;   // la colonne a été refaite pendant l'attente

        // Audit AMEL-47 : la note est stockée sur 10 et affichée en 5 étoiles
        // avec demis — deux fois plus de granularité sans changer le repère
        // visuel auquel les gens sont habitués.
        const maNote10 = data.mine?.rating || 0;      // 0-10
        const avgTxt = data.average != null
            ? `<strong style="color:var(--text);font-size:var(--t-m)">${(data.average / 2).toFixed(1)}</strong>/5 · ${MH.fmt(data.count)} note${data.count > 1 ? 's' : ''}`
            : 'Aucune note pour l\'instant';

        const myReview = data.mine?.review || '';
        body.innerHTML = `
            <div style="margin-bottom:10px">${avgTxt}</div>
            <!-- Audit AMEL-49 : sans point de comparaison, une note personnelle
                 ne dit rien — « 4/5 » ne prend son sens qu'à côté de la
                 moyenne du public. -->
            <div id="anilistScore" style="font-size:var(--t-s);color:var(--text3);margin:-4px 0 10px" hidden></div>
            <div class="rate-stars" role="group" aria-label="Noter cette oeuvre">
                ${[1,2,3,4,5].map(n => `
                <span class="rate-star" data-n="${n}">
                    <span class="rate-star-bg" aria-hidden="true">★</span>
                    <span class="rate-star-fill" aria-hidden="true" data-fill="${n}" style="width:${Math.max(0, Math.min(1, maNote10 / 2 - (n - 1))) * 100}%">★</span>
                    <button type="button" class="rate-hit rate-hit-half" data-v="${n * 2 - 1}" aria-label="${String(n - 0.5).replace('.', ',')} étoile sur 5"></button>
                    <button type="button" class="rate-hit rate-hit-full" data-v="${n * 2}" aria-label="${n} étoile${n > 1 ? 's' : ''} sur 5"></button>
                </span>`).join('')}
            </div>
            <div style="font-size:var(--t-xs);color:var(--text3);margin-top:6px" id="rateHint">${API.isLoggedIn() ? (maNote10 ? `Ta note : ${(maNote10 / 2).toFixed(1).replace('.', ',')}/5 · clique pour changer` : 'Choisis une étoile (sa moitié gauche : une demie)') : 'Connecte-toi pour noter'}</div>
            ${API.isLoggedIn() ? `
            <div class="my-review" style="margin-top:14px">
                <label style="display:block;font-size:var(--t-s);font-weight:600;color:var(--text2);margin-bottom:6px">Mon avis</label>
                <textarea id="reviewText" rows="4" maxlength="4000" aria-label="Ton avis sur cette œuvre" placeholder="Qu'as-tu pensé de cette œuvre ? (ton avis reste privé pour l'instant)"
                    style="width:100%;background:var(--bg);border:1px solid var(--border2);color:var(--text);border-radius:var(--radius2);padding:10px 12px;font-size:var(--t-s);line-height:1.5;resize:vertical;font-family:var(--font-read)">${MH.esc(myReview)}</textarea>
                <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin-top:8px">
                    <button class="btn btn-ghost btn-sm" id="btnRetirerNote" ${maNote10 ? '' : 'hidden'}>Retirer ma note</button>
                    <button class="btn btn-primary btn-sm" id="btnSaveReview">Enregistrer mon avis</button>
                </div>
                <div class="mes-dates" id="mesDates" hidden></div>
            </div>` : ''}`;

        // Audit AMEL-49 : en arrière-plan, sans bloquer le panneau. Un échec ou
        // une œuvre inconnue d'AniList laisse simplement le bloc masqué —
        // afficher « comparaison indisponible » ajouterait du bruit sans
        // rien apporter.
        afficherScoreAniList(maNote10);

        if (!API.isLoggedIn()) return;
        // FIC-14 : début, fin et relectures, au même endroit que la note.
        window.MHSerieDates?.monter(document.getElementById('mesDates'), manga.id);

        // `note` est sur 10 ; chaque etoile vaut 2, sa moitie gauche 1.
        let note10 = maNote10;
        let avisEnregistre = myReview || null;
        const remplissages = [...body.querySelectorAll('.rate-star-fill')];
        const peindre = (v10) => remplissages.forEach(f => {
            const n = +f.dataset.fill;
            f.style.width = Math.max(0, Math.min(1, v10 / 2 - (n - 1))) * 100 + '%';
        });
        body.querySelectorAll('.rate-hit').forEach(h => {
            h.addEventListener('mouseenter', () => peindre(+h.dataset.v));
            h.addEventListener('focus', () => peindre(+h.dataset.v));
            h.addEventListener('click', async () => {
                const v = +h.dataset.v, avant = note10;
                const noter = (n) => {
                    note10 = n; peindre(n);
                    document.getElementById('btnRetirerNote').hidden = !n;
                    const hint = document.getElementById('rateHint');
                    if (hint) hint.textContent = n ? `Ta note : ${(n / 2).toFixed(1).replace('.', ',')}/5 · clique pour changer`
                        : 'Clique une étoile (ou sa moitié gauche) pour noter';
                };
                noter(v);
                try {
                    // On garde l'avis deja saisi pour ne pas l'ecraser en notant.
                    const review = document.getElementById('reviewText')?.value.trim() || null;
                    await ecrire(() => API.ratings.set(manga.id, { rating: v, review }), () => { if (note10 === v) noter(avant); });
                    avisEnregistre = review;
                    // La comparaison au public n'a de sens qu'avec la note
                    // COURANTE : rendue une seule fois, elle serait restée
                    // muette pour quiconque note depuis un panneau vierge.
                    afficherScoreAniList(v);
                    MH.toast(`Note ${(v / 2).toFixed(1).replace('.', ',')}/5`);
                } catch (e) { window.MH?.err?.('serie.js', e); }
            });
        });
        body.querySelector('.rate-stars')?.addEventListener('mouseleave', () => peindre(note10));

        // Enregistrer « Mon avis » (§16) — s'appuie sur ratings.review déjà en base.
        document.getElementById('btnSaveReview')?.addEventListener('click', async (e) => {
            if (!note10) { MH.toast('Choisis d\'abord une note (les étoiles) pour publier ton avis'); return; }
            const review = document.getElementById('reviewText').value.trim();
            e.target.disabled = true; const lbl = e.target.textContent; e.target.textContent = '…';
            try {
                await API.ratings.set(manga.id, { rating: note10, review: review || null });
                avisEnregistre = review || null;
                MH.toast('Ton avis est enregistré');
            } catch (err) { MH.toastErreur(err); }
            finally { e.target.disabled = false; e.target.textContent = lbl; }
        });

        // La note et l'avis forment un tout : ils partent, et reviennent, ensemble.
        document.getElementById('btnRetirerNote').addEventListener('click', async (e) => {
            const avant = { rating: note10, review: avisEnregistre };
            e.target.disabled = true;
            try { await API.ratings.remove(manga.id); }
            catch (err) { e.target.disabled = false; MH.toastErreur(err); return; }
            await renderRating();
            MH.annuler(avant.review ? 'Note et avis retirés' : 'Note retirée', {
                surAnnulation: async () => { await API.ratings.set(manga.id, avant); await renderRating(); },
            });
        });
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
