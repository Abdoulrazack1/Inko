// ============================================================
// mode-tele.js — Inko sur une télévision (PLT-11)
// ------------------------------------------------------------
// Une télécommande n'a que quatre flèches, OK et Retour. Les flèches vont
// donc d'un bouton à l'autre selon leur place À L'ÉCRAN, pas dans l'ordre du
// code ; OK ouvre, Retour revient. La manette fait la même chose.
//
// theme.js décide si le mode est allumé (télévision reconnue, ou réglage) et
// agrandit la page avant la première peinture. Ce fichier n'est chargé qu'alors.
//
// Les menus, les onglets et les lecteurs ont déjà leurs flèches : ce qu'ils
// traitent (`preventDefault`) n'est pas traité ici.
// ============================================================
(function () {
    'use strict';
    window.MH = window.MH || {};
    if (window.MHTele) return;

    const DIRS = { ArrowUp: 'haut', ArrowDown: 'bas', ArrowLeft: 'gauche', ArrowRight: 'droite' };
    // « Retour » n'a pas le même nom partout : navigateur, Tizen (10009), webOS (461).
    const RETOURS = new Set(['GoBack', 'BrowserBack', 'XF86Back']);
    const CODES_RETOUR = new Set([10009, 461]);
    // Certaines télécommandes n'envoient pas Entrée mais « Select », qui ne clique pas tout seul.
    const OK = (e) => e.key === 'Select' || e.key === 'Accept' || e.keyCode === 41 || (e.key === 'Unidentified' && e.keyCode === 23);
    const CIBLES = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex]:not([tabindex="-1"]), [role="tab"], [role="button"], [role^="menuitem"]';
    const COUCHES = '.mh-modal, .mh-feuille.ouverte, dialog[open], [role=dialog][aria-modal=true], [role=menu]';
    const BARRES = '.reader-toolbar, .reader-modebar, .lecteur-pied, #readerSettings';
    const lecteur = /\/(chapitre|lecture|localreader)\.html$/.test(location.pathname);

    // ── Où aller ─────────────────────────────────────────────

    /**
     * Le voisin dans une direction : le plus proche, en restant de préférence
     * en face. À l'horizontale, on ne change pas de rangée (sauf `large`).
     * @param {{x:number,y:number,l:number,h:number}} de
     * @param {{x:number,y:number,l:number,h:number}[]} parmi
     * @param {'haut'|'bas'|'gauche'|'droite'} dir
     * @param {boolean} [large] accepter une autre rangée, faute de mieux
     * @returns {number} rang du voisin, ou -1
     */
    function voisin(de, parmi, dir, large) {
        const couche = dir === 'gauche' || dir === 'droite';
        const debut = (r) => (couche ? r.x : r.y), fin = (r) => (couche ? r.x + r.l : r.y + r.h);
        const bord = (r) => (couche ? r.y : r.x), autre = (r) => (couche ? r.y + r.h : r.x + r.l);
        const avant = dir === 'droite' || dir === 'bas';
        const milieu = (r) => (bord(r) + autre(r)) / 2;
        let choix = -1, mieux = Infinity;
        parmi.forEach((r, i) => {
            // Un peu de jeu : deux cartes voisines peuvent se toucher.
            const loin = avant ? debut(r) - fin(de) : debut(de) - fin(r);
            if (loin < -4) return;
            const ecart = Math.max(0, bord(r) - autre(de), bord(de) - autre(r));
            if (couche && ecart > 24 && !large) return;
            const cote = Math.min(Math.abs(bord(r) - bord(de)), Math.abs(milieu(r) - milieu(de)));
            const note = Math.max(0, loin) + ecart * 2.5 + cote * (couche ? 0.6 : 0.25);
            if (note < mieux) { mieux = note; choix = i; }
        });
        return choix;
    }

    const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, l: r.width, h: r.height }; };
    const visible = (el) => {
        if (el.disabled || el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
        if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
        const r = el.getBoundingClientRect();
        return r.width > 2 && r.height > 2;
    };

    /** Le calque du dessus : un menu, une feuille ou une fenêtre ouverte retient les flèches. */
    function calque() {
        const ouverts = [...document.querySelectorAll(COUCHES)].filter(visible);
        return ouverts.at(-1) || null;
    }
    const cibles = (zone) => [...zone.querySelectorAll(CIBLES)].filter((el) => visible(el)
        // Une carte cliquable contient d'autres boutons : c'est elle qu'on vise.
        && !el.parentElement?.closest('a[href], button'));

    const calme = () => document.documentElement.dataset.mouvement === 'reduit' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let vise = null, dernier = null;

    /** Pose le focus et le montre, au milieu de l'écran. @param {HTMLElement} el */
    function viser(el, { doux = true } = {}) {
        if (vise && vise !== el) vise.classList.remove('tele-vise');
        vise = el;
        el.classList.add('tele-vise');
        // Dans une rangée qui défile, un contour posé dehors serait coupé.
        const parent = el.parentElement && getComputedStyle(el.parentElement);
        el.classList.toggle('tele-dedans', !!parent && (parent.overflowX !== 'visible' || parent.overflowY !== 'visible') && !el.matches('.manga-card'));
        el.focus({ preventScroll: true });
        dernier = rect(el);
        const grand = dernier.h > window.innerHeight * 0.7;
        el.scrollIntoView({ block: grand ? 'nearest' : 'center', inline: 'center', behavior: doux && !calme() ? 'smooth' : 'auto' });
    }

    function actuel() {
        const el = /** @type {HTMLElement} */ (document.activeElement);
        return el && el !== document.body && el !== document.documentElement && visible(el) ? el : null;
    }

    /** Première chose utile de la page : ce qu'on vient y faire, pas le menu. */
    function premiere(zone = document.getElementById('main') || document.body) {
        const l = cibles(zone);
        return l.find((el) => el.matches('.btn-primary, .manga-card, [data-tele-premier]')) || l.find((el) => !el.matches('input, select, textarea')) || l[0] || null;
    }

    // La page, le menu de gauche et la barre du haut sont trois endroits : monter
    // ou descendre dans la page ne tombe pas dans le menu qui la longe.
    const endroit = (el) => el?.closest('main, nav, aside, header') || document.body;
    function chercher(de, liste, dir) {
        const d = de ? rect(de) : dernier || { x: 0, y: 0, l: 0, h: 0 };
        const la = de ? endroit(de) : null, ici = la ? liste.filter((el) => la.contains(el)) : liste;
        const parmi = (l, large) => l[voisin(d, l.map(rect), dir, large)];
        if (dir === 'haut' || dir === 'bas') return parmi(ici) || parmi(liste);
        return parmi(liste) || parmi(ici, true);
    }

    /** @param {'haut'|'bas'|'gauche'|'droite'} dir @returns {boolean} faux : rien par là */
    function aller(dir, { doux = true } = {}) {
        const zone = calque() || document.body;
        const de = actuel();
        if (!de || !zone.contains(de)) {
            const p = !de && dernier && zone === document.body ? null : premiere(zone === document.body ? undefined : zone);
            if (p) { viser(p, { doux }); return true; }
        }
        const liste = cibles(zone).filter((el) => el !== de && !de?.contains(el));
        const el0 = chercher(de, liste, dir);
        if (el0) {
            let el = el0;
            // On entre dans un menu par la page où l'on est, dans des onglets par celui qui est ouvert.
            const groupe = el.closest('nav, [role="tablist"]');
            if (groupe && !groupe.contains(de)) el = liste.find((x) => groupe.contains(x) && x.matches('[aria-current="page"], [aria-selected="true"]')) || el;
            viser(el, { doux });
            return true;
        }
        if (dir === 'haut' || dir === 'bas') {
            // Rien à viser plus loin : du texte, des images à voir.
            const avant = window.scrollY;
            window.scrollBy({ top: (dir === 'bas' ? 0.6 : -0.6) * window.innerHeight, behavior: doux && !calme() ? 'smooth' : 'auto' });
            return dir === 'bas' || avant > 0;
        }
        return false;
    }

    function retour() {
        if (lecteur && vise && vise.closest(BARRES) && document.activeElement === vise && !calque()) { quitterBarres(); return; }
        if (calque() || history.length > 1) history.back();
        else location.href = 'accueil.html';
    }

    // ── Dans un lecteur ──────────────────────────────────────
    // Les flèches y tournent les pages. OK amène dans les barres, Retour ou une
    // flèche vers la page ramène à la lecture.

    function quitterBarres() {
        vise?.classList.remove('tele-vise');
        /** @type {HTMLElement} */ (document.activeElement)?.blur();
        vise = null;
    }
    function entrerBarres() {
        document.body.classList.remove('lecteur-nu');
        if (document.body.classList.contains('reader-immersive')) document.getElementById('btnImmersive')?.click();
        const b = cibles(document.querySelector('.reader-toolbar') || document.body)[0];
        if (b) viser(b);
    }

    // ── Les touches ──────────────────────────────────────────

    /** Une flèche a-t-elle déjà un sens dans ce champ ? */
    function gardeParChamp(el, dir) {
        if (!el || !el.matches('input, textarea')) return false;
        if (dir === 'haut' || dir === 'bas') return el.matches('textarea');
        if (el.type === 'range') return true;
        if (el.matches('[type="checkbox"], [type="radio"], [type="file"], [type="color"]')) return false;
        let debut = null, fin = null;
        try { debut = el.selectionStart; fin = el.selectionEnd; } catch (e) { /* champ sans curseur (nombre, date) */ }
        if (debut == null) return false;
        return dir === 'gauche' ? fin > 0 : debut < el.value.length;
    }

    let derniereFleche = 0;
    function surTouche(e) {
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
        const el = actuel();
        if (RETOURS.has(e.key) || CODES_RETOUR.has(e.keyCode)) { e.preventDefault(); retour(); return; }
        if (OK(e) && el) { e.preventDefault(); el.click(); return; }
        if (e.key === 'Enter' && el) {
            // OK coche une case et ouvre une liste : au clavier, c'est Espace qui le fait.
            if (el.matches('input[type="checkbox"], input[type="radio"]')) { e.preventDefault(); el.click(); }
            else if (el.matches('select') && el.showPicker) { e.preventDefault(); try { el.showPicker(); } catch (err) { /* liste déjà ouverte */ } }
            return;
        }
        const dir = DIRS[e.key];
        if (!dir || gardeParChamp(el, dir)) return;
        e.preventDefault();
        // Une flèche tenue enfoncée : on suit, sans que l'écran s'emballe.
        if (e.repeat && performance.now() - derniereFleche < 90) return;
        derniereFleche = performance.now();
        aller(dir, { doux: !e.repeat });
    }
    /** Dans un lecteur, seulement pour les barres et ce qui s'ouvre par-dessus. */
    function surToucheLecteur(e) {
        const el = actuel(), haut = calque();
        const dansBarre = el && el.closest(BARRES);
        if (RETOURS.has(e.key) || CODES_RETOUR.has(e.keyCode)) { e.preventDefault(); e.stopImmediatePropagation(); retour(); return; }
        if ((e.key === 'Enter' || OK(e)) && !el && !haut) { e.preventDefault(); e.stopImmediatePropagation(); entrerBarres(); return; }
        if (OK(e) && el) { e.preventDefault(); e.stopImmediatePropagation(); el.click(); return; }
        if (!DIRS[e.key] || !(dansBarre || haut) || haut?.matches('[role=menu]')) return;
        const dir = DIRS[e.key];
        if (gardeParChamp(el, dir)) return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (haut) { aller(dir); return; }
        // Côte à côte, les barres du haut n'en font qu'une ; de haut en bas, on sort de la sienne.
        const zones = dir === 'gauche' || dir === 'droite' ? [...document.querySelectorAll(BARRES)] : [el.closest(BARRES)];
        const liste = [...new Set(zones.flatMap(cibles))].filter((x) => x !== el);
        const i = voisin(rect(el), liste.map(rect), dir);
        if (i >= 0) viser(liste[i]);
        else if (dir === 'bas' || dir === 'haut') quitterBarres();
    }

    // ── Démarrage ────────────────────────────────────────────

    function brancherManette() {
        // Les lecteurs ont leur propre disposition (pages, zoom, chapitres).
        if (lecteur || !window.MHManette) return;
        const f = (dir) => () => aller(dir);
        window.MHManette.brancher({
            haut: f('haut'), bas: f('bas'), gauche: f('gauche'), droite: f('droite'),
            ok: () => { const el = actuel(); if (el) el.click(); else aller('bas'); },
            retour, defiler: (px) => window.scrollBy(0, px),
        }, { 12: 'haut', 13: 'bas', 14: 'gauche', 15: 'droite', 0: 'ok', 1: 'retour' });
    }

    function accueillir() {
        try { if (localStorage.getItem('inko_tele_vu')) return; localStorage.setItem('inko_tele_vu', '1'); } catch (e) { return; }
        window.MH.toast?.('Mode télévision : les flèches vont d’un bouton à l’autre, OK ouvre, Retour revient.', 7000);
    }

    function demarrer() {
        const css = document.createElement('link');
        css.rel = 'stylesheet'; css.href = 'assets/css/tele.css';
        document.head.appendChild(css);
        if (lecteur) window.addEventListener('keydown', surToucheLecteur, true);
        else window.addEventListener('keydown', surTouche);
        document.addEventListener('focusout', (e) => { if (e.target === vise) vise.classList.remove('tele-vise'); });
        if (!lecteur) window.MH.charger('assets/js/manette.js').then(brancherManette, () => { /* hors ligne : reste la télécommande */ });
        accueillir();
        if (lecteur) return;
        // On arrive sur une page sans rien viser : la première flèche doit déjà mener quelque part d'utile.
        let essais = 0;
        const t = setInterval(() => {
            if (actuel() || ++essais > 20) { clearInterval(t); return; }
            const p = essais > 2 && premiere();
            if (p) { clearInterval(t); viser(p, { doux: false }); window.scrollTo(0, 0); }
        }, 200);
    }

    window.MHTele = { voisin, aller, viser, retour, demarrer };
    if (document.documentElement.hasAttribute('data-tele')) demarrer();
})();
