// double-auth.js — Paramètres › Double authentification (CPT-12)
//
// Trois états : inactive (un bouton), en préparation (le QR code, le secret
// à recopier et le premier code), active (codes de secours, désactiver).
// Les codes de secours ne s'affichent qu'une fois : le hub n'en garde que
// l'empreinte.
(function () {
    'use strict';
    if (window.MHDoubleAuth) return;
    const MH = window.MH;

    function chargerQR() {
        if (window.qrcode) return Promise.resolve(window.qrcode);
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = '/assets/vendor/qrcode.min.js';
            s.onload = () => resolve(window.qrcode);
            s.onerror = () => reject(new Error('générateur de QR indisponible'));
            document.head.appendChild(s);
        });
    }

    /** « ABCD EFGH … » : un secret qu'on recopie à la main se lit par blocs. */
    const parBlocs = (s) => String(s).replace(/(.{4})/g, '$1 ').trim();

    function montrerCodes(zone, codes, intro) {
        zone.innerHTML = String(MH.html`<div class="da-codes" role="status">
            <p>${intro}</p>
            <ol class="da-liste">${codes.map((c) => MH.html`<li><code>${c}</code></li>`)}</ol>
            <p class="da-aide">Garde-les hors de ce téléphone (papier, gestionnaire de mots de passe). Chacun sert une fois. Ils ne seront plus affichés.</p>
            <button type="button" class="btn btn-secondary btn-sm" data-da="copier">Copier les codes</button>
            <button type="button" class="btn btn-primary btn-sm" data-da="fini">C’est noté</button>
        </div>`);
        zone.querySelector('[data-da="copier"]').addEventListener('click', async () => {
            try { await navigator.clipboard.writeText(codes.join('\n')); MH.toast?.('Codes copiés'); } catch (e) { MH.toast?.('Copie refusée : recopie-les à la main'); }
        });
        zone.querySelector('[data-da="fini"]').addEventListener('click', () => peindre(zone));
    }

    async function demanderCode(titre) {
        const c = await MH.prompt?.('Un code de ton application d’authentification, ou un code de secours.', { title: titre, placeholder: '123456', okText: 'Valider' });
        return c == null ? null : String(c).trim();
    }

    async function peindre(zone) {
        let e;
        try { e = await window.API.me.doubleAuth(); } catch (err) { zone.closest('.set-card')?.setAttribute('hidden', ''); return; }
        zone.closest('.set-card')?.removeAttribute('hidden');
        if (!e.actif) {
            zone.innerHTML = String(MH.html`<div class="set-row">
                <div><div class="set-row-label">Inactive</div>
                <div class="set-row-desc">Avec elle, se connecter demande aussi un code à six chiffres, calculé par une application d’authentification sur ton téléphone (Aegis, 2FAS, celle de ton gestionnaire de mots de passe…).</div></div>
                <button type="button" class="btn btn-secondary btn-sm" data-da="preparer">Activer</button></div>`);
            zone.querySelector('[data-da="preparer"]').addEventListener('click', () => preparer(zone));
            return;
        }
        zone.innerHTML = String(MH.html`<div class="set-row">
            <div><div class="set-row-label da-active">Active</div>
            <div class="set-row-desc">${e.codesRestants} code${e.codesRestants > 1 ? 's' : ''} de secours restant${e.codesRestants > 1 ? 's' : ''}.${e.codesRestants <= 3 ? ' Pense à en refaire.' : ''}</div></div>
            <div class="da-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-da="secours">Nouveaux codes de secours</button>
                <button type="button" class="btn btn-ghost btn-sm" data-da="desactiver">Désactiver</button>
            </div></div>`);
        zone.querySelector('[data-da="secours"]').addEventListener('click', async () => {
            const c = await demanderCode('Nouveaux codes de secours');
            if (!c) return;
            try { const r = await window.API.me.doubleAuthSecours(c); montrerCodes(zone, r.codes, 'Tes nouveaux codes de secours (les anciens ne marchent plus) :'); }
            catch (err) { MH.toastErreur?.(err); }
        });
        zone.querySelector('[data-da="desactiver"]').addEventListener('click', async () => {
            const c = await demanderCode('Désactiver la double authentification');
            if (!c) return;
            try { await window.API.me.doubleAuthDesactiver(c); MH.toast?.('Double authentification désactivée'); peindre(zone); }
            catch (err) { MH.toastErreur?.(err); }
        });
    }

    async function preparer(zone) {
        let p;
        try { p = await window.API.me.doubleAuthPreparer(); } catch (err) { MH.toastErreur?.(err); return; }
        zone.innerHTML = String(MH.html`<div class="da-prep">
            <ol class="da-etapes">
                <li>Dans ton application d’authentification, ajoute un compte en scannant ce QR code.
                    <div class="da-qr" id="daQr"></div>
                    <p class="da-aide">Pas d’appareil photo ? Saisis cette clé : <code class="da-cle">${parBlocs(p.secret)}</code></p></li>
                <li><form class="da-form" id="daForm">
                    <label>Le code à six chiffres affiché<input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" maxlength="7" required></label>
                    <button type="submit" class="btn btn-primary btn-sm">Activer</button>
                    <button type="button" class="btn btn-ghost btn-sm" data-da="annuler">Annuler</button>
                    <p class="da-erreur" role="alert" hidden></p>
                </form></li>
            </ol></div>`);
        try {
            const q = (await chargerQR())(0, 'M');
            q.addData(p.uri); q.make();
            zone.querySelector('#daQr').innerHTML = q.createImgTag(4, 8);
            zone.querySelector('#daQr img')?.setAttribute('alt', 'QR code à scanner avec ton application d’authentification');
        } catch (err) { zone.querySelector('#daQr').textContent = 'Le QR code n’a pas pu être affiché : saisis la clé ci-dessous.'; }
        zone.querySelector('[data-da="annuler"]').addEventListener('click', () => peindre(zone));
        const form = zone.querySelector('#daForm');
        form.querySelector('input').focus();
        form.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const err = form.querySelector('.da-erreur');
            err.hidden = true;
            try {
                const r = await window.API.me.doubleAuthActiver(form.code.value.replace(/\s/g, ''));
                montrerCodes(zone, r.codes, 'Double authentification active. Voici tes dix codes de secours, si tu perds ton téléphone :');
            } catch (e2) {
                err.textContent = (e2 && e2.data && e2.data.error) || e2.message || 'Ce code ne convient pas.';
                err.hidden = false;
                form.querySelector('input').select();
            }
        });
    }

    window.MHDoubleAuth = { peindre, parBlocs };
})();
