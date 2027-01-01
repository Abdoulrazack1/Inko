// ============================================================
// recherche-sens.js — chercher par l'histoire (DEC-11)
// ------------------------------------------------------------
// Quand le hub sait le faire (server/lib/recherche-sens.js), deux boutons sous
// le champ : « Par titre » et « Par l'histoire ». recherche.js garde la page,
// ses cartes et ses filtres ; ici, le choix et la question au hub.
// ============================================================
(function () {
    'use strict';
    const pref = (k) => window.Storage?.getPref?.(k);
    let actif = new URLSearchParams(location.search).get('sens') === '1', etat = null;

    /** Pose les boutons si le hub est prêt. `relancer` refait la recherche en cours. */
    async function installer(relancer) {
        const voulu = actif;
        try { await window.API.ready; if (API.isLoggedIn() && API.sens) etat = await API.sens.etat(); } catch (e) { /* hub ancien ou muet : par titre */ }
        // La recherche de l'adresse attendait la réponse : elle repart, par titre.
        if (!etat?.oeuvres) { actif = false; if (voulu) relancer(); return; }
        const champ = /** @type {HTMLInputElement} */ (document.getElementById('seInput')), titre = champ.placeholder;
        const zone = document.createElement('div');
        zone.className = 'se-types se-modes';
        zone.setAttribute('role', 'group');
        zone.setAttribute('aria-label', 'Chercher');
        zone.innerHTML = MH.html`<button type="button" class="se-chip" data-sens="">Par titre</button><button type="button" class="se-chip" data-sens="1">Par l’histoire</button>`.toString();
        const peindre = () => {
            // Un auteur ou un ISBN ne se cherche pas par l'histoire.
            document.getElementById('seCritere').hidden = actif;
            champ.placeholder = actif ? 'Raconte l’histoire que tu cherches' : titre;
            zone.querySelectorAll('button').forEach((b) => { const on = !!b.dataset.sens === actif; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
        };
        zone.addEventListener('click', async (e) => {
            const b = /** @type {HTMLElement} */ (/** @type {HTMLElement} */ (e.target).closest('[data-sens]'));
            if (!b || !!b.dataset.sens === actif) return;
            if (b.dataset.sens && !(await accord())) return;
            actif = !!b.dataset.sens;
            peindre();
            champ.focus();
            relancer();
        });
        document.querySelector('.se-bar').after(zone);
        if (actif && !(await accord())) actif = false;
        peindre();
        if (voulu) relancer();
    }
    /** Un moteur hors de la maison ne reçoit aucune phrase sans un oui. */
    async function accord() {
        if (!etat.ailleurs || pref('sens_accord') === etat.ailleurs) return true;
        const oui = await MH.confirm('Chercher par l’histoire ?', { message: `Ta phrase sera envoyée à un serveur choisi par l’administrateur : ${etat.ailleurs}`, okText: 'Accepter' });
        if (oui) window.Storage?.setPref?.('sens_accord', etat.ailleurs);
        return oui;
    }

    /** Les œuvres les plus proches, dans les sources cochées à côté du champ. */
    async function chercher(q) {
        const groups = (await API.sens.chercher(q)).groups || [];
        const la = groups.map((g) => ({ id: g.source }));
        const gardees = new Set((window.MHRechercheSources?.retenues(la) || la).map((s) => s.id));
        return { groups: groups.filter((g) => gardees.has(g.source)) };
    }

    window.MHSens = { installer, chercher, get actif() { return actif && !!etat; }, get voulu() { return actif; } };
})();
