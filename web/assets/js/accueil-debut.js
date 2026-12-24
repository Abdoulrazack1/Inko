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

    const FEUILLES = ['assets/css/genres.css', 'assets/css/eventail.css', 'assets/css/accueil-debut.css'];
    /** Hokusai, Hiroshige et Harunobu (NOTICE.md) ; la vague au milieu. */
    const OEUVRES = ['planche-guerrier', 'prunier', 'vague', 'oies', 'planche-lecteurs'].map((nom) => ({ id: nom, cover: `/assets/img/scenes/${nom}.webp` }));
    /** Une feuille de style, une seule fois ; absente, la page reste lisible. */
    const feuille = (href) => new Promise((ok) => {
        if (document.querySelector(`link[href="${href}"]`)) { ok(); return; }
        const l = document.createElement('link');
        l.rel = 'stylesheet'; l.href = href;
        l.onload = l.onerror = () => ok();
        document.head.appendChild(l);
    });

    const apres = (ms, valeur) => new Promise((ok) => { setTimeout(ok, ms, valeur); });
    /** Les cinq premières couvertures qui s'affichent vraiment, déjà chargées. */
    async function chargees(series) {
        const cadre = document.createElement('div');
        const lot = series.slice(0, 8);
        cadre.innerHTML = MH.html`${lot.map((s) => MH.html`<img src="${MH.brut(MH.cover(s.cover, s.coverThumb))}" alt="" data-repli="cacher">`)}`.toString();
        const vues = await Promise.all([...cadre.querySelectorAll('img')].map((img, i) => Promise.race([img.decode().then(() => lot[i], () => null), apres(8000, null)])));
        return vues.filter(Boolean).slice(0, 5);
    }

    // Les couvertures de la dernière visite, tant que la source et le filtre adulte n'ont pas changé.
    const MEMOIRE = 'mh_eventail';
    const cle = () => `${API.sources?.current || ''}|${MH.nsfwAllowed?.() ? 1 : 0}`;
    function revoir() {
        try { const m = JSON.parse(localStorage.getItem(MEMOIRE)); return m?.cle === cle() && Array.isArray(m.lot) ? m.lot.filter((s) => !MH.masquage?.masque(s, API.sources.current)) : []; } catch (e) { return []; }
    }
    function retenir(lot) {
        if (lot.length < 3) return;
        try { localStorage.setItem(MEMOIRE, JSON.stringify({ cle: cle(), lot: lot.map(({ id, cover, coverThumb }) => ({ id, cover, coverThumb })) })); } catch (e) { /* stockage plein ou interdit : la prochaine visite repartira des œuvres */ }
    }

    const chemin = (href, icone, titre, detail) => MH.html`<li><a class="chemin" href="${href}">
        <span class="chemin-ico" aria-hidden="true">${MH.brut(MH.icon(icone, 22))}</span>
        <span class="chemin-texte"><b>${titre}</b><small>${detail}</small></span></a></li>`;

    /**
     * L'accueil d'un compte qui n'a rien commencé.
     * @param {HTMLElement} zone
     * @param {{ favoris: any[], populaires: Promise<any[]>, source: string }} o
     */
    async function poser(zone, { favoris, populaires, source }) {
        // Ses propres couvertures si elle en a assez, sinon les plus suivies.
        // L'éventail ne reste jamais vide : une source lente ou muette laisse
        // la main à cinq œuvres anciennes, le temps qu'elle réponde (UXD-131).
        // Il ne change qu'une fois au plus par visite : les couvertures de la
        // dernière visite reviennent tout de suite, et les nouvelles attendent
        // d'être chargées pour prendre la place toutes ensemble.
        const avec = (l) => l.filter((s) => s.cover || s.coverThumb);
        const miennes = avec(favoris).length > 2 ? avec(favoris) : [];
        const suivies = miennes.length ? Promise.resolve([]) : populaires.then(avec).then(chargees).catch(() => []);
        const connues = miennes.length ? miennes : revoir();
        // Chargées AVANT de poser la page : elle s'ouvre sur l'éventail, pas
        // sur des cartes grises qui se remplissent.
        const [lot] = await Promise.all([
            connues.length > 2 ? Promise.race([chargees(connues), apres(1200)]).then(() => connues) : Promise.race([suivies, apres(700, [])]),
            ...FEUILLES.map(feuille), MH.charger('assets/js/eventail.js').catch(() => {}),
        ]);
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
                <div class="eventail" aria-hidden="true"></div>
            </div>
            ${n ? '' : MH.html`<ul class="db-chemins">
                ${chemin('catalogue.html', 'catalogue', 'Parcourir le catalogue', source ? `Tout ce que propose ${source}` : 'Tout ce que proposent tes sources')}
                ${chemin('import.html', 'upload', 'Ouvrir tes fichiers', 'EPUB, CBZ, PDF…')}
                ${chemin('parametres.html#btnImportListe', 'folder', 'Reprendre ta liste', 'MyAnimeList, AniList, Mihon, Goodreads…')}
            </ul>`}`.toString();
        // Les trois chemins tiennent la place des lectures suivantes : le squelette la garde.
        try { localStorage.setItem('mh_reprises', n ? '0' : '1'); } catch (e) { /* stockage interdit : le bas de page bougera un peu */ }
        MH.eventail?.(zone.querySelector('.db-une'), lot.length > 2 ? lot : OEUVRES);
        if (!n) genres();
        if (miennes.length) return;
        // Sans attendre : l'accueil est lisible dès maintenant.
        suivies.then((l) => { if (l.length > 2 && connues.length < 3) MH.eventail?.(zone.querySelector('.db-une'), l); retenir(l); });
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
            <ul class="se-genres">${lot.map((g) => MH.html`<li><a class="signe-genre" href="${'genre.html?nom=' + encodeURIComponent(g.name)}">${window.MHGenres.nom(g.name)}</a></li>`)}</ul></section>`.toString());
        document.querySelectorAll('#dbGenres .signe-genre').forEach((a, i) => window.MHGenres.poser(a, lot[i].name));
    }

    window.MHAccueilDebut = { poser };
})();
