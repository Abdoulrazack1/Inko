// touches-bureau.js — F11 et Ctrl + / − / 0 dans l'app de bureau (MBW-12)
//
// Un navigateur les fournit ; la fenêtre de l'app, non : rien ne répondait.
//   · F11 : toute l'app en plein écran, qui tient d'une page à l'autre (le
//     plein écran d'une page, lui, se ferme dès qu'on en change) ;
//   · Ctrl + / − / 0 : la « Taille de l'interface » des Paramètres, donc
//     gardée au prochain lancement. Dans le lecteur d'images, la planche.
// Chargé par ouvrir-bureau.js, dans l'app de bureau seulement.
(function () {
    'use strict';
    if (window.MH.touchesBureau) return;

    /** Le sens demandé par la touche : 1, −1, 0 (taille normale), ou null. Pure. */
    function sensZoom(e) {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
        // Le chiffre passe par `code` : sur un clavier français, « 0 » demande Maj.
        if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') return 1;
        if (e.key === '-' || e.code === 'NumpadSubtract') return -1;
        if (e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0') return 0;
        return null;
    }

    /** La taille suivante parmi celles des Paramètres. Pure. */
    function tailleSuivante(actuelle, sens, tailles) {
        if (sens === 0) return 100;
        const i = tailles.indexOf(+actuelle);
        return tailles[Math.max(0, Math.min(tailles.length - 1, (i < 0 ? tailles.indexOf(100) : i) + sens))];
    }

    let envoi = /** @type {any} */ (0);
    function changerTaille(sens) {
        const v = tailleSuivante(window.Storage.getPref('echelle') || 100, sens, window.Theme.echelles);
        window.Storage.setPref('echelle', String(v));
        window.Theme.applyEchelle(v);
        window.MH.poserRail?.();
        for (const b of document.querySelectorAll('#segEchelle button')) {
            b.classList.toggle('active', b.dataset.val === String(v));
            b.setAttribute('aria-pressed', String(b.dataset.val === String(v)));
        }
        window.MH.toast?.(`Taille de l’interface : ${v} %`, 1200);
        clearTimeout(envoi);
        envoi = setTimeout(() => {
            if (window.API?.isLoggedIn?.()) window.API.me.saveSettings({ echelle: String(v) }).catch((err) => window.MH.err?.('touches-bureau.js', err));
        }, 600);
    }

    async function pleinEcran() {
        try {
            const w = (window.__TAURI__.window.getCurrentWindow || window.__TAURI__.window.getCurrent).call(window.__TAURI__.window);
            const oui = !await w.isFullscreen();
            await w.setFullscreen(oui);
            if (oui) window.MH.toast?.('Plein écran. F11 pour en sortir.', 2500);
        } catch (err) { window.MH.err?.('touches-bureau.js', err); }
    }

    function touche(e) {
        if (e.key === 'F11') {
            e.preventDefault();
            if (!e.repeat) pleinEcran();
            return;
        }
        const sens = sensZoom(e);
        if (sens === null) return;
        const images = typeof window.changeZoom === 'function';
        // Le lecteur de romans a sa propre taille de texte.
        if (!images && /\/lecture\.html$/.test(location.pathname)) return;
        e.preventDefault();
        if (!images) changerTaille(sens);
        else if (sens) window.changeZoom(sens * 10);
        else window.zoomNormal?.();
    }

    window.MH._touchesBureau = { sensZoom, tailleSuivante };   // exposé pour les tests
    window.MH.touchesBureau = () => window.addEventListener('keydown', touche);
})();
