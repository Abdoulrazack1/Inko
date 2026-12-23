// widgets-reglages.js — poser un widget sur l'écran d'accueil (PLT-12)
//
// Chargé par la page Paramètres, dans l'application Android seulement. Les
// widgets vivaient dans un menu que presque personne n'ouvre (appui long sur
// l'écran d'accueil, puis « Widgets »). Ici ils se voient, et Android propose
// de les poser d'un geste ; c'est lui qui demande l'accord, et où.
(function () {
    'use strict';
    const N = window.INKO_NATIF, MH = window.MH, zone = document.getElementById('widgetsChoix'), carte = document.getElementById('rowWidgets');
    if (!N?.widgets || !zone || !carte) return;

    const vignette = (n) => Array.from({ length: n }, () => MH.html`<i class="wg-c"></i>`);
    const rangee = MH.html`<span class="wg-l"><i class="wg-c"></i><span><i></i><i></i></span></span>`;
    const CHOIX = [
        ['reprise', 'Reprendre', 'Ta lecture en cours, à la bonne page.', rangee],
        ['nouveautes', 'Nouveaux chapitres', 'Tes séries en cours qui ont une suite.', MH.html`${rangee}${rangee}`],
        ['file', 'À lire ensuite', 'Ta file, en couvertures.', MH.html`<span class="wg-f">${vignette(4)}</span>`],
        ['objectif', 'Mon objectif', 'La semaine, et tes jours d’affilée.', MH.html`<span class="wg-l"><i class="wg-a"></i><span><i></i><i></i></span></span>`],
    ];

    async function peindre() {
        const e = await N.widgets.etat();
        if (!e) return;
        zone.innerHTML = MH.html`${CHOIX.map(([type, nom, aide, dessin]) => MH.html`<li class="wg-choix">
            <span class="wg-dessin" data-forme="${type}" aria-hidden="true">${dessin}</span>
            <span class="wg-texte"><b>${nom}</b><small>${aide}</small></span>
            ${e[type] ? MH.html`<span class="wg-pose">${MH.brut(MH.icon('check', 16))}<span>Posé</span></span>`
                : e.surDemande ? MH.html`<button type="button" class="btn btn-secondary btn-sm" data-widget="${type}" aria-label="${'Ajouter : ' + nom}">Ajouter</button>` : ''}
        </li>`)}`.toString();
        document.getElementById('widgetsAide').hidden = !!e.surDemande;
        carte.hidden = false;
    }

    zone.addEventListener('click', async (ev) => {
        const b = /** @type {HTMLElement} */ (ev.target).closest('[data-widget]');
        if (b && !await N.widgets.poser(b.dataset.widget)) MH.toast('Ce téléphone n’a pas pu ajouter le widget. Appuie longtemps sur l’écran d’accueil, puis Widgets.');
    });
    // On revient de l'écran d'accueil : le widget y est peut-être.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) peindre(); });
    window.addEventListener('focus', peindre);
    peindre();
})();
