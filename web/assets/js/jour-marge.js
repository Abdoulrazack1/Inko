// jour-marge.js — le jour dans la marge : le journal (UXD-71) et l'historique (UXD-72)
// « 29 / nov. / dimanche » : le jour se repère au chiffre, comme sur un
// calendrier. Aspect : assets/css/jour-marge.css.
(function () {
    'use strict';
    /** @param {Date} d @returns le contenu d'un `.jour-titre` */
    window.MH.titreJour = function (d) {
        const { MH } = window, auj = new Date(), hier = new Date();
        hier.setDate(hier.getDate() - 1);
        const nom = d.toDateString() === auj.toDateString() ? 'Aujourd’hui'
            : d.toDateString() === hier.toDateString() ? 'Hier' : d.toLocaleDateString(MH.locale(), { weekday: 'long' });
        return MH.html`<b>${d.getDate()}</b> <span>${MH.date(d, d.getFullYear() === auj.getFullYear() ? 'moisSeul' : 'moisCourt')}</span> <small>${nom}</small>`;
    };
})();
