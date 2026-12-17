// ============================================================
// profils.js — « Qui lit ? » sur un appareil partagé (CPT-08)
// ------------------------------------------------------------
// Plusieurs comptes restent ouverts sur l'appareil ; on choisit le sien à
// l'ouverture, sans retaper de mot de passe. Les jetons des autres profils
// restent hors de portée de la page (cookie httpOnly, voir
// profils.controller.js).
// ============================================================
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const param = (k) => new URLSearchParams(location.search).get(k);

    // Retour : seulement une page de l'application, jamais une autre adresse.
    function destination() {
        const r = param('retour') || '';
        return /^[a-z0-9-]+\.html(\?[^#]*)?$/i.test(r) && !/^(profils|connexion)\.html/i.test(r) ? './' + r : './accueil.html';
    }
    const entrer = () => {
        try { sessionStorage.setItem('inko_profil_ok', '1'); } catch (e) { /* noop */ }
        location.replace(destination());
    };

    let profils = [], gerer = false, localMode = false;

    function erreur(e) {
        const p = $('pfErreur');
        const msg = !e ? '' : e.network ? 'Le serveur ne répond pas. Vérifie que le hub est allumé.'
            : (e.data && e.data.error) || e.message || 'Une erreur est survenue.';
        p.textContent = msg;
        p.hidden = !msg;
    }

    const avatar = (p) => {
        const a = String(p.avatar || '').trim();
        return a || (p.username || '?')[0].toUpperCase();
    };

    function peindre() {
        const liste = $('pfListe');
        liste.innerHTML = MH.html`${profils.map((p) => MH.html`<li>
            <button type="button" class="pf-profil" data-id="${p.id}" aria-current="${p.actuel ? 'true' : 'false'}" ${gerer ? 'disabled' : ''}>
                <span class="pf-avatar" aria-hidden="true">${avatar(p)}</span>
                <span class="pf-nom">${p.username}</span>
                ${p.enfant ? MH.html`<span class="pf-enfant">Profil enfant</span>` : ''}
                ${p.actuel ? MH.html`<span class="pf-actuel">Profil ouvert</span>` : ''}
            </button>
            ${gerer ? MH.html`<button type="button" class="btn btn-ghost btn-sm pf-oublier" data-oublier="${p.id}">${p.actuel ? 'Se déconnecter' : 'Retirer de cet appareil'}</button>` : ''}
        </li>`)}`;
        liste.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => choisir(Number(b.dataset.id))));
        liste.querySelectorAll('[data-oublier]').forEach((b) => b.addEventListener('click', () => oublier(Number(b.dataset.oublier))));
        $('pfGerer').hidden = !profils.length || localMode;
        $('pfGerer').setAttribute('aria-pressed', String(gerer));
        $('pfGerer').textContent = gerer ? 'Terminé' : 'Gérer';
        $('pfAjouter').hidden = localMode;
        $('pfLocal').hidden = !localMode;
        $('pfDemanderLigne').hidden = profils.length < 2;
        $('pfDemander').checked = API.profils.local().demander !== false;
    }

    async function charger({ garderErreur = false } = {}) {
        if (!garderErreur) erreur(null);
        try {
            const r = await API.profils.liste();
            profils = r.profils || [];
            localMode = !!r.localMode;
        } catch (e) { erreur(e); return; }
        if (!profils.length && !localMode) {
            location.replace('connexion.html?retour=' + encodeURIComponent(param('retour') || 'accueil.html'));
            return;
        }
        peindre();
        document.querySelector('.pf-profil[aria-current="true"]')?.focus();
    }

    async function choisir(id) {
        const p = profils.find((x) => x.id === id);
        if (!p) return;
        if (p.actuel) { entrer(); return; }
        erreur(null);
        let code;
        for (;;) {
            try { await API.profils.choisir(id, code); entrer(); return; }
            catch (e) {
                // CPT-11 : sortir d'un profil enfant demande son code.
                if (e && e.data && e.data.code === 'CODE_PARENTAL' && MH.parental) {
                    const actuel = profils.find((x) => x.actuel && x.enfant);
                    code = await MH.parental.demanderCode(actuel ? actuel.username : '',
                        code ? 'Code incorrect. Réessaie.' : (actuel ? '' : 'Un profil enfant a été ouvert sur cet appareil : son code est demandé.'));
                    if (code) continue;
                    return;
                }
                erreur(e);
                if (e && e.data && e.data.code === 'PROFIL_ABSENT') charger({ garderErreur: true });
                return;
            }
        }
    }

    async function oublier(id) {
        const p = profils.find((x) => x.id === id);
        if (!p) return;
        const ok = await MH.confirm(p.actuel
            ? `Se déconnecter de « ${p.username} » sur cet appareil ?`
            : `Retirer « ${p.username} » de cet appareil ? Il faudra se reconnecter avec son mot de passe.`,
        { okText: p.actuel ? 'Se déconnecter' : 'Retirer', title: p.actuel ? 'Se déconnecter' : 'Retirer le profil' });
        if (!ok) return;
        try {
            if (p.actuel) await API.auth.logout();
            else {
                try { await API.profils.oublier(id); }
                catch (e) {
                    if (!(e && e.data && e.data.code === 'CODE_PARENTAL' && MH.parental)) throw e;
                    const code = await MH.parental.demanderCode('', 'Un profil enfant est ouvert : son code est demandé pour retirer un profil.');
                    if (!code) return;
                    await API.profils.oublier(id, code);
                }
            }
        } catch (e) { erreur(e); return; }
        await charger();
    }

    async function ajouter() {
        erreur(null);
        const retour = encodeURIComponent(param('retour') || 'accueil.html');
        try {
            if (profils.some((p) => p.actuel)) await API.profils.garder();
        } catch (e) { erreur(e); return; }
        location.href = 'connexion.html?ajout=1&retour=' + retour;
    }

    document.addEventListener('DOMContentLoaded', async () => {
        $('pfAjouter').addEventListener('click', ajouter);
        $('pfGerer').addEventListener('click', () => { gerer = !gerer; peindre(); });
        $('pfDemander').addEventListener('change', (e) => API.profils.demander(e.target.checked));
        await (window.API?.ready || Promise.resolve());
        charger();
    });
})();
