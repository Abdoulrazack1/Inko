// suivi-retour.js — le service de suivi renvoie ici après l'autorisation (SUI-01, SUI-02).
// Le code part au hub, qui l'échange contre les jetons ; la page n'en garde rien.
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    /** @param {'attente'|'ok'|'refus'|''} etat */
    function dire(etat, titre, message) {
        if (etat) $('main').dataset.etat = etat; else delete $('main').dataset.etat;
        $('srTitre').textContent = titre;
        $('srMessage').textContent = message;
    }
    function retour() {
        let r = '';
        try { r = sessionStorage.getItem('inko_suivi_retour') || ''; sessionStorage.removeItem('inko_suivi_retour'); } catch (e) { /* noop */ }
        return /^[a-z0-9-]+\.html(\?[^#]*)?(#[\w-]*)?$/i.test(r) ? r : 'parametres.html#cardComptes';
    }
    async function finir() {
        const q = new URLSearchParams(location.search);
        const lien = retour();
        $('srRetour').href = lien;
        // Le code ne doit pas rester dans l'historique.
        try { history.replaceState(null, '', location.pathname); } catch (e) { /* noop */ }
        if (q.get('error')) {
            dire('refus', 'Connexion annulée', 'Le service n’a pas donné l’accès. Tu peux réessayer depuis les paramètres.');
            return;
        }
        // Ouverte directement (favori, retour arrière) : il n'y a rien à
        // terminer, et rien n'a échoué.
        if (!q.get('code')) {
            dire('', 'Relier un compte', 'Cette page reçoit la réponse du service après une autorisation. La connexion se lance depuis les paramètres.');
            return;
        }
        // Ouverte directement (favori, retour arrière) : il n'y a rien à terminer.
        if (!q.get('code')) {
            $('srTitre').textContent = 'Relier un compte';
            $('srMessage').textContent = 'Cette page reçoit la réponse du service après une autorisation. La connexion se lance depuis les paramètres.';
            return;
        }
        try {
            await (window.API?.ready || Promise.resolve());
            const r = await API.suivi.retour(q.get('state'), q.get('code'));
            dire('ok', 'Compte connecté', `Le compte ${r.nom} est relié. Retour aux paramètres…`);
            setTimeout(() => location.replace(lien), 1200);
        } catch (e) {
            dire('refus', 'La connexion n’a pas abouti', window.MH?.messageErreur ? MH.messageErreur(e) : (e.message || 'Une erreur est survenue.'));
        }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', finir); else finir();
})();
