// foyer-activite.js — « Dans le foyer » sur l'accueil (SOC-06)
//
// Ce que les autres membres du hub ont commencé ou terminé ces deux
// dernières semaines. Le hub décide de ce qui est montré (réglage de
// chacun, catégories cachées, contrôle parental) : ici, on affiche.
// Rien quand le hub n'a qu'un compte, ou en mode sans hub.
(function () {
    'use strict';
    if (window.MHFoyerActivite) return;

    /** « il y a 3 jours », « aujourd'hui ». */
    function quand(iso, maintenant = Date.now()) {
        const j = Math.floor((maintenant - Date.parse(iso)) / 86400000);
        if (!Number.isFinite(j) || j <= 0) return 'aujourd’hui';
        if (j === 1) return 'hier';
        return `il y a ${j} jours`;
    }

    function phrase(l) {
        return `${l.membre} ${l.action === 'termine' ? 'a terminé' : 'a commencé'}`;
    }

    async function charger() {
        const section = document.getElementById('shelfFoyer');
        const liste = document.getElementById('shelfFoyerListe');
        if (!section || !liste || !window.API?.me?.activiteFoyer) return;
        if (!window.API.isLoggedIn?.()) { section.hidden = true; return; }
        let r;
        try { r = await window.API.me.activiteFoyer(); } catch (e) { window.MH?.err?.('foyer-activite', e); return; }
        // SOC-09 : la même réponse dit s'il y a des clubs à montrer.
        if (r && r.clubs) window.MH.charger('assets/js/accueil-clubs.js').then(() => window.MHAccueilClubs.poser()).catch((e) => window.MH.err?.('accueil-clubs', e));
        const lignes = (r && r.lignes) || [];
        section.hidden = !lignes.length;
        if (!lignes.length) { liste.innerHTML = ''; return; }
        liste.innerHTML = lignes.map((l) => window.MH.html`<li class="foyer-ligne">
            <a href="serie.html?id=${encodeURIComponent(l.mangaId)}&source=${encodeURIComponent(l.source || '')}">
                <span class="foyer-qui">${phrase(l)}</span>
                <span class="foyer-titre">« ${l.titre} »</span>
                <span class="foyer-quand">${quand(l.le)}</span>
            </a></li>`.toString()).join('');
    }

    window.MHFoyerActivite = { quand, phrase, charger };
    // La session se confirme après le chargement : on attend `auth:change`.
    window.addEventListener('auth:change', () => charger());
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', charger);
    else charger();
})();
