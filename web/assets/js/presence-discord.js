// ============================================================
// presence-discord.js — Paramètres → Présence Discord (INT-08)
// ------------------------------------------------------------
// Le hub parle à Discord, pas la page : la carte ne paraît que chez
// l'administrateur, sur l'ordinateur qui héberge Inko.
// ============================================================
(function () {
    'use strict';
    const carte = document.getElementById('cardDiscord');
    if (!carte) return;
    const MH = window.MH;
    const $ = (id) => /** @type {HTMLInputElement} */ (document.getElementById(id));
    const dire = (t) => { $('dcEtat').textContent = t; };
    let garde = '', allume = false;

    function peindre(r) {
        garde = r.application || '';
        allume = !!r.actif;
        $('dcApplication').value = garde;
        $('dcActif').checked = allume;
        $('dcTitre').checked = r.titre !== false;
        $('dcTitre').disabled = !r.actif;
        $('btnDcEssai').disabled = !garde;
        if (r.autreCompte) dire('Un autre compte de cet ordinateur montre déjà ses lectures. L’allumer ici le remplace.');
    }
    async function enregistrer(d) {
        try {
            peindre(await window.API.me.discordRegler({ actif: $('dcActif').checked, application: $('dcApplication').value.trim(), titre: $('dcTitre').checked, langue: MH.locale().slice(0, 2), ...d }));
            return true;
        } catch (e) {
            // La phrase du serveur dit quoi corriger ; l'interrupteur revient où il était.
            MH.toast(e.data?.error || 'Réglage non enregistré', 5000);
            $('dcActif').checked = allume;
            $('dcApplication').setAttribute('aria-invalid', String(e.status === 400));
            if (e.status === 400) $('dcApplication').focus();
            return false;
        }
    }

    async function init() {
        try { await window.API?.ready; } catch (e) { return; }
        if (window.INKO_MOI_LOCAL || !window.API?.isLoggedIn?.() || !window.API.me?.discord) return;
        try { peindre(await window.API.me.discord() || {}); } catch (e) { return; }   // pas administrateur, ou depuis un téléphone
        carte.hidden = false;
        $('dcActif').addEventListener('change', async () => {
            const oui = $('dcActif').checked;
            if (await enregistrer({ actif: oui })) MH.toast(oui ? 'Discord montrera ta prochaine lecture' : 'Discord ne montre plus rien');
        });
        $('dcTitre').addEventListener('change', () => enregistrer({}));
        $('dcApplication').addEventListener('input', () => $('dcApplication').removeAttribute('aria-invalid'));
        $('dcApplication').addEventListener('change', async () => {
            const v = $('dcApplication').value.trim();
            if (v !== garde && await enregistrer({ actif: $('dcActif').checked && !!v })) MH.toast(v ? 'Identifiant enregistré' : 'Identifiant retiré');
        });
        $('btnDcEssai').addEventListener('click', async () => {
            $('btnDcEssai').disabled = true;
            dire('Connexion à Discord…');
            try {
                const { compte } = await window.API.me.discordEssayer();
                dire(compte ? `Relié au compte ${compte}. Regarde ton profil : la ligne d’essai y reste une minute.` : 'C’est relié. Regarde ton profil : la ligne d’essai y reste une minute.');
            } catch (e) { dire(e.data?.error || 'Discord ne répond pas. Réessaie dans un instant.'); }
            finally { $('btnDcEssai').disabled = false; }
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
