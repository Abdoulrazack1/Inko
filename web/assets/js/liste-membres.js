// liste-membres.js — inviter des comptes du hub dans une liste (SOC-05)
//
// Chargé quand on ouvre la feuille : la plupart des listes n'ont qu'une main.
(function () {
    'use strict';
    const MH = window.MH;

    /** @param {any} liste  @param {() => void} surFait */
    async function ouvrir(liste, surFait) {
        const [{ membres: foyer = [] }] = await Promise.all([
            window.API.me.foyer().catch((e) => { if (e.status === 404) return {}; throw e; }),   // sur l'appareil seul : pas de foyer
            MH.feuille ? null : MH.charger('assets/js/feuille.js'),
        ]);
        const corps = document.createElement('div');
        if (!foyer.length) {
            corps.innerHTML = MH.html`<p class="lm-note">Tu es seul sur ce hub pour l’instant. Invite quelqu’un depuis l’administration, puis reviens ici.</p>`.toString();
            return MH.feuille({ titre: 'Inviter dans la liste', hauteur: 'rapide', contenu: corps, actions: [{ libelle: 'Fermer', principal: true, onClick: (f) => f.fermer() }] });
        }
        const droits = new Map((liste.membres || []).map((m) => [m.id, m.ecrire ? 'ecrire' : 'lire']));
        // Une liste intelligente se remplit toute seule : on ne peut que la lire.
        const choix = [['', 'Pas d’accès'], ['lire', 'Peut lire'], ...(liste.smart ? [] : [['ecrire', 'Peut modifier']])];
        corps.innerHTML = MH.html`<p class="lm-note">${liste.smart ? 'Les invités voient la liste, à jour. Elle suit tes critères : personne ne la modifie à la main.'
            : 'Qui peut modifier ajoute, retire et range des séries. Le nom, les invités et la suppression restent à toi.'}</p>
            <ul class="lm-gens">${foyer.map((m) => MH.html`<li><span class="cd-ini" aria-hidden="true">${initiale(m.nom)}</span><label for="lm-${m.id}">${m.nom}</label>
                <select class="champ" id="lm-${m.id}" data-membre="${m.id}">${choix.map(([v, l]) => MH.html`<option value="${v}"${v === (droits.get(m.id) || '') ? MH.brut(' selected') : ''}>${l}</option>`)}</select></li>`)}</ul>`.toString();
        return MH.feuille({ titre: 'Inviter dans la liste', hauteur: 'edition', contenu: corps, actions: [
            { libelle: 'Annuler', onClick: (f) => f.fermer() },
            { libelle: 'Enregistrer', principal: true, onClick: async (f) => {
                const voulus = [...corps.querySelectorAll('select')].filter((s) => s.value).map((s) => ({ id: Number(s.dataset.membre), ecrire: s.value === 'ecrire' }));
                try { liste.membres = (await window.API.me.membresDeListe(liste.id, voulus)).membres; } catch (e) { MH.toastErreur(e); return; }
                f.fermer();
                surFait();
                MH.toast(voulus.length ? 'Accès enregistrés' : 'Cette liste n’est plus qu’à toi');
            } },
        ] });
    }
    const initiale = (nom) => [...String(nom || '?').trim()][0]?.toUpperCase() || '?';

    window.MHListeMembres = { ouvrir };
})();
