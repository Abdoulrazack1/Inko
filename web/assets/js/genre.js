// ============================================================
// genre.js — la page d'un genre ou d'un thème (DEC-04)
// ------------------------------------------------------------
// Trois vues d'un même genre, sur la source active :
//   · Populaires : ce que la source classe en tête ;
//   · Récents    : ce qu'elle a mis à jour en dernier ;
//   · Non lus    : les deux réunis, moins ce qu'on a déjà commencé.
// Le genre se passe par son nom (« Romance »), comme le fait déjà le
// catalogue (?tags=) : chaque source le traduit à sa façon.
// ============================================================
(function () {
    'use strict';

    const cle = (m) => String(m.id);
    /** Populaires et récents réunis, sans doublon, moins les séries commencées. */
    function nonLus(populaires, recents, commencees) {
        const vus = new Set(), out = [];
        for (const m of [...(populaires || []), ...(recents || [])]) {
            const k = cle(m);
            if (vus.has(k) || commencees.has(k)) continue;
            vus.add(k);
            out.push(m);
        }
        return out;
    }
    window.MHGenre = { nonLus };
    if (!document.getElementById('gePage')) return;

    const VUES = [
        { id: 'populaires', titre: 'Populaires' },
        { id: 'recents', titre: 'Récents' },
        { id: 'nonlus', titre: 'Non lus' },
    ];
    const params = new URLSearchParams(location.search);
    const nom = (params.get('nom') || '').trim().slice(0, 80);
    let vue = VUES.some((v) => v.id === params.get('vue')) ? params.get('vue') : 'populaires';
    const cache = {};
    let commencees = null;

    const charger = (tri) => API.mangas.search({ includedTags: [nom], sort: tri, limit: 36 }).then((r) => r.results || []);
    const lots = {
        populaires: () => cache.populaires || (cache.populaires = charger('popularity')),
        recents: () => cache.recents || (cache.recents = charger('latest')),
        async nonlus() {
            const [p, r] = await Promise.all([lots.populaires(), lots.recents()]);
            if (!commencees) {
                try { commencees = new Set(Object.keys((await API.me.progress()) || {}).map(String)); } catch (e) { commencees = new Set(); }
            }
            return nonLus(p, r, commencees);
        },
    };

    function carte(m) {
        const href = `serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(API.sources.current || '')}`;
        const voile = MH.brut(MH.nsfwCardAttrs(m, API.sources.current));
        return MH.html`<div class="se-card ge-carte"${voile}>
            <a class="se-cover" href="${href}"${voile} tabindex="-1" aria-hidden="true">
                <img src="${MH.brut(MH.cover(m.cover || m.coverThumb, MH.placeholderCover(m.id)))}" alt="" loading="lazy">
            </a>
            <div class="se-title"><a class="se-card-lien" href="${href}"${voile}>${m.title || m.id}</a></div>
            ${m.author && MH.html`<div class="se-meta">${m.author}</div>`}
        </div>`;
    }

    async function montrer(id, focus) {
        vue = id;
        const u = new URL(location.href);
        if (id === 'populaires') u.searchParams.delete('vue'); else u.searchParams.set('vue', id);
        history.replaceState(history.state, '', u.pathname + u.search);
        document.querySelectorAll('#geVues [role="tab"]').forEach((b) => {
            const on = b.dataset.vue === id;
            b.setAttribute('aria-selected', String(on));
            b.tabIndex = on ? 0 : -1;
            if (on && focus) b.focus();
        });
        const zone = document.getElementById('geListe');
        zone.setAttribute('aria-labelledby', 'geVue-' + id);
        zone.setAttribute('aria-busy', 'true');
        MH.squelette(zone, { n: 12, type: 'carte' });
        let liste;
        try { liste = await lots[id](); } catch (e) {
            if (vue !== id) return;
            delete cache.populaires; delete cache.recents;
            zone.replaceChildren(MH.etatVide({ signe: '黙', titre: 'La source n’a pas répondu', texte: e.message || 'Réessaie dans un instant.', actions: [{ libelle: 'Réessayer' }] }));
            zone.querySelector('[data-vide-act]')?.addEventListener('click', () => montrer(id));
            zone.removeAttribute('aria-busy');
            return;
        }
        if (vue !== id) return;
        zone.removeAttribute('aria-busy');
        // DEC-05 : les œuvres écartées disparaissent ; ce genre-ci, demandé, ne se masque pas.
        if (MH.masquage) liste = MH.masquage.filtrer(liste, null, { sauf: [nom] });
        if (!liste.length) {
            zone.replaceChildren(MH.etatVide(id === 'nonlus'
                ? { signe: '済', titre: 'Tout est déjà commencé', texte: 'Les séries populaires et récentes de ce genre sont toutes dans ta lecture.', actions: [{ libelle: 'Voir dans le catalogue', href: 'catalogue.html?tags=' + encodeURIComponent(nom) }] }
                : { signe: '探', titre: 'Rien dans ce genre', texte: 'La source active ne range aucune série sous ce nom.', actions: [{ libelle: 'Changer de source', href: 'sources.html' }] }));
            return;
        }
        zone.innerHTML = MH.html`<div class="se-grid">${liste.map(carte)}</div>`;
    }

    // DEC-05 : masquer ce genre partout ailleurs (catalogue, recherche, accueil).
    function brancherMasquage() {
        const b = document.getElementById('geMasquer');
        if (!b || !MH.masquage) return;
        const maj = () => {
            const on = MH.masquage.genreMasque(nom);
            b.textContent = on ? 'Ne plus masquer ce genre' : 'Masquer ce genre ailleurs';
            b.setAttribute('aria-pressed', String(on));
        };
        b.hidden = false;
        maj();
        b.addEventListener('click', () => {
            const on = MH.masquage.genreMasque(nom);
            if (on) MH.masquage.retablirGenre(nom); else MH.masquage.masquerGenre(nom);
            maj();
            const dit = window.MHGenres.nom(nom);
            MH.toast?.(on ? `« ${dit} » est de nouveau proposé.` : `« ${dit} » ne sera plus proposé ailleurs.`);
        });
        window.addEventListener('masquage:change', maj);
    }

    document.addEventListener('DOMContentLoaded', () => {
        MH.initPage?.('genre');
        const titre = document.getElementById('geNom');
        if (!nom) {
            document.getElementById('geAffiche').hidden = true;
            document.getElementById('geVues').hidden = true;
            const zone = document.getElementById('geListe');
            zone.replaceChildren(MH.etatVide({ signe: '栞', titre: 'Aucun genre choisi', niveau: 1, texte: 'Ouvre une série, puis un de ses genres.', actions: [{ libelle: 'Parcourir le catalogue', href: 'catalogue.html' }] }));
            zone.removeAttribute('aria-busy');
            return;
        }
        titre.textContent = window.MHGenres.nom(nom);
        window.MHGenres.poser(document.getElementById('geAffiche'), nom);
        document.title = `Inko — ${nom}`;
        const ecrireSource = () => {
            const id = API.sources.current;
            // Son nom, jamais son identifiant : « mangadex » s'écrivait le temps de le lire.
            document.getElementById('geSource').textContent = MH._sourceNoms?.[id] ? `Sur ${MH.sourceName(id)}.` : '\u00a0';
        };
        ecrireSource();
        MH.loadSourceTypes?.().then(ecrireSource).catch(() => {});
        document.getElementById('geCatalogue').href = 'catalogue.html?tags=' + encodeURIComponent(nom);
        brancherMasquage();
        const barre = document.getElementById('geVues');
        barre.innerHTML = MH.html`${VUES.map((v) => MH.html`<button type="button" role="tab" id="${'geVue-' + v.id}" data-vue="${v.id}" aria-controls="geListe" aria-selected="false" tabindex="-1">${v.titre}</button>`)}`;
        barre.addEventListener('click', (e) => { const b = e.target.closest('[data-vue]'); if (b) montrer(b.dataset.vue); });
        // Onglets : les flèches passent d'une vue à l'autre.
        barre.addEventListener('keydown', (e) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
            e.preventDefault();
            const i = VUES.findIndex((v) => v.id === vue);
            const j = e.key === 'Home' ? 0 : e.key === 'End' ? VUES.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : VUES.length - 1)) % VUES.length;
            montrer(VUES[j].id, true);
        });
        montrer(vue);
        MH.contenuPret?.('genre');
    });
})();
