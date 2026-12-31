// ============================================================
// barre-fenetre.js — réduire, agrandir et fermer, dans l'application Windows
// ------------------------------------------------------------
// DSK-09 : la fenêtre de l'application Windows est SANS cadre
// (`"decorations": false`) ; c'est la page qui dessine réduire, agrandir,
// fermer et la zone de déplacement. global.js charge ce fichier ; les pages qui
// s'en passent (localreader.html, anilist.html) l'appellent elles-mêmes.
// Un style de secours quand global.css manque.
// ============================================================
(function () {
    'use strict';
    function fenetre() {
        const T = window.__TAURI__;
        if (!T || !T.window) return null;
        try { return (T.window.getCurrentWindow || T.window.getCurrent).call(T.window) || null; } catch (e) { return null; }
    }
    function poser() {
        if (!window.__TAURI__ || document.getElementById('inko-titlebar')) return;
        const racine = document.documentElement;
        racine.classList.add('tauri-app');
        const avecFeuille = !!getComputedStyle(racine).getPropertyValue('--titlebar-h').trim();
        // Feuille construite, pas une balise <style> : la CSP les refuse (SEC-03).
        // Les boutons n'existent que dans l'application Windows : leur style reste ici.
        const feuille = new window.CSSStyleSheet();
        feuille.replaceSync((avecFeuille ? '' : '#inko-titlebar{position:fixed;top:0;left:0;right:0;height:32px;z-index:10000;display:flex;align-items:center;justify-content:space-between;background:#17171b;border-bottom:1px solid rgba(233,231,224,.09);user-select:none;-webkit-user-select:none;color:#bcbab5;font:600 13px system-ui,sans-serif}'
            + '#inko-titlebar .tb-brand{display:flex;align-items:center;gap:8px;padding-left:12px;height:100%;flex:1}#inko-titlebar .tb-logo{width:16px;height:16px;pointer-events:none}'
            + '#inko-titlebar .tb-controls{display:flex;height:100%}')
            + '#inko-titlebar .tb-btn{width:46px;height:100%;min-height:0;padding:0;border-radius:0;display:flex;align-items:center;justify-content:center;background:transparent;border:0;color:var(--text,#e9e7e0);cursor:default}'
            + '#inko-titlebar .tb-btn:hover{background:color-mix(in srgb,var(--text,#e9e7e0) 8%,transparent)}#inko-titlebar .tb-btn:active{background:color-mix(in srgb,var(--text,#e9e7e0) 5%,transparent)}'
            + '#inko-titlebar .tb-close:hover,#inko-titlebar .tb-close:active{background:#c42b1c;color:#fff}'
            + '.fenetre-en-retrait #inko-titlebar .tb-title,.fenetre-en-retrait #inko-titlebar .tb-btn:not(:hover){color:var(--text3,#8a8880)}');
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, feuille];
        const barre = document.createElement('div');
        barre.id = 'inko-titlebar';
        barre.setAttribute('data-tauri-drag-region', '');
        barre.innerHTML = '<div class="tb-brand" data-tauri-drag-region><img src="/assets/img/icon.svg" alt="" class="tb-logo" draggable="false"><span class="tb-title">Inko</span></div>'
            + '<div class="tb-controls">' + bouton('tbMin', '', 'Réduire', '<path d="M1 5.5h9"/>')
            + bouton('tbMax', '', 'Agrandir', PLEIN) + bouton('tbClose', 'tb-close', 'Fermer', '<path d="m1 1 9 9M10 1l-9 9"/>') + '</div>';
        document.body.prepend(barre);
        // La page n'a pas l'en-tête de l'application : on lui rend la hauteur de la barre.
        if (!document.body.classList.contains('page-body') && !avecFeuille) {
            document.body.style.paddingTop = 'calc(32px + ' + (getComputedStyle(document.body).paddingTop || '0px') + ')';
        }
        const agir = (geste) => () => { try { Promise.resolve(fenetre()?.[geste]?.()).catch(() => {}); } catch (e) { /* fenêtre indisponible */ } };
        barre.querySelector('#tbMin').onclick = agir('minimize');
        barre.querySelector('#tbMax').onclick = agir('toggleMaximize');
        barre.querySelector('#tbClose').onclick = agir('close');
        barre.addEventListener('dblclick', (e) => { if (!e.target.closest('.tb-controls')) agir('toggleMaximize')(); });
        suivre(barre.querySelector('#tbMax'), racine);
    }

    // M14 : les dessins de Windows 11, un trait d'un pixel sur une grille de 11.
    const PLEIN = '<rect x="1.5" y="1.5" width="8" height="8" rx="1.2"/>';
    const RESTAURER = '<path d="M3.5 1.5h4a2 2 0 0 1 2 2v4"/><rect x="1.5" y="3.5" width="6" height="6" rx="1.2"/>';
    function bouton(id, classe, nom, trait) {
        return `<button type="button" class="tb-btn ${classe}" id="${id}" title="${nom}" aria-label="${nom}"><svg viewBox="0 0 11 11" width="11" height="11" fill="none" stroke="currentColor" aria-hidden="true">${trait}</svg></button>`;
    }

    /** Le bouton du milieu dit ce qu'il fera, et la barre pâlit quand une autre fenêtre a la main. */
    function suivre(max, racine) {
        const w = fenetre();
        const lire = async () => {
            let grand = false;
            try { grand = !!await w?.isMaximized?.(); } catch (e) { return; }
            const nom = grand ? 'Restaurer' : 'Agrandir';
            if (max.getAttribute('aria-label') === nom) return;
            max.title = nom;
            max.setAttribute('aria-label', nom);
            max.firstElementChild.innerHTML = grand ? RESTAURER : PLEIN;
        };
        let attente;
        // La taille change aussi par Windows (Win + flèches, bord de l'écran) : on suit la fenêtre, pas le clic.
        window.addEventListener('resize', () => { clearTimeout(attente); attente = setTimeout(lire, 120); }, { passive: true });
        lire();
        const main = (oui) => () => racine.classList.toggle('fenetre-en-retrait', !oui);
        window.addEventListener('focus', main(true));
        window.addEventListener('blur', main(false));
    }

    // WebView2 jette `window.open` sans rien dire : « Définir », « Traduire » ou un
    // téléchargement ne faisaient rien. Dehors, c'est le navigateur de Windows ;
    // une page d'Inko s'ouvre ici, il n'y a pas d'onglets.
    function liensDehors() {
        const invoke = window.__TAURI__?.core?.invoke, dOrigine = window.open;
        if (!invoke) return;
        window.open = function (adresse, ...reste) {
            let u;
            try { u = new URL(String(adresse || ''), location.href); } catch (e) { return null; }
            if (!/^https?:$/.test(u.protocol)) return dOrigine.call(window, adresse, ...reste);
            if (u.origin === location.origin) { location.href = u.href; return null; }
            invoke('plugin:shell|open', { path: u.href }).catch(() => window.MH?.toast?.('Ton navigateur ne s’est pas ouvert.'));
            return null;
        };
    }
    liensDehors();

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', poser);
    else poser();
})();
