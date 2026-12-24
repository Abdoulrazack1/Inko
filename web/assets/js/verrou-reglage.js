// ============================================================
// verrou-reglage.js — la carte « Verrou de l'application » (CPT-09)
// ------------------------------------------------------------
// Le verrou lui-même vit dans verrou.js, chargé sur toutes les pages. Ici,
// seulement le réglage des Paramètres : choisir, changer ou retirer le code,
// le délai, l'empreinte.
// ============================================================
(function () {
    'use strict';
    const V = window.MH.verrou;
    const { lire, ecrire, subtle, verifier, definir, pinValide, empreinteDisponible, activerEmpreinte, retirerEmpreinte } = V;

    async function monterReglage() {
        const carte = document.getElementById('cardVerrou');
        if (!carte) return;
        carte.hidden = false;
        const etat = carte.querySelector('#verrouEtat');
        const zone = carte.querySelector('#verrouActions');
        const delai = /** @type {HTMLSelectElement} */ (carte.querySelector('#verrouDelai'));
        const ligneDelai = carte.querySelector('#verrouLigneDelai');
        const ligneEmpreinte = carte.querySelector('#verrouLigneEmpreinte');
        const caseEmpreinte = /** @type {HTMLInputElement} */ (carte.querySelector('#verrouEmpreinte'));
        const peut = !!subtle();
        const bio = await empreinteDisponible();
        if (window.Capacitor?.Plugins?.InkoEmpreinte) {
            carte.querySelector('#verrouEmpreinteAide').textContent = 'Ouvrir Inko avec l’empreinte ou le visage enregistrés sur ce téléphone. Le code reste possible.';
        }
        const peindre = () => {
            const c = lire();
            etat.textContent = !peut ? 'Indisponible ici : ouvre Inko dans l’application, ou sur une adresse https.'
                : c ? 'Activé : un code est demandé à l’ouverture.' : 'Désactivé.';
            zone.innerHTML = !peut ? '' : c
                ? '<button type="button" class="btn btn-secondary btn-sm" data-verrou="changer">Changer le code</button> <button type="button" class="btn btn-ghost btn-sm" data-verrou="retirer">Retirer le verrou</button>'
                : '<button type="button" class="btn btn-secondary btn-sm" data-verrou="activer">Choisir un code</button>';
            ligneDelai.hidden = !c;
            if (c) delai.value = String(c.delai || 0);
            ligneEmpreinte.hidden = !c || !bio;
            caseEmpreinte.checked = !!(c && c.cle);
        };
        const demanderCode = (titre, { ancien = false } = {}) => new Promise((resolve) => {
            const corps = document.createElement('form');
            corps.className = 'verrou-feuille';
            corps.innerHTML = `${ancien ? '<label>Code actuel<input type="password" inputmode="numeric" maxlength="8" autocomplete="off" data-c="ancien"></label>' : ''}
                <label>Nouveau code (4 à 8 chiffres)<input type="password" inputmode="numeric" maxlength="8" autocomplete="off" data-c="un"></label>
                <label>Encore une fois<input type="password" inputmode="numeric" maxlength="8" autocomplete="off" data-c="deux"></label>
                <p class="mh-verrou-erreur" role="alert"></p>`;
            const v = (k) => /** @type {HTMLInputElement} */ (corps.querySelector(`[data-c="${k}"]`)).value;
            const err = corps.querySelector('.mh-verrou-erreur');
            let rendu = false;
            const f = window.MH.feuille({ titre, hauteur: 'filtres', contenu: corps, onFermeture: () => { if (!rendu) resolve(null); }, actions: [
                { libelle: 'Enregistrer', principal: true, onClick: async () => {
                    if (ancien && !(await verifier(v('ancien')))) { err.textContent = 'Code actuel incorrect.'; return; }
                    if (!pinValide(v('un'))) { err.textContent = 'Le code doit compter de 4 à 8 chiffres.'; return; }
                    if (v('un') !== v('deux')) { err.textContent = 'Les deux codes ne sont pas les mêmes.'; return; }
                    rendu = true; resolve(v('un')); f.fermer();
                } }] });
            setTimeout(() => { if (!corps.contains(document.activeElement)) corps.querySelector('input')?.focus(); }, 50);
        });
        zone.addEventListener('click', async (e) => {
            const b = e.target.closest('[data-verrou]');
            if (!b) return;
            const quoi = b.dataset.verrou;
            if (quoi === 'activer' || quoi === 'changer') {
                const pin = await demanderCode(quoi === 'activer' ? 'Choisir un code' : 'Changer le code', { ancien: quoi === 'changer' });
                if (!pin) return;
                try { await definir(pin, { delai: lire()?.delai || 0 }); window.MH.toast?.('Code enregistré. Il sera demandé à la prochaine ouverture.'); }
                catch (er) { window.MH.toast?.(er.message); }
                peindre();
            } else if (quoi === 'retirer') {
                const corps = document.createElement('form');
                corps.className = 'verrou-feuille';
                corps.innerHTML = '<label>Code actuel<input type="password" inputmode="numeric" maxlength="8" autocomplete="off"></label><p class="mh-verrou-erreur" role="alert"></p>';
                const f = window.MH.feuille({ titre: 'Retirer le verrou', hauteur: 'filtres', contenu: corps, actions: [
                    { libelle: 'Retirer', principal: true, onClick: async () => {
                        if (!(await verifier(corps.querySelector('input').value))) { corps.querySelector('.mh-verrou-erreur').textContent = 'Code incorrect.'; return; }
                        ecrire(null); f.fermer(); peindre(); window.MH.toast?.('Verrou retiré');
                    } }] });
                setTimeout(() => { if (!corps.contains(document.activeElement)) corps.querySelector('input')?.focus(); }, 50);
            }
        });
        delai.addEventListener('change', () => { const c = lire(); if (c) ecrire({ ...c, delai: +delai.value }); });
        caseEmpreinte.addEventListener('change', async () => {
            try {
                if (caseEmpreinte.checked) { await activerEmpreinte(); window.MH.toast?.('Empreinte enregistrée pour déverrouiller'); }
                else retirerEmpreinte();
            } catch (e) { caseEmpreinte.checked = false; window.MH.toast?.('Empreinte non enregistrée'); }
        });
        peindre();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', monterReglage); else monterReglage();
})();
