// lecteur-suite.js — passer d'un chapitre au suivant : en défilement, sur place ; en pages, après un délai
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.suite = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;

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
        if (!L.chapters || !L.currentChap) return null;
        return L.neighborChapter(1);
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
    const oublierSuite = () => { suite = null; };
    // Touche Fin maintenue, ascenseur tenu en bas : chaque chapitre accroché
    // était aussitôt franchi, donc marqué lu — dix en neuf secondes. Un chapitre
    // atteint sur place ne compte, et n'appelle le suivant, qu'une fois la moitié
    // de ses planches passées à l'écran.
    /** @type {Set<number>|null} */
    let vues = null;
    function survole(p) {
        if (!vues) return false;
        vues.add(p);
        return vues.size < L.totalPages / 2;
    }
    async function preparerSuite() {
        if (suite || L.readMode !== 'scroll') return;
        const chap = chapitreSuivant();
        if (!chap) return;
        const pourChap = L.currentChap.id;
        suite = { chap, pages: null, ratios: [], el: null };
        let data;
        try { data = await API.mangas.pages(chap.id); } catch (e) { suite = null; return; }
        // Entre-temps : mode changé, chapitre changé, ou rendu refait.
        if (L.readMode !== 'scroll' || L.currentChap.id !== pourChap || !suite || suite.chap !== chap) return;
        const liste = data?.pages || [];
        if (!liste.length) { suite = null; return; }
        suite.pages = liste;
        const zone = document.getElementById('readerPagesArea');
        const colonne = zone?.querySelector('.reader-scroll-wrapper');
        if (!colonne) { suite = null; return; }
        const widthPct = Math.max(20, Math.min(100, L.zoom));
        const el = document.createElement('section');
        el.className = 'reader-suite';
        el.setAttribute('aria-label', `Suite : chapitre ${chap.chapter}`);
        el.innerHTML = `<div class="reader-suite-tete">${MH.esc(MH.unitLabel(API.sources.current, { short: true }))} ${MH.esc(String(chap.chapter))}${chap.title ? ' · ' + MH.esc(chap.title) : ''}</div>
            <div class="reader-scroll-wrapper" style="--ecart:${L.rs.gap}px;--large:${widthPct}%">
            ${liste.map((p, i) => { const b = L.boitePour(L.RATIO_DEFAUT); return `<img class="reader-page-img reader-suite-img" data-i="${i}" alt="Page ${i + 1}" loading="lazy" decoding="async"
                style="width:${b.w}px;height:${b.h}px" src="${MH.esc(L.pageSrc(p))}">`; }).join('')}
            </div>`;
        el.querySelectorAll('.reader-suite-img').forEach(im => im.addEventListener('load', () => {
            if (!im.naturalWidth) return;
            im.classList.add('loaded');   // même fondu que les planches du chapitre
            const r = im.naturalHeight / im.naturalWidth;
            suite && (suite.ratios[+im.dataset.i] = r);
            L.poserBoite(im, r, L.boitePour(r));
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
        if (!suite?.el || L.readMode !== 'scroll') return;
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

        L.currentChap = s.chap;
        L.pages = s.pages;
        L.totalPages = L.pages.length;
        L.pageRatios.clear();
        s.ratios.forEach((r, i) => { if (r) L.pageRatios.set(i, r); });
        L.currentPage = k + 1;
        vues = new Set();
        suite = null;
        annulerEnchainement();
        history.replaceState(null, '', `chapitre.html?manga=${encodeURIComponent(L.manga.id)}&chapter=${encodeURIComponent(L.currentChap.id)}&source=${encodeURIComponent(API.sources.current)}`);
        document.getElementById('pageTitle').textContent =
            `${L.manga.title} — ${MH.unitLabel(API.sources.current, { short: true })} ${L.currentChap.chapter}`;
        L.renderToolbar();
        L.renderModebar();
        L.renderPage(L.currentPage);
        L.renderThumbnails();
        L.renderNavigation();
        L.renderNextChapter();
        L.renderDetails();
        const img = document.querySelector(`.reader-page-img[data-page="${k + 1}"]`);
        // `instant` : le document défile en douceur (scroll-behavior: smooth),
        // et une compensation animée se verrait glisser.
        if (img) window.scrollBy({ top: img.getBoundingClientRect().top - haut, behavior: 'instant' });
        L.saveProgress();
        L.reagir(false);
        L.preloadNextChapter();
        const hA11y = document.getElementById('readerTitreA11y');
        if (hA11y) hA11y.textContent = `${L.manga.title} — chapitre ${L.currentChap.chapter}`;
        MH.announce?.(`Chapitre ${L.currentChap.chapter}`);
    }

    function annulerEnchainement() {
        clearTimeout(minuterieEnchainement);
        minuterieEnchainement = null;
        document.getElementById('autoNextCountdown')?.remove();
    }
    function armerEnchainement(next) {
        annulerEnchainement();
        if (!next || L.currentPage < L.totalPages) return;   // seulement à la fin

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
            window.location.href = L.urlChapitre(next);
        }, AUTONEXT_MS);
    }

    return { annulerEnchainement, armerEnchainement, autoNextActif, chapitreSuivant, oublierSuite, preparerSuite, survole };
};
