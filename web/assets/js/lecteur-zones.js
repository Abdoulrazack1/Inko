// lecteur-zones.js — où toucher la planche pour tourner la page (LEC-02)
//
// Cinq gabarits, en pourcentages de la zone de lecture. « Côtés » suit le sens
// de lecture : en droite → gauche, la gauche avance. Les autres disent
// « suite » ou « retour » quel que soit le sens, comme sur une liseuse.
// Ce qu'aucun rectangle ne couvre affiche ou masque la barre.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.zones = function (L) {
    'use strict';

    const GABARITS = {
        cotes: [[0, 0, 35, 100, 'gauche'], [65, 0, 35, 100, 'droite']],
        l: [[0, 0, 100, 25, 'retour'], [0, 25, 33, 50, 'retour'], [67, 25, 33, 50, 'suite'], [0, 75, 100, 25, 'suite']],
        liseuse: [[0, 20, 30, 80, 'retour'], [30, 20, 70, 80, 'suite']],
        bords: [[0, 0, 33, 100, 'suite'], [67, 0, 33, 100, 'suite'], [33, 67, 34, 33, 'retour']],
        aucune: [],
    };
    const VU = 'reader_zonesVues', DUREE = 3500;

    /** @returns {{x:number,y:number,l:number,h:number,sens:1|-1}[]} sens : 1 avance, -1 recule */
    function rectangles(zones = L.rs.zones) {
        const rtl = L.rs.direction === 'rtl', inverse = L.rs.zonesInverse === '1' ? -1 : 1;
        const sens = { suite: 1, retour: -1, gauche: rtl ? 1 : -1, droite: rtl ? -1 : 1 };
        return (GABARITS[zones] || GABARITS.cotes).map(([x, y, l, h, role]) => ({ x, y, l, h, sens: /** @type {1|-1} */ (sens[role] * inverse) }));
    }
    const place = (z) => `left:${z.x}%;top:${z.y}%;width:${z.l}%;height:${z.h}%`;

    /** Les zones d'une planche. `cible(sens)` rend l'action portée par chacune. */
    function zonesHtml(cible) {
        return rectangles().map((z) => {
            const { acte, arg } = cible(z.sens), aGauche = z.x + z.l / 2 < 50;
            const cote = z.l > 60 ? '' : aGauche ? ' page-zone-prev' : ' page-zone-next';
            return MH.html`<div class="page-zone${cote}" aria-hidden="true" style="${place(z)}" data-act="${acte}" data-arg="${arg}">${cote ? MH.html`<div class="page-zone-arrow">${MH.brut(MH.icon(aGauche ? 'gauche' : 'droite', 30))}</div>` : ''}</div>`;
        }).join('');
    }

    /** Le plan d'un gabarit ; `zones` donné : le petit dessin des réglages, sans mots. */
    function planHtml(zones) {
        const t = (s) => window.MH?.t?.(s) || s;
        return rectangles(zones).map((z) => MH.html`<span class="zone-plan ${z.sens > 0 ? 'est-suite' : 'est-retour'}" style="${place(z)}">${zones ? '' : t(z.sens > 0 ? 'Suivante' : 'Précédente')}</span>`).join('');
    }

    // ── Le plan, une fois, à la première ouverture au doigt ──
    // Il laisse passer le toucher : lire ne doit pas attendre une explication.
    function presenter() {
        const zone = document.getElementById('readerPagesArea');
        if (!zone || L.readMode === 'scroll' || !rectangles().length) return;
        if (!window.matchMedia?.('(pointer: coarse)').matches || window.Storage?.getPref(VU) === '1') return;
        window.Storage?.setPref(VU, '1');
        const plan = document.createElement('div');
        plan.className = 'zones-presentation';
        plan.setAttribute('aria-hidden', 'true');
        plan.innerHTML = planHtml();
        document.body.appendChild(plan);
        const caler = () => {
            const r = zone.getBoundingClientRect(), haut = Math.max(0, r.top);
            Object.assign(plan.style, { left: `${r.left}px`, top: `${haut}px`, width: `${r.width}px`, height: `${Math.min(window.innerHeight, r.bottom) - haut}px` });
        };
        caler();
        // La planche prend sa hauteur en se chargeant : le plan la suit.
        const suivi = 'ResizeObserver' in window ? new ResizeObserver(caler) : null;
        suivi?.observe(zone);
        const retirer = () => { clearTimeout(minuteur); suivi?.disconnect(); plan.remove(); window.removeEventListener('scroll', retirer); document.removeEventListener('touchstart', retirer); };
        const minuteur = setTimeout(retirer, DUREE);
        document.addEventListener('touchstart', retirer, { passive: true });
        window.addEventListener('scroll', retirer, { passive: true });
    }

    // Une page plus haute que l'écran défile dans la zone de lecture : sans ce
    // suivi, les zones partaient avec elle et le bas ne répondait plus.
    document.addEventListener('scroll', (e) => {
        const zone = /** @type {HTMLElement} */ (e.target);
        if (zone?.id === 'readerPagesArea') zone.style.setProperty('--defile', zone.scrollTop + 'px');
    }, { capture: true, passive: true });

    return { planHtml, presenterZones: presenter, rectangles, zonesHtml };
};
