// lecteur-defilement.js — la molette, le défilement automatique et le pas dans une page plus haute que l'écran
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.defilement = function (L) {
    'use strict';
    const MH = window.MH;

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
                L.ancrerZoomSur({ x: e.clientX, y: e.clientY });
                window.changeZoom(e.deltaY < 0 ? 10 : -10);
                return;
            }
            if (L.readMode === 'scroll') return;   // défilement natif des images empilées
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

    // ── Défilement automatique (webtoon) ──
    function setMode(mode) {
        L.readMode = mode;
        window.Storage?.setPref('readMode', mode);
        L.renderModebar();
        L.renderPage(L.currentPage);
    }
    function updateAutoBtn() {
        const b = document.getElementById('btnAutoScroll');
        if (b) b.classList.toggle('on', !!L.autoTimer);
    }
    function stopAutoScroll() {
        if (L.autoTimer) { clearInterval(L.autoTimer); L.autoTimer = null; }
        updateAutoBtn();
    }
    function toggleAutoScroll() {
        if (L.autoTimer) { stopAutoScroll(); MH.toast?.('Défilement auto arrêté'); return; }
        if (L.readMode !== 'scroll') setMode('scroll');
        let acc = 0;
        L.autoTimer = setInterval(() => {
            acc += (+L.rs.autospeed || 1.4);
            const step = Math.floor(acc);
            if (step >= 1) { window.scrollBy(0, step); acc -= step; }
            if (window.innerHeight + Math.ceil(window.scrollY) >= document.body.scrollHeight - 2) {
                stopAutoScroll();
                if (L.neighborChapter(1)) setTimeout(() => L.goChapter(1), 700);
            }
        }, 16);
        updateAutoBtn();
        MH.toast?.('Défilement auto · A pour arrêter, [ ] vitesse');
    }
    function bumpAutoSpeed(delta) {
        let v = Math.round(((+L.rs.autospeed || 1.4) + delta) * 10) / 10;
        v = Math.max(0.4, Math.min(8, v));
        L.rs.autospeed = v;
        window.Storage?.setPref('reader_autospeed', v);
        const lbl = document.getElementById('rsAutoVal'); if (lbl) lbl.textContent = v.toFixed(1) + '×';
        const rng = document.getElementById('rsAuto');    if (rng) rng.value = v;
        if (L.autoTimer) MH.toast?.('Vitesse : ' + v.toFixed(1) + '×');
    }

    return { bindWheel, bumpAutoSpeed, resetPagedScroll, scrollOrStep, stopAutoScroll, toggleAutoScroll, tourner, updateAutoBtn };
};
