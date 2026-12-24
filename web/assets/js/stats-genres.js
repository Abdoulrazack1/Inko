// stats-genres.js — ce que tu lis, en tuiles de genres (UXD-114)
// ------------------------------------------------------------
// Les chapitres lus, comptés par genre. Les genres ne sont pas gardés sur le
// hub : on prend ceux que l'appareil a vus en ouvrant les fiches
// (`inko_tags_series`). Une série de deux genres compte dans les deux.
(function () {
    'use strict';
    const MH = window.MH;
    const MAX = 5;

    /**
     * Les genres les plus lus. « Sci-fi » et « Science-fiction » n'en font
     * qu'un : ils ont le même signe, on garde le nom le plus lu.
     * @param {Record<string, unknown[]>} lus   chapitres lus, par série
     * @param {Record<string, string[]>} tags   genres, par « source|série »
     */
    function compter(lus, tags) {
        const parSerie = {};
        Object.entries(tags || {}).forEach(([cle, l]) => { if (Array.isArray(l)) parSerie[cle.slice(cle.indexOf('|') + 1)] = l; });
        const groupes = new Map();
        let suivis = 0;
        Object.entries(lus || {}).forEach(([id, chapitres]) => {
            const n = chapitres?.length || 0;
            if (!n || !parSerie[id]) return;
            suivis += n;
            const vus = new Set();
            for (const brut of parSerie[id]) {
                const nom = String(brut || '').trim(), g = window.MHGenres.de(nom);
                const cle = g.rang < 900 && g.signe !== '読' ? 'r' + g.rang : nom.toLowerCase();
                if (!nom || vus.has(cle)) continue;
                vus.add(cle);
                const e = groupes.get(cle) || { noms: {}, chapitres: 0, series: [] };
                e.noms[nom] = (e.noms[nom] || 0) + n;
                e.chapitres += n;
                e.series.push([id, n]);
                groupes.set(cle, e);
            }
        });
        return [...groupes.values()].sort((a, b) => b.chapitres - a.chapitres).map((e) => ({
            nom: Object.keys(e.noms).sort((a, b) => e.noms[b] - e.noms[a])[0],
            chapitres: e.chapitres,
            part: Math.round((e.chapitres / suivis) * 100),
            series: e.series.sort((a, b) => b[1] - a[1]).map(([id]) => id),
        }));
    }

    /** Le premier genre en grand avec ses séries, les quatre suivants à côté. */
    function monter(el, lus, vignette) {
        let tags = {};
        try { tags = JSON.parse(localStorage.getItem('inko_tags_series') || '{}') || {}; } catch (e) { /* illisible : rien à montrer */ }
        const genres = compter(lus, tags).slice(0, MAX);
        if (genres.length < 3) { el.innerHTML = ''; return; }   // deux genres ne disent rien d'un goût
        el.innerHTML = String(MH.html`<section class="st-genres" aria-labelledby="stGenresT">
            <h2 id="stGenresT">Ce que tu lis</h2>
            <ul>${genres.map((g, i) => {
                const s = window.MHGenres.de(g.nom), images = i ? [] : g.series.map((id) => vignette.image(id)).filter(String).slice(0, 3);
                return MH.html`<li><a class="signe-genre" data-signe="${s.signe}" style="--genre-h:${s.teinte}" href="genre.html?nom=${encodeURIComponent(g.nom)}">
                    ${images.length ? MH.html`<span class="st-genres-couvs" aria-hidden="true">${images.map((x) => MH.html`<i class="st-vig rep-couv">${x}</i>`)}</span>` : ''}
                    <b class="st-genres-part">${g.part} %</b><span class="st-genres-nom">${window.MHGenres.nom(g.nom)}</span>
                    <small>${MH.nombre(g.chapitres)} chapitre${g.chapitres > 1 ? 's' : ''}</small></a></li>`;
            })}</ul>
            <p class="st-note">Une série de plusieurs genres compte dans chacun. Les genres viennent des fiches ouvertes sur cet appareil.</p>
        </section>`);
    }

    window.MHStatsGenres = { compter, monter };
})();
