// favori-clic.js — suivre ou ne plus suivre une série, depuis une carte ou sa fiche
(function () {
    'use strict';
    const MH = window.MH;

    // Chargé par global.js au premier clic sur un cœur (C22).
    MH.basculerFavori = async function (btn) {
        const id = btn.dataset.fav;
        // Bouton icône (cœur) sur les cartes ET le hero ; bouton texte ailleurs
        const isIcon = btn.classList.contains('card-fav-btn') || btn.classList.contains('hero-fav-btn');
        const ctx = btn.closest('.manga-card') || btn.closest('.hero-inner');
        // La couverture enregistrée doit être l'URL DE LA SOURCE, jamais
        // celle du proxy. Lire `img.src` rend deux défauts d'un coup :
        //   · l'URL est déjà proxifiée (`/api/img?u=…`) ;
        //   · `.src` la résout en ABSOLU, donc figée sur l'origine du
        //     moment — `http://127.0.0.1:8088/api/img?u=…`.
        // Relevé en base avant correction : 83 favoris avec une couverture
        // proxifiée, dont 67 en absolu vers 127.0.0.1. Conséquences : les
        // couvertures cassent si le port change, et depuis un autre
        // appareil `127.0.0.1` désigne CET appareil, pas le hub.
        // Le bouton porte déjà l'URL brute dans `data-cover` (c'est ce que
        // fait le menu « ajouter à une liste » de global.js) : on la préfère,
        // et on ne retombe sur le `src` qu'en la dé-proxifiant.
        const brute = (u) => {
            if (!u) return null;
            const m = /\/api\/img\?u=([^&]+)/.exec(u);
            return m ? decodeURIComponent(m[1]) : u;
        };
        const meta = {
            title: ctx?.querySelector('.manga-card-title, .hero-title')?.textContent?.trim() || null,
            cover: btn.dataset.cover
                || brute(ctx?.querySelector('.hero-poster, img')?.getAttribute('src'))
                || null,
            source: API.sources.current,
        };
        const willFav = !btn.classList.contains('is-fav');
        btn.dataset.favTouched = '1';
        MH.vibrer?.(willFav ? 'succes' : 'selection');
        // Audit A11Y-08 : passe par le point unique, qui met aussi à jour
        // l'infobulle et aria-pressed (le clic ne le faisait pas non plus).
        if (isIcon) {
            MH.setFavButtonState(btn, willFav);
        } else {
            btn.classList.toggle('is-fav', willFav);
            btn.textContent = willFav ? 'Suivi' : '+ Suivre';
            btn.setAttribute('aria-pressed', String(willFav));
        }
        try {
            const r = willFav ? await API.me.addFavorite(id, meta) : await API.me.removeFavorite(id);
            // Met à jour le cache partagé
            const set = await MH.getFavSet();
            if (willFav) set.add(String(id)); else set.delete(String(id));
            // FEA-22 : déjà suivie sur une autre source ? On le dit tout de suite.
            if (willFav) { if (!MH.signalerDoublonAjout(meta.title, meta.source, id)) MH.toast('Ajouté aux favoris'); }
            else MH.annulerRetrait(r && r.lot, 'Retiré des favoris', async () => {   // UX-09
                (await MH.getFavSet()).add(String(id));
                if (isIcon) MH.setFavButtonState(btn, true);
                else { btn.classList.add('is-fav'); btn.textContent = 'Suivi'; btn.setAttribute('aria-pressed', 'true'); }
            });
        } catch (err) {
            // Rollback visuel en cas d'échec
            if (isIcon) MH.setFavButtonState(btn, !willFav);
            else {
                btn.classList.toggle('is-fav', !willFav);
                btn.textContent = !willFav ? 'Suivi' : '+ Suivre';
                btn.setAttribute('aria-pressed', String(!willFav));
            }
            MH.toastErreur(err);
        }
    };
})();
