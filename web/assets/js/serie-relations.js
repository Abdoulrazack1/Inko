// serie-relations.js — FIC-13 : ce qui entoure l'œuvre (suite, préquelle, dérivés, roman d'origine, anime)
//
// Les liens viennent d'AniList, relayés par le hub (SEC-29). Ils ne sont
// montrés que si la fiche AniList porte EXACTEMENT le titre de la série : la
// suite d'une autre œuvre serait pire que rien.
(function () {
    'use strict';
    const MH = window.MH;

    // Dans l'ordre où l'on s'en sert : que lire ensuite, puis avant, puis autour.
    const NOMS = new Map([
        ['SEQUEL', 'Suite'], ['PREQUEL', 'Préquelle'], ['SOURCE', 'Œuvre d’origine'], ['PARENT', 'Histoire principale'],
        ['SIDE_STORY', 'Histoire parallèle'], ['SPIN_OFF', 'Dérivé'], ['ALTERNATIVE', 'Autre version'], ['ADAPTATION', 'Adaptation'],
    ]);
    const RANGS = [...NOMS.keys()];
    const FORMATS = new Map([['NOVEL', 'Roman'], ['ONE_SHOT', 'One-shot'], ['MANGA', 'Manga'], ['TV', 'Anime'], ['TV_SHORT', 'Anime court'],
        ['MOVIE', 'Film'], ['OVA', 'OVA'], ['ONA', 'Anime en ligne'], ['SPECIAL', 'Épisode spécial']]);

    /** Les liens d'AniList, triés et réduits à ce que la fiche affiche. */
    function lire(media) {
        const vus = new Set(), out = [];
        for (const e of media?.relations?.edges || []) {
            const n = e?.node, titre = n?.title?.romaji || n?.title?.english;
            if (!titre || !NOMS.has(e.relationType) || vus.has(n.id)) continue;
            vus.add(n.id);
            const anime = n.type === 'ANIME';
            out.push({
                id: n.id, title: titre, titres: [titre, n.title.english].filter(Boolean), rang: RANGS.indexOf(e.relationType),
                lien: NOMS.get(e.relationType), format: FORMATS.get(n.format) || (anime ? 'Anime' : 'Manga'), anime,
                annee: n.startDate?.year || null, cover: n.coverImage?.large || null, site: anime ? n.siteUrl : null,
                contentRating: n.isAdult ? 'adult' : null,
            });
        }
        return out.sort((a, b) => a.rang - b.rang || (a.annee || 9999) - (b.annee || 9999));
    }

    function carte(m, i, suivie) {
        const detail = [m.format, m.annee].filter(Boolean).join(', ');
        const href = suivie ? `serie.html?id=${encodeURIComponent(suivie.mangaId)}&source=${encodeURIComponent(suivie.source || '')}`
            : m.anime ? m.site : `recherche.html?q=${encodeURIComponent(m.title)}`;
        // Un anime s'ouvre sur sa fiche AniList : Inko n'en lit pas.
        const dehors = m.anime && !suivie ? MH.brut(' target="_blank" rel="noopener noreferrer"') : '';
        return MH.html`<a class="sim-card" ${m.anime || suivie ? '' : MH.brut(`data-idx="${i}"`)} href="${href}"${dehors}>
            <div class="sim-vignette"><img src="${MH.proxify(m.cover || '')}" alt="" loading="lazy" data-repli="cacher"></div>
            <div class="sim-lien">${m.lien}</div>
            <div class="sim-nom">${m.title}</div>
            <div class="sim-detail">${detail}${suivie ? ' · dans ta bibliothèque' : ''}</div>
            <div class="sim-badge"></div>
        </a>`;
    }

    /**
     * @param {{ bloc: HTMLElement, titre: string, memeTitre: (a: string, b: string) => boolean, verifier: (items: any[], rangee: Element) => void }} o
     */
    async function rendre(o) {
        const media = await window.MH.charger('assets/js/anilist.js').then(() => window.AniList.relations(o.titre)).catch(() => null);
        const items = lire(media).filter((m) => (!m.anime || /^https:\/\/anilist\.co\//.test(m.site || ''))
            && (MH.nsfwAllowed() || !MH.isAdultManga(m)) && !MH.masquage?.masque(m, 'anilist')).slice(0, 18);
        if (!items.length || !o.bloc.isConnected) return 0;
        const favs = window.API.isLoggedIn() ? await window.API.me.favorites().catch(() => []) : [];
        const suivie = (m) => (m.anime ? null : favs.find((f) => m.titres.some((t) => o.memeTitre(t, f.titreSource || f.title || ''))) || null);
        o.suivies?.(items.map((m) => ({ lien: m.rang, annee: m.annee, fav: suivie(m) })).filter((x) => x.fav));
        const rangee = o.bloc.querySelector('.sim-grid');
        rangee.innerHTML = MH.html`${items.map((m, i) => carte(m, i, suivie(m)))}`;
        o.bloc.hidden = false;
        // Les cartes sans `data-idx` (anime, déjà suivies) gardent leur lien.
        new IntersectionObserver((es, io) => {
            if (!es.some((e) => e.isIntersecting)) return;
            io.disconnect();
            o.verifier(items, rangee);
        }, { rootMargin: '200px' }).observe(o.bloc);
        return items.length;
    }

    window.MHRelations = { lire, rendre };
})();
