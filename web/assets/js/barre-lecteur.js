// barre-lecteur.js — ce que les barres des lecteurs ont en commun (UXD-27)
//
// Le menu « ⋯ » et l'effacement des barres pendant qu'on lit un texte. Le
// dessin est dans barre-lecteur.css.
(function () {
    'use strict';

    /**
     * Menu « ⋯ » : fermé au clic ailleurs, par Échap, par le retour d'Android,
     * ou après une action (sauf le zoom, qu'on ajuste en plusieurs clics).
     * @param {HTMLElement} btn
     * @param {HTMLElement} pop
     */
    function menu(btn, pop) {
        if (!btn || !pop) return;
        let fermer = () => {};
        const fermerReel = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!pop.hidden) { fermer(); return; }
            pop.hidden = false;
            btn.setAttribute('aria-expanded', 'true');
            fermer = window.MH?.surcouche ? window.MH.surcouche(fermerReel) : fermerReel;
            // DS-05 : le focus entre dans le menu, qui se parcourt aux flèches.
            // Les flèches ne tournent plus la page tant qu'il est ouvert.
            window.MH?.menuClavier?.(pop, btn, () => fermer());
        });
        // En capture : le menu est rangé avant que l'action n'ouvre sa feuille.
        pop.addEventListener('click', (e) => { if (e.target.closest('.reader-pop-item')) fermer(); }, true);
        pop.addEventListener('click', (e) => e.stopPropagation());
        document.addEventListener('click', () => { if (!pop.hidden) fermer(); });
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || pop.hidden) return;
            e.stopImmediatePropagation();
            fermer();
            btn.focus();
        }, true);
    }

    const DESCENTE = 24, REMONTEE = 48, HAUT = 120, COUCHE_MS = 3000;

    /**
     * Les barres s'effacent quand on descend dans le texte ; elles reviennent
     * quand on remonte, qu'on touche le centre, qu'on approche la souris du
     * haut ou qu'on y arrive au clavier.
     * @param {{zone: HTMLElement|null, occupe?: () => boolean, tourner?: (sens: number) => boolean}} o
     */
    function effacer({ zone, occupe = () => false, tourner = () => false }) {
        const corps = document.body;
        const barre = document.querySelector('.reader-toolbar');
        if (!zone || !barre) return;
        const auDoigt = !!window.matchMedia?.('(pointer: coarse)').matches;
        const nu = (oui) => {
            if (oui && (occupe() || barre.querySelector('[aria-expanded="true"]') || document.querySelector('.reader-toolbar :focus-visible, .lecteur-pied :focus'))) return;
            if (corps.classList.contains('lecteur-nu') === oui) return;
            corps.classList.toggle('lecteur-nu', oui);
            // La barre d'état d'Android suit celle de l'application.
            if (auDoigt) window.INKO_NATIF?.immersion?.(oui);
        };
        let repere = window.scrollY, avant = repere;
        window.addEventListener('scroll', () => {
            const y = window.scrollY;
            // Le repère suit le dernier changement de sens.
            if ((y > avant) !== (avant > repere)) repere = avant;
            avant = y;
            const fin = y + window.innerHeight >= document.documentElement.scrollHeight - 80;
            if (y < HAUT || fin || y < repere - REMONTEE) nu(false);
            else if (y > repere + DESCENTE) nu(true);
        }, { passive: true });
        zone.addEventListener('click', (e) => {
            // Le geste décide, pas l'appareil : un portable à écran tactile a les deux.
            const doigt = e.pointerType ? e.pointerType !== 'mouse' : auDoigt;
            if (!doigt || e.defaultPrevented || e.target.closest('a, button, input, select, mark, [role="button"]')) return;
            if (!window.getSelection?.().isCollapsed) return;
            const x = e.clientX / window.innerWidth;
            if (x < 0.3 && tourner(-1)) return;
            if (x > 0.7 && tourner(1)) return;
            nu(!corps.classList.contains('lecteur-nu'));
        });
        document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && e.clientY < 60) nu(false); }, { passive: true });
        barre.addEventListener('focusin', () => nu(false));
        window.addEventListener('pagehide', () => { if (auDoigt) window.INKO_NATIF?.immersion?.(false); });
        // UXD-20 : téléphone couché, les barres couvrent un quart de la page.
        // Elles se montrent, puis laissent la place d'elles-mêmes.
        if (window.matchMedia?.('(hover: none) and (max-height: 500px)').matches) setTimeout(() => nu(true), COUCHE_MS);
    }

    const chevron = (trace) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="20" height="20" aria-hidden="true"><path d="${trace}"/></svg>`;

    /**
     * La barre du bas, au téléphone : avant, après, et un curseur pour se
     * déplacer — tout ce que le pouce atteint sans changer de prise.
     * @param {{quoi: string, prec?: (() => void)|null|false, suiv?: (() => void)|null|false, deplacer: (pct: number) => void}} o
     */
    function pied({ quoi, prec, suiv, deplacer }) {
        document.getElementById('lecteurPied')?.remove();
        const el = document.createElement('div');
        el.id = 'lecteurPied';
        el.className = 'lecteur-pied';
        el.innerHTML = `<button type="button" id="piedPrec" aria-label="Chapitre précédent">${chevron('m15 18-6-6 6-6')}</button>
            <input type="range" id="piedCurseur" min="0" max="100" value="0">
            <span class="lecteur-pied-etat"><output id="piedPct" for="piedCurseur">0 %</output><small id="piedTemps"></small></span>
            <button type="button" id="piedSuiv" aria-label="Chapitre suivant">${chevron('m9 18 6-6-6-6')}</button>`;
        const [av, ap] = /** @type {HTMLButtonElement[]} */ ([...el.querySelectorAll('button')]);
        const curseur = el.querySelector('input'), lu = el.querySelector('output');
        curseur.setAttribute('aria-label', quoi);
        av.disabled = !prec; ap.disabled = !suiv;
        av.addEventListener('click', () => prec && prec());
        ap.addEventListener('click', () => suiv && suiv());
        curseur.addEventListener('input', () => deplacer(+curseur.value));
        document.body.appendChild(el);
        return {
            /** @param {number} pct @param {string} [texte] à la place du pourcentage */
            avancer(pct, texte) {
                if (document.activeElement !== curseur) curseur.value = String(pct);
                jauge(curseur);
                lu.textContent = texte || pct + ' %';
            },
        };
    }

    // Le curseur du navigateur blanchit sa piste sur fond sombre : à la première
    // page, il avait l'air plein. On dessine la nôtre, remplie jusqu'à `--p`.
    /** @param {HTMLInputElement} r */
    function jauge(r) { r.style.setProperty('--p', ((+r.value - +r.min) / ((+r.max - +r.min) || 1)) * 100 + '%'); }
    document.addEventListener('input', (e) => { const r = /** @type {HTMLInputElement} */ (e.target); if (r.type === 'range') jauge(r); }, true);

    /**
     * Des volets : une partie du panneau à la fois, au clic et aux flèches.
     * @param {HTMLElement} panneau @param {string} depart @param {(id: string) => void} change
     */
    function volets(panneau, depart, change) {
        const onglets = /** @type {HTMLElement[]} */ ([...panneau.querySelectorAll('[data-volet]')]);
        const montrer = (id, focus = false) => {
            for (const b of onglets) {
                const oui = b.dataset.volet === id;
                b.setAttribute('aria-selected', String(oui));
                b.tabIndex = oui ? 0 : -1;
                document.getElementById(b.getAttribute('aria-controls')).hidden = !oui;
                if (oui && focus) b.focus();
            }
            panneau.querySelector('.rs-corps').scrollTop = 0;
            change(id);
        };
        const liste = panneau.querySelector('[role="tablist"]');
        liste.addEventListener('click', (e) => { const b = e.target.closest('[data-volet]'); if (b) montrer(b.dataset.volet); });
        liste.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
            const pas = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (!pas) return;
            e.preventDefault();
            e.stopPropagation();   // les flèches tournent la page, partout ailleurs
            const i = onglets.findIndex((b) => b.getAttribute('aria-selected') === 'true');
            montrer(onglets[(i + pas + onglets.length) % onglets.length].dataset.volet, true);
        });
        montrer(onglets.some((b) => b.dataset.volet === depart) ? depart : onglets[0].dataset.volet);
    }

    /**
     * La hauteur de l'heure et de la batterie, tenue fixe pendant qu'on lit
     * (UXD-15). Les barres effacées, Android les cache et rend leur place : la
     * page entière remonterait de 40 px sous les yeux. On garde la plus grande
     * mesure tant que l'écran n'a pas tourné.
     */
    function tenirZone() {
        if (!('ResizeObserver' in window)) return;
        const temoin = document.createElement('div');
        temoin.className = 'zone-temoin';
        temoin.setAttribute('aria-hidden', 'true');
        document.body.append(temoin);
        let large = window.innerWidth, haut = 0;
        const mesurer = () => {
            if (window.innerWidth !== large) { large = window.innerWidth; haut = 0; }
            haut = Math.max(haut, temoin.offsetHeight);
            if (haut) document.body.style.setProperty('--zone-lecteur', haut + 'px');
            else document.body.style.removeProperty('--zone-lecteur');
        };
        new ResizeObserver(mesurer).observe(temoin);
        window.addEventListener('resize', mesurer, { passive: true });
    }
    tenirZone();

    window.MHBarre = { menu, effacer, pied, jauge, volets };
})();
