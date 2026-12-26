// menu-reprise.js — choisir parmi les six dernières lectures (audit AMEL-30)
//
// Sorti de global.js (ARC-01) : chargé par `MH.charger` à l'ouverture du menu.
// Les entrées sont enrichies avec leur titre : un menu qui n'afficherait que
// des identifiants n'aiderait pas à choisir.
(function () {
    'use strict';
    const MH = window.MH;
    MH.poserStyle('mh-reprise-css', `
        .mh-continue-menu {position: fixed; z-index: var(--plan-menu); width: min(310px, calc(100vw - 16px)); padding: 6px; background: var(--bg2); border: 1px solid var(--border2); border-radius: var(--radius); box-shadow: var(--shadow-3)}
        .mh-cm-item {display: flex; gap: 10px; align-items: center; padding: var(--sp-2) var(--sp-2); border-radius: var(--radius2); color: inherit; text-decoration: none}
        .mh-cm-item:hover, .mh-cm-item:focus-visible {background: var(--bg3)}
        .mh-cm-item img {width: 34px; height: 46px; flex: 0 0 auto; object-fit: cover; border-radius: var(--r-controle); background: var(--bg4)}
        .mh-cm-txt {min-width: 0}
        .mh-cm-title {display: block; font-size: var(--t-s); font-weight: 600; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap}
        .mh-cm-sub {display: block; font-size: var(--t-xs); color: var(--text3); margin-top: var(--sp-0)}`);
    const fermerMenuReprise = () => document.getElementById('mhContinueMenu')?.remove();

    window.MH.ouvrirMenuReprise = async function (btn) {
        fermerMenuReprise();
        if (!window.API?.isLoggedIn?.()) { MH.toast('Connecte-toi pour retrouver tes lectures'); return; }
        let entrees = [];
        try {
            const progress = await API.me.progress();
            // Même filtre que `lastReadTarget` (BUG-11) : une entrée sans
            // source ouvrirait le mauvais lecteur, et `getFrom` refuse de
            // toute façon de la résoudre depuis BUG-01.
            entrees = Object.entries(progress)
                .map(([id, p]) => ({ mangaId: id, ...p }))
                .filter(e => e.chapterId && e.source)
                .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
                .slice(0, 6);
        } catch (e) { MH.toast('Lectures récentes indisponibles'); return; }
        if (!entrees.length) { MH.toast('Aucune lecture en cours pour le moment'); return; }

        const fiches = await Promise.allSettled(
            entrees.map(e => API.mangas.getFrom(e.source, e.mangaId)));

        // Repli sur le miroir local de la bibliothèque quand la source ne
        // répond pas : afficher « 01J76XYD7E91K8QP6CY0Y53900 » dans un menu de
        // reprise n'aide personne à choisir, alors que le titre est déjà connu
        // hors-ligne.
        let cache = [];
        try { cache = window.Storage?.getCachedLibrary?.()?.favs || []; } catch (e) { cache = []; }
        const titreDeSecours = (id) => cache.find(f => String(f.mangaId) === String(id));

        const menu = document.createElement('div');
        menu.id = 'mhContinueMenu';
        menu.className = 'mh-continue-menu';
        menu.setAttribute('role', 'menu');
        menu.innerHTML = entrees.map((e, i) => {
            const m = fiches[i].status === 'fulfilled' ? fiches[i].value : null;
            const secours = m ? null : titreDeSecours(e.mangaId);
            const titre = m?.title || secours?.title || e.mangaId;
            const unite = MH.unitLabel(e.source, { short: true });
            return `<a role="menuitem" class="mh-cm-item" href="${MH.readerHref(e.mangaId, e.chapterId, e.source)}">
                <img src="${MH.cover(m?.coverThumb, m?.cover, secours?.cover, MH.placeholderCover(e.mangaId))}" alt="" loading="lazy">
                <span class="mh-cm-txt">
                    <span class="mh-cm-title">${MH.esc(titre)}</span>
                    <span class="mh-cm-sub">${unite} ${MH.chapNum(e.chapter)} · ${MH.relTime(e.updatedAt)}</span>
                </span>
            </a>`;
        }).join('');

        const r = btn.getBoundingClientRect();
        menu.style.top  = (r.bottom + 8) + 'px';
        // Aligné à droite du bouton, borné à la fenêtre : près du bord droit,
        // un menu ancré à gauche déborderait hors de l'écran.
        menu.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
        document.body.appendChild(menu);
        window.MH.menuClavier(menu, btn, fermerMenuReprise);

        // Fermeture au clic extérieur ou à Échap — enregistrées APRÈS coup pour
        // que le clic qui vient d'ouvrir le menu ne le referme pas aussitôt.
        setTimeout(() => {
            const dehors = (ev) => { if (!ev.target.closest('#mhContinueMenu')) { fermerMenuReprise(); nettoyer(); } };
            const echap  = (ev) => { if (ev.key === 'Escape') { fermerMenuReprise(); nettoyer(); } };
            const nettoyer = () => {
                document.removeEventListener('click', dehors);
                document.removeEventListener('keydown', echap);
            };
            document.addEventListener('click', dehors);
            document.addEventListener('keydown', echap);
        }, 0);
    };
})();
