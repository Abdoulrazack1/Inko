// accueil-blocs.js — l'accueil à sa façon : ordre et visibilité (PAGE-01)
//
// Les blocs sont DÉPLACÉS dans la page, pas réordonnés en CSS : la tabulation
// et les lecteurs d'écran suivent alors le même ordre que l'œil.
(function () {
    'use strict';
    const CLE = 'accueilBlocs';
    const BLOCS = { homeContinue: 'Reprendre la lecture', shelfNew: 'Nouveaux chapitres', shelfFile: 'À lire ensuite', shelfDecouvrir: 'Découvrir' };
    const IDS = Object.keys(BLOCS);

    /** Toujours les quatre blocs, une fois chacun : un bloc ajouté plus tard arrive à la fin, visible. */
    function valider(v) {
        try { v = typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { v = null; }
        const ordre = [...new Set(Array.isArray(v?.ordre) ? v.ordre : [])].filter((id) => IDS.includes(id));
        const caches = (Array.isArray(v?.caches) ? v.caches : []).filter((id) => IDS.includes(id));
        return { ordre: [...ordre, ...IDS.filter((id) => !ordre.includes(id))], caches: [...new Set(caches)] };
    }
    let etat = valider(window.Storage?.getPref?.(CLE));

    function appliquer() {
        const zones = etat.ordre.map((id) => document.getElementById(id)).filter(Boolean);
        const page = zones[0]?.parentNode;
        if (!page) return;
        // `hidden` sert déjà à dire « rien à montrer » : une classe à part.
        zones.forEach((z) => z.classList.toggle('bloc-masque', etat.caches.includes(z.id)));
        const presents = [...page.children].filter((z) => zones.includes(z));
        if (presents.some((z, i) => z !== zones[i])) zones.forEach((z) => page.appendChild(z));
        const tout = document.getElementById('accueilVide');
        if (tout) tout.hidden = etat.caches.length < IDS.length;
    }
    // Un envoi à la fois, et toujours le dernier état. Monter un bloc quatre
    // fois de suite partait en quatre écritures simultanées : le serveur
    // pouvait garder une ancienne, et l'autre appareil retrouvait un accueil
    // qui n'était plus le bon.
    let envoi = Promise.resolve();
    let aEnvoyer = null;
    function pousser(s) {
        aEnvoyer = s;
        envoi = envoi.then(() => {
            if (aEnvoyer === null) return undefined;
            const v = aEnvoyer; aEnvoyer = null;
            return window.API.me.saveSettings({ [CLE]: v }).catch(() => { /* l'appareil les garde */ });
        });
    }
    function enregistrer() {
        const s = JSON.stringify(etat);
        window.Storage?.setPref?.(CLE, s);
        if (window.API?.isLoggedIn?.()) pousser(s);
        appliquer();
    }
    async function recevoir() {
        if (!window.API?.isLoggedIn?.()) return;
        let r;
        try { r = await window.API.me.settings(); } catch (e) { return; }
        const v = r?.[CLE] ?? r?.data?.[CLE];
        if (v == null) return;
        etat = valider(v);
        window.Storage?.setPref?.(CLE, JSON.stringify(etat));
        appliquer();
    }

    function ouvrir() {
        const MH = window.MH, corps = document.createElement('div');
        const peindre = (focus) => {
            corps.innerHTML = MH.html`<ul class="accueil-blocs">${etat.ordre.map((id, i) => MH.html`<li>
                <label><input type="checkbox" data-bloc="${id}" ${etat.caches.includes(id) ? '' : 'checked'}><span>${BLOCS[id]}</span></label>
                <button type="button" class="btn btn-ghost btn-sm" data-sens="-1" data-i="${i}" ${i ? '' : 'disabled'} aria-label="Monter : ${BLOCS[id]}">↑</button>
                <button type="button" class="btn btn-ghost btn-sm" data-sens="1" data-i="${i}" ${i < IDS.length - 1 ? '' : 'disabled'} aria-label="Descendre : ${BLOCS[id]}">↓</button></li>`)}</ul>
                <p class="accueil-blocs-note">Un bloc sans contenu ne s’affiche pas, même coché.</p>`;
            if (focus) (corps.querySelector(`[data-i="${focus.i}"][data-sens="${focus.sens}"]:not(:disabled)`) || corps.querySelector(`[data-i="${focus.i}"]:not(:disabled)`))?.focus();
        };
        corps.addEventListener('change', (e) => {
            const id = e.target.dataset.bloc;
            if (!id) return;
            etat.caches = e.target.checked ? etat.caches.filter((x) => x !== id) : [...etat.caches, id];
            enregistrer();
        });
        corps.addEventListener('click', (e) => {
            const b = e.target.closest('[data-sens]');
            if (!b) return;
            const i = +b.dataset.i, sens = +b.dataset.sens, j = i + sens;
            [etat.ordre[i], etat.ordre[j]] = [etat.ordre[j], etat.ordre[i]];
            enregistrer(); peindre({ i: j, sens });
        });
        peindre();
        MH.feuille({ titre: 'Personnaliser l’accueil', hauteur: 'filtres', contenu: corps, actions: [
            { libelle: 'Rétablir', onClick: () => { etat = valider(null); enregistrer(); peindre(); } },
            { libelle: 'Terminé', principal: true, onClick: (f) => f?.fermer?.() }] });
    }

    appliquer();   // avant le premier affichage : les blocs ne sautent pas
    document.addEventListener('DOMContentLoaded', async () => {
        document.querySelectorAll('[data-accueil-blocs]').forEach((b) => b.addEventListener('click', ouvrir));
        await (window.API?.ready || Promise.resolve());
        recevoir();
    });
    window.MHAccueilBlocs = { valider };
})();
