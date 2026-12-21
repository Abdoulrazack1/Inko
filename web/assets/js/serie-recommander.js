// ============================================================
// serie-recommander.js — recommander une série au foyer (SOC-04)
// ------------------------------------------------------------
// Une feuille : à qui (les autres comptes du hub), un mot facultatif,
// et « Envoyer ». La recommandation arrive dans les notifications du
// destinataire, avec un lien vers la fiche.
//
// Expose window.MHRecommander = { ouvrir, MOT_MAX }.
// ============================================================
(function () {
    'use strict';
    const MOT_MAX = 280;

    /** @param {{mangaId:string, source:string, titre:string, cover?:string}} o */
    async function ouvrir(o) {
        let membres = [];
        try { membres = (await API.me.foyer())?.membres || []; }
        catch (e) { MH.toastErreur(e); return null; }
        const corps = document.createElement('div');
        corps.className = 'reco-serie';
        if (!membres.length) {
            corps.innerHTML = MH.html`<p class="reco-note">Tu es seul sur ce hub pour l’instant. Invite quelqu’un depuis l’administration, puis reviens ici.</p>`.toString();
            return MH.feuille({ titre: 'Recommander', hauteur: 'rapide', contenu: corps, actions: [{ libelle: 'Fermer', onClick: (f) => f.fermer() }] });
        }
        corps.innerHTML = MH.html`
            <label class="reco-etiquette" for="recoQui">À qui ?</label>
            <select class="champ" id="recoQui">
                ${membres.map((m) => MH.html`<option value="${m.id}">${m.nom}</option>`)}
            </select>
            <label class="reco-etiquette" for="recoMot">Un mot (facultatif)</label>
            <textarea class="champ" id="recoMot" rows="3" maxlength="${MOT_MAX}" placeholder="Pourquoi elle va te plaire…"></textarea>
            <div class="reco-compteur" id="recoCompteur" aria-live="polite">0 / ${MOT_MAX}</div>
            <p class="reco-note">Elle arrivera dans ses notifications, avec ton nom et un lien vers la fiche.</p>`.toString();
        const mot = corps.querySelector('#recoMot');
        mot.addEventListener('input', () => { corps.querySelector('#recoCompteur').textContent = `${mot.value.length} / ${MOT_MAX}`; });
        let envoi = false;
        return MH.feuille({
            titre: `Recommander « ${o.titre} »`, hauteur: 'edition', contenu: corps,
            actions: [
                { libelle: 'Annuler', onClick: (f) => f.fermer() },
                {
                    libelle: 'Envoyer', principal: true,
                    onClick: async (f) => {
                        if (envoi) return;
                        envoi = true;
                        const qui = corps.querySelector('#recoQui');
                        try {
                            await API.me.recommander({
                                destinataire: Number(qui.value), mangaId: o.mangaId, source: o.source || undefined,
                                titre: o.titre || undefined, cover: o.cover || undefined, mot: mot.value.trim() || undefined,
                            });
                            MH.toast(`Recommandée à ${qui.selectedOptions[0]?.textContent || 'ce membre'}`);
                            f.fermer();
                        } catch (e) { MH.toastErreur(e); envoi = false; }
                    },
                },
            ],
        });
    }

    window.MHRecommander = { ouvrir, MOT_MAX };
})();
