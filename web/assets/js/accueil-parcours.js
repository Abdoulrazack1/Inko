// ============================================================
// accueil-parcours.js — la prochaine étape du parcours suivi (DEC-13)
// ------------------------------------------------------------
// Chargé par accueil.js seulement si un parcours est suivi.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;

    /** @param {HTMLElement} zone  @param {string} id  @param {any[]} favoris */
    async function poser(zone, id, favoris) {
        await MH.charger('assets/js/parcours-suivi.js');
        const P = window.MHParcours;
        const p = (await P.lire()).find((x) => x.id === id);
        zone.hidden = !p;
        if (!p) return;
        const a = P.avancement(p, favoris), o = a.prochaine;
        const adresse = `parcours.html?p=${encodeURIComponent(p.id)}`;
        zone.querySelector('[data-corps]').innerHTML = MH.html`<div class="signe-genre pc-prochaine" data-signe="${p.signe[0]}" style="--genre-h:${p.signe[1]}">
            <p class="pc-sur" data-no-i18n>${P.dans(p, 'titre')}</p>
            <h3 data-no-i18n>${o ? o.titre : P.dans(p, 'titre')}</h3>
            <p class="pc-raison"${o ? MH.brut(' data-no-i18n') : ''}>${o ? P.dans(o, 'dit') : 'Parcours terminé. Un autre t’attend.'}</p>
            <p class="pc-ou">${P.segments(a)}<small>${a.faites} sur ${a.total}</small></p>
            <div class="pc-gestes">${o ? MH.html`<a class="btn btn-primary" href="${P.lien(o)}">${o.favori ? 'Ouvrir la fiche' : 'Chercher dans mes sources'}</a><a class="btn btn-ghost" href="${adresse}">Voir le parcours</a>`
            : MH.html`<a class="btn btn-primary" href="parcours.html">Choisir un parcours</a>`}</div>
        </div>`.toString();
    }
    window.MHAccueilParcours = { poser };
})();
