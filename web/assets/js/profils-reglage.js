// profils-reglage.js — la carte « Profils sur cet appareil » des Paramètres (CPT-08)
// Masquée sur l'ordinateur en mode local : il n'y a qu'un compte.
(function () {
    'use strict';
    async function lancer() {
        const carte = document.getElementById('cardProfils');
        if (!carte) return;
        await (window.API?.ready || Promise.resolve());
        if (!window.API?.isLoggedIn?.()) return;
        let r;
        try { r = await window.API.profils.liste(); } catch (e) { return; }
        if (!r || r.localMode) return;
        const n = (r.profils || []).length;
        const autres = (r.profils || []).filter((p) => !p.actuel).map((p) => p.username);
        document.getElementById('profilsEtat').textContent = n > 1
            ? `${n} profils : toi, et ${autres.join(', ')}.`
            : 'Seulement le tien. « Changer de profil » permet d’en ajouter un.';
        if (r.seul) carte.querySelector('.sub').textContent = 'Chacun a sa bibliothèque, sa progression et ses réglages sur ce téléphone, et choisit son profil à l’ouverture.';
        carte.hidden = false;
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', lancer); else lancer();
})();
