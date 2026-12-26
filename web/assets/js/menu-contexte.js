// ============================================================
// menu-contexte.js — le menu du clic droit, à côté du pointeur (UXD-23)
// ------------------------------------------------------------
// Le clic droit ouvrait la feuille du téléphone : au milieu de l'écran, loin de
// la souris. Ici, un vrai menu : à l'endroit du clic, fermé par un clic
// ailleurs, la molette ou Échap, et parcouru au clavier (MH.menuClavier). Au
// doigt, le bouton Retour du téléphone le ferme au lieu de quitter la page.
//
// Chargé au premier clic droit. Au doigt, la feuille reste.
(function () {
    'use strict';
    if (window.MH.menuContexte) return;
    const MARGE = 8;
    let fermer = null;

    /**
     * @param {{ titre?: string, x: number, y: number, declencheur?: HTMLElement|null,
     *   entrees: Array<{ ico: string, libelle: string, act: () => void, danger?: boolean, coche?: string|null }|null> }} o
     *   `null` dans `entrees` pose un trait de séparation ; `coche` (« true », « false ») en fait une option.
     */
    window.MH.menuContexte = function (o) {
        fermer?.();
        window.MH.poserStyle('mh-contexte-css', `
        .mh-contexte{position:fixed;z-index:var(--plan-menu);min-width:230px;max-width:min(340px,calc(100vw - 16px));
            max-height:calc(100vh - 16px);overflow-y:auto;padding:6px;background:var(--bg2);color:var(--text);
            border:1px solid var(--border2);border-radius:var(--r-carte);box-shadow:var(--shadow-3)}
        .mh-contexte-titre{padding:var(--sp-1) 10px var(--sp-2);color:var(--text3);font-size:var(--t-xs);
            white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .mh-contexte button{display:flex;align-items:center;gap:10px;width:100%;min-height:36px;padding:0 10px;
            border:0;border-radius:var(--r-controle);background:none;color:inherit;font:inherit;
            font-size:var(--t-s);text-align:left;cursor:pointer}
        .mh-contexte button:hover,.mh-contexte button:focus-visible{background:var(--bg3)}
        .mh-contexte button svg{flex:none;color:var(--text3)} .mh-contexte button > span{flex:1}
        .mh-contexte .danger,.mh-contexte .danger svg{color:color-mix(in srgb,var(--hanko) 60%,var(--text))}
        .mh-contexte hr{margin:var(--sp-1) 10px;border:0;border-top:1px solid var(--border)}`);

        const menu = document.createElement('div');
        menu.className = 'mh-contexte';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', o.titre || 'Actions');
        if (o.titre) {
            const t = document.createElement('div');
            t.className = 'mh-contexte-titre'; t.setAttribute('role', 'presentation'); t.textContent = o.titre;
            menu.append(t);
        }
        for (const e of o.entrees) {
            if (!e) { menu.append(document.createElement('hr')); continue; }
            const b = document.createElement('button');
            b.type = 'button';
            b.setAttribute('role', e.coche ? 'menuitemcheckbox' : 'menuitem');
            if (e.coche) b.setAttribute('aria-checked', e.coche);
            if (e.danger) b.className = 'danger';
            b.innerHTML = window.MH.icon(e.ico, 17);
            const t = document.createElement('span');
            t.textContent = e.libelle;
            b.append(t);
            if (e.coche === 'true') b.insertAdjacentHTML('beforeend', window.MH.icon('check', 16));
            b.addEventListener('click', () => { clore(); apres(e.act); });
            menu.append(b);
        }

        // La fermeture rend son entrée d'historique, et ce retour n'aboutit qu'au
        // `popstate` : une action qui change de page doit l'attendre.
        const auDoigt = !!window.MH.surcouche && window.matchMedia('(pointer: coarse)').matches;
        const apres = (act) => {
            if (!auDoigt) { act(); return; }
            let fait = false;
            const lancer = () => { if (fait) return; fait = true; window.removeEventListener('popstate', lancer); act(); };
            window.addEventListener('popstate', lancer);
            setTimeout(lancer, 300);
        };
        let rendre = null;

        const dehors = (e) => { if (!menu.contains(/** @type {Node} */ (e.target))) clore(); };
        function clore() {
            if (fermer !== clore) return;
            fermer = null;
            if (rendre) rendre(); else retirer();
        }
        function retirer() {
            if (fermer === clore) fermer = null;   // fermé par le bouton Retour
            menu.remove();
            document.removeEventListener('pointerdown', dehors, true);
            document.removeEventListener('wheel', dehors, true);
            for (const t of ['blur', 'resize']) window.removeEventListener(t, clore);
        }
        fermer = clore;
        document.body.append(menu);
        if (auDoigt) rendre = window.MH.surcouche(retirer);
        const r = menu.getBoundingClientRect();
        // Comme sous Windows : il s'ouvre de l'autre côté quand la place manque.
        const x = o.x + r.width + MARGE > window.innerWidth ? o.x - r.width : o.x;
        const y = o.y + r.height + MARGE > window.innerHeight ? window.innerHeight - r.height - MARGE : o.y;
        menu.style.left = Math.max(MARGE, x) + 'px';
        menu.style.top = Math.max(MARGE, y) + 'px';
        document.addEventListener('pointerdown', dehors, true);
        document.addEventListener('wheel', dehors, { capture: true, passive: true });
        for (const t of ['blur', 'resize']) window.addEventListener(t, clore);
        window.MH.menuClavier(menu, o.declencheur || null, clore);
        return { fermer: clore };
    };
})();
