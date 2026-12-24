// ============================================================
// bibliotheque-detail.js — la série choisie, à droite de la bibliothèque (UXD-22)
// ------------------------------------------------------------
// Sur un grand écran, regarder dix séries de sa bibliothèque voulait dire dix
// allers-retours, et retrouver sa place à chaque fois. Un clic montre
// maintenant la série dans un panneau : où l'on en est, le résumé, les
// derniers chapitres, et de quoi reprendre. La grille ne bouge pas.
//
// Rien n'est retiré : Ctrl+clic, clic du milieu et double-clic ouvrent la page
// comme avant, et « ⋯ » › « Panneau de détail » rend le clic d'avant.
// Sous 1400 px, il ne resterait plus assez de grille : le panneau n'existe pas.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    const CLE = 'inko_biblio_detail';
    const large = window.matchMedia('(min-width: 1400px)');
    const DERNIERS = 6;

    let panneau = null, ouverte = null, carteDe = null, tour = 0;

    const voulu = () => { try { return localStorage.getItem(CLE) !== 'non'; } catch (e) { return true; } };
    // PLT-11 : à la télécommande, OK ouvre tout de suite, sans panneau à traverser.
    const actif = () => large.matches && voulu() && !document.documentElement.hasAttribute('data-tele');

    const liste = (r) => (Array.isArray(r) ? r : (r?.results || r?.chapters || []));
    const numero = (c) => { const n = parseFloat(String(c.chapter ?? '').replace(',', '.')); return Number.isFinite(n) ? n : -1; };

    /** Les derniers chapitres, un par numéro : deux équipes sur le même ne font qu'une ligne. */
    function derniersChapitres(r, n = DERNIERS) {
        const vus = new Set();
        return liste(r).slice().sort((a, b) => numero(b) - numero(a))
            .filter((c) => { const k = String(c.chapter); if (vus.has(k)) return false; vus.add(k); return true; })
            .slice(0, n);
    }

    function tete(s) {
        const pct = s.total > 0 ? Math.min(100, Math.round(s.lus / s.total * 100)) : 0;
        return MH.html`
            <button type="button" class="header-icon-btn bd-fermer" aria-label="Fermer le panneau" title="Fermer (Échap)">${MH.brut(MH.icon('fermer', 18))}</button>
            <img class="bd-couv" src="${MH.brut(MH.cover(s.cover, MH.placeholderCover(s.id)))}" alt="">
            <h2 class="bd-titre">${s.titre}</h2>
            <p class="bd-meta">${[s.statut, s.nomSource].filter(Boolean).join(' · ')}</p>
            ${s.total > 0 ? MH.html`<div class="bd-avance">
                <div class="lib2-progress"><div class="lib2-progress-fill" data-pct="${pct}"></div></div>
                <span>${s.lus} sur ${s.total} lus</span></div>` : ''}
            <div class="bd-actions">
                ${s.lire ? MH.html`<a class="btn btn-primary" data-bd-lire href="${s.lire}">${s.libelle}</a>
                <a class="btn btn-secondary" href="${s.fiche}">Ouvrir la fiche</a>`
                : MH.html`<a class="btn btn-primary" data-bd-lire href="${s.fiche}">Ouvrir la fiche</a>`}
            </div>
            <div data-bd-suite aria-busy="true"><p class="bd-meta">Chargement…</p></div>`;
    }

    function suite(s, m, chapitres) {
        const genres = [...(m?.tags || []), ...(m?.genres || [])].map((g) => (typeof g === 'string' ? g : g?.name || ''))
            .filter((g, i, t) => g && t.indexOf(g) === i).slice(0, 6);
        const resume = MH.apercuRapide?.resumeCourt(m?.description) || '';
        return MH.html`
            ${genres.length ? MH.html`<div class="bd-genres">${genres.map((g) => MH.html`<a class="tag tag-link" href="${'genre.html?nom=' + encodeURIComponent(g)}">${window.MHGenres?.nom(g) || g}</a>`)}</div>` : ''}
            ${resume && MH.html`<p class="bd-resume">${resume}</p>`}
            ${chapitres?.length ? MH.html`<h3 class="bd-sous">Derniers chapitres</h3>
                <ul class="bd-chapitres">${chapitres.map((c) => MH.html`<li><a href="${MH.readerHref(s.id, c.id, s.source)}">
                    <span>${MH.unitLabel(s.source, { short: true })} ${MH.chapNum(c.chapter)}</span>
                    <span class="bd-chap-titre">${c.title || ''}</span></a></li>`)}</ul>` : ''}
            ${!m && !chapitres ? MH.html`<p class="bd-meta">La source ne répond pas : le résumé et les chapitres manquent pour l’instant.</p>` : ''}`;
    }

    function creer() {
        panneau = document.createElement('aside');
        panneau.className = 'bd-panneau';
        panneau.setAttribute('aria-label', 'Série choisie');
        panneau.addEventListener('click', (e) => { if (e.target.closest('.bd-fermer')) fermer(); });
        (document.querySelector('main') || document.body).append(panneau);
    }

    /**
     * @param {{ id: string, source: string, titre: string, cover?: string, statut?: string, nomSource?: string,
     *   lus: number, total: number, lire: string, fiche: string, libelle: string }} s
     * @param {HTMLElement} carte
     * @param {{ clavier?: boolean }} [o]
     */
    async function ouvrir(s, carte, { clavier = false } = {}) {
        if (ouverte === s.id && !clavier) return;
        if (!panneau) creer();
        const my = ++tour;
        carteDe?.classList.remove('lib2-card--ouverte');
        ouverte = s.id; carteDe = carte;
        carte?.classList.add('lib2-card--ouverte');
        panneau.innerHTML = tete(s);
        panneau.querySelectorAll('[data-pct]').forEach((b) => { b.style.width = b.dataset.pct + '%'; });
        panneau.scrollTop = 0;
        document.body.classList.add('avec-detail');
        // À la souris le focus reste dans la grille ; au clavier, il suit.
        if (clavier) panneau.querySelector('[data-bd-lire]')?.focus({ preventScroll: true });

        const [m, r] = await Promise.all([
            window.API.mangas.getFrom(s.source, s.id).catch(() => null),
            window.API.mangas.chaptersFor(s.source, s.id, { limit: 500 }).catch(() => null),
            MH.charger('assets/js/genres.js').catch(() => null),
        ]);
        if (my !== tour) return;   // une autre série a été choisie entre-temps
        const zone = panneau.querySelector('[data-bd-suite]');
        zone.removeAttribute('aria-busy');
        zone.innerHTML = suite(s, m, r && derniersChapitres(r));
    }

    function fermer() {
        if (!ouverte) return;
        tour++;
        const dedans = panneau.contains(document.activeElement);
        const id = ouverte;
        ouverte = null;
        document.body.classList.remove('avec-detail');
        panneau.innerHTML = '';
        // La grille a pu être repeinte : on retrouve la carte par sa série.
        const carte = carteDe?.isConnected ? carteDe : [...document.querySelectorAll('#libGrid .lib2-card')].find((c) => c.dataset.mangaId === id);
        carte?.classList.remove('lib2-card--ouverte');
        if (dedans) carte?.focus({ preventScroll: true });
        carteDe = null;
    }

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !ouverte || e.defaultPrevented || document.querySelector('.lib-pop:not([hidden]), .mh-modal-veil, .mh-feuille')) return;
        fermer();
    });
    document.addEventListener('click', (e) => { if (e.target.closest('.lib2-tab')) fermer(); });
    large.addEventListener?.('change', () => { if (!large.matches) fermer(); });

    // Le réglage, dans « ⋯ » : à portée de la main de qui préfère l'ancien clic.
    const item = document.getElementById('btnLibDetail');
    const peindre = () => item?.setAttribute('aria-checked', String(voulu()));
    item?.addEventListener('click', () => {
        const oui = !voulu();
        try { localStorage.setItem(CLE, oui ? 'oui' : 'non'); } catch (e) { MH.err?.('bibliotheque-detail', e); }
        if (!oui) fermer();
        peindre();
        MH.toast?.(oui ? 'Un clic ouvre le panneau de détail' : 'Un clic ouvre la lecture ou la fiche');
    });
    peindre();

    window.MHDetail = { actif, ouvrir, fermer, derniersChapitres, ouverte: () => ouverte };
})();
