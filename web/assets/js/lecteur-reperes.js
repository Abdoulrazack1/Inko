// lecteur-reperes.js — se repérer dans le chapitre : barre de progression, miniatures, page précédente et suivante, chapitre suivant
//
// Sorti de chapitre.js (ARC-02). `L` est l'état du lecteur, en LECTURE SEULE :
// ces fonctions le consultent, seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.reperes = function (L) {
    'use strict';

    // ── Barre de progression cliquable (audit AMEL-19) ───────
    // Sur un chapitre de 326 pages, la navigation n'existait qu'en séquentiel
    // ou par saisie du numéro. La barre affichait déjà la position : elle
    // devient le moyen de la CHANGER, ce que tout lecteur suppose d'une barre
    // de progression.
    //
    // Câblée une seule fois (marqueur data-arme) : updateUIPage est appelée à
    // chaque page, on ne veut pas empiler 326 écouteurs.
    function armerBarreProgression() {
        const bar = document.querySelector('.reader-progressbar');
        if (!bar) return;
        for (const [a, v] of [['min', 1], ['max', L.totalPages || 1], ['now', L.currentPage || 1]]) bar.setAttribute('aria-value' + a, String(v));
        bar.setAttribute('aria-valuetext', `Page ${L.currentPage} sur ${L.totalPages}`);
        if (bar.dataset.arme === '1') return;
        bar.dataset.arme = '1';
        bar.setAttribute('role', 'slider');
        bar.setAttribute('aria-label', 'Progression dans le chapitre');
        bar.tabIndex = 0;

        const pageSousCurseur = (e) => {
            const r = bar.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
            return Math.min(L.totalPages, Math.max(1, Math.round(ratio * L.totalPages) || 1));
        };
        bar.addEventListener('click', (e) => {
            const n = pageSousCurseur(e);
            if (typeof window.goToPage === 'function') window.goToPage(n);
        });
        // Aperçu au survol : sauter à l'aveugle dans 326 pages n'aiderait pas.
        bar.addEventListener('mousemove', (e) => {
            bar.title = `Aller à la page ${pageSousCurseur(e)} sur ${L.totalPages}`;
        });
        // Au clavier, la barre se comporte comme le curseur qu'elle annonce.
        bar.addEventListener('keydown', (e) => {
            const pas = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1
                : e.key === 'PageDown' ? 10 : e.key === 'PageUp' ? -10 : 0;
            if (!pas) return;
            e.preventDefault();
            const n = Math.min(L.totalPages, Math.max(1, L.currentPage + pas));
            if (typeof window.goToPage === 'function') window.goToPage(n);
        });
    }

    // Recentre la miniature active dans SA bande horizontale uniquement
    // (ne touche jamais au scroll de la fenêtre → corrige les sauts de page)
    function centerActiveThumb() {
        const strip = document.getElementById('readerThumbnails');
        const thumb = strip?.querySelector('.reader-thumb.active');
        if (!strip || !thumb) return;
        const target = thumb.offsetLeft - (strip.clientWidth / 2) + (thumb.clientWidth / 2);
        strip.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
    }

    // Positionne la fenêtre au bon endroit à l'ouverture (corrige « ne démarre pas à la 1re page »)
    // `page` explicite : au changement de mode, l'observateur de
    // defilement repose `currentPage` a 1 des que les premieres planches
    // entrent dans la fenetre — avant que ce minuteur ne parte. Lire
    // `currentPage` ici ramenait donc en haut, ce qui etait precisement le
    // defaut qu'on corrige.
    function applyInitialScroll(page) {
        // À l'ouverture (pas au changement de mode, où `page` est donné) :
        // la position fine notée sur cet appareil, si elle désigne la même
        // planche à une près — l'observateur compte une planche comme « vue »
        // dès 30 % visible, la page sauvegardée peut donc précéder l'ancre.
        let cible = page || L.currentPage;
        const fine = page ? null : L.lirePositionFine();
        if (fine && Math.abs(fine.p - cible) <= 1) cible = fine.p;
        const frac = fine && fine.p === cible ? fine.f : 0;
        if (L.readMode !== 'scroll' || !(cible > 1 || frac > 0)) {
            window.scrollTo(0, 0);   // démarre toujours en haut (page 1 visible)
            return;
        }
        // Viser UNE fois ne suffit pas : la hauteur des planches bouge pendant
        // que les premieres images arrivent, et la cible glisse sous le
        // curseur. Mesure sur Blue Lock, 73 pages : un seul `scrollIntoView`
        // a 250 ms posait le defilement a 10 815 px sur un chapitre qui n'en
        // fait que 11 109 — le bas du chapitre, pas la page 20.
        //
        // On rectifie donc pendant une seconde et demie, et on s'arrete des
        // que le lecteur defile lui-meme : reprendre la main sur son propre
        // defilement serait pire que de rater la page.
        // On s'arrete au premier geste du lecteur, pas au premier mouvement
        // du defilement : les images qui arrivent au-dessus font bouger
        // `scrollY` toutes seules, et prendre ca pour un geste faisait
        // abandonner l'ancrage des la premiere planche chargee.
        let essais = 0, rendu = false;
        const lacher = () => { rendu = true; };
        const GESTES = ['wheel', 'touchstart', 'keydown', 'mousedown'];
        GESTES.forEach(g => window.addEventListener(g, lacher, { once: true, passive: true }));
        const arreter = () => GESTES.forEach(g => window.removeEventListener(g, lacher));
        const viser = () => {
            if (rendu || L.readMode !== 'scroll') { arreter(); return; }
            const img = document.querySelector(`.reader-page-img[data-page="${cible}"]`);
            if (img) {
                const r = img.getBoundingClientRect();
                const ecart = r.top + frac * r.height;   // 0 : la ligne lue est en haut de l'écran
                if (Math.abs(ecart) > 8) window.scrollBy(0, ecart);
            }
            if (++essais < 14) setTimeout(viser, 130);
            else arreter();
        };
        setTimeout(viser, 120);
    }

    // ── Miniatures ──
    function renderThumbnails() {
        const el = document.getElementById('readerThumbnails');
        if (!el) return;
        el.innerHTML = L.pages.map((p, i) => `
            <div class="reader-thumb ${i + 1 === L.currentPage ? 'active' : ''}" data-page="${i + 1}" data-act="page" data-arg="${i + 1}">
                <img src="${MH.cover(p.urlSaver, p.url)}" alt="p${i+1}" loading="lazy">
                <div class="reader-thumb-num">${i + 1}</div>
            </div>`).join('');
    }

    // ── Grille de toutes les planches (LEC-05) ──
    // La bande de miniatures montre six planches à la fois : retrouver une
    // double page au milieu d'un chapitre de 60 planches demandait de la faire
    // défiler à l'aveugle. La grille les montre toutes d'un coup, la planche
    // en cours encadrée ; un toucher y mène.
    let grilleOuverte = null;
    async function ouvrirGrille() {
        if (grilleOuverte) { grilleOuverte.fermer(); return; }
        if (!L.pages || !L.pages.length) return;
        // La feuille n'est pas chargée avec le lecteur : elle vient au
        // premier usage.
        if (!MH.feuille) {
            try { await MH.charger('assets/js/feuille.js'); } catch (e) { MH.toastErreur?.(e); return; }
        }
        const corps = document.createElement('div');
        corps.className = 'reader-grille';
        corps.setAttribute('role', 'list');
        corps.innerHTML = L.pages.map((p, i) => MH.html`
            <button type="button" role="listitem" class="reader-grille-case${i + 1 === L.currentPage ? ' active' : ''}"
                    data-act="page" data-arg="${i + 1}" aria-label="Page ${i + 1}"${i + 1 === L.currentPage ? MH.brut(' aria-current="page"') : ''}>
                <img src="${MH.cover(p.urlSaver, p.url)}" alt="" loading="lazy" decoding="async">
                <span class="reader-grille-num">${i + 1}</span>
            </button>`).join('');
        // Le saut lui-même passe par l'écouteur commun `data-act` du lecteur ;
        // ici on ne fait que refermer la feuille.
        corps.addEventListener('click', (e) => { if (e.target.closest('[data-act="page"]')) grilleOuverte?.fermer(); });
        const f = MH.feuille({ titre: `Toutes les planches · ${L.totalPages}`, hauteur: 'edition', contenu: corps,
            onFermeture: () => { grilleOuverte = null; } });
        grilleOuverte = f;
        const active = corps.querySelector('.active');
        requestAnimationFrame(() => { active?.scrollIntoView({ block: 'center' }); active?.focus({ preventScroll: true }); });
    }

    // ── Navigation ──
    function renderNavigation() {
        const el = document.getElementById('readerNavigation');
        if (!el) return;
        const trait = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
        const bouton = (page, dehors, classe, titre, contenu) => `<button class="reader-nav-btn ${classe}" data-act="page" data-arg="${page}" ${dehors ? 'disabled' : ''} title="${titre}" aria-label="${titre}">${contenu}</button>`;
        const debut = L.currentPage <= 1, fin = L.currentPage >= L.totalPages;
        // Au téléphone tout tient sur une rangée (chapitre.css) : les mots
        // s'effacent, les icônes et le curseur restent.
        el.innerHTML = `
        ${bouton(1, debut, 'reader-nav-edge', 'Première page (Début)', trait('M17 18l-6-6 6-6M7 6v12'))}
        ${bouton(L.currentPage - 1, debut, '', 'Page précédente', trait('M15 18l-6-6 6-6') + '<span class="reader-nav-mot">Précédente</span>')}
        <div class="reader-nav-center">
            <div class="reader-nav-page"><span class="reader-nav-mot">Page </span><strong>${L.currentPage}</strong> / ${L.totalPages}</div>
            <input type="range" class="reader-scrub" id="pageScrub" min="1" max="${L.totalPages}" value="${L.currentPage}"
                   style="${L.rs.direction === 'rtl' && L.readMode !== 'scroll' ? 'direction:rtl' : ''}"
                   title="Aller à la page…" aria-label="Aller à la page">
            <button type="button" class="reader-grille-btn" id="btnGrillePlanches" title="Toutes les planches (G)" aria-label="Grille de toutes les planches">${trait('M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z')}<span class="reader-nav-mot">Grille</span></button>
            <div class="reader-shortcuts">
                <span class="shortcut-key">← →</span> pages &nbsp;
                <span class="shortcut-key">B</span> signet &nbsp;
                <span class="shortcut-key">I</span> immersif &nbsp;
                <span class="shortcut-key">F</span> plein écran
            </div>
        </div>
        ${bouton(L.currentPage + 1, fin, '', 'Page suivante', '<span class="reader-nav-mot">Suivante</span>' + trait('M9 18l6-6-6-6'))}
        ${bouton(L.totalPages, fin, 'reader-nav-edge', 'Dernière page (Fin)', trait('M7 18l6-6-6-6M17 6v12'))}`;
        el.querySelector('#btnGrillePlanches')?.addEventListener('click', ouvrirGrille);
        const scrub = el.querySelector('#pageScrub');
        if (scrub) {
            window.MHBarre.jauge(scrub);
            scrub.addEventListener('input', () => window.goToPage(+scrub.value));
            // IX.8 : le curseur déplaçait bien, mais À L'AVEUGLE. Sur un
            // chapitre de 40 planches, chercher la page où la scène change
            // revenait à balayer au hasard, lâcher, regarder, recommencer —
            // chaque essai déclenchant un vrai chargement. La vignette remplace
            // cette boucle par un seul geste continu.
            window.MH?.lecteurCurseur?.equiper(scrub, () => L.pages);
        }
    }

    // ── Next chapter ──
    function renderNextChapter() {
        const el = document.getElementById('readerNextChapter');
        if (!el) return;
        // Même voisin que les touches N et la transition de fin : ce bloc
        // triait par `a.chapter - b.chapter`, qui rend NaN sur « Extra » ou
        // « Bonus 1 » — il pouvait annoncer un autre chapitre que celui où
        // menait la flèche.
        const next = L.neighborChapter(1);
        if (!next) { el.innerHTML = finDeSerie(); ensuiteDansLaSaga(el); return; }
        el.innerHTML = `
        <div class="reader-next-chapter">
            <div class="next-chapter-cover">
                <img src="${MH.cover(L.manga.coverThumb, L.manga.cover)}" alt="" loading="lazy">
            </div>
            <div class="next-chapter-info">
                <div class="next-chapter-label">À suivre</div>
                <div class="next-chapter-title">Chapitre ${MH.esc(next.chapter)}${next.title ? ' — ' + MH.esc(next.title) : ''}</div>
            </div>
            <a href="chapitre.html?manga=${encodeURIComponent(L.manga.id)}&chapter=${encodeURIComponent(next.id)}" class="btn btn-primary" id="btnNextChapterCTA">Lire →</a>
        </div>
        <label class="next-chapter-auto">
            <input type="checkbox" id="autoNextChap" ${L.autoNextActif() ? 'checked' : ''}>
            <span>Enchaîner automatiquement</span>
        </label>
        <label class="next-chapter-auto">
            <input type="checkbox" id="sauterLus" ${window.Storage?.getPref('reader_sauter_lus') === '1' ? 'checked' : ''}>
            <span>Sauter les chapitres déjà lus</span>
        </label>`;
        document.getElementById('sauterLus')?.addEventListener('change', (e) => {
            window.Storage?.setPref('reader_sauter_lus', e.target.checked ? '1' : '0');
            L.chargerLus();
        });
        document.getElementById('autoNextChap')?.addEventListener('change', (e) => {
            window.Storage?.setPref('reader_autonext', e.target.checked ? '1' : '0');
            if (e.target.checked) L.armerEnchainement(next);
            else L.annulerEnchainement();
        });
        if (L.autoNextActif()) L.armerEnchainement(next);
    }

    // Au dernier chapitre, le bloc « À suivre » disparaissait et la flèche
    // suivante restait grisée sans un mot : on ne savait pas si la série
    // était finie, en pause, ou si le suivant manquait.
    function finDeSerie() {
        const statut = L.manga?.status;
        const titre = statut === 'completed' ? 'Série terminée'
            : statut === 'cancelled' ? 'Série arrêtée'
            : statut === 'hiatus' ? 'Série en pause'
            : 'Tu es à jour';
        const texte = statut === 'completed' ? `Tu as lu le dernier chapitre de ${MH.esc(L.manga.title)}.`
            : statut === 'cancelled' ? "La publication a été arrêtée : il n'y aura pas de suite."
            : `C'est le dernier chapitre paru pour l'instant.`;
        return `
        <div class="reader-next-chapter reader-fin-serie" role="status">
            <div class="next-chapter-cover">
                <img src="${MH.cover(L.manga.coverThumb, L.manga.cover)}" alt="" loading="lazy">
            </div>
            <div class="next-chapter-info">
                <div class="next-chapter-label">${titre}</div>
                <div class="next-chapter-title">${texte}</div>
            </div>
            <a href="serie.html?id=${encodeURIComponent(L.manga.id)}&source=${encodeURIComponent(API.sources.current)}" class="btn btn-ghost">Voir la fiche</a>
        </div>`;
    }

    // BIB-15 : une série finie n'est pas toujours la fin de l'histoire.
    async function ensuiteDansLaSaga(el) {
        if (!API.isLoggedIn()) return;
        try {
            const favs = await API.me.favorites();
            if (!favs.find(f => String(f.mangaId) === String(L.manga.id))?.saga) return;
            await MH.charger('assets/js/sagas.js');
            const f = MH.sagas.suivante(favs, L.manga.id), bloc = el.querySelector('.reader-fin-serie');
            if (!f || !bloc) return;
            bloc.querySelector('.next-chapter-cover img').src = MH.cover(f.cover, MH.placeholderCover(f.mangaId));
            bloc.querySelector('.next-chapter-label').textContent = `Ensuite dans ${f.saga}`;
            bloc.querySelector('.next-chapter-title').textContent = MH.sagas.titreDe(f);
            const a = bloc.querySelector('a.btn');
            a.href = MH.sagas.lien(f); a.textContent = 'Ouvrir'; a.className = 'btn btn-primary';
        } catch (e) { window.MH?.err?.('lecteur-reperes.js', e); }
    }

    return { applyInitialScroll, armerBarreProgression, centerActiveThumb, ouvrirGrille, renderNavigation, renderNextChapter, renderThumbnails };
};
