// lecteur-barres.js — barre d’outils, écrans d’attente et d’erreur
//
// Sorti de chapitre.js (ARC-02). `L` est l'état du lecteur, en LECTURE SEULE :
// ces fonctions le consultent, seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.barres = function (L) {
    'use strict';

    // ── UI Loaders / Errors ──
    function showLoader(msg) {
        const el = document.getElementById('readerPagesArea');
        if (!el) return;
        el.innerHTML = `<div class="reader-loading">
            <div class="scene-attente" aria-hidden="true"></div>
            <div class="reader-loading-info">${MH.esc(msg)}</div>
        </div>`;
    }
    /** La vraie couverture vient sur la planche, si les pages se font encore attendre. */
    function couvrirAttente(m) {
        const url = m.coverThumb || m.cover, planche = document.querySelector('.reader-loading .scene-attente');
        // Absente ou cassée, elle laisse voir la planche.
        if (url && planche) planche.innerHTML = MH.html`<img src="${MH.brut(MH.cover(url, ''))}" alt="" data-repli="cacher">`.toString();
    }
    /**
     * L'écran d'échec du lecteur.
     *
     * Deux défauts, mesurés par l'audit des états (toutes les requêtes `/api`
     * coupées) : la page rendait trente-neuf caractères, et le message était
     * « Impossible de charger le chapitre : Failed to fetch » — un code
     * technique. Surtout, il n'y avait **aucun « Réessayer »** : la panne la
     * plus fréquente d'un lecteur (le réseau qui cligne) n'offrait que
     * « Retour » et « Accueil », c'est-à-dire abandonner.
     *
     * `history.back()` est branché en écouteur, plus en `href="javascript:"` :
     * un lien pareil ne s'ouvre pas dans un onglet, ne se copie pas, et va
     * contre le retrait annoncé de `script-src-attr 'unsafe-inline'`.
     */
    function showError(err, suivant) {
        const el = document.getElementById('readerPagesArea');
        if (!el) return;
        const retour = { libelle: 'Retour', onClick: () => history.back() };
        const versSuivant = suivant ? [{ libelle: `Chapitre ${suivant.chapter}`, href: L.urlChapitre(suivant, 1) }] : [];
        const accueil = { libelle: 'Accueil', href: 'accueil.html' };

        if (err instanceof Error) {
            // La source vient de l'URL : elle n'est pas une variable de ce
            // module, et `source` tout court aurait silencieusement designé
            // `window.source`.
            const src = new URLSearchParams(location.search).get('source') || undefined;
            const m = MH.messageErreur(err, { onRetry: () => location.reload(), source: src });
            // Cet état vide remplace TOUTE la planche : c'est le contenu
            // de la page, donc son titre est son h1.
            m.niveau = 1;
            m.actions = [...(m.actions || []), retour, accueil];
            MH.poserEtatVide(el, m);
            el.firstChild?.setAttribute('role', 'alert');
            return;
        }
        MH.poserEtatVide(el, {
            niveau: 1,
            icone: 'lien',
            titre: String(err || 'Chapitre indisponible'),
            texte: suivant ? 'La source liste ce chapitre sans en fournir les pages.' : 'Le lien est peut-être incomplet.',
            actions: [...versSuivant, retour, accueil],
        });
    }


    /**
     * Date courte d'un chapitre, pour le sélecteur.
     *
     * Vide si la source ne date pas ses chapitres : mieux vaut rien qu'une
     * date inventée, et toutes ne datent pas (Gutenberg rend un livre entier).
     */
    // Elle etait dupliquee MOT POUR MOT dans les deux lecteurs : six lignes
    // et un format de date qui pouvait deriver de l'un a l'autre sans que
    // rien ne le dise. Le format porte desormais un nom (`MH.date`).
    function dateCourte(c) {
        const s = window.MH.date(c && c.publishedAt, 'courte');
        return s ? ' · ' + s : '';
    }

    // ── Toolbar ──
    function renderToolbar() {
        const el = document.getElementById('readerToolbar');
        if (!el) return;
        const asc      = L.chapitresTries();
        const prevChap = L.neighborChapter(-1);
        const nextChap = L.neighborChapter(1);

        el.innerHTML = `
        <div class="toolbar-left">
            <!-- « &source= » manquait ici, alors que le lecteur de romans le
                 porte : un identifiant sans sa source part a la source
                 COURANTE (BUG-01). Ca tenait parce que l'init la pose depuis
                 l'URL, pas parce que le lien etait juste. -->
            <a href="serie.html?id=${encodeURIComponent(L.manga.id)}&source=${encodeURIComponent(API.sources.current)}" class="toolbar-back"><span aria-hidden="true">${MH.icon('gauche', 18)}</span> <span class="toolbar-back-titre">${MH.esc(L.manga.title)}</span></a>
            <span class="toolbar-sep" aria-hidden="true">/</span>
            <span class="toolbar-chap">${MH.esc(MH.unitLabel(API.sources.current, { short: true }))} ${MH.esc(L.currentChap.chapter)}</span>
            <span class="toolbar-source" title="Source de ce chapitre">${MH.esc(MH.sourceName?.(API.sources.current) || API.sources.current || '')}</span>
        </div>
        <div class="toolbar-center">
            <button class="reader-icon-btn" ${!prevChap ? 'disabled' : ''} id="btnPrevChap" title="Chapitre précédent (←)" aria-label="Chapitre précédent">${MH.icon('gauche', 18)}</button>
            <select class="reader-chap-select" id="chapSelect" aria-label="Aller à un chapitre">
                <button><selectedcontent></selectedcontent></button>
                ${asc.some(c => c.id === L.currentChap.id) ? '' : `<option value="${MH.esc(L.currentChap.id)}" selected>Chapitre hors de la liste</option>`}
                ${asc.slice().reverse().map(c =>
                    `<option value="${MH.esc(c.id)}" ${c.id === L.currentChap.id ? 'selected' : ''}>${MH.esc(MH.unitLabel(API.sources.current, { short: true }))} ${MH.esc(c.chapter)}${c.title ? ' — ' + MH.esc(c.title) : ''}${dateCourte(c)}</option>`
                ).join('')}
            </select>
            <button class="reader-icon-btn" ${!nextChap ? 'disabled' : ''} id="btnNextChap" title="Chapitre suivant (→)" aria-label="Chapitre suivant">${MH.icon('droite', 18)}</button>
            <!-- LEC-04 : tous les chapitres sur le côté, avec ce qui est lu
                 et téléchargé, filtrables par numéro ou par titre. -->
            <button class="reader-icon-btn" id="btnChapTiroir" title="Liste des chapitres (C)" aria-expanded="false"><span class="sr-only">Liste des chapitres</span>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16" aria-hidden="true"><path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/></svg>
                <!-- Au téléphone, il remplace la liste : la série, puis où l'on en est. -->
                <span class="toolbar-ici"><strong>${MH.esc(L.manga.title)}</strong><small>${MH.esc(MH.unitLabel(API.sources.current, { short: true }))} ${MH.esc(L.currentChap.chapter)}${L.currentChap.title ? ' — ' + MH.esc(L.currentChap.title) : ''}</small></span>
            </button>
        </div>
        <div class="toolbar-right">
            <!-- Cinq gestes visibles — ceux qu'on fait en lisant. Le reste
                 (marquer lu, défilement auto, immersif, partage, zoom) vit
                 dans « ⋯ » : quinze icônes sans libellé ne se lisent pas. -->
            <button class="reader-icon-btn" id="btnBookmark" title="Ajouter un signet sur cette page (B)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
            </button>
            <button class="reader-icon-btn" id="btnNotes" title="Mes notes de lecture (J)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
            </button>
            <button class="reader-icon-btn" id="btnDownload" title="Télécharger pour lire hors-ligne"></button>
            <button class="reader-icon-btn" id="btnFullscreen" title="Plein écran">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>
            </button>
            <button class="reader-icon-btn" id="btnReaderSettings" title="Réglages du lecteur">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="17" height="17"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            </button>
            <div class="reader-more" data-pop-wrap>
                <button class="reader-icon-btn" id="btnReaderMore" title="Plus d'actions" aria-label="Plus d'actions" aria-haspopup="menu" aria-expanded="false">${MH.icon('points', 18)}</button>
                <div class="reader-pop" id="readerMoreMenu" role="menu" hidden>
                    <button class="reader-pop-item reader-pop-telephone" data-presse="btnNotes" role="menuitem">${MH.icon('crayon', 16)}<span>Mes notes de lecture</span></button>
                    <button class="reader-pop-item reader-pop-telephone" data-presse="btnDownload" role="menuitem">${MH.icon('download', 16)}<span>Télécharger ce chapitre</span></button>
                    <button class="reader-pop-item" id="btnMarkRead" role="menuitem"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg><span>Marquer lu jusqu'ici</span></button>
                    <button class="reader-pop-item" id="btnAutoScroll" role="menuitem"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16" aria-hidden="true"><path d="M12 5v14"/><path d="m6 13 6 6 6-6"/></svg><span>Défilement automatique</span><kbd>A</kbd></button>
                    <button class="reader-pop-item" id="btnLirePage" role="menuitem" hidden>${MH.icon('livre', 16)}<span>Texte de la page</span><kbd>T</kbd></button>
                    <button class="reader-pop-item" id="btnImmersive" role="menuitem"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3"/></svg><span>Mode immersif</span><kbd>I</kbd></button>
                    <button class="reader-pop-item reader-pop-telephone" id="btnFullscreenMenu" role="menuitem"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16" aria-hidden="true"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/></svg><span>Plein écran</span></button>
                    <button class="reader-pop-item" id="btnShare" role="menuitem"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg><span>Partager ce chapitre</span></button>
                    ${window.INKO_AUTONOME && !window.INKO_HUB ? '' : `<button class="reader-pop-item" id="btnADeux" role="menuitem">${MH.icon('ecran', 16)}<span>Lire à deux</span></button>`}
                    <div class="reader-pop-zoom" role="group" aria-label="Zoom">
                        <span aria-hidden="true">Zoom</span>
                        <button class="reader-icon-btn" id="btnZoomOut" role="menuitem" title="Zoom −" aria-label="Zoom moins">${MH.icon('moins', 16)}</button>
                        <span class="reader-zoom-label" id="zoomLabel">${L.zoom}%</span>
                        <button class="reader-icon-btn" id="btnZoomIn" role="menuitem" title="Zoom +" aria-label="Zoom plus">${MH.icon('plus', 16)}</button>
                    </div>
                </div>
            </div>
        </div>`;

        // Au téléphone, ces boutons-là sont dans « ⋯ » : on presse les vrais.
        el.querySelectorAll('[data-presse]').forEach((b) => b.addEventListener('click', () => document.getElementById(b.dataset.presse)?.click()));
        document.getElementById('btnZoomOut')?.addEventListener('click', () => window.changeZoom(-10));
        document.getElementById('btnZoomIn')?.addEventListener('click', () => window.changeZoom(10));
        document.getElementById('btnFullscreen')?.addEventListener('click', () => window.toggleFullscreen());
        document.getElementById('btnFullscreenMenu')?.addEventListener('click', () => window.toggleFullscreen());
        document.getElementById('btnReaderSettings')?.addEventListener('click', L.toggleReaderSettings);
        document.getElementById('btnAutoScroll')?.addEventListener('click', L.toggleAutoScroll);
        L.boutonLire(document.getElementById('btnLirePage'));
        document.getElementById('btnMarkRead')?.addEventListener('click', L.markUpToHere);
        document.getElementById('btnBookmark')?.addEventListener('click', L.toggleBookmark);
        document.getElementById('btnImmersive')?.addEventListener('click', L.toggleImmersive);
        document.getElementById('btnShare')?.addEventListener('click', L.shareChapter);
        document.getElementById('btnADeux')?.addEventListener('click', () => L.aDeux().then((d) => d.ouvrirPanneau()).catch((e) => MH.toastErreur(e)));
        document.getElementById('btnNotes')?.addEventListener('click', L.openNotes);
        document.getElementById('btnChapTiroir')?.addEventListener('click', L.basculerTiroir);
        window.MHBarre.menu(document.getElementById('btnReaderMore'), document.getElementById('readerMoreMenu'));
        window.MHAmbiance.brancher(document.getElementById('readerMoreMenu'), L.manga);
        MH.auRepos(() => MH.charger('assets/js/notes-ui.js').then(() => window.NotesUI.updateBadge(L.notesContext())).catch((e) => MH.err?.('lecteur-barres.js', e)));
        L.duo?.peindre();
        L.refreshBookmarkBtn();
        L.wireDownloadBtn();
        L.updateAutoBtn();
        const chapURL = (id) => `chapitre.html?manga=${encodeURIComponent(L.manga.id)}&chapter=${encodeURIComponent(id)}&source=${encodeURIComponent(API.sources.current)}`;
        document.getElementById('chapSelect')?.addEventListener('change', e => { window.location.href = chapURL(e.target.value); });
        document.getElementById('btnPrevChap')?.addEventListener('click', () => { if (prevChap) window.location.href = L.urlChapitre(prevChap, -1); });
        document.getElementById('btnNextChap')?.addEventListener('click', () => { if (nextChap) window.location.href = L.urlChapitre(nextChap, 1); });
    }

    return { renderToolbar, showError, showLoader, couvrirAttente };
};
