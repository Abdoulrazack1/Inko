// ============================================================
// jetons-api.js — Paramètres → Jetons d'API (INT-03)
// ------------------------------------------------------------
// Créer un jeton (nom, portée, échéance), le voir UNE fois, le copier ;
// lister ceux qui existent, avec leur dernier usage ; en révoquer un.
// Le serveur garde l'empreinte, jamais le jeton.
// ============================================================
(function () {
    'use strict';
    const carte = document.getElementById('cardJetonsApi');
    if (!carte) return;

    const PORTEES = { lecture: 'Lecture seule', ecriture: 'Lecture et écriture' };
    const $ = (id) => document.getElementById(id);

    /** Ce qu'une ligne dit d'un jeton, en clair. Pure, testée. */
    function resume(j, maintenant = Date.now()) {
        const bouts = [PORTEES[j.portee] || j.portee];
        if (j.expire) bouts.push('expiré');
        else if (j.expireLe) {
            // Arrondi, pas plafond : l'heure du serveur et celle de l'appareil
            // ne s'accordent qu'à quelques heures près (fuseau de la base).
            const jours = Math.round((new Date(j.expireLe).getTime() - maintenant) / 86400000);
            bouts.push(jours <= 1 ? 'expire demain' : `expire dans ${jours} jours`);
        } else bouts.push('sans échéance');
        bouts.push(j.utiliseLe ? `servi ${window.MH?.relTime ? MH.relTime(j.utiliseLe) : j.utiliseLe}` : 'jamais servi');
        return bouts.join(' · ');
    }
    window.MHJetonsApi = { resume };

    let jetons = [];

    function peindre() {
        const liste = $('jetonListe');
        if (!jetons.length) {
            liste.innerHTML = MH.html`<li class="jeton-vide">Aucun jeton pour l’instant.</li>`;
            return;
        }
        liste.innerHTML = MH.html`${jetons.map((j) => MH.html`<li class="jeton-ligne${j.expire ? ' jeton-expire' : ''}">
            <div class="jeton-infos"><span class="jeton-nom">${j.nom}</span><span class="jeton-detail">${resume(j)}</span></div>
            <button type="button" class="btn btn-ghost btn-sm" data-revoquer="${j.id}" aria-label="${'Révoquer « ' + j.nom + ' »'}">Révoquer</button>
        </li>`)}`;
    }

    async function charger() {
        try { jetons = await API.me.jetonsApi(); } catch (e) { return false; }
        peindre();
        return true;
    }

    async function init() {
        if (window.INKO_MOI_LOCAL || !window.API?.isLoggedIn?.() || !API.me.jetonsApi) return;
        if (!(await charger())) return;      // serveur plus ancien : pas de carte
        carte.hidden = false;
        window.addEventListener('inko:jetons', charger);   // un jeton créé ailleurs : Home Assistant (INT-09)

        $('jetonForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const bouton = /** @type {HTMLButtonElement} */ (e.target.querySelector('button[type="submit"]'));
            bouton.disabled = true;
            try {
                const jours = /** @type {HTMLSelectElement} */ ($('jetonJours')).value;
                const r = await API.me.creerJetonApi({
                    nom: /** @type {HTMLInputElement} */ ($('jetonNom')).value,
                    portee: /** @type {HTMLSelectElement} */ ($('jetonPortee')).value,
                    jours: jours ? Number(jours) : null,
                });
                $('jetonValeur').textContent = r.jeton;
                $('jetonNeuf').hidden = false;
                /** @type {HTMLInputElement} */ ($('jetonNom')).value = '';
                await charger();
                $('jetonCopier').focus();
            } catch (err) { MH.toastErreur ? MH.toastErreur(err) : MH.toast(err.message); }
            finally { bouton.disabled = false; }
        });

        $('jetonCopier').addEventListener('click', async () => {
            try { await navigator.clipboard.writeText($('jetonValeur').textContent); MH.toast('Jeton copié'); }
            catch (e) { MH.toast('Copie impossible : sélectionne le jeton à la main.'); }
        });

        $('jetonListe').addEventListener('click', async (e) => {
            const b = /** @type {HTMLElement} */ (e.target).closest('[data-revoquer]');
            if (!b) return;
            const j = jetons.find((x) => String(x.id) === b.dataset.revoquer);
            const ok = await MH.confirm(`Ce qui l’utilise recevra un refus dès sa prochaine requête.`,
                { title: `Révoquer « ${j ? j.nom : 'ce jeton'} » ?`, okText: 'Révoquer', danger: true });
            if (!ok) return;
            try {
                await API.me.revoquerJetonApi(b.dataset.revoquer);
                $('jetonNeuf').hidden = true;
                await charger();
                window.dispatchEvent(new CustomEvent('inko:jeton-revoque'));
                MH.toast('Jeton révoqué');
            } catch (err) { MH.toastErreur ? MH.toastErreur(err) : MH.toast(err.message); }
        });
    }

    // En mode local, la session s'ouvre après le chargement : on attend API.ready.
    const lancer = async () => { try { await window.API?.ready; } catch (e) { /* sans session : pas de carte */ } init(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', lancer);
    else lancer();
})();
