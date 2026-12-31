// source-actuelle.js — la source qu'on parcourt, en tête de la page Sources (UXD-62)
//
// Une seule source alimente le catalogue à la fois. La page le montre d'abord,
// avec les couvertures qu'elle met en avant : on voit où l'on est avant de lire
// une liste de noms de sites.
(function () {
    'use strict';
    const VUES = 6;

    /** « en » → « Anglais », dans la langue de l'interface. */
    function langue(code) {
        const c = String(code || '').toLowerCase();
        if (!c || c === 'multi' || c === 'all') return 'Plusieurs langues';
        if (c === 'other') return 'Autre langue';
        if (c === 'be') return 'Biélorusse';   // Android ne connaît pas son nom
        try {
            const nom = new Intl.DisplayNames([document.documentElement.lang || 'fr'], { type: 'language' }).of(c);
            return nom.charAt(0).toUpperCase() + nom.slice(1);
        } catch (e) { return c.toUpperCase(); }
    }

    let demande = 0;
    function peindre(s, { etat, fiche }) {
        const el = document.getElementById('sourceActuelle');
        if (!el || !s) { if (el) el.hidden = true; return; }
        const tour = ++demande;
        const memes = el.dataset.id === s.id && el.querySelector('.source-actuelle-vues');
        const genre = s.type === 'novel' || s.type === 'book' ? 'Romans et livres' : 'Mangas';
        el.hidden = false;
        const decor = el.dataset.id === s.id && el.querySelector('.decor');
        el.dataset.id = s.id;
        if (!decor) el.classList.remove('teintee');
        el.innerHTML = MH.html`<span class="decor" aria-hidden="true"></span>
            <div class="source-actuelle-texte">
                <p class="source-actuelle-rang">Tu parcours</p>
                <h2 class="source-actuelle-nom" id="sourceActuelleNom">${s.name}</h2>
                <p class="source-actuelle-genre"><span>${genre}</span> · <span>${langue(s.lang)}</span></p>
                ${etat}
                <div class="source-actuelle-actions">
                    <a class="btn btn-primary" href="catalogue.html">Ouvrir le catalogue</a>
                    <button type="button" class="btn btn-ghost" data-actuelle-fiche aria-haspopup="dialog">Détails</button>
                </div>
            </div>`;
        el.querySelector('[data-actuelle-fiche]').addEventListener('click', fiche);
        if (decor) el.querySelector('.decor').replaceWith(decor);
        // Un nouveau rendu (réglage changé, source testée) garde les couvertures déjà là.
        if (memes) { el.append(memes); return; }
        const vues = document.createElement('div');
        vues.className = 'source-actuelle-vues';
        vues.innerHTML = MH.html`${Array.from({ length: VUES }, () => MH.html`<span class="skeleton"></span>`)}`;
        el.append(vues);
        API.mangas.popular({ limit: VUES }).then((r) => {
            if (tour !== demande && el.dataset.id !== s.id) return;
            const oeuvres = (r.results || []).filter((m) => m.cover).slice(0, VUES);
            if (!oeuvres.length) throw new Error('rien à montrer');
            vues.innerHTML = MH.html`${oeuvres.map((m) => MH.html`<a href="${`serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(s.id)}`}" aria-label="${m.title}" title="${m.title}"><img src="${MH.brut(MH.cover(m.coverThumb, m.cover))}" alt="" loading="lazy" decoding="async"></a>`)}`;
            // UXD-86 : la première couverture, floutée, donne sa couleur au bloc.
            const fond = el.querySelector('.decor'), une = oeuvres[0];
            fond.innerHTML = MH.html`<img src="${MH.brut(MH.cover(une.coverThumb, une.cover))}" alt="" data-repli="cacher">`.toString();
            window.MHCouleur?.teinter(el, fond.firstChild);
        }).catch(() => {
            vues.classList.add('vide');
            vues.textContent = 'Ses couvertures ne se chargent pas pour l’instant.';
        });
    }

    /** Une teinte tirée du nom, la même à chaque visite : on retrouve une source à sa couleur. */
    function teinte(nom) {
        let h = 0;
        for (const c of String(nom || '')) h = (h * 31 + c.charCodeAt(0)) % 360;
        return h;
    }

    window.MHSourceActuelle = { peindre, langue, teinte };
})();
