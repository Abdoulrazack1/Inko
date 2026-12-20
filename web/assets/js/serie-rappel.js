// serie-rappel.js — « Me le rappeler » : un rappel par série (BIB-21)
//
// Mettre une série de côté sans l'oublier : dans une ou deux semaines, dans
// un mois, ou quand assez de chapitres attendent pour une vraie séance de
// lecture. Le hub envoie une notification le moment venu, puis efface le
// rappel. Un seul rappel par série : en poser un remplace le précédent.
(function () {
    'use strict';
    const MH = window.MH;

    const DELAIS = [
        { jours: 7, libelle: 'Dans une semaine' },
        { jours: 14, libelle: 'Dans deux semaines' },
        { jours: 30, libelle: 'Dans un mois' },
        { jours: 90, libelle: 'Dans trois mois' },
    ];
    const SEUILS = [5, 10, 20, 50];

    /** Le résumé du rappel, pour le menu ; « Aucun » sans rappel. */
    function libelle(r) {
        if (!r) return 'Aucun';
        if (r.chapitres) return `À ${r.chapitres} chapitres non lus`;
        if (r.le) return 'Le ' + MH.date(r.le, 'courte');
        return 'Aucun';
    }

    /**
     * @param {{rappel:object|null, titre:string, enregistrer:(choix:{jours?:number,chapitres?:number})=>Promise<void>, retirer:()=>Promise<void>}} o
     */
    function ouvrir(o) {
        const corps = document.createElement('div');
        corps.className = 'rappel-serie';
        corps.innerHTML = MH.html`
            ${o.rappel ? MH.html`<p class="rappel-actuel">Rappel prévu : <strong>${libelle(o.rappel).toLowerCase()}</strong>. En choisir un autre le remplace.</p>` : ''}
            <h3 class="rappel-titre" id="rappelDate">Reprendre à une date</h3>
            <div class="rappel-choix" role="group" aria-labelledby="rappelDate">
                ${DELAIS.map(d => MH.html`<button type="button" class="btn btn-secondary btn-sm" data-jours="${d.jours}">${d.libelle}</button>`)}
            </div>
            <h3 class="rappel-titre" id="rappelChap">Attendre des chapitres</h3>
            <div class="rappel-choix" role="group" aria-labelledby="rappelChap">
                ${SEUILS.map(n => MH.html`<button type="button" class="btn btn-secondary btn-sm" data-chapitres="${n}">Quand ${n} chapitres attendent</button>`)}
            </div>
            <p class="rappel-note">Le rappel arrive dans tes notifications, puis s’efface.</p>`;
        const actions = [{ libelle: 'Fermer', onClick: (f) => f.fermer() }];
        if (o.rappel) actions.unshift({ libelle: 'Retirer le rappel', onClick: async (f) => { await o.retirer(); f.fermer(); } });
        const f = MH.feuille({ titre: `Me rappeler « ${o.titre} »`, hauteur: 'rapide', contenu: corps, actions });
        corps.addEventListener('click', async (e) => {
            const b = e.target.closest('[data-jours], [data-chapitres]');
            if (!b) return;
            b.disabled = true;
            try {
                await o.enregistrer(b.dataset.jours ? { jours: Number(b.dataset.jours) } : { chapitres: Number(b.dataset.chapitres) });
                f.fermer();
            } catch (err) { MH.toastErreur?.(err); b.disabled = false; }
        });
        return f;
    }

    window.MHRappelSerie = { libelle, ouvrir, DELAIS, SEUILS };
})();
