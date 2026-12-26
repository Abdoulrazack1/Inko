// parametres-compte.js — le compte : profil, mot de passe, appareils connectés et journal des connexions
window.MHParametres = window.MHParametres || {};
window.MHParametres.compte = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;

    function renderAccount() {
        const body = document.getElementById('accountBody');
        const dangerCard = document.getElementById('dangerCard');
        const user = API.user;

        if (!user) {
            // Audit N1 : message honnête (non connecté ≠ serveur en panne)
            body.innerHTML = MH.guestNotice();
            L.retirerCartesDeCompte();
            return;
        }

        // Mode local : plus de mot de passe ni de connexion — juste l'identité
        // du profil (nom affiché sur le profil public et les commentaires).
        if (dangerCard) dangerCard.hidden = true;
        body.innerHTML = `
            <div class="set-row">
                <!-- Audit QUAL-05 : relié à son champ, sinon un lecteur d'écran
                     ne sait pas ce qu'on remplit. -->
                <label class="set-row-label" for="inpUsername">Nom d'utilisateur</label>
                <div class="set-nom">
                    <input class="set-input" id="inpUsername" value="${MH.esc(user.username)}">
                    <button class="btn btn-secondary btn-sm" id="btnSaveUsername">Enregistrer</button>
                </div>
            </div>`;

        document.getElementById('btnSaveUsername').addEventListener('click', async () => {
            const username = document.getElementById('inpUsername').value.trim();
            if (!username || username.length < 2) { L.toast('Nom trop court'); return; }
            try {
                await API.auth.updateProfile({ username });
                L.toast('Profil mis à jour');
                window.dispatchEvent(new CustomEvent('auth:change', { detail: { user: API.user } }));
            } catch (e) { MH.toastErreur(e); }
        });

        renderMotDePasse(body);
        // CPT-12 : seulement avec un hub (en mode sans hub, il n'y a pas de connexion à protéger).
        if (window.INKO_AUTONOME) for (const id of ['cardClesAcces', 'cardDoubleAuth']) document.getElementById(id).hidden = true;
        else {
            window.MHRubriques.quand('compte', () => {
                window.MHClesAcces?.peindre(document.getElementById('clesAccesZone'));   // CPT-13
                window.MHOidc?.peindre(document.getElementById('oidcZone'));   // CPT-17
                window.MHDoubleAuth?.peindre(document.getElementById('doubleAuthZone'));
            });
            window.MHRubriques.quand('hub', () => window.MHOidc?.monterHub());
        }
        renderSessions();
        L.renderBackups();
        L.renderFileSync();
        L.renderRaccourcis();
        L.renderGestes();
        L.renderDesktop();
        L.renderInstance();
        document.addEventListener('inko:instance', () => L.renderInstance());
        window.MHRubriques.quand('donnees', () => {
            window.MH.sauvegardeDistante?.monter();
            window.MH.emplacements?.monter();
            window.MH.dossiersSurveilles?.monter();   // FMT-02
        });
        window.MHRubriques.quand('hub', () => {
            window.MH.moderation?.monter();
            window.MH.reseauHub?.monter();
            window.MH.journalServeur?.monter();
        });
    }

    // ── MOT DE PASSE (FON-05) ───────────────────────────────
    // Le serveur savait le changer, aucun écran ne le demandait : il fallait
    // passer par « mot de passe oublié ». Absent en mode local.
    async function renderMotDePasse(body) {
        const p = await API.auth.providers().catch(() => null);
        if (!p || !p.motDePasse) return;
        // Une ligne, comme le reste : trois champs ouverts en permanence pour un
        // geste d'une fois par an prenaient la moitié de la carte.
        const ligne = document.createElement('div');
        ligne.className = 'set-row';
        ligne.innerHTML = `<div><div class="set-row-label">Mot de passe</div>
            <div class="set-row-desc">Le changer déconnecte tes autres appareils.</div></div>
            <button type="button" class="btn btn-secondary btn-sm" aria-expanded="false" aria-controls="formMotDePasse">Changer le mot de passe</button>`;
        const form = document.createElement('form');
        form.id = 'formMotDePasse';
        form.hidden = true;
        form.innerHTML = `
            <div class="set-field">
                <label for="mdpActuel">Mot de passe actuel</label>
                <input class="set-input" id="mdpActuel" name="currentPassword" type="password" autocomplete="current-password" required>
            </div>
            <div class="set-field">
                <label for="mdpNouveau">Nouveau mot de passe</label>
                <input class="set-input" id="mdpNouveau" name="newPassword" type="password" autocomplete="new-password" required>
            </div>
            <div class="set-mdp-bas">
                <button class="btn btn-primary btn-sm" type="submit">Enregistrer</button>
                <p class="set-row-desc" id="mdpMessage" role="status"></p>
            </div>`;
        const ouvre = ligne.querySelector('button');
        ouvre.addEventListener('click', () => {
            form.hidden = !form.hidden;
            ouvre.setAttribute('aria-expanded', String(!form.hidden));
            if (!form.hidden) document.getElementById('mdpActuel').focus();
        });
        body.appendChild(ligne);
        body.appendChild(form);
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const bouton = form.querySelector('button');
            const message = document.getElementById('mdpMessage');
            bouton.disabled = true;
            try {
                await API.auth.changePassword({ currentPassword: form.currentPassword.value, newPassword: form.newPassword.value });
                form.reset();
                message.textContent = 'Mot de passe changé. Tes autres appareils sont déconnectés.';
                renderSessions();
            } catch (err) {
                message.textContent = err.network ? 'Le serveur ne répond pas.' : (err.message || 'Le changement a échoué.');
            } finally { bouton.disabled = false; }
        });
    }

    // ── SESSIONS ACTIVES (audit AMEL-69) ────────────────────
    // Avant : aucune visibilite ni controle. Le seul levier etait
    // `token_version`, qui deconnecte TOUT — y compris les appareils qu'on
    // voulait garder.
    async function renderSessions() {
        const carte = document.getElementById('sessionsCard');
        const liste = document.getElementById('sessionsList');
        if (!carte || !liste) return;
        let sessions;
        try { sessions = await API.auth.sessions(); }
        catch (e) { sessions = []; }
        // Mieux qu'une section vide et inerte. Sinon la carte est là dès
        // l'ouverture : l'ajouter après coup repoussait toute la rubrique.
        carte.hidden = !sessions.length;
        if (!sessions.length) return;
        brancherJournalConnexions();

        // Cette carte affichait TOUTES les sessions, sans plafond. Sur ce
        // compte elle en a 219 : 14 189 px de haut, soit 72 % d’une page
        // de paramètres qui en fait 19 810. Un réglage était noyé sous une
        // liste. On montre la session courante et les quatre plus
        // récentes ; le reste se déplie à la demande.
        const rangee = s => `
            <div class="set-row" data-sess="${MH.esc(s.id)}">
                <div>
                    <div class="set-row-label">${MH.esc(s.device)}${s.current ? ' <span class="sess-ici">· cet appareil</span>' : ''}</div>
                    <div class="set-row-desc">${MH.esc(s.ip || 'adresse inconnue')} · vue ${L.ilYA(s.lastSeenAt)} · ouverte ${L.ilYA(s.createdAt)}</div>
                </div>
                <button class="btn btn-secondary btn-sm" data-revoke="${MH.esc(s.id)}">${s.current ? 'Me déconnecter' : 'Fermer'}</button>
            </div>`;

        const rang = [...sessions].sort((a, b) =>
            (b.current ? 1 : 0) - (a.current ? 1 : 0)
            || new Date(b.lastSeenAt) - new Date(a.lastSeenAt));
        const VISIBLES = 5;
        const reste = rang.length - VISIBLES;
        liste.innerHTML = rang.slice(0, VISIBLES).map(rangee).join('')
            + (reste > 0
                ? `<div class="set-row sess-reste-ligne">
                       <button type="button" class="sess-plus" id="sessPlus"
                           aria-expanded="false">Voir les ${reste} autres sessions</button>
                   </div>
                   <div id="sessReste" hidden>${rang.slice(VISIBLES).map(rangee).join('')}</div>`
                : '');

        const plus = document.getElementById('sessPlus');
        plus?.addEventListener('click', () => {
            const zone = document.getElementById('sessReste');
            const ouvert = !zone.hidden;
            zone.hidden = ouvert;
            plus.setAttribute('aria-expanded', String(!ouvert));
            plus.textContent = ouvert
                ? `Voir les ${reste} autres sessions`
                : 'Masquer les autres sessions';
        });

        liste.querySelectorAll('[data-revoke]').forEach(b => {
            b.addEventListener('click', async () => {
                const id = b.dataset.revoke;
                const soi = sessions.find(x => x.id === id)?.current;
                if (soi && !await MH.confirm('Fermer cette session te déconnecte immédiatement.', {
                    danger: true, okText: 'Me déconnecter' })) return;
                try {
                    const r = await API.auth.revokeSession(id);
                    if (r.self) { L.toast('Déconnecté'); setTimeout(() => location.reload(), 600); return; }
                    L.toast('Session fermée');
                    renderSessions();
                } catch (e) { MH.toastErreur(e); }
            });
        });

        const autres = document.getElementById('btnRevokeOthers');
        if (autres && !autres.dataset.lie) {
            autres.dataset.lie = '1';
            autres.addEventListener('click', async () => {
                if (!await MH.confirm('Fermer toutes les autres sessions ?', {
                    danger: true, okText: 'Fermer les autres',
                    message: 'Cet appareil reste connecté. Tous les autres devront se reconnecter.' })) return;
                try {
                    const r = await API.auth.revokeOthers();
                    L.toast(r.closed ? `${r.closed} session(s) fermée(s)` : 'Aucune autre session');
                    renderSessions();
                } catch (e) { MH.toastErreur(e); }
            });
        }
    }

    // ── CPT-16 : journal des connexions ──
    const METHODES_CONNEXION = { 'mot-de-passe': 'mot de passe', inscription: 'inscription', google: 'Google', appairage: 'appairage', local: 'cet ordinateur', 'cle-acces': 'clé d’accès', oidc: 'fournisseur d’identité', 'code-2fa': 'code de double authentification' };
    /** Les échecs des 30 derniers jours, ce qu'on veut savoir d'un coup d'œil. */
    function echecsRecents(lignes, maintenant = Date.now()) {
        return lignes.filter(l => !l.reussie && maintenant - new Date(l.at).getTime() < 30 * 86400e3).length;
    }
    async function brancherJournalConnexions() {
        const b = document.getElementById('btnJournalConnexions');
        if (!b || b.dataset.lie) return;
        b.dataset.lie = '1';
        let lignes = [];
        try { lignes = await API.auth.connexions(); } catch (e) { b.closest('.set-row').hidden = true; return; }
        const n = echecsRecents(lignes);
        if (n) document.getElementById('journalConnexionsResume').textContent = `${n} tentative${n > 1 ? 's' : ''} sans succès ces 30 derniers jours. Les 100 dernières connexions sont gardées.`;
        b.addEventListener('click', async () => {
            try { await MH.charger('assets/js/feuille.js'); lignes = await API.auth.connexions(); } catch (e) { MH.toastErreur?.(e); return; }
            const corps = document.createElement('div');
            corps.innerHTML = lignes.length
                ? MH.html`<ul class="set-journal">${lignes.map(l => MH.html`<li class="${l.reussie ? '' : 'echec'}">
                    <b>${l.reussie ? 'Connexion' : 'Échec'}</b> par ${METHODES_CONNEXION[l.methode] || l.methode}
                    <span>${l.device} · ${l.ip || 'adresse inconnue'} · ${MH.fullDate ? MH.fullDate(l.at) : MH.date(l.at)}</span></li>`)}</ul>`
                : MH.html`<p class="set-raz-intro">Aucune connexion notée pour l’instant.</p>`;
            MH.feuille({ titre: 'Journal des connexions', hauteur: 'edition', contenu: corps });
        });
    }

    return { echecsRecents, renderAccount };
};
