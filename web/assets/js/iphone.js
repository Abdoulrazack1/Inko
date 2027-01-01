// ============================================================
// iphone.js — Inko sur l'écran d'accueil d'un iPhone ou d'un iPad (PLT-10)
// ------------------------------------------------------------
// Safari ne propose jamais d'installer un site, et rien ne dit que c'est
// possible. Une fois posé sur l'écran d'accueil, Inko s'ouvre pourtant en
// plein écran, et Safari n'efface plus ses téléchargements au bout de sept
// jours sans visite. On le dit une fois, à la deuxième ouverture, et le mode
// d'emploi reste dans les Paramètres.
//
// Chargé par pwa.js, sur ces appareils seulement.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    if (!MH || MH.iphone) return;

    const installee = () => /** @type {any} */ (navigator).standalone === true || !!window.matchMedia?.('(display-mode: standalone)').matches;
    const PARTAGER = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 14V3m0 0L8.5 6.5M12 3l3.5 3.5M7 10H5.5A1.5 1.5 0 0 0 4 11.5v8A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5H17"/></svg>';
    const PLUS = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M12 8.5v7M8.5 12h7"/></svg>';

    function expliquer() {
        MH.poserStyle('iphone', '.ip-etapes{display:grid;gap:var(--sp-3);margin:0;padding:0;list-style:none}'
            + '.ip-etapes li{display:grid;grid-template-columns:44px 1fr;align-items:center;gap:var(--sp-3)}'
            + '.ip-etapes i{display:grid;place-items:center;width:44px;height:44px;border-radius:var(--r-carte);background:var(--bg3);color:var(--text);font-style:normal;font-weight:700}'
            + '.ip-etapes b{display:block}.ip-etapes small{color:var(--text2);font-size:var(--t-s)}'
            + '.ip-note{margin:var(--sp-4) 0 0;color:var(--text2);font-size:var(--t-s)}');
        const corps = document.createElement('div');
        corps.innerHTML = MH.html`<ol class="ip-etapes">
                <li><i>${MH.brut(PARTAGER)}</i><span><b>Touche Partager</b><small>En bas de Safari, ou en haut à droite sur un iPad.</small></span></li>
                <li><i>${MH.brut(PLUS)}</i><span><b>Choisis « Sur l’écran d’accueil »</b><small>Plus bas dans la liste.</small></span></li>
                <li><i>3</i><span><b>Touche Ajouter</b><small>Inko a son icône, et s’ouvre en plein écran.</small></span></li>
            </ol>
            <p class="ip-note">${window.isSecureContext
                ? 'Tes téléchargements y restent, même après plusieurs semaines sans ouvrir Inko.'
                : 'Ton serveur répond en http : tu lis, mais rien ne se télécharge sur cet appareil. Avec une adresse en https, la lecture hors ligne marche aussi.'}</p>`;
        MH.feuille({ titre: 'Inko sur l’écran d’accueil', hauteur: 'filtres', contenu: corps, actions: [{ libelle: 'Compris', onClick: (f) => f.fermer() }] });
    }

    /** Une seule fois, à la deuxième ouverture : la première a déjà ses propres messages. */
    function proposer() {
        if (installee() || !/\/(accueil|bibliotheque)?(\.html)?$/.test(location.pathname)) return;
        try {
            if (localStorage.getItem('inko_iphone_dit') || sessionStorage.getItem('inko_iphone_vu')) return;
            sessionStorage.setItem('inko_iphone_vu', '1');
            const fois = (+(localStorage.getItem('inko_iphone_fois') || 0)) + 1;
            localStorage.setItem('inko_iphone_fois', String(fois));
            if (fois < 2) return;
            localStorage.setItem('inko_iphone_dit', '1');
        } catch (e) { return; /* navigation privée : on ne retiendrait pas la réponse */ }
        MH.annonce({
            id: 'iphoneInstaller', texte: 'Poser Inko sur ton écran d’accueil ?',
            actions: [{ texte: 'Voir comment', principal: true, faire: expliquer }, { texte: 'Plus tard' }],
        });
    }

    const ligne = document.getElementById('rowIphone');
    if (ligne && !installee()) {
        ligne.hidden = false;
        ligne.querySelector('button').addEventListener('click', expliquer);
    }
    MH.iphone = { expliquer, installee };
    setTimeout(proposer, 2500);
})();
