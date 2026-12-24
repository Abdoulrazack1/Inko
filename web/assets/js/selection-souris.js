// ============================================================
// selection-souris.js — choisir des séries comme des fichiers (UXD-23)
// ------------------------------------------------------------
// Dans la bibliothèque, à la souris :
//   Ctrl + clic      ajoute ou retire une série ;
//   Maj + clic       choisit tout ce qui sépare deux séries ;
//   glisser          trace un rectangle, et prend ce qu'il touche ;
//   Ctrl + A, Échap  tout choisir, tout lâcher.
// Le clic du milieu ouvre toujours un nouvel onglet.
//
// Le rectangle ne redessine rien tant qu'il n'est pas relâché : la page
// bougerait sous la souris. bibliotheque.js tient la sélection (MHSelection).
(function () {
    'use strict';
    const S = window.MHSelection, grille = document.getElementById('libGrid');
    if (!S || !grille || !window.matchMedia?.('(any-pointer: fine)').matches) return;
    const DEPART = 6;      // px avant qu'un clic devienne un rectangle
    const BORD = 60;       // px du bord où la page se met à défiler

    const cartes = () => [...grille.querySelectorAll('.lib2-card')];
    // Une grande bibliothèque ne pose que ce qui se voit : l'ordre vient de la liste.
    const ordre = () => S.affichees?.() || cartes().map((c) => c.dataset.mangaId);
    let ancre = null;

    grille.addEventListener('click', (e) => {
        const carte = e.target.closest('.lib2-card');
        if (!carte || e.target.closest('button') || e.altKey) return;
        const id = carte.dataset.mangaId;
        if (e.shiftKey && (S.actif() || ancre)) {
            const ids = ordre(), a = ids.indexOf(ancre), b = ids.indexOf(id);
            e.preventDefault(); e.stopImmediatePropagation();
            S.choisir(a < 0 ? [id] : ids.slice(Math.min(a, b), Math.max(a, b) + 1), carte);
            if (a < 0) ancre = id;
        } else if (e.ctrlKey || e.metaKey) {
            e.preventDefault(); e.stopImmediatePropagation();
            S.basculer(id, carte);
            ancre = id;
        } else if (!e.shiftKey) ancre = id;
    }, true);

    // ── Le rectangle ────────────────────────────────────────
    let t = null;
    const styles = () => window.MH.poserStyle('mh-rectangle-css', `
        .mh-rectangle{position:absolute;z-index:40;border:1px solid var(--accent);border-radius:3px;
            background:color-mix(in srgb,var(--accent) 16%,transparent);pointer-events:none}
        .mh-trace,.mh-trace *{user-select:none;cursor:default}`);

    const zone = grille.parentElement;
    zone.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse' || e.button !== 0 || e.shiftKey || e.altKey) return;
        const c = /** @type {Element} */ (e.target);
        // Hors de la grille, ses alentours vides comptent aussi, pas les commandes.
        if (c.closest('button, input, select, textarea, label, summary') || (!grille.contains(c) && c !== zone)) return;
        t = { x: e.pageX, y: e.pageY, cx: e.clientX, cy: e.clientY, el: null, boites: null, defile: 0 };
    });
    // Un lien et une image se glissent d'eux-mêmes : le rectangle passe avant.
    grille.addEventListener('dragstart', (e) => { if (t) e.preventDefault(); });

    function commencer() {
        styles();
        t.el = document.createElement('div');
        t.el.className = 'mh-rectangle';
        document.body.append(t.el);
        document.documentElement.classList.add('mh-trace');
        mesurer();
        defiler();
    }
    const mesurer = () => {
        // Une carte passée dans le rectangle compte encore une fois retirée de la page.
        t.boites = t.boites || new Map();
        t.vues = cartes();
        t.vues.forEach((carte) => {
            const r = carte.getBoundingClientRect();
            t.boites.set(carte.dataset.mangaId, { carte, g: r.left + window.scrollX, d: r.right + window.scrollX, h: r.top + window.scrollY, b: r.bottom + window.scrollY });
        });
    };
    function tracer() {
        // Le défilement pose des cartes et en retire.
        const vues = cartes();
        if (vues.length !== t.vues.length || vues[0] !== t.vues[0] || vues[vues.length - 1] !== t.vues[t.vues.length - 1]) mesurer();
        const x = t.cx + window.scrollX, y = t.cy + window.scrollY;
        const g = Math.min(x, t.x), d = Math.max(x, t.x), h = Math.min(y, t.y), b = Math.max(y, t.y);
        Object.assign(t.el.style, { left: g + 'px', top: h + 'px', width: d - g + 'px', height: b - h + 'px' });
        for (const k of t.boites.values()) { k.pris = k.g < d && k.d > g && k.h < b && k.b > h; k.carte.classList.toggle('pris', k.pris); }
    }
    function defiler() {
        if (!t?.el) return;
        const haut = t.cy - BORD, bas = t.cy - (window.innerHeight - BORD);
        const v = haut < 0 ? haut : bas > 0 ? bas : 0;
        if (v) { window.scrollBy(0, v / 4); tracer(); }
        t.defile = requestAnimationFrame(defiler);
    }
    function finir(garder) {
        const fin = t;
        t = null;
        if (!fin?.el) return;
        cancelAnimationFrame(fin.defile);
        fin.el.remove();
        document.documentElement.classList.remove('mh-trace');
        const pris = [...fin.boites.values()].filter((k) => k.pris);
        pris.forEach((k) => k.carte.classList.remove('pris'));
        // Le clic qui suit le relâchement ouvrirait la série sous la souris.
        const bloquer = (e) => { e.preventDefault(); e.stopPropagation(); };
        window.addEventListener('click', bloquer, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', bloquer, true), 50);
        if (!garder || !pris.length) return;
        const premiere = (pris.find((k) => k.carte.isConnected) || pris[0]).carte;
        S.choisir(pris.map((k) => k.carte.dataset.mangaId), premiere);
        ancre = premiere.dataset.mangaId;
    }
    window.addEventListener('pointermove', (e) => {
        if (!t) return;
        t.cx = e.clientX; t.cy = e.clientY;
        if (!t.el && Math.hypot(e.pageX - t.x, e.pageY - t.y) < DEPART) return;
        if (!t.el) commencer();
        tracer();
    });
    window.addEventListener('pointerup', () => finir(true));
    window.addEventListener('pointercancel', () => finir(false));
    window.addEventListener('blur', () => finir(false));

    // ── Clavier ─────────────────────────────────────────────
    document.addEventListener('keydown', (e) => {
        if (e.defaultPrevented) return;
        const c = /** @type {Element} */ (e.target);
        if (c.closest?.('input, textarea, select, [contenteditable], dialog, [role="dialog"], [role^="menu"]')) return;
        if (e.key === 'Escape') {
            if (t?.el) finir(false);
            else if (S.actif()) S.quitter();
        } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a' && grille.offsetParent) {
            e.preventDefault();
            S.tous();
        }
    });
})();
