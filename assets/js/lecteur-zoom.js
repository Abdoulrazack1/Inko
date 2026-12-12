// lecteur-zoom.js — gestes au doigt, zoom ancré et zoom sur une case
//
// Sorti de chapitre.js (ARC-02). `L` est l'état du lecteur ; seules
// les variables dotées d'un `set` dans chapitre.js peuvent être modifiées d'ici.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.zoom = function (L) {
    'use strict';

    // ── Gestes tactiles (mobile) — swipe de page + double-tap zoom ──
    // Absents jusqu'ici malgré un usage mobile probable (audit §4).
    function bindTouch() {
        const area = document.getElementById('readerPagesArea');
        if (!area || area.dataset.touchBound) return;
        area.dataset.touchBound = '1';

        // Audit AMEL-18 : le double-clic de bureau ne vaut que sur l'image.
        // Les bandes de navigation (page-zone-prev / page-zone-next) couvrent
        // 35 % de chaque côté : y double-cliquer tourne deux pages, et le
        // gestionnaire posé par `bindKeyboard` s'y retire de lui-même puisqu'il
        // exige `.reader-page-img`. Il ne reste donc actif que dans la bande
        // centrale. Le geste de bureau à recommander est Ctrl + molette, sans
        // aucun conflit et ancré au curseur (voir bindWheel).
        let sx = 0, sy = 0, st = 0, moved = false, lastTap = 0;
        area.addEventListener('touchstart', (e) => {
            if (e.touches.length !== 1) return;
            sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now(); moved = false;
        }, { passive: true });
        area.addEventListener('touchmove', (e) => {
            if (e.touches.length !== 1) return;
            if (Math.abs(e.touches[0].clientX - sx) > 10 || Math.abs(e.touches[0].clientY - sy) > 10) moved = true;
        }, { passive: true });
        area.addEventListener('touchend', (e) => {
            const dt = Date.now() - st;
            const t = e.changedTouches[0];
            const dx = t.clientX - sx, dy = t.clientY - sy;
            const adx = Math.abs(dx), ady = Math.abs(dy);
            // Double-tap → bascule le zoom (immobile + tap rapide)
            if (!moved && dt < 250) {
                const now = Date.now();
                if (now - lastTap < 300) { lastTap = 0; zoomerSurCase({ x: t.clientX, y: t.clientY }, e.target.closest?.('.reader-page-img')); }
                else lastTap = now;
                return;
            }
            // Swipe horizontal franc → navigation (respecte le sens de lecture)
            if (adx > 55 && adx > ady * 1.6 && dt < 700) {
                const rtl = L.rs.direction === 'rtl';
                const dir = (dx < 0 ? 1 : -1) * (rtl ? -1 : 1);   // swipe gauche = suivant (LTR)
                if (L.readMode === 'scroll') L.goChapter(dir);        // webtoon : swipe = chapitre
                else window.navStep(dir);
            }
        }, { passive: true });

        // ── Pinch et chrome auto (audit IX.8) ──
        // Délégués à `lecteur-gestes.js` : ce fichier fait déjà 1 654 lignes,
        // et une machine à états tactile de plus le rendrait illisible. Le
        // module reçoit ce dont il a besoin, pas l'objet entier.
        window.MH?.lecteurGestes?.({
            zone: area,
            getZoom: () => L.zoom,
            setZoom: (z, point) => appliquerZoom(z, point),
            estDefilement: () => L.readMode === 'scroll',
        });
    }

    // Point d'entrée unique du zoom. Il ne l'était pas : trois fonctions
    // écrivaient chacune sa version — celle-ci pour le pinch, `changeZoom`
    // pour les boutons et le clavier, `toggleTapZoom` pour le double-tap —
    // avec trois bornes différentes et deux façons d'appliquer l'échelle.
    // Deux défauts en sortaient, tous deux atteignables au doigt :
    //
    //   · pincer jusqu'à 400 % puis toucher « − » retombait à 200 %, parce que
    //     `changeZoom` plafonnait là. Un « −10 % » qui divise par deux.
    //   · en défilement, le pinch posait `transform: scale()` sur la colonne
    //     d'images empilées — précisément ce que `changeZoom` évite depuis un
    //     correctif, la mise à l'échelle faisant déborder le bas du chapitre
    //     hors de la zone défilable, donc hors d'atteinte. Le défilement est
    //     le mode des webtoons et le pinch un geste de téléphone : leur
    //     croisement était la situation la plus probable, pas la plus rare.
    //
    // En défilement le zoom est une LARGEUR, et une largeur ne dépasse pas son
    // conteneur : la borne y est 100 %. Sans elle, l'étiquette annoncerait
    // « 150 % » devant une planche qui n'a pas bougé.
    function appliquerZoom(z, point) {
        const defilement = L.readMode === 'scroll';
        L.zoom = Math.round(Math.min(defilement ? 100 : 400, Math.max(50, z)));
        const label = document.getElementById('zoomLabel');
        if (label) label.textContent = L.zoom + '%';
        if (defilement) {
            document.querySelectorAll('.reader-page-wrapper').forEach(w => {
                w.style.transform = '';
                w.style.transformOrigin = '';
                w.style.width = L.zoom + '%';
            });
        } else {
            ancrerZoomSur(L.zoom > 100 ? point : null);
            document.querySelectorAll('.reader-page-wrapper')
                .forEach(w => { w.style.transform = `scale(${L.zoom / 100})`; });
        }
        window.Storage?.setPref('zoom', L.zoom);                      // défaut global
        if (L.manga?.id) window.Storage?.setPref('zoom_' + L.manga.id, L.zoom);
    }
    // ── Zoom ancré (audit AMEL-18) ───────────────────────────
    // Le zoom partait de `transform-origin: top center` : agrandir éloignait
    // du détail visé, et il fallait ensuite faire défiler pour le retrouver.
    // Sur une planche, on zoome pour lire une case précise — le point qu'on
    // désigne doit rester sous le doigt (ou le curseur).
    //
    // `point` est en coordonnées écran ; on le convertit en position dans le
    // conteneur, ce que `transform-origin` attend.
    // Fixe le point d'ancrage du zoom à partir d'une coordonnée écran.
    // `transform-origin` attend une position DANS l'élément : on convertit.
    function ancrerZoomSur(point) {
        document.querySelectorAll('.reader-page-wrapper').forEach(w => {
            if (!point) { w.style.transformOrigin = 'top center'; return; }
            const r = w.getBoundingClientRect();
            if (!r.width || !r.height) return;
            const x = Math.min(100, Math.max(0, ((point.x - r.left) / r.width) * 100));
            const y = Math.min(100, Math.max(0, ((point.y - r.top) / r.height) * 100));
            w.style.transformOrigin = `${x.toFixed(2)}% ${y.toFixed(2)}%`;
        });
    }

    // `appliquerZoom` remet l'origine au neutre en dessous de 100 % : le
    // retour à 100 % n'a donc plus besoin d'être traité à part ici.
    function toggleTapZoom(point) {
        if (L.readMode === 'scroll') return;
        appliquerZoom(L.zoom > 110 ? 100 : 170, point);
    }

    // ── Zoom sur la case désignée ────────────────────────────
    // Double-clic ou double appui sur une planche : on cadre la CASE sous le
    // pointeur (zoom-case.js trouve ses gouttières) et on la centre. Sans
    // case reconnaissable, on retombe sur le zoom ancré ci-dessus. Le même
    // geste, ou Échap, ramène la planche entière.
    function zoomCaseActif() {
        return !!document.querySelector('.reader-page-wrapper[data-zoom-case]');
    }
    function quitterZoomCase() {
        document.querySelectorAll('.reader-page-wrapper[data-zoom-case]').forEach(w => delete w.dataset.zoomCase);
        appliquerZoom(100);
    }
    function zoomerSurCase(point, img) {
        if (L.readMode === 'scroll') return;
        if (zoomCaseActif() || L.zoom > 110) { quitterZoomCase(); return; }
        const wrapper = img?.closest('.reader-page-wrapper');
        const zone = document.getElementById('readerPagesArea');
        const v = window.MH?.zoomCase?.vignette(img);
        if (!wrapper || !zone || !v) { toggleTapZoom(point); return; }
        const r0 = img.getBoundingClientRect();
        const kase = window.MH.zoomCase.detecterCase(v.px, v.w, v.h,
            ((point.x - r0.left) / r0.width) * v.w, ((point.y - r0.top) / r0.height) * v.h);
        if (!kase) { toggleTapZoom(point); return; }
        appliquerZoom(100);                        // mesurer à l'échelle 1
        const r = img.getBoundingClientRect(), W = wrapper.getBoundingClientRect(), V = zone.getBoundingClientRect();
        const cw = kase.w * r.width, ch = kase.h * r.height;
        const s = Math.min(4, Math.max(1.2, Math.min(V.width / cw, V.height / ch) * 0.94));
        const cx = r.left + (kase.x + kase.w / 2) * r.width, cy = r.top + (kase.y + kase.h / 2) * r.height;
        const tx = (V.left + V.width / 2) - W.left - s * (cx - W.left);
        const ty = (V.top + V.height / 2) - W.top - s * (cy - W.top);
        wrapper.dataset.zoomCase = '1';
        wrapper.style.transformOrigin = '0 0';
        wrapper.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${s.toFixed(3)})`;
        const label = document.getElementById('zoomLabel');
        if (label) label.textContent = Math.round(s * 100) + '%';
    }

    return { ancrerZoomSur, appliquerZoom, bindTouch, quitterZoomCase, zoomCaseActif, zoomerSurCase };
};
