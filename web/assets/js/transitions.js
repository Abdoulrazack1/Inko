// ============================================================
// transitions.js — passer d'une page à l'autre sans coupure (UXD-08)
// ------------------------------------------------------------
// Le navigateur fond l'ancienne page dans la nouvelle (`@view-transition`,
// coquille.css) ; l'en-tête, la barre latérale et la barre du bas restent en
// place. Ici, le seul élément qui voyage : la couverture touchée devient celle
// de la fiche, et fait le chemin inverse au retour.
//
// La fiche attend la source, parfois plusieurs secondes. La carte, elle, a déjà
// la couverture et le titre : on les emporte, et la fiche les montre tout de
// suite. Cette partie vaut aussi pour les moteurs sans transition.
(function () {
    'use strict';
    const MH = window.MH = window.MH || /** @type {any} */ ({});
    const CLE = 'inko_passage';
    const NOM = 'couverture';
    const DUREE = 15000;   // au-delà, ce n'est plus la suite du même geste
    const CARTE = '[data-manga-id], .manga-card, .lib2-card, .shelf-card, .se-card';
    let image = null;      // la couverture touchée, le temps de partir

    const idDe = (url) => { try { const u = new URL(url, location.href); return /\/serie(\.html)?$/.test(u.pathname) ? u.searchParams.get('id') : null; } catch (e) { return null; } };

    // En capture : les cartes arrêtent parfois le clic pour leurs propres menus.
    document.addEventListener('click', (e) => {
        const lien = e.target instanceof Element ? e.target.closest('a[href*="serie.html"]') : null;
        const id = lien && idDe(lien.href);
        if (!id) return;
        const carte = lien.closest(CARTE) || lien;
        const img = lien.querySelector('img') || carte.querySelector('img');
        // Une couverture floutée ne doit pas apparaître en clair au passage.
        if (!img || !img.complete || !img.naturalWidth || lien.dataset.nsfw || carte.querySelector('[data-nsfw]')) return;
        image = img;
        const titre = carte.querySelector('.manga-card-title, .lib2-title, .shelf-name, .se-title')?.textContent || img.alt || '';
        try { sessionStorage.setItem(CLE, JSON.stringify({ id, src: img.currentSrc || img.src, titre: titre.trim(), t: Date.now() })); } catch (err) { /* stockage plein ou refusé : pas d'avance, rien d'autre */ }
    }, true);

    /** Ce que la carte a transmis pour cette série, ou null. */
    MH.passage = function (id) {
        try {
            const p = JSON.parse(sessionStorage.getItem(CLE) || 'null');
            return p && p.id === String(id) && Date.now() - p.t < DUREE ? p : null;
        } catch (e) { return null; }
    };

    function nommer(img, transition) {
        img.style.viewTransitionName = NOM;
        const retirer = () => { img.style.viewTransitionName = ''; };
        transition.finished.then(retirer, retirer);
    }

    /** Un lien vers un fichier n'a pas de page à fondre : la transition s'abandonne, et ce n'est pas une erreur. */
    const taire = (t) => { t.ready?.catch(() => {}); t.finished?.catch(() => {}); };

    window.addEventListener('pageswap', (e) => {
        if (!e.viewTransition) return;
        taire(e.viewTransition);
        if (MH.mouvementReduit?.()) { e.viewTransition.skipTransition(); return; }
        const vers = e.activation?.entry?.url;
        const p = vers && idDe(vers) && MH.passage(idDe(vers));
        if (p && image?.isConnected) nommer(image, e.viewTransition);
    });

    window.addEventListener('pagereveal', (e) => {
        if (!e.viewTransition) return;
        taire(e.viewTransition);
        if (MH.mouvementReduit?.()) { e.viewTransition.skipTransition(); return; }
        // Retour depuis une fiche : la grille est encore là (page gardée en
        // mémoire), la couverture y reprend sa place.
        const id = idDe(window.navigation?.activation?.from?.url || '');
        if (!id || idDe(location.href)) return;
        const img = document.querySelector(`[data-manga-id="${CSS.escape(id)}"] img`);
        const r = img?.getBoundingClientRect();
        if (r && r.bottom > 0 && r.top < window.innerHeight) nommer(img, e.viewTransition);
    });
})();
