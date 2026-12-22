// suivi-retour.js — le service de suivi renvoie ici après l'autorisation (SUI-01, SUI-02).
// Le code part au hub, qui l'échange contre les jetons ; la page n'en garde rien.
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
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
            $('srTitre').textContent = 'Connexion annulée';
            $('srMessage').textContent = 'Le service n’a pas donné l’accès. Tu peux réessayer depuis les paramètres.';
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
            $('srTitre').textContent = 'Compte connecté';
            $('srMessage').textContent = `Le compte ${r.nom} est relié. Retour aux paramètres…`;
            setTimeout(() => location.replace(lien), 1200);
        } catch (e) {
            $('srTitre').textContent = 'La connexion n’a pas abouti';
            $('srMessage').textContent = window.MH?.messageErreur ? MH.messageErreur(e) : (e.message || 'Une erreur est survenue.');
        }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', finir); else finir();
})();
