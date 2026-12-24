// ============================================================
// invitations.js — qui peut créer un compte, et les liens d'invitation (CPT-05)
// ------------------------------------------------------------
// Dans la carte « Comptes et signalements » des Paramètres, pour
// l'administrateur d'un hub à plusieurs comptes. Le lien d'une invitation
// n'est montré qu'une fois : le hub n'en garde que l'empreinte.
// ============================================================
(function () {
    'use strict';
    const MODES = [['ouvertes', 'Ouvertes'], ['invitation', 'Sur invitation'], ['fermees', 'Fermées']];
    const AIDE = {
        ouvertes: 'Toute personne qui atteint ce hub peut créer un compte.',
        invitation: 'Il faut un lien d’invitation, valable une seule fois.',
        fermees: 'Personne ne peut créer de compte. Les comptes existants restent.',
    };
    const ETATS = { valide: 'en attente', utilisee: 'utilisée', expiree: 'expirée' };

    /** Le lien à envoyer : la page de connexion, ouverte sur la création de compte. */
    function lien(code, base = location.href) {
        return new URL('connexion.html?invitation=' + encodeURIComponent(code) + '#inscription', base).href;
    }
    function ligne(i, date = (d) => window.MH.date(new Date(d))) {
        const qui = i.etat === 'utilisee' ? ` par ${i.utiliseePar || 'un compte supprimé'}` : '';
        const quand = i.etat === 'valide' ? `, jusqu’au ${date(i.expireLe)}` : i.etat === 'utilisee' && i.utiliseeLe ? ` le ${date(i.utiliseeLe)}` : '';
        return `${i.note || 'Sans note'} · ${ETATS[i.etat] || i.etat}${qui}${quand}`;
    }

    async function monter(el) {
        const { API, MH } = window;
        if (!el) return;
        let etat;
        try { etat = await API.admin.inscriptions(); } catch (e) { el.hidden = true; return; }
        const rate = (e) => (MH.toastErreur ? MH.toastErreur(e) : MH.toast?.(e.message));

        function peindre(nouveau) {
            el.innerHTML = MH.html`<div class="inv-modes" role="group" aria-label="Création de comptes">
                    ${MODES.map(([v, t]) => MH.html`<button type="button" class="btn btn-secondary btn-sm" data-mode="${v}" aria-pressed="${String(etat.mode === v)}">${t}</button>`)}
                </div>
                <p class="set-row-desc inv-aide">${AIDE[etat.mode]}</p>
                ${etat.mode === 'invitation' ? MH.html`<form class="inv-nouvelle">
                    <label>Pour qui (facultatif)<input class="set-input" name="note" maxlength="80" autocomplete="off"></label>
                    <label>Valable<select class="set-input" name="jours"><option value="1">1 jour</option><option value="7" selected>7 jours</option><option value="30">30 jours</option></select></label>
                    <button type="submit" class="btn btn-secondary btn-sm">Créer un lien d’invitation</button>
                </form>` : ''}
                ${nouveau ? MH.html`<div class="inv-lien" role="status">
                    <p>Envoie ce lien à la personne invitée. Il ne sera plus affiché, et ne sert qu’une fois.</p>
                    <input class="set-input" readonly value="${nouveau}" aria-label="Lien d’invitation">
                    <button type="button" class="btn btn-secondary btn-sm" data-copier>Copier le lien</button>
                </div>` : ''}
                ${etat.invitations.length ? MH.html`<ul class="inv-liste">${etat.invitations.map((i) => MH.html`<li data-invitation="${String(i.id)}" class="inv-${i.etat}">
                    <span>${ligne(i)}</span>
                    <button type="button" class="btn btn-ghost btn-sm" data-retirer>${i.etat === 'valide' ? 'Retirer' : 'Effacer'}</button>
                </li>`)}</ul>` : ''}`;
        }
        async function recharger(nouveau) { etat = await API.admin.inscriptions(); peindre(nouveau); }
        peindre();

        el.addEventListener('click', async (e) => {
            const b = e.target.closest('button');
            if (!b) return;
            try {
                if (b.dataset.mode && b.dataset.mode !== etat.mode) {
                    if (b.dataset.mode === 'fermees' && !await MH.confirm('Fermer la création de comptes ? Les comptes existants restent, et les invitations en attente ne servent plus.', { okText: 'Fermer' })) return;
                    await API.admin.reglerInscriptions(b.dataset.mode);
                    await recharger();
                    MH.toast?.(`Inscriptions : ${MODES.find(([v]) => v === b.dataset.mode)[1].toLowerCase()}`);
                } else if (b.hasAttribute('data-copier')) {
                    const champ = el.querySelector('.inv-lien input');
                    try { await navigator.clipboard.writeText(champ.value); MH.toast?.('Lien copié'); }
                    catch (err) { champ.select(); MH.toast?.('Copie refusée : le lien est sélectionné, copie-le à la main.'); }
                } else if (b.hasAttribute('data-retirer')) {
                    await API.admin.retirerInvitation(b.closest('[data-invitation]').dataset.invitation);
                    const effacer = b.textContent.trim() === 'Effacer';
                    await recharger();
                    MH.toast?.(effacer ? 'Invitation effacée' : 'Invitation retirée');
                }
            } catch (err) { rate(err); }
        });
        el.addEventListener('submit', async (e) => {
            e.preventDefault();
            const d = Object.fromEntries(new FormData(e.target));
            try {
                const r = await API.admin.inviter({ note: d.note.trim() || null, jours: +d.jours });
                await recharger(lien(r.code, API.lien('') || undefined));
                el.querySelector('.inv-lien input')?.select();
            } catch (err) { rate(err); }
        });
    }

    window.MH = window.MH || {};
    window.MH.invitations = { monter, lien, ligne };
})();
