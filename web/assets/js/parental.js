// ============================================================
// parental.js — profils enfants (CPT-11)
// ------------------------------------------------------------
// MH.parental.regler(compte)  : la feuille où l'administrateur règle le
//                               profil enfant d'un compte (Paramètres).
// MH.parental.demanderCode(nom) : demande le code pour quitter un profil
//                               enfant (« Qui lit ? ») ; rend le code ou null.
//
// Les limites sont appliquées par le hub (middleware/parental.js) : cette
// page ne fait que les régler et les expliquer.
// ============================================================
(function () {
    'use strict';
    const NIVEAUX = [
        ['enfant', 'Enfant', 'Œuvres tous publics seulement.'],
        ['ado', 'Adolescent', 'Tout, sauf les œuvres pour adultes.'],
        ['tous', 'Sans limite d’âge', 'Seules les sources et les heures sont limitées.'],
    ];
    const heures = (de, a, choisie) => Array.from({ length: a - de + 1 }, (_, i) => de + i)
        .map((h) => MH.html`<option value="${h}" ${h === choisie ? 'selected' : ''}>${h} h</option>`);
    const messageDe = (e) => (e.network ? 'Le hub ne répond pas. Réessaie dans un instant.' : (e.data && e.data.error) || e.message);

    async function regler(compte) {
        const { API } = window;
        let actuel, sources;
        try {
            [actuel, sources] = await Promise.all([API.admin.parental(compte.id), API.sources.list()]);
        } catch (e) { MH.toastErreur ? MH.toastErreur(e) : MH.toast?.(messageDe(e)); return; }
        const permises = new Set(actuel.sources || []);
        const toutes = !actuel.sources;
        const [debut, fin] = (actuel.plage || '8-20').split('-').map(Number);
        const form = document.createElement('form');
        form.className = 'pc';
        form.noValidate = true;
        form.innerHTML = MH.html`
            <fieldset class="pc-groupe"><legend>Classification maximale</legend>
                ${NIVEAUX.map(([v, nom, aide]) => MH.html`<label class="pc-choix">
                    <input type="radio" name="classification" value="${v}" ${(actuel.classification || 'enfant') === v ? 'checked' : ''}>
                    <span><strong>${nom}</strong><small>${aide}</small></span></label>`)}
            </fieldset>
            <fieldset class="pc-groupe"><legend>Sources permises</legend>
                <label class="pc-choix"><input type="checkbox" name="toutes" ${toutes ? 'checked' : ''}>
                    <span><strong>Toutes</strong><small>Sauf les sources pour adultes, hors « Sans limite d’âge ».</small></span></label>
                <div class="pc-sources" ${toutes ? 'hidden' : ''}>
                    ${sources.map((s) => MH.html`<label class="pc-source"><input type="checkbox" name="source" value="${s.id}" ${permises.has(s.id) ? 'checked' : ''}>
                        ${s.name}${s.nsfw ? MH.html` <small>(adultes)</small>` : ''}</label>`)}
                </div>
                <small class="pc-note">Toutes les sources ne classent pas leurs œuvres : une œuvre sans classification reste visible. Choisir les sources est la vraie protection.</small>
            </fieldset>
            <fieldset class="pc-groupe"><legend>Heures de lecture</legend>
                <label class="pc-choix"><input type="checkbox" name="limiter" ${actuel.plage ? 'checked' : ''}>
                    <span><strong>Limiter les heures</strong></span></label>
                <div class="pc-heures" ${actuel.plage ? '' : 'hidden'}>
                    De <select name="debut" class="set-input">${heures(0, 23, debut)}</select>
                    à <select name="fin" class="set-input">${heures(1, 24, fin)}</select>
                </div>
            </fieldset>
            <label class="pc-groupe pc-code"><span>Code pour quitter ce profil</span>
                <input name="code" class="set-input" type="password" inputmode="numeric" autocomplete="new-password" maxlength="8"
                    placeholder="${actuel.actif ? 'Laisser vide pour garder le code actuel' : '4 à 8 chiffres'}">
                <small>Demandé pour passer à un autre profil sur un appareil partagé.</small></label>
            <p class="pc-erreur" role="alert" hidden></p>`;
        const coche = (n) => /** @type {HTMLInputElement} */ (form.elements.namedItem(n)).checked;
        form.elements.namedItem('toutes').addEventListener('change', () => { form.querySelector('.pc-sources').hidden = coche('toutes'); });
        form.elements.namedItem('limiter').addEventListener('change', () => { form.querySelector('.pc-heures').hidden = !coche('limiter'); });
        const erreur = form.querySelector('.pc-erreur');
        let envoi = false;
        const envoyer = async (f) => {
            if (envoi) return;
            const d = new FormData(form);
            const code = String(d.get('code') || '').trim();
            const dire = (m) => { erreur.textContent = m; erreur.hidden = false; };
            if (code && !/^\d{4,8}$/.test(code)) return dire('Le code fait de 4 à 8 chiffres.');
            if (!code && !actuel.actif) return dire('Choisis un code pour quitter ce profil.');
            const reglage = {
                classification: String(d.get('classification') || 'enfant'),
                sources: coche('toutes') ? null : d.getAll('source').map(String),
                plage: coche('limiter') ? `${d.get('debut')}-${d.get('fin')}` : null,
                fuseau: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
            };
            if (reglage.sources && !reglage.sources.length) return dire('Coche au moins une source, ou « Toutes ».');
            if (reglage.plage && Number(d.get('debut')) >= Number(d.get('fin'))) return dire('L’heure de fin doit venir après l’heure de début.');
            if (code) reglage.code = code;
            envoi = true; erreur.hidden = true;
            try {
                await API.admin.reglerParental(compte.id, reglage);
                f.fermer();
                MH.toast?.(`${compte.nom} est un profil enfant`);
                compte.apres?.();
            } catch (e) { dire(messageDe(e)); } finally { envoi = false; }
        };
        const actions = [{ libelle: 'Annuler', onClick: (x) => x.fermer() }];
        if (actuel.actif) {
            actions.push({ libelle: 'Retirer', onClick: async (x) => {
                if (!await MH.confirm(`${compte.nom} retrouvera un compte sans limite.`, { title: 'Retirer le contrôle parental', okText: 'Retirer' })) return;
                try { await API.admin.retirerParental(compte.id); x.fermer(); MH.toast?.('Contrôle parental retiré'); compte.apres?.(); }
                catch (e) { erreur.textContent = messageDe(e); erreur.hidden = false; }
            } });
        }
        actions.push({ libelle: 'Enregistrer', principal: true, onClick: envoyer });
        const f = MH.feuille({ titre: `Profil enfant — ${compte.nom}`, hauteur: 'edition', contenu: form, actions });
        form.addEventListener('submit', (e) => { e.preventDefault(); envoyer(f); });
    }

    /** Rend le code saisi, ou null si la personne renonce. */
    function demanderCode(nom, message) {
        return new Promise((fin) => {
            const form = document.createElement('form');
            form.className = 'pc';
            form.innerHTML = MH.html`<label class="pc-groupe pc-code"><span>Code parental</span>
                <input name="code" class="set-input" type="password" inputmode="numeric" autocomplete="off" maxlength="8" required>
                <small>${message || `« ${nom} » est un profil enfant : son code est demandé pour en sortir.`}</small></label>`;
            let rendu = false;
            const rendre = (v, f) => { if (rendu) return; rendu = true; f && f.fermer(); fin(v); };
            const valider = (f) => {
                const v = String(new FormData(form).get('code') || '').trim();
                if (v) rendre(v, f);
            };
            const f = MH.feuille({
                titre: 'Quitter le profil enfant', hauteur: 'rapide', contenu: form,
                actions: [{ libelle: 'Annuler', onClick: (x) => rendre(null, x) }, { libelle: 'Valider', principal: true, onClick: valider }],
                onFermeture: () => rendre(null),
            });
            form.addEventListener('submit', (e) => { e.preventDefault(); valider(f); });
            form.querySelector('input').focus();
        });
    }

    window.MH = window.MH || {};
    window.MH.parental = { regler, demanderCode };
})();
