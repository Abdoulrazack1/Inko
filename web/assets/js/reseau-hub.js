// ============================================================
// reseau-hub.js — la carte « Réseau du hub » (CNF-07)
// ------------------------------------------------------------
// Proxy, chemin par défaut, DNS chiffré, et un choix par source. Le hub
// applique (server/lib/reseau-sortant.js) ; cette carte ne fait que lire et
// enregistrer. Administrateur seulement : ces choix valent pour l'instance.
// ============================================================
(function () {
    'use strict';
    const CHOIX = [['defaut', 'Comme le chemin par défaut'], ['direct', 'Direct'], ['proxy', 'Par le proxy']];

    async function monter() {
        const carte = document.getElementById('reseauCard');
        const form = /** @type {HTMLFormElement} */ (document.getElementById('reseauForm'));
        if (!carte || !form || window.API?.user?.role !== 'admin') return;
        let r, sources = [];
        try { [r, sources] = await Promise.all([window.API.reseau(), window.API.sources.list().catch(() => [])]); }
        catch (e) { return; }   // hub ancien, ou téléphone : la carte reste masquée
        const proxy = /** @type {HTMLInputElement} */ (form.querySelector('#reseauProxy'));
        const general = /** @type {HTMLSelectElement} */ (form.querySelector('#reseauGeneral'));
        const doh = /** @type {HTMLSelectElement} */ (form.querySelector('#reseauDoh'));
        const zoneSources = form.querySelector('#reseauSources');
        const erreur = form.querySelector('#reseauErreur');
        const esc = window.MH.esc;

        for (const [v, nom] of Object.entries(r.dohChoix || {})) {
            if (!doh.querySelector(`option[value="${v}"]`)) doh.add(new window.Option(nom, v));
        }
        const peindre = (x) => {
            proxy.value = x.proxy || '';
            general.value = x.general;
            doh.value = x.doh;
            zoneSources.innerHTML = sources.map((s) => `<div class="set-row"><label class="set-row-label" for="reseauSrc-${esc(s.id)}">${esc(s.name || s.id)}</label>`
                + `<select class="set-input" id="reseauSrc-${esc(s.id)}" data-source="${esc(s.id)}">`
                + CHOIX.map(([v, nom]) => `<option value="${v}" ${(x.sources?.[s.id] || 'defaut') === v ? 'selected' : ''}>${esc(nom)}</option>`).join('')
                + '</select></div>').join('') || '<p class="set-row-desc">Aucune source installée.</p>';
        };
        peindre(r);
        carte.hidden = false;

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            erreur.textContent = '';
            const corps = { proxy: proxy.value.trim(), general: general.value, doh: doh.value, sources: {} };
            zoneSources.querySelectorAll('select[data-source]').forEach((s) => { corps.sources[s.dataset.source] = s.value; });
            const bouton = form.querySelector('[type="submit"]');
            bouton.disabled = true;
            try {
                peindre(await window.API.enregistrerReseau(corps));
                window.MH.toast?.('Réseau du hub enregistré');
            } catch (err) {
                erreur.textContent = err.message;
                (err.message.includes('proxy') ? proxy : general).focus();
            } finally { bouton.disabled = false; }
        });
    }

    window.MH = window.MH || {};
    window.MH.reseauHub = { monter };
})();
