// ============================================================
// connexion.js — se connecter, créer un compte, retrouver son mot de passe
// ------------------------------------------------------------
// FON-03 / OPS-08 : le serveur savait tout cela depuis longtemps, mais aucun
// écran ne l'exposait. Sur un hub à plusieurs comptes, ou servi par Docker,
// PERSONNE ne pouvait entrer : la connexion automatique n'accepte que la
// machine elle-même, et rien d'autre n'existait. Des liens « Se connecter »
// pointaient déjà vers cette page, qui n'existait pas.
// ============================================================
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const param = (k) => new URLSearchParams(location.search).get(k);

    // Retour : seulement une page de l'application, jamais une autre adresse.
    function destination() {
        const r = param('retour') || '';
        return /^[a-z0-9-]+\.html(\?[^#]*)?$/i.test(r) && !/^connexion\.html/i.test(r) ? './' + r : './accueil.html';   // « ./ » : reste ici, quoi qu'il arrive
    }

    const FORMULAIRES = ['cxConnexion', 'cxOidcCode', 'cxInscription', 'cxOubli', 'cxReinit'];
    function montrer(id, titre) {
        for (const f of FORMULAIRES) $(f).hidden = f !== id;
        const onglets = id === 'cxConnexion' || id === 'cxInscription';
        document.querySelector('.cx-onglets').hidden = !onglets;
        $('cxOngletConnexion').setAttribute('aria-selected', String(id === 'cxConnexion'));
        $('cxOngletInscription').setAttribute('aria-selected', String(id === 'cxInscription'));
        // Au téléphone, la barre du haut dit déjà « Connexion » : le titre ne s'y répète que s'il dit autre chose.
        $('cxTitre').classList.toggle('titre-page', onglets);
        $('cxTitre').textContent = titre || (id === 'cxInscription' ? 'Créer un compte' : 'Connexion');
        const premier = $(id).querySelector('input:not([type=hidden]):not([readonly])');
        if (premier) setTimeout(() => premier.focus(), 0);
    }

    // Voir ce qu'on tape : au téléphone, un mot de passe se tape à l'aveugle.
    function oeil(champ) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'cx-oeil';
        const peindre = (vu) => { champ.type = vu ? 'text' : 'password'; b.setAttribute('aria-pressed', String(vu)); };
        if (window.MH?.icon) b.innerHTML = MH.icon('oeil', 20);
        b.setAttribute('aria-label', 'Afficher le mot de passe'); b.title = 'Afficher le mot de passe';
        b.addEventListener('click', () => { peindre(champ.type === 'password'); champ.focus(); });
        // Envoyé en clair, le gestionnaire de mots de passe ne le proposerait pas à l'enregistrement.
        champ.form.addEventListener('submit', () => peindre(false), true);
        // À côté du libellé, pas dedans : son nom ne s'ajoute pas à celui du champ.
        const boite = document.createElement('div'), libelle = champ.closest('label');
        boite.className = 'cx-secret';
        libelle.replaceWith(boite); boite.append(libelle, b);
        peindre(false);
    }

    function erreur(form, message) {
        const p = form.querySelector('.cx-erreur');
        p.textContent = message || '';
        p.hidden = !message;
    }

    // Un bouton désactivé pendant l'envoi : deux clics ne font pas deux comptes.
    async function envoyer(form, action) {
        const bouton = form.querySelector('button[type=submit]');
        erreur(form, '');
        bouton.disabled = true;
        try { await action(Object.fromEntries(new FormData(form))); }
        catch (e) {
            const msg = e && e.network ? 'Le serveur ne répond pas. Vérifie que le hub est allumé.'
                : (e && e.data && e.data.error) || (e && e.message) || 'Une erreur est survenue.';
            erreur(form, msg);
        } finally { bouton.disabled = false; }
    }

    const entrer = () => { location.replace(destination()); };

    function brancher() {
        document.querySelectorAll('.cx input[type=password]').forEach(oeil);
        $('cxOngletConnexion').addEventListener('click', () => montrer('cxConnexion'));
        $('cxOngletInscription').addEventListener('click', () => montrer('cxInscription'));
        $('cxVersOubli').addEventListener('click', () => montrer('cxOubli', 'Mot de passe oublié'));
        document.querySelectorAll('[data-retour]').forEach((b) => b.addEventListener('click', () => montrer('cxConnexion')));

        $('cxConnexion').addEventListener('submit', (ev) => {
            ev.preventDefault();
            envoyer(ev.target, async (d) => {
                if (!API.auth.validateEmail(d.email)) throw new Error('Adresse e-mail invalide.');
                if (!d.password) throw new Error('Mot de passe requis.');
                try {
                    await API.auth.login({ email: d.email.trim(), password: d.password, code: (d.code || '').trim() || undefined });
                } catch (e) {
                    // CPT-12 : le mot de passe était bon, il manque le second facteur.
                    const c = e && e.data && e.data.code;
                    if (c === 'TOTP_REQUIS' || c === 'TOTP_INVALIDE') {
                        $('cxCodeLigne').hidden = false;
                        $('cxCodeAide').hidden = false;
                        const champ = ev.target.querySelector('input[name="code"]');
                        setTimeout(() => { champ.focus(); champ.select(); }, 0);
                    }
                    throw e;
                }
                entrer();
            });
        });

        $('cxOidcCode').addEventListener('submit', (ev) => {
            ev.preventDefault();
            envoyer(ev.target, async (d) => { await API.auth.oidcTerminer((d.code || '').trim()); entrer(); });
        });

        $('cxInscription').addEventListener('submit', (ev) => {
            ev.preventDefault();
            envoyer(ev.target, async (d) => {
                if (!d.username || d.username.trim().length < 2) throw new Error('Nom d’utilisateur trop court (2 caractères au moins).');
                if (!API.auth.validateEmail(d.email)) throw new Error('Adresse e-mail invalide.');
                await API.auth.register({ username: d.username.trim(), email: d.email.trim(), password: d.password, invitation: (d.invitation || '').trim() || undefined });
                entrer();
            });
        });

        $('cxOubli').addEventListener('submit', (ev) => {
            ev.preventDefault();
            const form = ev.target;
            envoyer(form, async (d) => {
                if (!API.auth.validateEmail(d.email)) throw new Error('Adresse e-mail invalide.');
                const r = await API.auth.requestReset(d.email.trim());
                // Sur l'ordinateur qui héberge Inko, sans serveur de messagerie,
                // le code est rendu directement : on passe à l'étape suivante.
                if (r && r.token) {
                    preparerReinit(d.email.trim(), r.token);
                    return;
                }
                const ok = form.querySelector('.cx-ok');
                ok.textContent = 'Si un compte existe avec cette adresse, un lien vient d’être envoyé.';
                ok.hidden = false;
            });
        });

        $('cxReinit').addEventListener('submit', (ev) => {
            ev.preventDefault();
            envoyer(ev.target, async (d) => {
                await API.auth.resetPassword({ email: d.email.trim(), token: d.token.trim(), newPassword: d.newPassword });
                montrer('cxConnexion');
                $('cxConnexion').querySelector('input[name=email]').value = d.email.trim();
                const p = $('cxConnexion').querySelector('.cx-ok');
                p.textContent = 'Mot de passe changé. Tu peux te connecter.';
                p.hidden = false;
            });
        });
    }

    // CPT-13 : entrer avec l'empreinte, le visage ou le code de l'appareil.
    async function preparerCle() {
        const K = window.MHClesAcces, form = $('cxConnexion'), b = $('cxCle');
        if (!K || !K.possible()) return;
        try { if (!(await API.auth.providers()).clesAcces) return; } catch (e) { return; }
        if (window.MH?.icon) b.insertAdjacentHTML('afterbegin', MH.icon('cle', 20) + ' ');
        b.hidden = false;
        const dire = (e) => erreur(form, (e && e.data && e.data.error) || (e && e.network ? 'Le serveur ne répond pas. Vérifie que le hub est allumé.' : 'La clé d’accès n’a pas pu être lue. Connecte-toi avec ton mot de passe.'));
        const proposer = () => K.proposer(entrer, (e) => { dire(e); });
        b.addEventListener('click', async () => {
            erreur(form, '');
            b.disabled = true;
            try { if (await K.entrer()) { entrer(); return; } } catch (e) { dire(e); }
            b.disabled = false;
            proposer();
        });
        proposer();
    }

    // CPT-17 : le compte qui ouvre déjà les autres services de la maison.
    async function preparerOidc() {
        const b = $('cxOidc');
        if (!window.MHOidc?.possible()) return;
        let nom;
        try { nom = (await API.auth.providers()).oidc?.nom; } catch (e) { return; }
        if (!nom) return;
        b.textContent = `Se connecter avec ${nom}`;
        b.hidden = false;
        b.addEventListener('click', async () => {
            erreur($('cxConnexion'), '');
            b.disabled = true;
            try { location.href = (await API.auth.oidcDepart(param('retour') || '')).url; return; }
            catch (e) { erreur($('cxConnexion'), e?.data?.error || 'Le serveur ne répond pas. Vérifie que le hub est allumé.'); }
            b.disabled = false;
        });
    }
    /** De retour du fournisseur : la session s'ouvre, ou l'écran dit ce qui manque. */
    async function finirOidc() {
        try { await API.auth.oidcTerminer(); entrer(); return true; } catch (e) {
            if (e?.data?.code === 'TOTP_REQUIS') { montrer('cxOidcCode', 'Encore une étape'); return true; }
            erreur($('cxConnexion'), e?.data?.error || 'La connexion n’a pas abouti. Réessaie.');
            return false;
        }
    }

    // CPT-05 : selon le hub, créer un compte est ouvert, sur invitation ou fermé.
    async function preparerInscription() {
        let r;
        try { r = await API.auth.inscriptions(param('invitation')); } catch (e) { return; }   // ancien hub : rien ne change
        if (r.mode === 'fermees') {
            $('cxOngletInscription').hidden = true;
            if (!$('cxInscription').hidden) montrer('cxConnexion');
            const p = $('cxConnexion').querySelector('.cx-ok');
            p.textContent = 'La création de comptes est fermée sur ce hub. Demande un compte à la personne qui l’administre.';
            p.hidden = false;
            return;
        }
        if (r.mode !== 'invitation') return;
        $('cxInvitationLigne').hidden = false;
        $('cxInvitationAide').hidden = false;
        const champ = $('cxInscription').querySelector('input[name=invitation]');
        champ.required = true;
        if (param('invitation')) champ.value = param('invitation');
        if (r.invitationValide === false) erreur($('cxInscription'), 'Ce lien d’invitation a déjà servi ou a expiré. Demande-en un nouveau.');
    }

    function preparerReinit(email, jeton) {
        const f = $('cxReinit');
        f.querySelector('input[name=email]').value = email || '';
        f.querySelector('input[name=token]').value = jeton || '';
        // Code déjà connu (lien reçu, ou réponse locale) : inutile de l'afficher.
        $('cxJetonLigne').hidden = !!jeton;
        montrer('cxReinit', 'Nouveau mot de passe');
    }

    async function demarrer() {
        brancher();
        // Lien reçu par e-mail : connexion.html?reset=<code>&email=<adresse>
        if (param('reset')) { preparerReinit(param('email'), param('reset')); return; }
        montrer(location.hash === '#inscription' || param('invitation') ? 'cxInscription' : 'cxConnexion');
        preparerInscription();
        const deRetour = !!window.MHOidc?.revient();
        if (deRetour) {
            try { await API.ready; } catch (e) { /* le formulaire reste */ }   // la connexion automatique ne doit pas passer après
            if (await finirOidc()) return;
        }
        // CPT-08 : on ajoute un profil à cet appareil ; les autres restent ouverts.
        if (param('ajout')) {
            $('cxTitre').textContent = 'Ajouter un profil';
            $('cxTitre').classList.remove('titre-page');
            $('cxChapeau').textContent = 'Connecte-toi avec le compte à ajouter. Les autres profils restent ouverts sur cet appareil.';
            const r = document.createElement('a');
            r.className = 'cx-lien'; r.href = 'profils.html?retour=' + encodeURIComponent(param('retour') || 'accueil.html');
            r.textContent = 'Revenir aux profils';
            $('cxChapeau').after(r);
        }
        // Déjà connecté (connexion automatique sur l'ordinateur, ou session
        // valide) : on le dit plutôt que de réafficher un formulaire.
        try { await API.ready; } catch (e) { /* le formulaire reste */ }
        const u = !deRetour && API.user;
        if (u) {
            for (const f of FORMULAIRES) $(f).hidden = true;
            document.querySelector('.cx-onglets').hidden = true;
            $('cxChapeau').hidden = true;
            $('cxTitre').textContent = `Bonjour, ${u.username}`;
            $('cxTitre').classList.remove('titre-page');
            $('cxAvatar').textContent = u.avatar || u.username[0].toUpperCase();
            $('cxConnecteTexte').textContent = 'Ta session est ouverte sur cet appareil.';
            $('cxLocal').hidden = true;
            $('cxContinuer').href = destination();
            $('cxConnecte').hidden = false;
            // ROB-03 : le compte affiché vient de la mémoire du navigateur.
            // Si le serveur ne répond pas, le dire : « Continuer » mènerait
            // sinon à des pages qui échouent sans qu'on sache pourquoi.
            // `me()` rend null sur tout échec ; un vrai 401 purge la session
            // (request()), donc un compte encore là signifie « injoignable ».
            if (!(await API.auth.me()) && API.user) {
                const p = document.createElement('p');
                p.className = 'cx-note';
                p.setAttribute('role', 'status');
                p.textContent = 'Le serveur ne répond pas pour l’instant : tes pages s’ouvriront dès qu’il sera de retour.';
                $('cxConnecteTexte').after(p);
            }
        } else { preparerCle(); preparerOidc(); }
    }

    document.addEventListener('DOMContentLoaded', () => {
        if (window.MH && MH.initPage) MH.initPage('');
        demarrer();
    });
})();
