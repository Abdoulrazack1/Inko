// lecteur-reprise.js — position de lecture : retenue, envoyée, reprise au pixel près
//
// Sorti de chapitre.js (ARC-02). `L` est l'état du lecteur, en LECTURE SEULE :
// ces fonctions le consultent, seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.reprise = function (L) {
    'use strict';

    // ── Reprise au pixel près en mode défilement ─────────────
    // La progression ne retient qu'un numéro de page : rouvrir un chapitre
    // en défilement reposait le HAUT de la planche en haut de l'écran. Sur un
    // webtoon, une « planche » fait souvent trois ou quatre écrans — on
    // reprenait jusqu'à trois écrans en arrière. On note donc, sur cet
    // appareil, quelle part de la planche est déjà passée au-dessus de l'écran.
    // Local seulement : la fraction n'a de sens qu'avec la page, et la
    // progression serveur garde son format.
    const CLE_POS_FINE = 'inko_pos_fine', MAX_POS_FINE = 60;
    const clePosFine = () => `${L.manga?.id}|${L.currentChap?.id}`;
    function lirePositionFine() {
        try {
            const v = JSON.parse(localStorage.getItem(CLE_POS_FINE) || '{}')[clePosFine()];
            return v && v.p >= 1 && v.f >= 0 && v.f < 1 ? v : null;
        } catch (e) { return null; }
    }
    function noterPositionFine() {
        if (L.readMode !== 'scroll' || !L.manga || !L.currentChap) return;
        if (window.MH?.isIncognito?.(L.manga.id)) return;   // lecture privée : rien ne reste
        const imgs = document.querySelectorAll('.reader-page-img[data-page]');
        for (const im of imgs) {
            const r = im.getBoundingClientRect();
            if (r.top <= 0 && r.bottom > 0 && r.height > 0) {
                try {
                    const toutes = JSON.parse(localStorage.getItem(CLE_POS_FINE) || '{}');
                    delete toutes[clePosFine()];   // réinsérée en dernier : la plus récente
                    toutes[clePosFine()] = { p: +im.dataset.page, f: Math.round((-r.top / r.height) * 1e4) / 1e4 };
                    const cles = Object.keys(toutes);
                    cles.slice(0, Math.max(0, cles.length - MAX_POS_FINE)).forEach(k => delete toutes[k]);
                    localStorage.setItem(CLE_POS_FINE, JSON.stringify(toutes));
                } catch (e) { /* stockage plein ou bloqué : la reprise à la page suffit */ }
                return;
            }
        }
    }
    let posFineTimer = null;
    window.addEventListener('scroll', () => {
        if (posFineTimer) return;
        posFineTimer = setTimeout(() => { posFineTimer = null; noterPositionFine(); }, 300);
    }, { passive: true });
    window.addEventListener('pagehide', noterPositionFine);

    let saveTimer;
    function debouncedSave() {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { saveTimer = null; saveProgress(); }, 400);   // currentPage déjà à jour
    }
    // Audit N52 : une sauvegarde debouncée encore en attente était perdue si on
    // quittait le lecteur dans les 400 ms (retour, fermeture, chapitre suivant).
    // On la force au départ de la page — le keepalive d'api.js fait survivre la
    // requête à la navigation.
    window.addEventListener('pagehide', () => {
        if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; saveProgress(); }
    });

    async function saveProgress() {
        if (window.MH?.isIncognito?.(L.manga?.id)) return;   // lecture privée (globale ou série)
        if (!API.isLoggedIn() || !L.manga || !L.currentChap) return;
        try {
            await API.me.setProgress(L.manga.id, {
                chapterId:  L.currentChap.id,
                chapter:    L.currentChap.chapter,
                page:       L.currentPage,
                totalPages: L.totalPages || null,   // audit HIST2 : % exact sur le profil
            });
        } catch(e) { /* silencieux */ }

        // P3.5 : l'ecran d'accueil suit la lecture.
        //
        // C'est volontairement place APRES les gardes ci-dessus : une lecture
        // privee ne doit pas s'afficher sur le fond d'ecran, la ou n'importe
        // qui la voit. Accrocher le widget ici le fait heriter de la regle
        // plutot que de la reimplementer — et donc de l'oublier un jour.
        window.INKO_NATIF?.widgets?.lecture({ manga: L.manga, source: API.sources.current, chapitre: L.currentChap, page: L.currentPage, pages: L.totalPages || 0 });
    }

    async function markChapterRead() {
        if (window.MH?.isIncognito?.(L.manga?.id)) return;   // lecture privée (globale ou série)
        if (!API.isLoggedIn() || !L.manga || !L.currentChap) return;
        // Audit N53 : au double-appui « chapitre suivant » (le geste que l'écran
        // de transition suggère), la navigation interrompait cette requête et le
        // chapitre terminé n'était pas compté. markChapter est désormais envoyé
        // en keepalive (api.js) → il survit à la navigation. On lance les deux
        // appels tout de suite (sans await séquentiel) pour maximiser leurs
        // chances de partir avant le départ de la page.
        const req = API.me.markChapter({
            mangaId:   L.manga.id,
            chapterId: L.currentChap.id,
            chapter:   L.currentChap.chapter,
            read:      true,
        }).catch(() => {});
        // Synchro AniList (best-effort, silencieux)
        try {
            const n = parseFloat(L.currentChap.chapter);
            MH.charger('assets/js/anilist.js').then(() => window.AniList.syncByTitle(L.manga.title, { progress: isNaN(n) ? undefined : n, status: 'reading' })).catch((e) => MH.err?.('lecteur-reprise.js', e));
        } catch (e) { window.MH?.err?.('chapitre.js', e); }
        await req;
        window.INKO_NATIF?.widgets?.lu(L.manga.id);
    }

    return { debouncedSave, lirePositionFine, markChapterRead, saveProgress };
};
