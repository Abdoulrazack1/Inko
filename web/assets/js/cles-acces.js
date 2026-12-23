// cles-acces.js — se connecter avec son appareil, sans mot de passe (CPT-13)
//
// Deux usages : l'écran de connexion (un bouton, et la clé proposée dans le
// champ de l'adresse e-mail) et Paramètres › Clés d'accès (ajouter, renommer,
// retirer). Le navigateur fait tout le travail secret ; ce fichier traduit
// entre ce qu'il rend (des octets) et ce que le hub attend (du texte).
(function () {
    'use strict';
    if (window.MHClesAcces) return;
    const MH = window.MH, API = window.API;

    const texte = (octets) => btoa(String.fromCharCode(...new Uint8Array(octets))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const octets = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

    /**
     * Ici, une clé peut-elle marcher ? Il faut un navigateur qui sait faire, une
     * page servie par le hub lui-même (pas l'application installée), en https, et
     * un vrai nom : la norme refuse les adresses IP.
     */
    function possible() {
        const h = location.hostname;
        if (!window.isSecureContext || !window.PublicKeyCredential || !navigator.credentials) return false;
        if (/^[\d.]+$/.test(h) || h.includes(':') || !/^https?:$/.test(location.protocol)) return false;
        try { return new URL(API.base, location.href).origin === location.origin; } catch (e) { return false; }
    }

    const faute = (message) => Object.assign(new Error(message), { dit: true });   // écrite pour être lue telle quelle
    const annule = (e) => !!e && (e.name === 'NotAllowedError' || e.name === 'AbortError');

    // ── Se connecter ──────────────────────────────────────────
    let attente = null;   // la demande discrète, dans le champ de l'adresse
    async function demander(plus) {
        const o = await API.auth.cleOptions();
        const c = /** @type {any} */ (await navigator.credentials.get({ publicKey: { challenge: octets(o.challenge), userVerification: 'required', timeout: o.timeout }, ...plus }));
        const r = c.response;
        return API.auth.cleEntrer({
            id: c.id, clientDataJSON: texte(r.clientDataJSON), authenticatorData: texte(r.authenticatorData),
            signature: texte(r.signature), ...(r.userHandle && r.userHandle.byteLength ? { userHandle: texte(r.userHandle) } : {}),
        });
    }
    /** Le bouton : l'appareil demande laquelle de ses clés utiliser. Rend false si on renonce. */
    async function entrer() {
        attente?.abort();
        try { await demander({}); return true; } catch (e) { if (annule(e)) return false; throw e; }
    }
    /** La clé proposée parmi les adresses enregistrées, sans rien ouvrir tant qu'on ne la choisit pas. */
    async function proposer(surEntree, surErreur) {
        if (!possible() || !(await window.PublicKeyCredential.isConditionalMediationAvailable?.())) return;
        attente?.abort();
        const moi = attente = new AbortController();
        // Le défi du hub périme au bout de cinq minutes : on en redemande un avant.
        const minuteur = setTimeout(() => proposer(surEntree, surErreur), 4 * 60 * 1000);
        moi.signal.addEventListener('abort', () => clearTimeout(minuteur));
        try { await demander({ mediation: 'conditional', signal: moi.signal }); clearTimeout(minuteur); surEntree(); } catch (e) {
            clearTimeout(minuteur);
            // Rien n'a été demandé ici : seul un refus du hub, après avoir choisi une clé, mérite d'être dit.
            if (e?.data || e?.network) surErreur?.(e);
        }
    }

    // ── Paramètres ────────────────────────────────────────────
    function demanderMotDePasse(pourquoi = 'Une clé d’accès ouvre ton compte sans mot de passe. Entre-le une dernière fois pour l’ajouter.') {
        return new Promise((ok) => {
            let saisi = null;
            const { boite: form, fermer } = MH.fenetre(MH.html`<form class="mh-modal" role="dialog" aria-modal="true" aria-labelledby="kaMdpTitre">
                <div class="mh-modal-title" id="kaMdpTitre">Confirme que c’est toi</div>
                <p class="mh-modal-msg">${pourquoi}</p>
                <label class="ka-mdp">Mot de passe<input class="champ" type="password" name="mdp" autocomplete="current-password" required></label>
                <div class="mh-modal-actions"><button type="button" class="mh-modal-btn ghost" data-annuler>Annuler</button>
                    <button type="submit" class="mh-modal-btn primary">Continuer</button></div></form>`, { surFermeture: () => ok(saisi) });
            form.querySelector('input').focus();
            form.querySelector('[data-annuler]').addEventListener('click', () => fermer());
            form.addEventListener('submit', (e) => { e.preventDefault(); saisi = form.querySelector('input').value || null; fermer(); });
        });
    }

    async function defiCreation() {
        try { return await API.me.cleOptions(); } catch (e) {
            if (e?.data?.code !== 'MOT_DE_PASSE_REQUIS') throw e;
            const mdp = await demanderMotDePasse();
            return mdp ? API.me.cleOptions(mdp) : null;
        }
    }

    async function ajouter() {
        const o = await defiCreation();
        if (!o) return null;
        let c;
        try {
            c = /** @type {any} */ (await navigator.credentials.create({ publicKey: {
                challenge: octets(o.challenge), rp: { name: 'Inko' },
                user: { ...o.user, id: octets(o.user.id) },
                pubKeyCredParams: o.algorithmes.map((alg) => ({ type: 'public-key', alg })),
                excludeCredentials: o.exclure.map((x) => ({ type: 'public-key', id: octets(x.id), transports: x.transports })),
                authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
                attestation: 'none', timeout: o.timeout,
            } }));
        } catch (e) {
            if (e.name === 'InvalidStateError') throw faute('Cet appareil a déjà une clé pour ton compte.');
            if (annule(e)) return null;
            throw e;
        }
        const r = c.response, cle = r.getPublicKey?.();
        if (!cle) throw faute('Ce navigateur ne sait pas créer de clé d’accès. Mets-le à jour, ou essaie avec un autre.');
        return API.me.cleAjouter({
            id: c.id, clientDataJSON: texte(r.clientDataJSON), authenticatorData: texte(r.getAuthenticatorData()),
            clePublique: texte(cle), algorithme: r.getPublicKeyAlgorithm(), transports: r.getTransports?.() || [],
        });
    }

    /** Ce que le hub (ou l'appareil) reproche, en toutes lettres ; sinon le message habituel. */
    function dire(e) {
        const mots = e?.data?.error || (e?.dit && e.message);
        if (mots) MH.toast?.(mots, 5000); else MH.toastErreur?.(e);
    }

    async function peindre(zone) {
        const carte = zone.closest('.set-card');
        let cles;
        try { cles = (await API.me.clesAcces()).cles || []; } catch (e) { if (carte) carte.hidden = true; return; }
        if (carte) carte.hidden = false;
        const ici = possible();
        zone.innerHTML = String(MH.html`${cles.length ? MH.html`<ul class="ka-cles">${cles.map((c) => MH.html`<li data-cle="${c.id}">
                <span class="ka-signe" aria-hidden="true">${MH.brut(MH.icon('cle', 20))}</span>
                <span class="ka-texte"><span class="set-row-label">${c.nom}</span>
                    <span class="set-row-desc">${c.utiliseeLe ? `Utilisée ${MH.relTime(c.utiliseeLe)}` : 'Pas encore utilisée'}${c.domaine !== location.hostname ? ` · pour ${c.domaine}` : ''}</span></span>
                <button type="button" class="btn btn-ghost btn-sm" data-ka="renommer" aria-label="${`Renommer ${c.nom}`}" title="Renommer">${MH.brut(MH.icon('crayon', 18))}</button>
                <button type="button" class="btn btn-ghost btn-sm" data-ka="retirer" aria-label="${`Retirer ${c.nom}`}" title="Retirer">${MH.brut(MH.icon('corbeille', 18))}</button></li>`)}</ul>` : ''}
            ${ici ? MH.html`<button type="button" class="btn btn-secondary" data-ka="ajouter">${[MH.brut(MH.icon('plus', 18)), 'Ajouter une clé d’accès']}</button>`
                : MH.html`<p class="ka-note">Pour en ajouter une, ouvre ton hub dans un navigateur, par une adresse en https qui porte un nom (pas une suite de chiffres).</p>`}`);
        zone.querySelector('[data-ka="ajouter"]')?.addEventListener('click', async (ev) => {
            const b = /** @type {HTMLButtonElement} */ (ev.currentTarget);
            b.disabled = true;
            try { if (await ajouter()) { MH.toast?.('Clé d’accès ajoutée'); await peindre(zone); return; } } catch (e) { dire(e); }
            b.disabled = false;
            b.focus();
        });
        zone.querySelectorAll('li[data-cle]').forEach((li) => {
            const cle = cles.find((c) => c.id === li.getAttribute('data-cle'));
            li.querySelector('[data-ka="renommer"]').addEventListener('click', async () => {
                const nom = await MH.prompt('Par exemple l’appareil qui la garde.', { title: 'Renommer cette clé', value: cle.nom });
                if (!nom || !nom.trim() || nom.trim() === cle.nom) return;
                try { await API.me.cleRenommer(cle.id, nom.trim().slice(0, 80)); await peindre(zone); } catch (e) { dire(e); }
            });
            li.querySelector('[data-ka="retirer"]').addEventListener('click', async () => {
                if (!await MH.confirm(`Retirer « ${cle.nom} » ?`, { danger: true, okText: 'Retirer', message: 'Elle n’ouvrira plus ton compte. Pense à la supprimer aussi de l’appareil qui la garde.' })) return;
                try { await API.me.cleRetirer(cle.id); MH.toast?.('Clé d’accès retirée'); await peindre(zone); } catch (e) { dire(e); }
            });
        });
    }

    window.MHClesAcces = { possible, entrer, proposer, peindre, texte, octets, demanderMotDePasse };
})();
