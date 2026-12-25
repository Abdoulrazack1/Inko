// ============================================================
// synchro-hubs.js — Paramètres → Un deuxième hub (SAU-09)
// ------------------------------------------------------------
// Relier l'autre hub, voir ce qui a voyagé, décider quand beaucoup de séries
// disparaîtraient d'un coup. Le travail se fait sur le serveur
// (server/lib/synchro-hubs.js), toutes les demi-heures, page fermée comprise.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    const s = (n) => (n > 1 ? 's' : '');

    /** Ce que le dernier passage a fait, en trois nombres. Pure, testée. */
    function faits(b) {
        if (!b || b.arret) return [];
        return [[b.recus, `reçu${s(b.recus)} ici`], [b.envoyes, `envoyé${s(b.envoyes)} là-bas`], [b.retires, `retiré${s(b.retires)}`]];
    }
    /** La question posée quand trop de choses partiraient. Pure, testée. */
    function question({ ici, labas }) {
        const bouts = [];
        if (labas) bouts.push(`${labas} élément${s(labas)} sur l’autre hub`);
        if (ici) bouts.push(`${ici} élément${s(ici)} ici`);
        return `La synchronisation retirerait ${bouts.join(' et ')}. Rien n’a été fait.`;
    }
    window.MHSynchroHubs = { faits, question };

    const carte = document.getElementById('cardSynchroHubs');
    if (!carte) return;
    const zone = /** @type {HTMLElement} */ (carte.querySelector('[data-synchro]'));
    let etat = null;

    function formulaire() {
        return MH.html`<form class="jeton-form" novalidate aria-label="Relier un deuxième hub">
            <label class="jeton-champ"><span>Adresse de l’autre hub</span>
              <input class="champ" name="url" inputmode="url" placeholder="http://192.168.1.20:8080" autocomplete="off" spellcheck="false" autocapitalize="off"></label>
            <label class="jeton-champ"><span>Jeton créé là-bas</span>
              <input class="champ" name="jeton" type="password" autocomplete="off"></label>
            <button type="submit" class="btn btn-secondary btn-sm">Relier</button>
          </form>
          <p class="champ-erreur" role="alert"></p>
          <p class="set-row-desc">Là-bas, dans Paramètres › Hub › Jetons d’API, crée un jeton « Lecture et écriture » sans échéance. Une sauvegarde est faite sur les deux avant de commencer.</p>`;
    }
    function relie() {
        const b = etat.bilan, arret = b && b.arret;
        return MH.html`<div class="set-row"><div>
              <div class="set-row-label">${`Relié au compte ${etat.compte}`}</div>
              <div class="set-row-desc"><span data-no-i18n>${etat.url}</span> · ${etat.reussiLe ? MH.relTime(etat.reussiLe) : 'jamais synchronisé'}</div>
          </div></div>
          ${arret ? MH.html`<div class="synchro-alerte"><p>${question(arret)}</p>
              <button type="button" class="btn btn-secondary btn-sm" data-force>Retirer quand même</button></div>`
            : etat.erreur ? MH.html`<p class="champ-erreur" role="alert">${etat.erreur}</p>` : ''}
          <ul class="synchro-faits">${faits(b).map(([n, quoi]) => MH.html`<li><strong>${MH.nombre(n)}</strong><span>${quoi}</span></li>`)}</ul>
          ${b && b.nombreConflits ? MH.html`<details class="synchro-conflits"><summary>${`${b.nombreConflits} changé${s(b.nombreConflits)} des deux côtés`}</summary>
              <ul>${b.conflits.map((c) => MH.html`<li><span data-no-i18n>${c.titre}</span> · ${c.garde === 'labas' ? 'version de l’autre hub gardée' : c.garde === 'deux' ? 'un peu de chaque' : 'version d’ici gardée'}</li>`)}</ul></details>` : ''}
          ${b && b.laissees ? MH.html`<p class="set-row-desc">${`${b.laissees} en attente : le prochain passage réessaiera.`}</p>` : ''}
          <div class="synchro-gestes"><button type="button" class="btn btn-secondary btn-sm" data-passer>Synchroniser maintenant</button>
            <button type="button" class="btn btn-ghost btn-sm" data-oublier>Ne plus synchroniser</button></div>`;
    }
    const peindre = () => { zone.innerHTML = etat.relie ? relie() : formulaire(); };

    /** Un geste à la fois : le bouton dit ce qui se passe, l'erreur se lit sur place. */
    async function faire(bouton, enCours, appel) {
        const texte = bouton.textContent;
        bouton.disabled = true; bouton.textContent = enCours;
        try {
            etat = await appel(); peindre();
            /** @type {HTMLElement|null} */ (zone.querySelector('[data-force], [data-passer], input'))?.focus();
        } catch (e) {
            const dit = (e && e.data && e.data.error) || MH.messageErreur(e, { onRetry: () => bouton.click() }).titre;
            bouton.disabled = false; bouton.textContent = texte;
            if (etat.relie) { etat = await window.API.me.synchroHubs().catch(() => etat); etat.erreur = dit; peindre(); }
            else zone.querySelector('.champ-erreur').textContent = dit;
        }
    }

    async function init() {
        try { await window.API?.ready; } catch (e) { return; }
        if (window.INKO_MOI_LOCAL || !window.API?.isLoggedIn?.() || !window.API.me.synchroHubs) return;
        try { etat = await window.API.me.synchroHubs(); } catch (e) { return; }   // pas administrateur, ou serveur plus ancien
        peindre();
        carte.hidden = false;
        zone.addEventListener('submit', (e) => {
            e.preventDefault();
            const f = /** @type {HTMLFormElement} */ (e.target), d = Object.fromEntries(new FormData(f));
            const vide = !String(d.url).trim() ? 'url' : !String(d.jeton).trim() ? 'jeton' : null;
            if (vide) {
                zone.querySelector('.champ-erreur').textContent = vide === 'url' ? 'Indique l’adresse de l’autre hub.' : 'Colle le jeton créé là-bas.';
                /** @type {HTMLElement} */ (f.elements.namedItem(vide)).focus();
                return;
            }
            faire(f.querySelector('[type="submit"]'), 'Première synchronisation…', () => window.API.me.synchroRelier({ url: String(d.url).trim(), jeton: String(d.jeton).trim() }));
        });
        zone.addEventListener('click', async (e) => {
            const b = /** @type {HTMLButtonElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-passer], [data-force], [data-oublier]'));
            if (!b) return;
            if (b.matches('[data-oublier]')) {
                if (!await MH.confirm('Chaque hub garde sa bibliothèque telle qu’elle est.', { title: 'Ne plus synchroniser ?', okText: 'Arrêter' })) return;
                faire(b, 'Arrêt…', () => window.API.me.synchroOublier());
                return;
            }
            faire(b, 'Synchronisation…', () => window.API.me.synchroPasser(b.matches('[data-force]')));
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
