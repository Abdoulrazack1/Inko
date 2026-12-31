// liseuse-propose.js — proposer le mode liseuse sur une liseuse reconnue, une seule fois (PLT-14)
(function () {
    'use strict';
    const MH = window.MH;

    function proposerLiseuse() {
        const S = window.Storage;
        if (!S?.getPref || !window.MH.estLiseuse()) return;
        if (S.getPref('encre') != null || S.getPref('encre_propose') === 'oui') return;
        S.setPref('encre_propose', 'oui');
        const bar = document.createElement('div');
        bar.className = 'undo-bar liseuse-propose';
        bar.setAttribute('role', 'status');
        const texte = document.createElement('span');
        texte.className = 'undo-bar-texte';
        texte.textContent = 'Écran de liseuse reconnu : passer en mode liseuse (noir et blanc, sans animation) ?';
        const oui = document.createElement('button');
        oui.type = 'button'; oui.className = 'undo-bar-action'; oui.textContent = 'Activer';
        const non = document.createElement('button');
        non.type = 'button'; non.className = 'undo-bar-close'; non.setAttribute('aria-label', 'Non merci'); non.insertAdjacentHTML('beforeend', MH.icon('fermer', 16));
        bar.append(texte, oui, non);
        oui.addEventListener('click', () => {
            S.setPref('encre', 'oui');
            window.Theme?.applyEncre?.('oui');
            bar.remove();
            window.MH.toast('Mode liseuse activé — Réglages › Apparence pour le couper.', 4000);
        });
        non.addEventListener('click', () => bar.remove());
        document.body.appendChild(bar);
    }

    proposerLiseuse();
})();
