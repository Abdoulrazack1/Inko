// ============================================================
// reessai-seul.js — réessayer quand un site demande d'attendre (MOB-37)
// ------------------------------------------------------------
// « Trop de demandes » passe tout seul en quelques secondes. L'écran
// demandait pourtant de revenir appuyer soi-même, sans dire quand. Il compte
// maintenant devant toi, puis réessaie : trois fois au plus pour une même
// page, de plus en plus tard, et jamais avant ce que le site a demandé.
// ============================================================
(function () {
    'use strict';
    const DELAIS = [10, 30, 60], LONGTEMPS = 300, OUBLI_MS = 10 * 60_000;
    const cle = () => 'inko-reessai:' + location.pathname + location.search;

    // Réessayer recharge souvent la page : le compte vit dans l'onglet, pas dans le script.
    function deja() {
        try {
            const r = JSON.parse(sessionStorage.getItem(cle()) || 'null');
            return r && Date.now() - r.le < OUBLI_MS ? r.n : 0;
        } catch (e) { return 0; }
    }
    function noter(n) {
        try { sessionStorage.setItem(cle(), JSON.stringify({ n, le: Date.now() })); } catch (e) { return false; }
        return true;
    }

    /** L'attente en secondes, ou 0 quand il ne faut plus insister. */
    function attente(essais, demande) {
        if (essais >= DELAIS.length || demande > LONGTEMPS) return 0;
        return Math.max(DELAIS[essais], Math.ceil(demande || 0));
    }

    /**
     * Pose le compte à rebours sous le message `el`.
     * @param {HTMLElement} el
     * @param {{ rejouer: () => void, apres?: number }} options
     */
    function poser(el, { rejouer, apres = 0 }) {
        const essais = deja(), duree = attente(essais, apres);
        if (!duree || !el.isConnected) return;
        const ligne = document.createElement('p');
        ligne.className = 'reessai-seul';
        window.MH.poserStyle('mh-reessai-css', '.reessai-seul{margin:var(--sp-1) 0 0;color:var(--text2);font-size:var(--t-s);font-variant-numeric:tabular-nums}');
        // Le message est une alerte : sans ceci, un lecteur d'écran dirait chaque seconde.
        ligne.setAttribute('aria-live', 'off');
        el.insertBefore(ligne, el.querySelector('.mh-vide-actions'));

        const fin = Date.now() + duree * 1000;
        const arreter = () => { clearInterval(tic); document.removeEventListener('visibilitychange', battre); };
        function battre() {
            // La page a changé d'elle-même : ce message n'est plus à l'écran.
            if (!el.isConnected) { arreter(); return; }
            const reste = Math.ceil((fin - Date.now()) / 1000);
            if (reste > 0) { ligne.textContent = `Nouvel essai dans ${reste} s`; return; }
            // Écran éteint ou autre onglet : on attend le retour, sans rien demander au site.
            if (document.hidden) return;
            arreter();
            ligne.textContent = 'Nouvel essai…';
            if (noter(essais + 1)) rejouer();
        }
        const tic = setInterval(battre, 1000);
        document.addEventListener('visibilitychange', battre);
        // Un choix fait à la main arrête le compte.
        el.addEventListener('click', (e) => {
            if (/** @type {Element} */ (e.target).closest('a, button')) { arreter(); ligne.remove(); }
        });
        battre();
    }

    window.MH.reessaiSeul = Object.assign(poser, { attente });
})();
