// oidc.js — se connecter avec le fournisseur d'identité du foyer (CPT-17)
//
// Trois endroits : le bouton de l'écran de connexion, « Compte relié » dans
// Paramètres › Compte, et le réglage de l'administrateur dans Paramètres › Hub.
// Le navigateur part chez le fournisseur et en revient ; le hub fait le reste.
(function () {
    'use strict';
    if (window.MHOidc) return;
    const MH = window.MH, API = window.API, $ = (id) => document.getElementById(id);

    /** Il faut une page servie par le hub lui-même : l'application installée ne reviendrait pas chez elle. */
    function possible() {
        try { return new URL(API.base, location.href).origin === location.origin && /^https?:$/.test(location.protocol); } catch (e) { return false; }
    }
    const dire = (e) => { if (e?.data?.error) MH.toast?.(e.data.error, 6000); else MH.toastErreur?.(e); };

    /** Le fournisseur renvoie ici : on lit le résultat une fois, et l'adresse redevient propre. */
    function revient() {
        const u = new URL(location.href);
        if (u.searchParams.get('oidc') !== 'fini') return false;
        u.searchParams.delete('oidc');
        history.replaceState(history.state, '', u);
        return true;
    }

    // ── Paramètres › Compte ──────────────────────────────────
    async function peindre(zone) {
        const carte = zone.closest('.set-card');
        let r;
        if (revient()) { try { if ((await API.auth.oidcTerminer()).relie) MH.toast?.('Compte relié'); } catch (e) { dire(e); } }
        try { r = await API.me.oidc(); } catch (e) { return; }
        carte.hidden = !r.actif || (!r.lien && !possible());
        if (carte.hidden) return;
        $('oidcTitre').textContent = `Connexion avec ${r.nom}`;
        zone.innerHTML = String(r.lien ? MH.html`<div class="set-row">
                <div><div class="set-row-label">${r.lien.email || 'Compte relié'}</div>
                    <div class="set-row-desc">${r.lien.utiliseLe ? `Utilisé ${MH.relTime(r.lien.utiliseLe)}` : 'Pas encore utilisé'}</div></div>
                <button type="button" class="btn btn-secondary btn-sm" data-oidc="delier">Délier</button></div>`
            : MH.html`<div class="set-row">
                <div class="set-row-desc">Relie ton compte pour te connecter avec, sans mot de passe à part pour Inko.</div>
                <button type="button" class="btn btn-secondary btn-sm" data-oidc="lier">Relier mon compte</button></div>`);
        zone.querySelector('[data-oidc="lier"]')?.addEventListener('click', async (ev) => {
            const b = /** @type {HTMLButtonElement} */ (ev.currentTarget);
            b.disabled = true;
            try {
                let o;
                try { o = await API.me.oidcLier(); } catch (e) {
                    if (e?.data?.code !== 'MOT_DE_PASSE_REQUIS') throw e;
                    const mdp = await window.MHClesAcces.demanderMotDePasse('Relier un compte ouvre le tien sans mot de passe. Entre-le une dernière fois.');
                    o = mdp ? await API.me.oidcLier(mdp) : null;
                }
                if (o) { location.href = o.url; return; }
            } catch (e) { dire(e); }
            b.disabled = false;
        });
        zone.querySelector('[data-oidc="delier"]')?.addEventListener('click', async () => {
            const ok = await MH.confirm(`Délier ${r.nom} ?`, { danger: true, okText: 'Délier',
                message: 'Il n’ouvrira plus ton compte. Vérifie d’abord que tu connais ton mot de passe Inko, ou que tu as une clé d’accès.' });
            if (!ok) return;
            try { await API.me.oidcDelier(); MH.toast?.('Compte délié'); await peindre(zone); } catch (e) { dire(e); }
        });
    }

    // ── Paramètres › Hub (administrateur) ────────────────────
    function montrer(e) {
        $('oidcEmetteur').value = e.emetteur || '';
        $('oidcClient').value = e.client || '';
        $('oidcNom').value = e.nom || '';
        $('oidcCreer').checked = e.creer !== false;
        $('oidcSecret').value = '';
        $('oidcSecret').placeholder = e.secret ? 'Inchangé si vide' : '';
        $('oidcRetour').value = new URL(API.base, location.href).origin + '/api/auth/oidc/retour';
        document.querySelectorAll('#oidcForm input:not([readonly]), #oidcForm button[type=submit]').forEach((x) => { x.disabled = !!e.parEnv; });
        $('oidcArreter').hidden = !e.actif || !!e.parEnv;
        $('oidcEtat').textContent = e.parEnv ? 'Réglé par les variables du serveur.' : e.actif ? 'En service : l’écran de connexion le propose.' : 'Pas encore réglé.';
    }
    async function monterHub() {
        const carte = $('cardOidcHub');
        if (!carte || !API.me.oidcHub) return;
        try { montrer(await API.me.oidcHub()); } catch (e) { return; }   // pas administrateur
        carte.hidden = false;
        $('oidcCopier').addEventListener('click', async () => {
            try { await navigator.clipboard.writeText($('oidcRetour').value); MH.toast?.('Adresse copiée'); } catch (e) { $('oidcRetour').select(); }
        });
        $('oidcForm').addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const b = $('oidcForm').querySelector('button[type=submit]');
            $('oidcErreur').hidden = true;
            b.disabled = true;
            try {
                montrer(await API.me.oidcRegler({ emetteur: $('oidcEmetteur').value, client: $('oidcClient').value, secret: $('oidcSecret').value, nom: $('oidcNom').value, creer: $('oidcCreer').checked }));
                MH.toast?.('Le fournisseur répond. L’écran de connexion le propose.', 5000);
                const z = $('oidcZone'); if (z) peindre(z);
            } catch (e) {
                $('oidcErreur').textContent = e?.data?.error || 'Réglage impossible. Réessaie.';
                $('oidcErreur').hidden = false;
            }
            b.disabled = false;
        });
        $('oidcArreter').addEventListener('click', async () => {
            const ok = await MH.confirm('Arrêter cette connexion ?', { danger: true, okText: 'Arrêter',
                message: 'Le bouton disparaît de l’écran de connexion. Les comptes restent ; qui n’a pas de mot de passe Inko devra en demander un.' });
            if (!ok) return;
            try { montrer(await API.me.oidcArreter()); const z = $('oidcZone'); if (z) peindre(z); } catch (e) { dire(e); }
        });
    }

    window.MHOidc = { possible, revient, peindre, monterHub };
})();
