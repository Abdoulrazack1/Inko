// stats-blocs.js — masquer des blocs des statistiques, pour de bon (PAGE-15)
(function () {
    'use strict';
    const CLE = 'statsCaches';
    const BLOCS = { objectifs: 'Objectifs', totaux: 'Totaux', periodes: 'Comparer deux périodes', vitesse: 'Vitesse de lecture', temps: 'Temps par série, source, genre et auteur', succes: 'Succès', statuts: 'Bibliothèque par statut',
        sources: 'Lectures par source', retro: 'Rétrospective', calendrier: 'Activité sur l\'année', genres: 'Ce que tu lis', recent: 'Activité récente' };
    function valider(v) {
        try { v = typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { v = null; }
        return [...new Set(Array.isArray(v) ? v : [])].filter((id) => Object.prototype.hasOwnProperty.call(BLOCS, id));
    }
    let caches = valider(window.Storage?.getPref?.(CLE));

    function appliquer() {
        document.querySelectorAll('#stBody [data-bloc]').forEach((z) => z.classList.toggle('st-bloc-masque', caches.includes(z.dataset.bloc)));
    }
    function enregistrer() {
        const s = JSON.stringify(caches);
        window.Storage?.setPref?.(CLE, s);
        if (window.API?.isLoggedIn?.()) window.API.me.saveSettings({ [CLE]: s }).catch(() => { /* l'appareil les garde */ });
        appliquer();
    }
    /** Le choix fait sur un autre appareil. */
    async function recevoir() {
        let r;
        try { r = await window.API.me.settings(); } catch (e) { return; }
        const v = r?.[CLE] ?? r?.data?.[CLE];
        if (v == null) return;
        caches = valider(v);
        window.Storage?.setPref?.(CLE, JSON.stringify(caches));
        appliquer();
    }
    function ouvrir() {
        const MH = window.MH, corps = document.createElement('div');
        const peindre = () => { corps.innerHTML = MH.html`<ul class="sb-liste">${Object.entries(BLOCS).map(([id, nom]) => MH.html`<li><label><input type="checkbox" value="${id}" ${caches.includes(id) ? '' : 'checked'}><span>${nom}</span></label></li>`)}</ul>`; };
        corps.addEventListener('change', (e) => {
            caches = e.target.checked ? caches.filter((x) => x !== e.target.value) : [...caches, e.target.value];
            enregistrer();
        });
        peindre();
        MH.feuille({ titre: 'Blocs affichés', hauteur: 'filtres', contenu: corps, actions: [
            { libelle: 'Tout afficher', onClick: () => { caches = []; enregistrer(); peindre(); } },
            { libelle: 'Terminé', principal: true, onClick: (f) => f.fermer() }] });
    }
    document.addEventListener('DOMContentLoaded', () => document.getElementById('stBlocs')?.addEventListener('click', ouvrir));
    window.MHStatsBlocs = { appliquer, recevoir, valider };
})();
