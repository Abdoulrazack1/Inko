// kobo-reglage.js — la carte « Liseuse Kobo » des Paramètres (INT-05)
// Chargée par parametres-rubriques.js. L'adresse d'une liseuse contient son
// jeton : elle n'est montrée qu'une fois, le hub n'en garde que l'empreinte.
(function () {
    'use strict';
    const MH = window.MH, API = window.API;
    const carte = document.getElementById('cardKobo');
    if (!carte) return;
    let etat = null;

    /** L'adresse du hub vue de la liseuse : jamais 127.0.0.1, qui la désignerait elle-même. */
    function adresse(r) {
        const boucle = /^(localhost|127\.|\[?::1\]?$)/.test(location.hostname);
        return !boucle && /^https?:$/.test(location.protocol) ? location.origin + r.chemin : (r.liens || [])[0] || location.origin + r.chemin;
    }

    function peindre(neuve) {
        const pleine = etat.liseuses.length >= etat.max;
        carte.innerHTML = MH.html`<h2>Liseuse Kobo</h2>
            <div class="sub">Tes EPUB arrivent sur la Kobo quand elle se synchronise, et ta page suit dans les deux sens.</div>
            ${etat.liseuses.map((l) => MH.html`<div class="set-row"><div>
                <div class="set-row-label" data-i18n-skip>${l.nom}</div>
                <div class="set-row-desc">${l.vueLe ? `Dernière synchronisation ${MH.relTime(l.vueLe)}` : 'Pas encore synchronisée'}</div>
            </div><button type="button" class="btn btn-ghost btn-sm" data-retirer="${l.id}" aria-label="${'Retirer ' + l.nom}">Retirer</button></div>`)}
            ${neuve ? MH.html`<div class="opds-fiche" id="koboFiche" tabindex="-1" role="group" aria-label="Relier une Kobo">
                <ol class="kobo-etapes">
                    <li>Branche la Kobo à un ordinateur.</li>
                    <li>Ouvre ce fichier, dans un dossier masqué : <code>.kobo/Kobo/Kobo eReader.conf</code></li>
                    <li>Sous [OneStoreServices], remplace la ligne api_endpoint par celle-ci. Garde l’ancienne pour revenir en arrière.</li>
                    <li>Éjecte la Kobo, puis touche Synchroniser.</li>
                </ol>
                <dl class="opds-champs"><div><dt>Ligne à copier</dt><dd><code id="koboLigne">api_endpoint=${neuve}</code><button type="button" class="btn btn-ghost btn-sm" data-copier aria-label="Copier : Ligne à copier">Copier</button></dd></div></dl>
                <p class="opds-note">Cette ligne ne sera plus affichée.</p></div>` : ''}
            <div class="set-row"><div>
                <div class="set-row-label">Relier une Kobo</div>
                <div class="set-row-desc">${pleine ? 'Cinq liseuses au plus : retires-en une d’abord.' : 'Tant qu’elle est reliée, tes achats de la boutique Kobo n’y arrivent plus.'}</div>
            </div><button type="button" class="btn btn-secondary btn-sm" id="koboAjouter">Relier</button></div>`;
        /** @type {HTMLButtonElement} */ (carte.querySelector('#koboAjouter')).disabled = pleine;
        carte.hidden = false;
    }

    async function ajouter(b) {
        b.disabled = true;
        try {
            const n = etat.liseuses.length + 1;
            const r = await API.me.ajouterKobo(n > 1 ? `Kobo ${n}` : 'Kobo');
            etat.liseuses.push({ id: r.id, nom: r.nom, vueLe: null });
            peindre(adresse(r));
            /** @type {HTMLElement} */ (carte.querySelector('#koboFiche')).focus();
        } catch (e) { b.disabled = false; MH.toastErreur(e); }
    }
    async function retirer(id) {
        if (!await MH.confirm('Elle ne recevra plus rien d’Inko. Remets l’ancienne ligne api_endpoint pour retrouver la boutique Kobo.', { title: 'Retirer cette Kobo ?', danger: true, okText: 'Retirer' })) return;
        try { await API.me.retirerKobo(id); } catch (e) { MH.toastErreur(e); return; }
        etat.liseuses = etat.liseuses.filter((l) => l.id !== id);
        peindre();
    }
    async function copier() {
        const code = carte.querySelector('#koboLigne');
        try { await navigator.clipboard.writeText(code.textContent); MH.toast('Copié'); }
        catch (e) {
            const r = document.createRange(), sel = window.getSelection();
            r.selectNodeContents(code); sel.removeAllRanges(); sel.addRange(r);
            MH.toast('Copie refusée par le navigateur — le texte est sélectionné, fais Ctrl+C');
        }
    }

    carte.addEventListener('click', (e) => {
        const b = /** @type {HTMLButtonElement} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
        if (!b) return;
        if (b.id === 'koboAjouter') ajouter(b);
        else if (b.dataset.retirer) retirer(Number(b.dataset.retirer));
        else if ('copier' in b.dataset) copier();
    });
    (async () => {
        try { await API.ready; } catch (e) { /* vu juste après */ }
        if (window.INKO_MOI_LOCAL || !API.isLoggedIn()) return;
        try { etat = await API.me.kobos(); } catch (e) { return; }   // serveur plus ancien : pas de carte
        peindre();
    })();
})();
