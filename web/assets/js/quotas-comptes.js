// ============================================================
// quotas-comptes.js — limites d'un compte, réglées par l'administrateur (CPT-15)
// ------------------------------------------------------------
// MH.quotasComptes.regler(compte) : la feuille « Limites » d'un compte, depuis
// la modération des Paramètres. Quota d'imports en Mo (vide = celui du hub)
// et sources permises (toutes, ou une liste). Le hub applique les deux.
// ============================================================
(function () {
    'use strict';
    const messageDe = (e) => (e.network ? 'Le hub ne répond pas. Réessaie dans un instant.' : (e.data && e.data.error) || e.message);

    /** Le corps à envoyer, depuis les champs ; { erreur } si quelque chose cloche. Pure. */
    function lireFormulaire({ importsMo, toutes, sources }) {
        const r = {};
        const t = String(importsMo == null ? '' : importsMo).trim();
        if (t) {
            const n = Number(t);
            if (!Number.isInteger(n) || n < 0) return { erreur: 'Le quota d’imports est un nombre entier de Mo.' };
            r.importsMo = n;
        }
        if (!toutes) {
            if (!sources.length) return { erreur: 'Coche au moins une source, ou « Toutes ».' };
            r.sources = sources;
        }
        return { corps: r };
    }

    async function regler(compte) {
        const { API, MH } = window;
        let actuel, sources;
        try { [actuel, sources] = await Promise.all([API.admin.quotas(compte.id), API.sources.list()]); }
        catch (e) { MH.toastErreur ? MH.toastErreur(e) : MH.toast?.(messageDe(e)); return; }
        const permises = new Set(actuel.sources || []);
        const toutes = !actuel.sources;
        const form = document.createElement('form');
        form.className = 'pc';
        form.noValidate = true;
        form.innerHTML = MH.html`
            <label class="pc-groupe"><span>Quota d’imports (Mo)</span>
                <input name="importsMo" class="set-input" type="number" min="0" step="1" inputmode="numeric"
                    value="${actuel.importsMo == null ? '' : String(actuel.importsMo)}" placeholder="${String(actuel.importsMoHub)} (celui du hub)">
                <small>Place pour les fichiers importés de ce compte. Vide : celui du hub.</small></label>
            <fieldset class="pc-groupe"><legend>Sources permises</legend>
                <label class="pc-choix"><input type="checkbox" name="toutes" ${toutes ? 'checked' : ''}>
                    <span><strong>Toutes</strong></span></label>
                <div class="pc-sources" ${toutes ? 'hidden' : ''}>
                    ${sources.map((s) => MH.html`<label class="pc-source"><input type="checkbox" name="source" value="${s.id}" ${permises.has(s.id) ? 'checked' : ''}> ${s.name}</label>`)}
                </div>
            </fieldset>
            <p class="pc-erreur" role="alert" hidden></p>`;
        const coche = (n) => /** @type {HTMLInputElement} */ (form.elements.namedItem(n)).checked;
        form.elements.namedItem('toutes').addEventListener('change', () => { form.querySelector('.pc-sources').hidden = coche('toutes'); });
        const erreur = form.querySelector('.pc-erreur');
        const dire = (m) => { erreur.textContent = m; erreur.hidden = false; };
        let envoi = false;
        const envoyer = async (f) => {
            if (envoi) return;
            const d = new FormData(form);
            const l = lireFormulaire({ importsMo: d.get('importsMo'), toutes: coche('toutes'), sources: d.getAll('source').map(String) });
            if (l.erreur) return dire(l.erreur);
            envoi = true; erreur.hidden = true;
            try {
                if (Object.keys(l.corps).length) await API.admin.reglerQuotas(compte.id, l.corps);
                else await API.admin.retirerQuotas(compte.id);
                f.fermer();
                MH.toast?.(Object.keys(l.corps).length ? `Limites de ${compte.nom} enregistrées` : `${compte.nom} n’a plus de limites`);
            } catch (e) { dire(messageDe(e)); } finally { envoi = false; }
        };
        const f = MH.feuille({
            titre: `Limites — ${compte.nom}`, hauteur: 'edition', contenu: form,
            actions: [{ libelle: 'Annuler', onClick: (x) => x.fermer() }, { libelle: 'Enregistrer', principal: true, onClick: envoyer }],
        });
        form.addEventListener('submit', (e) => { e.preventDefault(); envoyer(f); });
    }

    window.MH = window.MH || {};
    window.MH.quotasComptes = { regler, lireFormulaire };
})();
