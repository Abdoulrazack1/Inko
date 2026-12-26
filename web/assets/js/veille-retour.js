// ============================================================
// veille-retour.js — reprendre ce qui a été vérifié application fermée (MOB-29)
// ------------------------------------------------------------
// Le travail de fond (veille-fond.js) n'écrit jamais dans la bibliothèque : une
// page encore ouverte derrière l'écran éteint l'effacerait à son prochain
// enregistrement. Il dépose ses résultats à part, et la première page qui
// s'affiche les range. Chargé avant moi-local.js, qui lit la bibliothèque une
// seule fois.
// ============================================================
(function () {
    'use strict';
    const BIBLIOTHEQUE = 'inko_moi_local', ATTENTE = 'inko_veille_attente', MAX = 200;
    const temps = (d) => (d ? new Date(d).getTime() || 0 : 0);
    const lire = (cle) => { try { return JSON.parse(localStorage.getItem(cle) || 'null'); } catch (e) { return null; } };

    /** Une série revue ici entre-temps garde ce que la page en sait. Rend true si quelque chose a changé. */
    function fondre(s, attente) {
        let change = false;
        for (const { mangaId, ...vu } of attente.favoris || []) {
            const f = (s.favorites || []).find((x) => String(x.mangaId) === String(mangaId));
            if (f && temps(f.checkedAt) < temps(vu.checkedAt)) { Object.assign(f, vu); change = true; }
        }
        s.notifications = s.notifications || [];
        for (const n of (attente.notifications || []).slice().reverse()) {
            if (s.notifications.some((x) => x._cle === n._cle)) continue;
            s.notifications.unshift(n); change = true;
        }
        if (s.notifications.length > MAX) s.notifications.length = MAX;
        return change;
    }

    /** `vivante` : la bibliothèque qu'une page ouverte tient déjà en mémoire. */
    function reprendre(vivante, enregistrer) {
        const attente = lire(ATTENTE);
        if (!attente) return false;
        const s = vivante || lire(BIBLIOTHEQUE);
        try {
            if (s && fondre(s, attente)) enregistrer(s);
            localStorage.removeItem(ATTENTE);
            return true;
        } catch (e) { return false; }   // stockage plein : ce sera pour la prochaine page
    }

    window.InkoVeilleRetour = { ATTENTE, BIBLIOTHEQUE, fondre, reprendre, lire };
    if (window.INKO_FOND_SEUL) return;   // veille-fond.js : lui dépose
    reprendre(null, (s) => localStorage.setItem(BIBLIOTHEQUE, JSON.stringify(s)));
    document.addEventListener('visibilitychange', () => {
        const M = window.INKO_MOI_LOCAL;
        if (document.visibilityState === 'visible' && M && reprendre(M._etat(), () => M._ecrire())) window.MH?.refreshNotifBadge?.();
    });
})();
