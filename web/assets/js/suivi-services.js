// ============================================================
// suivi-services.js — Paramètres › Comptes liés : les services de suivi (SUI-02)
// ------------------------------------------------------------
// Une ligne par service, la même pour tous : son état, et un bouton.
//   · identifiant et mot de passe (MangaUpdates, Kitsu) : le mot de passe part
//     au hub, qui ouvre la session et l'oublie ;
//   · jeton personnel (Bangumi, MangaBaka) : on dit où le créer ;
//   · OAuth (MyAnimeList, Shikimori) : la page du service, puis retour ici.
//     Il faut que l'administrateur ait saisi l'application du hub ; il le
//     fait depuis la même ligne.
// ============================================================
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    /** Sans PC, chacun règle son propre téléphone. */
    const seul = () => !!window.INKO_AUTONOME && !window.INKO_HUB;
    const estAdmin = () => seul() || window.API?.user?.role === 'admin';
    /** Où le service renvoie : cette page, celle du hub (depuis l'application), ou l'application elle-même (sans PC). */
    const adresseRetour = () => (seul() ? 'inko://suivi-retour' : (window.INKO_HUB || location.origin).replace(/\/+$/, '') + '/suivi-retour.html');

    function etat(s) {
        if (s.compte && s.compte.etat === 'ok' && s.echecs) return `Connecté : ${s.compte.nom} · ${s.echecs} envoi${s.echecs > 1 ? 's' : ''} à revoir`;
        if (s.compte && s.compte.etat === 'ok') return `Connecté : ${s.compte.nom}` + (s.liens ? ` · ${s.liens} série${s.liens > 1 ? 's' : ''} associée${s.liens > 1 ? 's' : ''}` : '');
        if (s.compte) return 'La connexion a expiré : reconnecte le compte.';
        if (!s.pret) return estAdmin() ? (seul() ? 'À configurer une fois.' : 'Pas encore configuré sur ce hub.') : 'L’administrateur du hub doit d’abord le configurer.';
        return 'Non connecté.';
    }

    async function peindre(forcer) {
        const zone = $('suiviServices');
        if (!zone) return;
        let liste;
        try { liste = await MH.suivi.services(forcer); }
        catch (e) { MH.poserEtatErreur(zone, e, { onRetry: () => peindre(true) }); return; }
        zone.replaceChildren();
        for (const s of liste) {
            const ligne = document.createElement('div');
            ligne.className = 'set-row suivi-ligne';
            ligne.dataset.service = s.id;
            const texte = document.createElement('div');
            const nom = document.createElement('div'); nom.className = 'set-row-label'; nom.textContent = s.nom;
            const desc = document.createElement('div'); desc.className = 'set-row-desc'; desc.textContent = etat(s);
            texte.append(nom, desc);
            const actions = document.createElement('div');
            actions.className = 'suivi-actions';
            const bouton = (libelle, fn, classe = 'btn-secondary') => {
                const b = document.createElement('button');
                b.type = 'button'; b.className = `btn ${classe} btn-sm`; b.textContent = libelle;
                b.addEventListener('click', () => fn(b));
                actions.append(b);
            };
            if (s.echecs) bouton('Voir', () => location.assign(`suivi.html?service=${encodeURIComponent(s.id)}#envois`));
            if (s.compte && s.compte.etat === 'ok') bouton('Déconnecter', () => deconnecter(s), 'btn-ghost');
            else if (s.pret) bouton(s.compte ? 'Reconnecter' : 'Connecter', () => connecter(s));
            if (s.connexion === 'oauth' && estAdmin()) bouton(s.pret ? 'Application' : 'Configurer', () => configurer(s), 'btn-ghost');
            ligne.append(texte, actions);
            zone.append(ligne);
        }
    }

    function champ(libelle, type, nom, auto) {
        const l = document.createElement('label');
        l.className = 'suivi-champ';
        const t = document.createElement('span'); t.textContent = libelle;
        const i = document.createElement('input');
        i.type = type; i.name = nom; i.className = 'set-input'; i.autocomplete = auto || 'off'; i.spellcheck = false;
        l.append(t, i);
        return l;
    }
    function note(texte, lien) {
        const p = document.createElement('p');
        p.className = 'suivi-note';
        p.append(texte);
        if (lien) {
            const a = document.createElement('a');
            a.href = lien.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = lien.texte;
            p.append(' ', a, '.');
        }
        return p;
    }

    async function connecter(s) {
        if (s.connexion === 'oauth') {
            try {
                const r = await API.suivi.autoriser(s.id, adresseRetour(), !!window.INKO_HUB);
                try { sessionStorage.setItem('inko_suivi_retour', 'parametres.html#cardComptes'); } catch (e) { /* noop */ }
                location.assign(r.url);
            } catch (e) { MH.toastErreur(e); }
            return;
        }
        const form = document.createElement('form');
        form.className = 'suivi-form';
        if (s.connexion === 'motdepasse') {
            form.append(
                champ(s.id === 'kitsu' ? 'Adresse e-mail' : 'Identifiant', s.id === 'kitsu' ? 'email' : 'text', 'identifiant', 'username'),
                champ('Mot de passe', 'password', 'motDePasse', 'current-password'),
                note(`Le mot de passe sert une fois, à ouvrir la session ${s.nom} ; Inko ne le garde pas.`));
        } else {
            form.append(champ('Jeton personnel', 'password', 'jeton'),
                note(`Crée un jeton dans ton compte ${s.nom}, puis colle-le ici.`, s.aideJeton ? { href: s.aideJeton, texte: 'Créer le jeton' } : null));
        }
        const err = document.createElement('p');
        err.className = 'suivi-erreur'; err.setAttribute('role', 'alert'); err.hidden = true;
        form.append(err);
        let envoi = false;
        const envoyer = async (f) => {
            if (envoi) return;
            envoi = true;
            err.hidden = true;
            const d = Object.fromEntries(new FormData(form));
            try {
                const r = await API.suivi.connecter(s.id, d);
                f.fermer();
                MH.toast(`${s.nom} connecté : ${r.nom}`);
                MH.suivi.oublier();
                peindre(true);
            } catch (e) {
                err.textContent = MH.suivi.texte(e);
                err.hidden = false;
            } finally { envoi = false; }
        };
        const f = MH.feuille({
            titre: `Connecter ${s.nom}`, hauteur: 'rapide', contenu: form,
            actions: [{ libelle: 'Annuler', onClick: (x) => x.fermer() }, { libelle: 'Connecter', principal: true, onClick: envoyer }],
        });
        form.addEventListener('submit', (e) => { e.preventDefault(); envoyer(f); });
        form.querySelector('input')?.focus();
    }

    async function deconnecter(s) {
        if (!await MH.confirm(`Déconnecter ${s.nom} ? Les séries associées le restent : il suffira de reconnecter le compte.`, { okText: 'Déconnecter' })) return;
        try { await API.suivi.deconnecter(s.id); MH.suivi.oublier(); peindre(true); }
        catch (e) { MH.toastErreur(e); }
    }

    async function configurer(s) {
        let conf = {};
        try { conf = ((await API.suivi.config()).clients || []).find((c) => c.id === s.id) || {}; }
        catch (e) { MH.toastErreur(e); return; }
        const form = document.createElement('form');
        form.className = 'suivi-form';
        const retour = adresseRetour();
        const site = s.id === 'myanimelist' ? { href: 'https://myanimelist.net/apiconfig', texte: 'Créer l’application MyAnimeList' }
            : { href: 'https://shikimori.io/oauth/applications', texte: 'Créer l’application Shikimori' };
        const adresse = document.createElement('code');
        adresse.textContent = retour;
        const p = document.createElement('p');
        p.className = 'suivi-note';
        p.append('Adresse de retour à déclarer dans l’application : ', adresse, ' ');
        const copier = document.createElement('button');
        copier.type = 'button'; copier.className = 'btn btn-secondary btn-sm'; copier.textContent = 'Copier l’adresse';
        copier.addEventListener('click', async () => {
            try { await navigator.clipboard.writeText(retour); MH.toast('Adresse copiée'); }
            catch (e) { MH.toast('Copie refusée par le navigateur : sélectionne le texte à la main'); }
        });
        p.append(copier);
        const cid = champ('Identifiant client', 'text', 'clientId');
        cid.querySelector('input').value = conf.clientId || '';
        const sec = champ(conf.secret ? 'Secret (laisser vide pour garder l’actuel)' : (conf.secretFacultatif ? 'Secret (facultatif)' : 'Secret'), 'password', 'secret');
        form.append(note(seul() ? 'Une seule fois. Le service crée l’application gratuitement, depuis ton compte.' : 'Une seule fois par hub. Le service crée l’application gratuitement.', site), p, cid, sec);
        const err = document.createElement('p');
        err.className = 'suivi-erreur'; err.setAttribute('role', 'alert'); err.hidden = true;
        form.append(err);
        const envoyer = async (f) => {
            err.hidden = true;
            const d = Object.fromEntries(new FormData(form));
            if (!d.secret) delete d.secret;
            try { await API.suivi.poserConfig(s.id, d); f.fermer(); MH.suivi.oublier(); peindre(true); }
            catch (e) { err.textContent = MH.suivi.texte(e); err.hidden = false; }
        };
        const f = MH.feuille({
            titre: `Application ${s.nom}`, hauteur: 'filtres', contenu: form,
            actions: [{ libelle: 'Annuler', onClick: (x) => x.fermer() }, { libelle: 'Enregistrer', principal: true, onClick: envoyer }],
        });
        form.addEventListener('submit', (e) => { e.preventDefault(); envoyer(f); });
    }

    async function lancer() {
        if (!$('suiviServices')) return;
        await (window.API?.ready || Promise.resolve());
        if (!window.API?.isLoggedIn?.()) return;
        $('suiviServicesBloc').hidden = false;
        peindre();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', lancer); else lancer();
    window.MHSuiviServices = { peindre };
})();
