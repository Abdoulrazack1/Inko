// ============================================================
// apercu-rapide.js — l'aperçu d'une œuvre sans quitter la grille (DEC-07)
// ------------------------------------------------------------
// Résumé, genres, chapitres et « Ajouter », dans une feuille montante. On
// l'ouvre depuis le menu d'une carte (appui long, clic droit, touche Menu)
// ou, au clavier, par la touche Espace sur une carte du catalogue.
//
// L'infobulle de survol (card-hover.js) reste : elle montre, elle ne permet
// rien, et elle n'existe ni au doigt ni au clavier.
//
// « Ajouter » passe par le cœur de la carte : global.js tient déjà l'état,
// le cache et le retour arrière en cas d'échec. Pas de seconde copie.
// ============================================================
(function () {
    'use strict';
    window.MH = window.MH || {};
    if (window.MH.apercuRapide) return;

    const STATUTS = { ongoing: 'En cours', completed: 'Terminé', hiatus: 'En pause', cancelled: 'Annulé' };
    const RESUME_MAX = 600;

    /** Le résumé, ramené à une longueur qui tient dans la feuille, coupé au mot. */
    function resumeCourt(texte) {
        const t = String(texte || '').replace(/\s+/g, ' ').trim();
        if (t.length <= RESUME_MAX) return t;
        const coupe = t.slice(0, RESUME_MAX);
        return coupe.slice(0, Math.max(coupe.lastIndexOf(' '), RESUME_MAX - 40)).replace(/[\s,;:.]+$/, '') + '…';
    }

    /** « 128 chapitres · dernier : 128 », à partir de ce que la source renvoie. */
    function ligneChapitres(r) {
        const liste = Array.isArray(r) ? r : (r?.results || r?.chapters || []);
        const total = Number.isFinite(r?.total) && r.total > 0 ? r.total : liste.length;
        if (!total) return 'Aucun chapitre disponible sur cette source';
        const nums = liste.map((c) => parseFloat(String(c.chapter ?? '').replace(',', '.'))).filter(Number.isFinite);
        const dernier = nums.length ? Math.max(...nums) : null;
        return `${total} chapitre${total > 1 ? 's' : ''}` + (dernier != null ? ` · dernier : ${dernier}` : '');
    }

    const genresDe = (m) => [...(m?.tags || []), ...(m?.genres || [])]
        .map((g) => (typeof g === 'string' ? g : g?.name || ''))
        .filter((g, i, t) => g && t.indexOf(g) === i)
        .slice(0, 8);

    function corpsHTML(m, src, voilee) {
        const meta = [m.author, STATUTS[m.status], m.year].filter(Boolean).join(' · ');
        const genres = genresDe(m);
        return MH.html`
            <div class="ar-tete">
                <img class="ar-couv"${MH.brut(voilee ? ' data-nsfw="1"' : '')} src="${MH.brut(MH.cover(m.cover || m.coverThumb, MH.placeholderCover(m.id)))}" alt="" loading="lazy">
                <div class="ar-infos">
                    <h2 class="ar-titre">${m.title || m.id}</h2>
                    ${meta && MH.html`<p class="ar-meta">${meta}</p>`}
                    <p class="ar-chap" data-ar-chap aria-live="polite">Chapitres…</p>
                    ${src && window.MH.sourceName && MH.html`<p class="ar-src">${window.MH.sourceName(src)}</p>`}
                </div>
            </div>
            ${genres.length ? MH.html`<ul class="ar-genres" aria-label="Genres">${genres.map((g) => MH.html`<li><a href="${'genre.html?nom=' + encodeURIComponent(g)}">${window.MHGenres?.nom(g) || g}</a></li>`)}</ul>` : ''}
            <p class="ar-resume">${resumeCourt(m.description) || 'Pas de résumé fourni par la source.'}</p>`;
    }

    function styles() {
        window.MH.poserStyle?.('mh-apercu-css', `
        .ar-tete{display:flex;gap:var(--sp-3);align-items:flex-start}
        .ar-couv{width:96px;aspect-ratio:2/3;object-fit:cover;border-radius:var(--r-controle);flex:none;background:var(--bg3)}
        .ar-infos{min-width:0}
        .ar-titre{font-size:var(--t-l);margin:0 0 var(--sp-1);line-height:1.25}
        .ar-meta,.ar-chap,.ar-src{margin:0 0 var(--sp-1);font-size:var(--t-s);color:var(--text2)}
        .ar-src{color:var(--text3)}
        .ar-genres{list-style:none;display:flex;flex-wrap:wrap;gap:6px;margin:var(--sp-3) 0 0;padding:0}
        .ar-genres a{display:inline-flex;align-items:center;min-height:32px;padding:0 var(--sp-3);border:1px solid var(--border);
            border-radius:var(--r-pastille);font-size:var(--t-s);color:var(--text);text-decoration:none}
        .ar-genres a:hover{background:var(--bg2)}
        .ar-resume{margin:var(--sp-3) 0 0;font-size:var(--t-s);line-height:1.55;color:var(--text2);white-space:pre-line}`);
    }

    /**
     * Ouvre l'aperçu. `ctx` : { id, source, titre, href, carte } — la forme que
     * cartes-gestes.js donne déjà à une carte.
     */
    async function ouvrir(ctx) {
        if (!window.MH.feuille || !ctx?.id) return null;
        styles();
        const src = ctx.source || window.API?.sources?.current || '';
        const coeur = ctx.carte?.querySelector?.('.card-fav-btn[data-fav]');
        const dejaLa = () => !!coeur?.classList.contains('is-fav');
        const href = ctx.href || `serie.html?id=${encodeURIComponent(ctx.id)}&source=${encodeURIComponent(src)}`;
        // Pour adultes et encore voilée : elle le reste ici, et s'ouvre en demandant.
        const lienVoile = ctx.carte?.querySelector?.('a[data-nsfw]');
        const actions = [];
        if (coeur) {
            actions.push({
                libelle: dejaLa() ? 'Dans ta bibliothèque' : 'Ajouter à ma bibliothèque',
                principal: !dejaLa(),
                onClick: () => {
                    if (dejaLa()) return;
                    coeur.click();
                    f.majPied(0, 'Ajoutée à ta bibliothèque');
                },
            });
        }
        actions.push({ libelle: 'Ouvrir la fiche', principal: !coeur, onClick: () => { if (lienVoile) lienVoile.click(); else window.location.href = href; } });

        const corps = document.createElement('div');
        corps.className = 'ar-corps';
        corps.setAttribute('aria-busy', 'true');
        corps.innerHTML = MH.html`<p class="ar-meta">Chargement…</p>`;
        const f = MH.feuille({ titre: ctx.titre || 'Aperçu', hauteur: 'filtres', contenu: corps, actions });

        let m;
        const noms = MH.charger('assets/js/genres.js').catch(() => {});   // les genres en français
        try { m = await window.API.mangas.getFrom(src, ctx.id); await noms; } catch (e) {
            corps.removeAttribute('aria-busy');
            corps.innerHTML = MH.html`<p class="ar-meta">La source n’a pas répondu : ${e?.message || 'réessaie dans un instant.'}</p>`;
            return f;
        }
        corps.removeAttribute('aria-busy');
        corps.innerHTML = corpsHTML({ id: ctx.id, title: ctx.titre, ...(m || {}) }, src, !!lienVoile);
        const ligne = corps.querySelector('[data-ar-chap]');
        try {
            const r = await window.API.mangas.chaptersFor(src, ctx.id, { limit: 500 });
            if (ligne) ligne.textContent = ligneChapitres(r);
        } catch (e) {
            if (ligne) ligne.textContent = 'Chapitres indisponibles pour l’instant';
        }
        return f;
    }

    window.MH.apercuRapide = { ouvrir, resumeCourt, ligneChapitres };

    // Au clavier : Espace sur une carte du catalogue qui a le focus (son lien).
    document.addEventListener('keydown', (e) => {
        if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey) return;
        const t = /** @type {Element} */ (e.target);
        const lien = t?.closest?.('.manga-card-link');
        const carte = lien?.closest('.manga-card');
        if (!carte || !window.MH.cartesGestes?.contexte) return;
        e.preventDefault();
        ouvrir(window.MH.cartesGestes.contexte(carte));
    });
})();
