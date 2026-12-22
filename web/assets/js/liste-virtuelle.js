// ============================================================
// liste-virtuelle.js — une longue liste qui ne pose que ce qui se voit (DS-06)
// ------------------------------------------------------------
// One Piece compte plus de 1 100 chapitres : la fiche posait 1 100 liens,
// chacun avec deux boutons, à chaque lettre tapée dans le filtre et à chaque
// changement de tri. `content-visibility` évitait de les PEINDRE, pas de les
// CONSTRUIRE ni de les garder en mémoire.
//
// Ici, seules les rangées proches de l'écran existent ; deux cales gardent la
// hauteur totale, donc la barre de défilement dit vrai. Les rangées ont une
// hauteur fixe (mesurée sur la première posée) : c'est ce qui rend le calcul
// exact et sans saut.
//
// Ce qu'une liste virtualisée casse d'habitude, et qui est tenu ici :
//   · Tab depuis la dernière rangée posée passait HORS de la liste : on pose
//     la suivante et on y va (Maj+Tab de même vers le haut) ;
//   · la rangée qui a le focus n'est jamais retirée sous le doigt ;
//   · en dessous de SEUIL rangées, rien ne change : tout est posé, comme
//     avant — la recherche du navigateur (Ctrl+F) y trouve tout.
//
// Défilement de la PAGE, pas d'un cadre : la fiche défile d'un seul tenant.
// ============================================================
(function () {
    'use strict';
    window.MH = window.MH || {};
    if (window.MH.listeVirtuelle) return;

    const SEUIL = 150;
    const FOCUSABLES = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

    /**
     * @param {HTMLElement} conteneur  la liste ; ses enfants sont les rangées
     * @param {{ rendre: (el: any, i: number) => string, hauteur?: number,
     *   reserve?: number, seuil?: number, apresRendu?: () => void }} o
     */
    function listeVirtuelle(conteneur, o) {
        const seuil = o.seuil ?? SEUIL;
        const reserve = o.reserve ?? 1;      // écrans posés au-dessus et au-dessous
        let elements = [], h = o.hauteur || 44, debut = 0, fin = 0, actif = false, prevu = 0, mesuree = false;

        const cale = () => {
            const d = document.createElement('div');
            d.className = 'mh-lv-cale';
            d.setAttribute('aria-hidden', 'true');
            return d;
        };
        const haut = cale(), bas = cale();

        function bornes() {
            const r = conteneur.getBoundingClientRect();
            const vh = window.innerHeight || 800, marge = vh * reserve;
            let de = Math.max(0, Math.floor((-r.top - marge) / h));
            let a = Math.min(elements.length, Math.ceil((vh - r.top + marge) / h));
            if (a < de) a = de;
            // La rangée qui a le focus reste posée, même hors de la fenêtre.
            const f = /** @type {HTMLElement|null} */ (document.activeElement?.closest?.('[data-lv-i]'));
            if (f && conteneur.contains(f)) {
                const i = Number(f.dataset.lvI);
                if (i < de && de - i < 400) de = i;
                if (i >= a && i - a < 400) a = i + 1;
            }
            return [de, a];
        }

        function poserRangees(de, a) {
            const focus = /** @type {HTMLElement|null} */ (document.activeElement);
            const iFocus = focus && conteneur.contains(focus) ? Number(focus.closest('[data-lv-i]')?.getAttribute('data-lv-i')) : NaN;
            const avant = conteneur.querySelector(`[data-lv-i="${iFocus}"]`);
            debut = de; fin = a;
            haut.style.height = (de * h) + 'px';
            bas.style.height = ((elements.length - a) * h) + 'px';
            conteneur.style.setProperty('--lv-h', h + 'px');   // un en-tête a la hauteur d'une rangée
            let html = '';
            for (let i = de; i < a; i++) html += o.rendre(elements[i], i);
            conteneur.replaceChildren(haut);
            haut.insertAdjacentHTML('afterend', html);
            conteneur.appendChild(bas);
            const rangees = [...conteneur.children].slice(1, -1);
            rangees.forEach((el, k) => el.setAttribute('data-lv-i', String(de + k)));
            // La rangée qui avait le focus a été refaite : il la suit.
            if (avant && Number.isFinite(iFocus)) {
                const neuve = conteneur.querySelector(`[data-lv-i="${iFocus}"]`);
                if (neuve && focus) {
                    const chemin = focus === avant ? neuve : neuve.querySelectorAll(FOCUSABLES)[[...avant.querySelectorAll(FOCUSABLES)].indexOf(focus)];
                    /** @type {HTMLElement|undefined} */ (chemin)?.focus({ preventScroll: true });
                }
            }
            if (!mesuree && rangees[0]) {
                mesuree = true;
                const vraie = (rangees.find((r) => !r.hasAttribute('data-entete')) || rangees[0]).getBoundingClientRect().height;
                if (vraie > 8 && Math.abs(vraie - h) > 0.5) { h = vraie; peindre(true); return; }
            }
            o.apresRendu?.();
        }

        function peindre(force) {
            if (!actif) return;
            const [de, a] = bornes();
            if (!force && de === debut && a === fin) return;
            poserRangees(de, a);
        }

        const surDefilement = () => {
            if (!conteneur.isConnected) { detacher(); return; }
            if (prevu) return;
            prevu = requestAnimationFrame(() => { prevu = 0; peindre(false); });
        };
        function detacher() {
            window.removeEventListener('scroll', surDefilement);
            window.removeEventListener('resize', surDefilement);
        }

        // Tab hors de la dernière rangée posée : la suivante existe, elle
        // n'est simplement pas encore là.
        conteneur.addEventListener('keydown', (e) => {
            if (!actif || e.key !== 'Tab') return;
            const r = /** @type {HTMLElement|null} */ (e.target.closest?.('[data-lv-i]'));
            if (!r) return;
            const i = Number(r.dataset.lvI), arret = [r, ...r.querySelectorAll(FOCUSABLES)].filter((x) => x.matches(FOCUSABLES));
            const bord = e.shiftKey ? arret[0] : arret[arret.length - 1];
            const cible = e.shiftKey ? i - 1 : i + 1;
            if (e.target !== bord || cible < 0 || cible >= elements.length) return;
            if (cible >= debut && cible < fin) return;     // déjà posée : le navigateur s'en charge
            e.preventDefault();
            allerA(cible, { focus: e.shiftKey ? 'dernier' : 'premier' });
        });

        /** Fait défiler jusqu'à la rangée `i`, et y met le focus si demandé. */
        function allerA(i, { focus = '' } = {}) {
            if (!actif) {
                const el = conteneur.children[i];
                el?.scrollIntoView({ block: 'nearest' });
                return el;
            }
            const y = conteneur.getBoundingClientRect().top + window.scrollY + i * h;
            const vh = window.innerHeight || 800;
            // Saut immédiat : `html { scroll-behavior: smooth }` faisait un
            // défilement animé sur des milliers de pixels, que la pose des
            // rangées pendant le trajet pouvait interrompre loin de la cible.
            if (y < window.scrollY || y + h > window.scrollY + vh) window.scrollTo({ top: Math.max(0, y - vh / 2), behavior: 'instant' });
            const [de, a] = bornes();
            poserRangees(Math.min(de, i), Math.max(a, i + 1));
            const el = /** @type {HTMLElement|null} */ (conteneur.querySelector(`[data-lv-i="${i}"]`));
            if (el && focus) {
                const l = [el, ...el.querySelectorAll(FOCUSABLES)].filter((x) => x.matches(FOCUSABLES));
                (focus === 'dernier' ? l[l.length - 1] : l[0])?.focus({ preventScroll: true });
            }
            return el;
        }

        return {
            /**
             * Pose une nouvelle liste. Renvoie false si elle est vide : à
             * l'appelant de dire pourquoi (son état vide lui appartient).
             */
            poser(liste) {
                elements = liste || [];
                if (!elements.length) { detacher(); actif = false; conteneur.replaceChildren(); return false; }
                if (elements.length < seuil) {
                    detacher();
                    actif = false;
                    conteneur.classList.remove('mh-lv');
                    conteneur.innerHTML = elements.map((el, i) => o.rendre(el, i)).join('');
                    o.apresRendu?.();
                    return true;
                }
                if (!actif) {
                    actif = true;
                    // Hauteur exacte, hors écran compris : les cales en dépendent.
                    conteneur.classList.add('mh-lv');
                    window.addEventListener('scroll', surDefilement, { passive: true });
                    window.addEventListener('resize', surDefilement, { passive: true });
                }
                debut = fin = -1;
                peindre(true);
                return true;
            },
            allerA,
            get virtuelle() { return actif; },
            get fenetre() { return [debut, fin]; },
        };
    }

    window.MH.listeVirtuelle = listeVirtuelle;
})();
