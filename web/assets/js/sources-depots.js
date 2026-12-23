// sources-depots.js — les dépôts d'extensions tiers, sur la page Sources (SRC-02)
//
// Ajouter un dépôt se fait en deux temps : l'aperçu montre son nom, ses
// extensions et l'EMPREINTE DE SA CLÉ ; ce n'est qu'après qu'on lui fait
// confiance. Le serveur refuse l'ajout si la clé a changé entre les deux.
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    // Le motif du serveur (clé changée, signature absente…) dit quoi faire ;
    // pas de « Réessayer » : le bouton du formulaire relance déjà.
    const texteErreur = (e) => (e && e.data && e.data.error) || MH.messageErreur(e, { onRetry: null }).titre;

    function peindre(depots) {
        const ul = $('depotsListe');
        if (!depots.length) { ul.innerHTML = MH.html`<li class="depots-vide">Aucun dépôt tiers : seules les extensions officielles sont proposées.</li>`; return; }
        ul.innerHTML = MH.html`${depots.map((d) => MH.html`<li class="depot">
            <div class="depot-meta">
                <div class="depot-nom">${d.nom}</div>
                <div class="depot-url">${d.url}</div>
                <div class="depot-cle">Clé : <code>${d.empreinteCle}</code></div>
                <div class="depot-ext">${d.installees.length ? `Installées : ${d.installees.join(', ')}` : 'Aucune extension installée depuis ce dépôt.'}</div>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-retirer="${d.url}">Retirer</button>
        </li>`)}`;
        ul.querySelectorAll('[data-retirer]').forEach((b) => b.addEventListener('click', () => retirer(b.dataset.retirer, depots.find((d) => d.url === b.dataset.retirer))));
    }

    async function charger() {
        $('depotsEtat').innerHTML = '';
        try { peindre((await API.sources.depots()).depots || []); }
        catch (e) { $('depotsListe').innerHTML = ''; MH.poserEtatErreur($('depotsEtat'), e, { onRetry: charger }); }
    }

    async function retirer(url, d) {
        const ok = await MH.confirm(`Retirer « ${d ? d.nom : url} » ? Ses extensions restent installées, mais ne recevront plus de mises à jour.`,
            { okText: 'Retirer', title: 'Retirer le dépôt' });
        if (!ok) return;
        try { await API.sources.depotRetirer(url); MH.toast?.('Dépôt retiré'); await charger(); }
        catch (e) { MH.toastErreur?.(e); }
    }

    function ajouter() {
        const corps = document.createElement('div');
        corps.className = 'depot-feuille';
        corps.innerHTML = MH.html`
            <p class="depots-aide">Un dépôt tiers publie ses propres extensions. Leur code s’exécute sur ce serveur avec tous ses droits : n’ajoute que des dépôts dont tu connais l’auteur. Chaque extension est vérifiée par la signature du dépôt, et ne se met à jour que depuis lui.</p>
            <form class="depot-form" novalidate>
                <label>Adresse du dépôt<input type="url" name="url" inputmode="url" placeholder="https://" autocomplete="off" required></label>
                <button type="submit" class="btn btn-secondary">Voir le dépôt</button>
            </form>
            <p class="mh-verrou-erreur depot-erreur" role="alert"></p>
            <div class="depot-apercu" hidden></div>`;
        const err = corps.querySelector('.depot-erreur'), boite = corps.querySelector('.depot-apercu');
        let vu = null;
        corps.querySelector('form').addEventListener('submit', async (e) => {
            e.preventDefault();
            err.textContent = ''; boite.hidden = true; vu = null;
            const b = e.target.querySelector('button'); b.disabled = true;
            try {
                vu = await API.sources.depotApercu(e.target.url.value.trim());
                boite.innerHTML = MH.html`
                    <h3>${vu.nom}</h3>
                    <p class="depot-cle">Empreinte de la clé : <code>${vu.empreinteCle}</code></p>
                    <p class="depots-aide">Compare-la avec celle que l’auteur du dépôt publie. Une fois le dépôt ajouté, cette clé seule est acceptée.</p>
                    <ul class="depot-apercu-liste">${vu.extensions.map((x) => MH.html`<li>${x.nom} <span class="source-version">v${x.version}</span><span class="depot-hotes">${(x.hotes || []).length ? ` · joindra : ${x.hotes.join(', ')}` : ' · aucun site déclaré : elle ne pourra rien joindre'}</span>${x.conflit === 'officielle' ? MH.html` <em>— même nom qu’une extension officielle : ignorée</em>` : x.conflit ? MH.html` <em>— déjà fournie par un autre dépôt : ignorée</em>` : ''}</li>`)}</ul>
                    ${vu.dejaAjoute ? MH.html`<p class="depots-aide">Ce dépôt est déjà dans la liste.</p>` : ''}`;
                boite.hidden = false;
            } catch (er) { err.textContent = texteErreur(er); }
            finally { b.disabled = false; }
        });
        MH.feuille({
            titre: 'Ajouter un dépôt', hauteur: 'filtres', contenu: corps,
            actions: [{ libelle: 'Faire confiance et ajouter', principal: true, onClick: async (fe) => {
                if (!vu) { err.textContent = 'Vois d’abord le dépôt : son nom, ses extensions et sa clé.'; return; }
                try {
                    await API.sources.depotAjouter(vu.url, vu.empreinteCle);
                    fe?.fermer?.();
                    MH.toast?.(`« ${vu.nom} » ajouté. Ses extensions apparaissent dans les mises à jour.`);
                    await charger();
                    document.getElementById('btnCheckExt')?.click();
                } catch (er) { err.textContent = texteErreur(er); }
            } }],
        });
        setTimeout(() => corps.querySelector('input')?.focus(), 60);
    }

    /** Les dépôts qui n'ont pas répondu, ou dont la clé a changé. */
    function erreurs(liste) {
        const sec = $('depots');
        if (!sec) return;
        sec.querySelector('.depots-erreurs')?.remove();
        if (!liste.length) return;
        const div = document.createElement('div');
        div.className = 'depots-erreurs';
        div.setAttribute('role', 'status');
        div.innerHTML = MH.html`${liste.map((x) => MH.html`<p>${x.nom} : ${x.error}</p>`)}`;
        sec.append(div);
    }
    window.MHDepots = { erreurs };

    document.addEventListener('DOMContentLoaded', async () => {
        await (window.API?.ready || Promise.resolve());
        if (API.user?.role !== 'admin' || !$('depots')) return;
        $('depots').hidden = false;
        $('btnAjouterDepot').addEventListener('click', ajouter);
        charger();
    });
})();
