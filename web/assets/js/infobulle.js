// ============================================================
// infobulle.js — les infobulles d'Inko, à la place de celles du système (UXD-11)
// ------------------------------------------------------------
// Celles du navigateur arrivent après une seconde, en police du système, et ne
// se montrent jamais au clavier. Ici : la même phrase (`title`), à côté de
// l'élément, avec sa touche quand il en a une.
//
// Rien à changer dans les pages : `title` reste la source. Il n'est mis de côté
// que le temps du survol — sinon les deux bulles s'affichent — et revient dès
// que la souris sort, qu'on clique ou qu'on appuie sur Échap.
//
// Chargé par global.js là où une souris existe. Au doigt, le menu d'appui long
// et les libellés font ce travail.
(function () {
    'use strict';
    const ATTENTE = 450;      // le temps de passer sans s'arrêter
    const ENCHAINE = 600;     // une bulle vient de se fermer : la suivante est immédiate
    const MARGE = 8;
    // Les commandes de l'en-tête et de la barre qui ont une touche.
    const TOUCHES = { btnMusic: 'musique', navRandom: 'aleatoire', btnContinue: 'reprendre' };

    let bulle = null, cible = null, mis = null, /** @type {any} */ minuteur = 0, fermeeA = 0;

    function creer() {
        window.MH.poserStyle('mh-bulle-css', `
        .mh-bulle{position:fixed;top:0;left:0;z-index:var(--plan-bulle);max-width:min(300px,calc(100vw - 16px));
            display:flex;align-items:center;gap:var(--sp-2);padding:6px 10px;margin:0;border:0;
            border-radius:var(--r-controle);background:var(--text);color:var(--bg);
            font:500 var(--t-xs)/1.4 var(--font-body);box-shadow:var(--e-flottant);
            pointer-events:none;opacity:0;transition:opacity var(--transition);white-space:pre-line}
        .mh-bulle.vue{opacity:1}
        .mh-bulle[hidden]{display:none}
        .mh-bulle kbd{flex:none;padding:0 5px;border-radius:4px;border:1px solid currentColor;opacity:.75;
            font:600 var(--t-xs)/1.5 var(--font-body)}`);
        const b = document.createElement('div');
        b.className = 'mh-bulle';
        b.hidden = true;
        // Le nom de l'élément porte déjà ce texte : l'annoncer deux fois gêne.
        b.setAttribute('aria-hidden', 'true');
        document.body.appendChild(b);
        return b;
    }

    /** « Liste des chapitres (C) » → la phrase, et la touche à part. */
    function lire(el, titre) {
        const m = /^([\s\S]*\S) \(([^()\s]{1,2}|Entrée|Échap)\)$/.exec(titre);
        if (m) return { texte: m[1], touche: m[2] };
        const id = TOUCHES[el.id];
        const touche = id && window.MH.raccourcis?.().find((r) => r.id === id)?.touche;
        return { texte: titre, touche: touche ? touche.toUpperCase() : '' };
    }

    // Répéter ce qu'on lit déjà n'apprend rien, sauf si le texte est coupé.
    function dejaLisible(el, texte) {
        const vu = (el.innerText || '').replace(/\s+/g, ' ').trim();
        return vu === texte.replace(/\s+/g, ' ').trim() && el.scrollWidth <= el.clientWidth + 1;
    }

    function placer(el) {
        const r = el.getBoundingClientRect();
        const b = bulle.getBoundingClientRect();
        const L = document.documentElement.clientWidth, H = window.innerHeight;
        // Dans la barre latérale, à droite ; ailleurs dessous, ou dessus faute de place.
        const barre = !!el.closest('.header-nav') && r.right + b.width + MARGE < L && r.height < H / 2;
        let x = barre ? r.right + MARGE : r.left + (r.width - b.width) / 2;
        let y = barre ? r.top + (r.height - b.height) / 2 : r.bottom + MARGE;
        if (!barre && y + b.height > H - MARGE) y = r.top - b.height - MARGE;
        x = Math.max(MARGE, Math.min(x, L - b.width - MARGE));
        bulle.style.transform = `translate(${Math.round(x)}px, ${Math.round(Math.max(MARGE, y))}px)`;
    }

    function montrer(el, titre) {
        if (!el.isConnected) return;
        const { texte, touche } = lire(el, titre);
        if (!touche && dejaLisible(el, texte)) return;
        bulle = bulle || creer();
        bulle.textContent = '';
        const t = document.createElement('span');
        t.textContent = texte;
        bulle.append(t);
        if (touche) { const k = document.createElement('kbd'); k.textContent = touche; bulle.append(k); }
        // Un <dialog> ou une feuille ouverts par-dessus : la bulle va avec.
        (el.closest('dialog') || document.body).append(bulle);
        bulle.hidden = false;
        placer(el);
        bulle.classList.add('vue');
    }

    function cacher() {
        clearTimeout(minuteur);
        if (mis) {
            const { el, titre, nomme } = mis;
            mis = null;
            // La page a pu écrire un nouveau titre entre-temps : le sien gagne.
            if (!el.hasAttribute('title')) el.setAttribute('title', titre);
            if (nomme) el.removeAttribute('aria-label');
        }
        cible = null;
        if (bulle && !bulle.hidden) { bulle.classList.remove('vue'); bulle.hidden = true; fermeeA = Date.now(); }
    }

    document.addEventListener('pointerover', (e) => {
        if (e.pointerType && e.pointerType !== 'mouse') return;
        const el = e.target instanceof Element ? e.target.closest('[title]') : null;
        if (cible && cible.contains(/** @type {Node} */ (e.target))) return;
        cacher();
        if (!el || el.tagName === 'IFRAME' || !el.title.trim()) return;
        const titre = el.title;
        cible = el;
        // Sans autre nom, un bouton réduit à son icône perdrait le sien.
        const nomme = !el.getAttribute('aria-label') && !(el.textContent || '').trim();
        if (nomme) el.setAttribute('aria-label', titre);
        el.removeAttribute('title');
        mis = { el, titre, nomme };
        // La barre repliée montre déjà ses mots au survol (coquille.css).
        if (el.closest('.header-nav') && el.querySelector('.rail-mot') && document.documentElement.dataset.rail === 'replie') return;
        minuteur = setTimeout(() => montrer(el, titre), Date.now() - fermeeA < ENCHAINE ? 0 : ATTENTE);
    }, true);
    document.documentElement.addEventListener('pointerleave', cacher);

    document.addEventListener('focusin', (e) => {
        const el = e.target;
        if (!(el instanceof Element) || !el.matches('[title]:focus-visible') || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
        const titre = /** @type {HTMLElement} */ (el).title;
        cacher();
        cible = el;
        minuteur = setTimeout(() => montrer(el, titre), ATTENTE);
    });
    for (const t of ['focusout', 'pointerdown', 'wheel']) document.addEventListener(t, cacher, { capture: true, passive: true });
    window.addEventListener('scroll', cacher, { capture: true, passive: true });
    // Échap ferme la bulle sans rien fermer d'autre dessous que ce qu'il fermait déjà.
    document.addEventListener('keydown', cacher, true);
})();
