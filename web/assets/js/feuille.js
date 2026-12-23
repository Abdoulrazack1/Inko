// ============================================================
// feuille.js — la feuille montante, geste de fermeture compris
// ------------------------------------------------------------
// Audit IX.6. Elle remplace, au doigt, toute barre latérale et toute fenêtre
// de dialogue conçue pour une souris : filtres du catalogue, réglages du
// lecteur, menus d'appui long.
//
// ── Ce qui la rend utilisable, et qu'on oublie souvent ──────
//
// LA FERMETURE PAR GLISSÉ EST OBLIGATOIRE. C'est LE geste attendu d'une
// feuille montante — l'audit le note comme tel. Une feuille qui ne se ferme
// qu'au bouton se fait tirer vers le bas par l'utilisateur, ne bouge pas, et
// passe pour cassée.
//
// L'ACTION EST ANCRÉE EN BAS. Sur un écran de 812 px tenu à une main, le haut
// est hors de portée du pouce. Un « Appliquer » en tête de feuille oblige à
// changer de prise.
//
// LE CONTENU DÉFILE, PAS LA FEUILLE — sauf tiré vers le bas quand il est déjà
// tout en haut : il n'y a alors plus rien à lire de ce côté.
//
// DEUX CRANS. Tirée vers le haut, elle s'ouvre presque en plein écran ; un
// geste vers le bas la ramène, un second la ferme.
//
// Aucun gestionnaire en ligne : la CSP de l'app installée les bloque
// (DESK-01).
(function () {
    'use strict';
    if (window.MH?.feuille) return;

    const HAUTEURS = { rapide: 40, filtres: 75, edition: 100 };
    // Le second cran, tirée vers le haut. « edition » occupe déjà tout.
    const CRAN_HAUT = { rapide: 88, filtres: 94 };
    // En dessous, un glissé est une hésitation, pas une intention de fermer.
    const SEUIL_FERMETURE = 90;
    // Un geste vif suffit, même court : en px par ms.
    const VITESSE_NETTE = 0.55;
    const AU_DOIGT = '(max-width: 900px)';

    function styles() {
        window.MH.poserStyle('mh-feuille-css', `
        .mh-feuille-fond{position:fixed;top:0;left:0;width:100vw;height:100vh;z-index:2147481000;
            background:rgba(0,0,0,.4);opacity:0;transition:opacity var(--transition)}
        .mh-feuille-fond.ouverte{opacity:1}
        .mh-feuille{position:fixed;left:0;right:0;bottom:0;z-index:2147481001;
            /* Un fond plein : translucide à 46 %, la feuille laissait passer le
               voile sombre et virait au gris en thème clair. */
            background:var(--bg2,#1a1a1e);
            border-top-left-radius:18px;border-top-right-radius:18px;
            border-top:1px solid var(--border2,#333);
            box-shadow:var(--e-flottant,0 -12px 40px rgba(0,0,0,.5));
            display:flex;flex-direction:column;max-height:100vh;
            transform:translateY(100%);transition:transform var(--transition2),height var(--transition2);
            padding-bottom:0;
            padding-bottom:env(safe-area-inset-bottom, 0)}
        .mh-feuille.ouverte{transform:translateY(0)}
        /* Une feuille ouverte depuis une autre : son voile couvre la première. */
        .mh-feuille ~ .mh-feuille-fond{z-index:2147481002}
        .mh-feuille ~ .mh-feuille-fond ~ .mh-feuille{z-index:2147481003}
        .mh-feuille.glisse,.mh-feuille-fond.glisse{transition:none}
        .mh-feuille-poignee{flex:0 0 auto;padding:10px 0 4px;display:flex;justify-content:center;
            cursor:grab;touch-action:none}
        .mh-feuille-poignee::before{content:'';width:38px;height:4px;border-radius:2px;
            background:var(--text3,#888);opacity:.6}
        .mh-feuille-tete{flex:0 0 auto;display:flex;align-items:center;gap:12px;
            padding:4px 16px 12px;border-bottom:1px solid var(--border,#333)}
        .mh-feuille-titre{flex:1 1 auto;font-family:var(--font-head,inherit);font-size:var(--t-l);font-weight:700;
            color:var(--text,#eee)}
        .mh-feuille-corps{flex:1 1 auto;overflow-y:auto;overscroll-behavior:contain;
            -webkit-overflow-scrolling:touch;padding:14px 16px}
        /* Deux déclarations : env() est du Chrome 69, et le WebView d'Android 8
           jetterait le raccourci padding TOUT ENTIER — l'action ancrée en bas
           se retrouverait collée aux bords de l'écran. */
        .mh-feuille-pied{flex:0 0 auto;padding:12px 16px;
            padding:12px 16px calc(12px + env(safe-area-inset-bottom, 0px));
            border-top:1px solid var(--border,#333);display:flex;gap:10px}
        .mh-feuille-pied .btn{flex:1 1 auto;min-height:48px}
        /* 901 et non 900 : à exactement 900 px, la requête max-width utilisée
           par catalogue.js pour décider du mode ET une min-width de 900
           seraient vraies toutes les deux — la feuille se centrerait pendant
           que le code la croit collée en bas. Une frontière doit appartenir à
           un seul côté. */
        @media (min-width: 901px){
            /* Sur grand écran, une feuille collée en bas serait absurde : elle
               devient une boîte centrée, sans changer son contenu ni son code. */
            .mh-feuille{left:50%;right:auto;bottom:auto;top:50%;transform:translate(-50%,-45%) scale(.98);
                width:min(560px,92vw);border-radius:16px;border:1px solid var(--border,#333);
                max-height:86vh;opacity:0}
            .mh-feuille.ouverte{transform:translate(-50%,-50%) scale(1);opacity:1}
            .mh-feuille-poignee{display:none}
            .mh-feuille-tete{padding-top:16px}
        }`);
    }

    /**
     * Ouvre une feuille montante.
     * @param {object} o
     *   titre      texte de l'en-tête
     *   sansTete   le titre ne sert qu'aux lecteurs d'écran : le contenu porte le sien
     *   hauteur    'rapide' | 'filtres' | 'edition'  (40 / 75 / 100 %)
     *   contenu    Node ou chaîne HTML
     *   actionTete { libelle, onClick }   — « Effacer », à droite du titre
     *   actions    [{ libelle, principal?, onClick }] — ancrées en bas
     *   onFermeture()
     * @returns {{ fermer: Function, corps: HTMLElement, majPied: Function }}
     */
    function feuille(o = {}) {
        styles();
        const fond = document.createElement('div');
        fond.className = 'mh-feuille-fond';
        const f = document.createElement('div');
        f.className = 'mh-feuille';
        f.setAttribute('role', 'dialog');
        f.setAttribute('aria-modal', 'true');
        if (o.titre) f.setAttribute('aria-label', o.titre);

        const esc = (t) => window.MH?.esc ? window.MH.esc(t) : String(t ?? '');
        f.innerHTML = `
            <div class="mh-feuille-poignee" aria-hidden="true"></div>
            ${o.titre && !o.sansTete ? `<div class="mh-feuille-tete">
                <span class="mh-feuille-titre">${esc(o.titre)}</span>
                ${o.actionTete ? `<button class="btn btn-ghost btn-sm" data-f="tete">${esc(o.actionTete.libelle)}</button>` : ''}
            </div>` : ''}
            <div class="mh-feuille-corps"></div>
            ${(o.actions && o.actions.length) ? `<div class="mh-feuille-pied">${o.actions.map((a, i) =>
        `<button class="btn ${a.principal ? 'btn-primary' : 'btn-ghost'}" data-f="${i}">${esc(a.libelle)}</button>`).join('')}</div>` : ''}`;

        const corps = f.querySelector('.mh-feuille-corps');
        if (o.contenu instanceof Node) corps.appendChild(o.contenu);
        else if (typeof o.contenu === 'string') corps.innerHTML = o.contenu;

        // `aria-modal` est une promesse : le clavier ne doit pas sortir de la
        // feuille. Mesuré sur les filtres du catalogue à 390 px : le focus
        // restait sur le bouton d'ouverture, et le premier Tab partait derrière
        // le voile, dans la page masquée.
        // Le piège de focus est désormais dans `global.js`, extrait d’ici :
        // huit autres panneaux en avaient besoin et le refaisaient à moitié.
        const origine = document.activeElement;
        f.tabIndex = -1;
        let liberer = () => {};
        document.body.appendChild(fond);
        document.body.appendChild(f);
        tailler(f, corps, HAUTEURS[o.hauteur] || HAUTEURS.filtres);
        // Deux images successives : sans ce délai, le navigateur applique
        // l'état final directement et la feuille APPARAÎT au lieu de monter.
        //
        // Mais `requestAnimationFrame` ne s'exécute PAS quand rien n'est
        // composé — onglet en arrière-plan, fenêtre masquée. La feuille
        // resterait alors à `translateY(100%)` : présente, correcte, et
        // invisible. Constaté sur le panneau d'aperçu masqué.
        //
        // Un repli au minuteur garantit l'ouverture. Faire dépendre
        // l'AFFICHAGE d'un seul mécanisme, c'est accepter qu'il disparaisse
        // dans les cas qu'on ne teste pas.
        let ouvert = false;
        const ouvrir = () => {
            if (ouvert) return;
            ouvert = true;
            fond.classList.add('ouverte');
            f.classList.add('ouverte');
            liberer = window.MH.piegerFocus(f, { surEchap: () => fermer(), origine });
        };
        requestAnimationFrame(() => requestAnimationFrame(ouvrir));
        setTimeout(ouvrir, 120);

        let ferme = false;
        const fermerReel = () => {
            if (ferme) return;
            ferme = true;
            f.classList.remove('ouverte');
            fond.classList.remove('ouverte');
            setTimeout(() => { f.remove(); fond.remove(); }, 280);
            // Libère le clavier ET rend le focus à l’ouvrant.
            liberer();
            if (o.onFermeture) o.onFermeture();
        };
        // P2.7 / IX.7 : le bouton retour d'Android doit fermer la FEUILLE, pas
        // quitter l'écran. Une feuille n'existe que dans le DOM — l'historique
        // l'ignore, et le retour emportait la page en la laissant ouverte : on
        // perdait son écran pour avoir voulu fermer un panneau.
        // L'entrée poussée ici est celle que le retour consomme.
        const rendre = window.MH?.retour ? window.MH.retour.pousser(fermerReel) : null;
        const fermer = () => { if (rendre) rendre(); else fermerReel(); };
        fond.addEventListener('click', fermer);

        f.querySelector('[data-f="tete"]')?.addEventListener('click', () => o.actionTete.onClick({ fermer, corps }));
        (o.actions || []).forEach((a, i) => {
            f.querySelector(`[data-f="${i}"]`)?.addEventListener('click', () => a.onClick({ fermer, corps }));
        });

        glisser(f, fond, corps, o.hauteur, fermer);

        return {
            fermer,
            corps,
            // Permet de refléter une sélection en cours : « Appliquer (12) ».
            majPied(i, libelle) {
                const b = f.querySelector(`[data-f="${i}"]`);
                if (b) b.textContent = libelle;
            },
        };
    }

    // Quatre champs dans une feuille de 844 px laissaient un grand vide avant
    // les boutons. Un contenu court prend sa propre hauteur, et peut grandir
    // jusqu'au cran ; un contenu long prend le cran, ce qui garde l'animation.
    function tailler(f, corps, cran) {
        f.style.maxHeight = cran + '%';
        f.style.height = 'auto';
        const court = corps.scrollHeight <= corps.clientHeight && f.offsetHeight < window.innerHeight * cran / 100 - 1;
        if (court) return;
        f.style.maxHeight = '';
        f.style.height = cran + '%';
    }

    // ── Le glissé ───────────────────────────────────────────
    // La poignée et l'en-tête prennent toujours le geste. Le corps ne le prend
    // que déjà en haut de sa lecture ET tiré vers le bas : partout ailleurs il
    // défile. Un même geste ne fait donc jamais les deux.
    //
    // Pendant le geste, la feuille est SOUS le doigt et le voile s'éclaircit à
    // mesure ; au lâcher, c'est la vitesse autant que la distance qui décide.
    function glisser(f, fond, corps, hauteur, fermer) {
        const entete = [f.querySelector('.mh-feuille-poignee'), f.querySelector('.mh-feuille-tete')].filter(Boolean);
        const bas = HAUTEURS[hauteur] || HAUTEURS.filtres;
        const haut = CRAN_HAUT[hauteur] || (hauteur in HAUTEURS ? 0 : CRAN_HAUT.filtres);
        let g = null;
        let cran = bas;
        let vientDeGlisser = false;

        const point = (e) => (e.touches ? e.touches[0] : e);
        const poserCran = (c) => { if (c !== cran) window.MH.vibrer?.('cran'); cran = c; if (c === bas) tailler(f, corps, c); else { f.style.maxHeight = ''; f.style.height = c + '%'; } };
        // Une feuille à la taille de son contenu n'a rien de plus à montrer plus haut.
        const monte = () => haut && f.style.height !== 'auto';

        // Un réglage qu'on règle au doigt, une zone de texte ou une liste déjà
        // descendue gardent leur propre geste.
        function corpsLibre(cible) {
            if (!window.matchMedia(AU_DOIGT).matches) return false;
            if (cible.closest('input, textarea, select, canvas, video, [contenteditable], [data-sans-glisser]')) return false;
            for (let n = cible; n && n !== f; n = n.parentElement) if (n.scrollTop > 0) return false;
            return true;
        }

        function debut(e, depuisCorps) {
            if (e.touches && e.touches.length !== 1) return;
            if (e.button) return;
            vientDeGlisser = false;
            if (depuisCorps && !corpsLibre(e.target)) return;
            const p = point(e);
            g = { x: p.clientX, y: p.clientY, dy: 0, v: 0, t: e.timeStamp, pris: !depuisCorps, h: f.offsetHeight };
            if (!e.touches) {
                window.addEventListener('mousemove', bouge);
                window.addEventListener('mouseup', fin);
            }
        }
        function bouge(e) {
            if (!g) return;
            const p = point(e);
            const dy = p.clientY - g.y;
            if (!g.pris) {
                const dx = Math.abs(p.clientX - g.x);
                if (Math.max(dx, Math.abs(dy)) < 6) return;
                if (dy <= dx) { g = null; return; }   // défiler, ou balayer de côté
                g.pris = true;
                g.y = p.clientY;
                return;
            }
            if (e.cancelable && e.touches) e.preventDefault();
            const dt = Math.max(1, e.timeStamp - g.t);
            g.v = 0.6 * ((dy - g.dy) / dt) + 0.4 * g.v;
            g.t = e.timeStamp;
            g.dy = dy;
            if (Math.abs(dy) > 4) vientDeGlisser = true;
            f.classList.add('glisse');
            fond.classList.add('glisse');
            if (dy >= 0) {
                if (cran !== bas) f.style.height = cran + '%';
                f.style.transform = `translateY(${dy}px)`;
                fond.style.opacity = String(Math.max(0, 1 - dy / g.h));
            } else if (monte()) {
                f.style.transform = '';
                f.style.height = Math.min(window.innerHeight * haut / 100, g.h - dy) + 'px';
            }
        }
        function fin(e) {
            window.removeEventListener('mousemove', bouge);
            window.removeEventListener('mouseup', fin);
            if (!g) return;
            const { dy, pris, h } = g;
            // Le doigt s'est arrêté avant de se lever : ce n'est plus un élan.
            const v = e.timeStamp - g.t > 80 ? 0 : g.v;
            g = null;
            f.classList.remove('glisse');
            fond.classList.remove('glisse');
            fond.style.opacity = '';
            if (!pris) return;
            const vif = v > VITESSE_NETTE && dy > 20;
            const deplie = cran !== bas;
            if (dy > (deplie ? h / 2 : SEUIL_FERMETURE) || (vif && !deplie)) {
                // On finit le geste d'où il en est : la fermeture passe par
                // l'historique, et la feuille remonterait le temps d'une image.
                f.style.transform = 'translateY(100%)';
                fond.style.opacity = '0';
                fermer();
                return;
            }
            f.style.transform = '';
            if (deplie && (vif || dy > SEUIL_FERMETURE)) poserCran(bas);
            else if (monte() && (dy < -60 || v < -VITESSE_NETTE)) poserCran(haut);
            else poserCran(cran);
        }

        const passif = { passive: true };
        for (const z of [...entete, corps]) {
            const duCorps = z === corps;
            z.addEventListener('touchstart', (e) => debut(e, duCorps), passif);
            z.addEventListener('touchmove', bouge, { passive: false });
            z.addEventListener('touchend', fin, passif);
            z.addEventListener('touchcancel', fin, passif);
            // Souris aussi : la poignée est visible sur un écran tactile posé
            // sur un bureau, et l'y rendre inerte serait déroutant.
            if (!duCorps) z.addEventListener('mousedown', (e) => { if (window.matchMedia(AU_DOIGT).matches) debut(e, false); });
        }
        // Le second cran sans glisser : toucher la poignée.
        if (haut) entete[0].addEventListener('click', () => { if (!vientDeGlisser && monte()) poserCran(cran === bas ? haut : bas); });
    }

    window.MH = window.MH || {};
    window.MH.feuille = feuille;
})();
