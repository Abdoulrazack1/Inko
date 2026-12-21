// lecteur-clavier.js — passer d’un chapitre à l’autre, et les touches du clavier
//
// Sorti de chapitre.js (ARC-02). `L` est l'état du lecteur, en LECTURE SEULE :
// ces fonctions le consultent, seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.clavier = function (L) {
    'use strict';

    // ── Transition de fin/début de chapitre (façon Mihon) ──
    function showChapterTransition(delta) {
        const target = neighborChapter(delta);
        const ex = document.getElementById('chapTransition');
        if (ex) { // déjà affichée → confirme
            if (target) goChapter(delta);
            return;
        }
        if (delta > 0 && L.rs.seuilLu !== 'manuel' && API.isLoggedIn()) L.markChapterRead();
        const ov = document.createElement('div');
        ov.id = 'chapTransition';
        ov.className = 'chap-transition';
        ov.innerHTML = `
            <div class="chap-transition-card">
                <div class="chap-transition-label">${delta > 0 ? 'Fin du chapitre' : 'Début du chapitre'} ${MH.esc(String(L.currentChap.chapter))}</div>
                ${target ? `
                    <div class="chap-transition-next">${delta > 0 ? 'À suivre' : 'Précédent'} : <strong>Chapitre ${MH.esc(String(target.chapter))}</strong>${target.title ? ' — ' + MH.esc(target.title) : ''}</div>
                    <div class="chap-transition-actions">
                        <button class="btn btn-primary" id="ctGo">${delta > 0 ? 'Chapitre suivant →' : '← Chapitre précédent'}</button>
                        <button class="btn btn-ghost btn-sm" id="ctStay">Rester ici</button>
                    </div>
                    <div class="chap-transition-hint">Appuie encore sur ${delta > 0 ? '→' : '←'} pour continuer</div>
                ` : `
                    <div class="chap-transition-next">${delta > 0 ? "C'est le dernier chapitre disponible. Reviens plus tard !" : "C'est le premier chapitre."}</div>
                    <div class="chap-transition-actions">
                        <a class="btn btn-primary" href="serie.html?id=${encodeURIComponent(L.manga.id)}">Retour à la série</a>
                        <button class="btn btn-ghost btn-sm" id="ctStay">Rester ici</button>
                    </div>
                `}
            </div>`;
        document.body.appendChild(ov);
        ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
        ov.querySelector('#ctStay')?.addEventListener('click', () => ov.remove());
        ov.querySelector('#ctGo')?.addEventListener('click', () => goChapter(delta));
        // Fermeture auto si on ne confirme pas
        setTimeout(() => { document.getElementById('chapTransition')?.remove(); }, 8000);
    }

    // Boutons « + / − » du panneau, touches + et −, Ctrl + molette.
    // Tout le travail est dans `appliquerZoom` : ici il ne reste que le pas.
    window.changeZoom = function (delta) { L.appliquerZoom(L.zoom + delta); };

    window.toggleFullscreen = function () {
        const inReal = !!document.fullscreenElement;
        const inFallback = document.body.classList.contains('reader-fullscreen');
        if (!inReal && !inFallback) {
            // Entrer : vrai plein écran OS si possible, sinon repli plein cadre
            let req;
            try { req = document.documentElement.requestFullscreen?.(); } catch (e) { window.MH?.err?.('chapitre.js', e); }
            if (req && req.catch) req.catch(() => { document.body.classList.add('reader-fullscreen'); L.rerender(); });
            else if (!req) { document.body.classList.add('reader-fullscreen'); L.rerender(); }
        } else if (inReal) {
            document.exitFullscreen?.();
        } else {
            // Sortir du repli (pas de vrai plein écran natif)
            document.body.classList.remove('reader-fullscreen');
            L.rerender();
        }
    };
    // Synchronise le rendu avec l'état réel du plein écran navigateur (vrai plein écran OS)
    document.addEventListener('fullscreenchange', () => {
        document.body.classList.toggle('reader-fullscreen', !!document.fullscreenElement);
        L.rerender();
    });

    function neighborChapter(delta) {
        // Tri robuste aux numéros non numériques (« Extra », « Bonus 1 »… — audit
        // N54) : a.chapter - b.chapter donnait NaN → ordre imprévisible et
        // « chapitre suivant » pouvant sauter au mauvais endroit. Les entrées non
        // numériques sont classées en fin de liste, entre elles par texte.
        const asc = chapitresTries();
        const idx = asc.findIndex(c => c.id === L.currentChap.id);
        if (idx < 0) return null;
        // Seules les entrées CONSTATÉES vides dans la session sont sautées.
        // Pas `pages === 0` : WeebCentral, SushiScan et les sources de romans
        // écrivent 0 pour « inconnu » — le prendre pour « vide » sauterait
        // tous leurs chapitres.
        const vides = chapitresVides();
        for (let t = idx + delta; t >= 0 && t < asc.length; t += delta) {
            const c = asc[t];
            if (vides.has(String(c.id)) || enDouble(c, L.currentChap)) continue;
            if (delta > 0 && sautables.has(numeroDe(c))) continue;
            // Plusieurs versions du même numéro : celle de la langue qu'on lit.
            return asc.find(o => o.lang === L.currentChap.lang && !vides.has(String(o.id)) && enDouble(o, c)) || c;
        }
        return null;
    }
    const numeroDe = (c) => { const n = parseFloat(c.chapter); return Number.isFinite(n) ? n : null; };
    // LEC-08 : le même numéro dans une autre langue n'est pas « la suite ». Deux
    // entrées de même numéro ET de même langue restent distinctes : ce peut
    // être un chapitre en deux parties, ou une numérotation reprise par tome.
    function enDouble(a, b) {
        return a.id !== b.id && numeroDe(a) !== null && numeroDe(a) === numeroDe(b)
            && !!a.lang && !!b.lang && a.lang !== b.lang && (!a.volume || !b.volume || String(a.volume) === String(b.volume));
    }
    // Numéros déjà lus à sauter en avançant — seulement si on l'a demandé.
    const sautables = new Set();
    async function chargerLus() {
        const avant = neighborChapter(1)?.id;
        sautables.clear();
        if (window.Storage?.getPref('reader_sauter_lus') === '1' && API.isLoggedIn()) try {
            for (const c of (await API.me.readChapters())?.[L.manga.id] || []) {
                const n = parseFloat(c.chapter);
                if (Number.isFinite(n)) sautables.add(n);
            }
        } catch (e) { return; }   // hors ligne : rien à sauter
        if (neighborChapter(1)?.id !== avant) L.suiteChangee();
    }
    // Un seul ordre de chapitres pour tout le lecteur. La barre d'outils, le
    // bloc « À suivre » et l'enchaînement triaient chacun par
    // `a.chapter - b.chapter`, qui rend NaN dès qu'un numéro n'est pas un
    // nombre : trois voisins possibles pour un même chapitre.
    function chapitresTries() {
        const num = c => { const n = parseFloat(c.chapter); return isNaN(n) ? null : n; };
        return [...L.chapters].sort((a, b) => {
            const na = num(a), nb = num(b);
            if (na !== null && nb !== null) return na - nb;
            if (na !== null) return -1;
            if (nb !== null) return 1;
            return String(a.chapter).localeCompare(String(b.chapter), 'fr');
        });
    }
    function urlChapitre(c, saut) {
        return `chapitre.html?manga=${encodeURIComponent(L.manga.id)}&chapter=${encodeURIComponent(c.id)}&source=${encodeURIComponent(API.sources.current)}`
            + (saut ? `&saut=${saut}` : '');
    }
    function goChapter(delta) {
        const c = neighborChapter(delta);
        if (c) window.location.href = urlChapitre(c, delta);
    }
    const CLE_VIDES = 'inko_chapitres_vides';
    function chapitresVides() {
        try { return new Set(JSON.parse(sessionStorage.getItem(CLE_VIDES) || '[]')); }
        catch (e) { return new Set(); }   // stockage refusé (navigation privée) : rien à sauter
    }
    function retenirChapitreVide(id) {
        const v = chapitresVides(); v.add(String(id));
        try { sessionStorage.setItem(CLE_VIDES, JSON.stringify([...v].slice(-200))); }
        catch (e) { window.MH?.err?.('chapitre.js', e); }
    }

    function bindKeyboard() {
        // Double-clic sur une planche : cadrer la case désignée (ou dézoomer).
        // C'était un 100 % ↔ 150 % partant du haut de la planche, qui ne
        // gardait même pas le point cliqué sous le curseur.
        document.getElementById('readerPagesArea')?.addEventListener('dblclick', e => {
            const img = e.target.closest('.reader-page-img');
            if (!img) return;
            e.preventDefault();
            L.zoomerSurCase({ x: e.clientX, y: e.clientY }, img);
        });
        // Les touches du lecteur sont les siennes : les raccourcis globaux
        // (B bibliothèque, H accueil, ? aide…) ne doivent pas partir en même temps.
        window.MH?.reserverTouches?.(['n', 'N', 'p', 'P', 'b', 'B', 'h', 'H', 's', 'S', '?', 'a', 'A',
            'j', 'J', 'i', 'I', 'f', 'F', 'g', 'G', 'c', 'C', '+', '-', '=', '[', ']', ' ']);
        // LEC-01 : une case ou un curseur des réglages a le focus après un
        // clic — et `toucheIgnoree` écarte tout INPUT. Échap ne fermait donc
        // plus le panneau. Dans le panneau, Échap le ferme toujours (aucun de
        // ses champs n'a d'usage propre de cette touche). Écouteur à part,
        // posé AVANT le principal : celui-ci garde sa règle en première ligne.
        document.addEventListener('keydown', e => {
            if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey) return;
            const panneau = document.getElementById('readerSettings');
            if (!panneau || !panneau.contains(e.target)) return;
            e.preventDefault();
            e.stopImmediatePropagation();   // le principal ne doit pas traiter ce même Échap
            L.toggleReaderSettings();
            document.getElementById('btnReaderSettings')?.focus({ preventScroll: true });
        });
        window.MHTouches?.reserver('images');
        document.addEventListener('keydown', e => {
            if (MH.toucheIgnoree(e)) return;
            const rtl = L.rs.direction === 'rtl';
            // Touches globales (tous modes)
            switch (window.MHTouches ? window.MHTouches.canonique(e.key, 'images') : e.key) {   // UXD-24 : la touche choisie
                case 'n': case 'N': goChapter(1); return;
                case 'p': case 'P': goChapter(-1); return;
                case 'f': case 'F': window.toggleFullscreen(); return;
                case '+': case '=': window.changeZoom(10); return;
                case '-': window.changeZoom(-10); return;
                case 's': case 'S': case '?': case 'h': case 'H': L.toggleReaderSettings(); return;
                case 'a': case 'A': L.toggleAutoScroll(); return;
                case 'b': case 'B': e.preventDefault(); L.toggleBookmark(); return;   // sinon le « b » s'écrit dans le champ de la note
                case 'j': case 'J': L.openNotes(); return;
                case 'i': case 'I': L.toggleImmersive(); return;
                case 'g': case 'G': L.ouvrirGrille(); return;   // LEC-05
                case 'c': case 'C': L.basculerTiroir(); return;   // LEC-04
                case '[': L.bumpAutoSpeed(-0.2); return;
                case ']': L.bumpAutoSpeed(0.2); return;
                case 'Escape':
                    if (L.zoomCaseActif()) { L.quitterZoomCase(); return; }
                    if (document.body.classList.contains('reader-immersive')) { L.toggleImmersive(); return; }
                    if (document.getElementById('chapTransition')) { document.getElementById('chapTransition').remove(); return; }
                    if (L.autoTimer) { L.stopAutoScroll(); return; }
                    if (document.getElementById('readerSettings')) L.toggleReaderSettings(); return;
            }
            // En défilement : on laisse le scroll natif
            if (L.readMode === 'scroll') return;
            switch (e.key) {
                // Gauche/Droite = sens de lecture (tourne la page/planche)
                case 'ArrowRight': e.preventDefault(); window.navStep(rtl ? -1 : 1); break;
                case 'ArrowLeft':  e.preventDefault(); window.navStep(rtl ? 1 : -1); break;
                // Haut/Bas/Espace = défile dans la page si elle dépasse, sinon tourne
                case ' ': case 'ArrowDown': e.preventDefault(); L.scrollOrStep(1); break;
                case 'ArrowUp': e.preventDefault(); L.scrollOrStep(-1); break;
                case 'PageDown': e.preventDefault(); L.scrollOrStep(1); break;
                case 'PageUp': e.preventDefault(); L.scrollOrStep(-1); break;
                case 'Home': window.goToPage(1); break;
                case 'End':  window.goToPage(L.totalPages); break;
            }
        });
        brancherManette();
    }

    // LEC-18 : manette et télécommande. Mêmes gestes qu'au clavier ; en
    // défilement, la croix et le stick font défiler la fenêtre.
    function brancherManette() {
        if (!window.MHManette) return;
        const sens = () => (L.rs.direction === 'rtl' ? -1 : 1);
        const enDefilement = () => L.readMode === 'scroll';
        const pas = d => window.scrollBy({ top: d * window.innerHeight * 0.85, behavior: 'smooth' });
        window.MHManette.brancher({
            pagePrec: () => (enDefilement() ? pas(-1) : window.navStep(-sens())),
            pageSuiv: () => (enDefilement() ? pas(1) : window.navStep(sens())),
            haut: () => (enDefilement() ? pas(-0.5) : L.scrollOrStep(-1)),
            bas: () => (enDefilement() ? pas(0.5) : L.scrollOrStep(1)),
            chapPrec: () => goChapter(-1),
            chapSuiv: () => goChapter(1),
            zoomMoins: () => window.changeZoom(-10),
            zoomPlus: () => window.changeZoom(10),
            reglages: () => L.toggleReaderSettings(),
            retour: () => {
                if (L.zoomCaseActif()) { L.quitterZoomCase(); return; }
                if (document.body.classList.contains('reader-immersive')) { L.toggleImmersive(); return; }
                if (document.getElementById('readerSettings')) L.toggleReaderSettings();
            },
            defiler: px => {
                const zone = document.getElementById('readerPagesArea');
                if (!enDefilement() && zone && zone.scrollHeight > zone.clientHeight + 2) zone.scrollBy(0, px);
                else window.scrollBy(0, px);
            },
        });
    }

    return { bindKeyboard, chapitresTries, chargerLus, goChapter, neighborChapter, retenirChapitreVide, showChapterTransition, urlChapitre };
};
