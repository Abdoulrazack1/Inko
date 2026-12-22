// ============================================================
// accueil-debut.js — l'accueil tant que rien n'est commencé (UXD-91)
// ------------------------------------------------------------
// La toute première page montrait trois zéros, un sceau et trois boutons au
// milieu d'un vide de 300 px. Elle montre maintenant ce que l'application
// contient : de vraies couvertures en éventail, un grand champ pour chercher,
// les trois façons d'arriver avec quelque chose à lire, et les genres.
//
// Chargé seulement quand il sert : quelqu'un qui lit déjà ne le télécharge pas.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH, API = window.API;

    const FEUILLES = ['assets/css/genres.css', 'assets/css/accueil-debut.css'];
    /** Une feuille de style, une seule fois ; absente, la page reste lisible. */
    const feuille = (href) => new Promise((ok) => {
        if (document.querySelector(`link[href="${href}"]`)) { ok(); return; }
        const l = document.createElement('link');
        l.rel = 'stylesheet'; l.href = href;
        l.onload = l.onerror = () => ok();
        document.head.appendChild(l);
    });

    const chemin = (href, icone, titre, detail) => MH.html`<li><a class="db-chemin" href="${href}">
        <span class="db-ico" aria-hidden="true">${MH.brut(MH.icon(icone, 22))}</span>
        <span class="db-chemin-texte"><b>${titre}</b><small>${detail}</small></span></a></li>`;

    /**
     * L'accueil d'un compte qui n'a rien commencé.
     * @param {HTMLElement} zone
     * @param {{ favoris: any[], populaires: Promise<any[]>, source: string }} o
     */
    async function poser(zone, { favoris, populaires, source }) {
        await Promise.all(FEUILLES.map(feuille));
        const n = favoris.length;
        zone.setAttribute('aria-label', 'Commencer à lire');
        zone.innerHTML = MH.html`
            <div class="affiche db-une">
                <div class="db-texte">
                    <h2>${n ? 'Ta bibliothèque t’attend' : 'Par où commencer ?'}</h2>
                    <p>${n ? (n > 1 ? `${MH.nombre(n)} séries à ouvrir. Choisis la première.` : 'Une série à ouvrir, quand tu veux.') : 'Cherche une série que tu connais, ou choisis-en une plus bas.'}</p>
                    ${n ? MH.html`<div class="db-gestes"><a class="btn btn-primary" href="bibliotheque.html">Ouvrir ma bibliothèque</a><a class="btn btn-ghost" href="recherche.html">Chercher une autre série</a></div>`
            : MH.html`<form class="db-champ" action="recherche.html" role="search">
                        <span class="db-loupe" aria-hidden="true">${MH.brut(MH.icon('search', 20))}</span>
                        <input type="search" class="champ" name="q" placeholder="Un titre, un auteur" aria-label="Chercher une série" autocomplete="off" enterkeyhint="search" required>
                        <button class="btn btn-primary">Chercher</button>
                    </form>`}
                </div>
                <div class="db-eventail" aria-hidden="true"></div>
            </div>
            ${n ? '' : MH.html`<ul class="db-chemins">
                ${chemin('catalogue.html', 'catalogue', 'Parcourir le catalogue', source ? `Tout ce que propose ${source}` : 'Tout ce que proposent tes sources')}
                ${chemin('import.html', 'upload', 'Ouvrir tes fichiers', 'EPUB, CBZ, PDF…')}
                ${chemin('parametres.html#btnImportListe', 'folder', 'Reprendre ta liste', 'MyAnimeList, AniList, Mihon, Goodreads…')}
            </ul>`}`.toString();
        // Les trois chemins tiennent la place des lectures suivantes : le squelette la garde.
        try { localStorage.setItem('mh_reprises', n ? '0' : '1'); } catch (e) { /* stockage interdit : le bas de page bougera un peu */ }
        if (!n) genres();
        // Ses propres couvertures si elle en a assez, sinon les plus suivies.
        const avec = (l) => l.filter((s) => s.cover || s.coverThumb);
        const miennes = avec(favoris);
        eventail(zone.querySelector('.db-une'), miennes.length > 2 ? miennes : avec(await populaires.catch(() => [])));
    }

    /** Cinq couvertures tenues en main. Moins de trois : le sceau de la marque reste. */
    function eventail(bloc, series) {
        const lot = series.slice(0, series.length > 4 ? 5 : 3);
        if (!bloc || lot.length < 3) return;
        const milieu = (lot.length - 1) / 2;
        const img = (s) => MH.brut(MH.cover(s.cover, s.coverThumb, MH.placeholderCover(s.mangaId || s.id)));
        bloc.querySelector('.db-eventail').innerHTML = MH.html`${lot.map((s, i) => MH.html`<span class="db-carte" style="--db-rang:${i - milieu};z-index:${lot.length - Math.abs(i - milieu)}"><img src="${img(s)}" alt="" data-repli="cacher"></span>`)}`.toString();
        bloc.insertAdjacentHTML('afterbegin', MH.html`<span class="decor" aria-hidden="true"><img src="${img(lot[milieu])}" alt="" data-repli="cacher"></span>`.toString());
        window.MHCouleur?.teinter(bloc, bloc.querySelectorAll('.db-carte img')[milieu]);
    }

    /** Les genres de la source, sous « Découvrir » : rien ne bouge au-dessus. */
    async function genres() {
        const apres = document.getElementById('shelfDecouvrir');
        if (!apres || document.getElementById('dbGenres')) return;
        const [tags] = await Promise.all([API.mangas.tags().catch(() => []), MH.charger('assets/js/genres.js').catch(() => {})]);
        const liste = (Array.isArray(tags) ? tags : []).filter((t) => t?.name && (!t.group || t.group === 'genre')
            && (MH.nsfwAllowed?.() || !/hentai|smut|ecchi|adult|mature|doujin/i.test(t.name)));
        if (liste.length < 6 || !window.MHGenres || document.getElementById('dbGenres')) return;
        const lot = window.MHGenres.choisir(liste, 12);
        apres.insertAdjacentHTML('afterend', MH.html`<section class="shelf" id="dbGenres" aria-labelledby="dbGenresTitre">
            <div class="shelf-head"><h2 class="shelf-title" id="dbGenresTitre">Par genre</h2><div class="shelf-actions"><a class="shelf-link" href="recherche.html">Tous les genres</a></div></div>
            <ul class="se-genres">${lot.map((g) => MH.html`<li><a class="signe-genre" href="${'genre.html?nom=' + encodeURIComponent(g.name)}">${g.name}</a></li>`)}</ul></section>`.toString());
        document.querySelectorAll('#dbGenres .signe-genre').forEach((a, i) => window.MHGenres.poser(a, lot[i].name));
    }

    window.MHAccueilDebut = { poser };
})();
