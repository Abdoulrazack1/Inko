// serie-edition.js — FIC-11 : titres alternatifs, auteurs, dessinateurs, éditeurs et magazine
//
// Le bloc est replié : ce que la source sait s'affiche tout de suite, et le
// hub n'interroge MangaUpdates qu'à l'ouverture (lib/edition.js).
(function () {
    'use strict';
    const MH = window.MH;
    const cle = (t) => String(t || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').sort().join(' ');
    /** Sans doublon, même quand le nom et le prénom sont inversés. */
    const uniques = (l) => [...new Map(l.filter(Boolean).map((x) => String(x).trim()).filter(Boolean).reverse().map((x) => [cle(x), x])).values()].reverse();
    const separer = (t) => String(t || '').split(/\s*[,;&/]\s*/);

    /** Réunit la source et MangaUpdates en lignes [libellé, noms, adresse]. */
    function lignes(manga, f) {
        const auteurs = uniques([...separer(manga.author), ...(f?.auteurs || [])]);
        const dessin = uniques([...separer(manga.artist), ...(f?.dessinateurs || [])]);
        const memes = dessin.length === auteurs.length && dessin.every((d) => auteurs.some((a) => cle(a) === cle(d)));
        const versAuteur = (n) => `auteur.html?nom=${encodeURIComponent(n)}`;
        return [
            ['Autres titres', uniques([manga.titleAlt, ...(f?.titres || [])]).filter((t) => cle(t) !== cle(manga.title)), (n) => `recherche.html?q=${encodeURIComponent(n)}`],
            [memes && dessin.length ? 'Scénario et dessin' : 'Auteur', auteurs, versAuteur],
            ['Dessin', memes ? [] : dessin, versAuteur],
            ['Magazine', f?.magazines || [], null],
            ['Éditeur d’origine', f?.editeurs || [], null],
            ['Éditeur en anglais', f?.editeursTraduits || [], null],
        ].filter(([, noms]) => noms.length);
    }

    function tableau(manga, f) {
        const l = lignes(manga, f);
        return MH.html`${l.length ? MH.html`<dl class="edition-liste">${l.map(([nom, noms, vers]) => MH.html`<div>
                <dt>${nom}</dt>
                <dd>${noms.map((n) => (vers ? MH.html`<a class="tag tag-link" href="${vers(n)}">${n}</a>` : MH.html`<span class="tag">${n}</span>`))}</dd>
            </div>`)}</dl>` : ''}
            ${f?.site ? MH.html`<p class="edition-note">Complété par <a class="link-orange" href="${f.site}" target="_blank" rel="noopener noreferrer">MangaUpdates</a>.</p>` : ''}`;
    }

    function monter(bloc, manga) {
        if (!bloc) return;
        const corps = bloc.querySelector('.edition-corps');
        corps.innerHTML = String(tableau(manga, null));
        let demande = false;
        bloc.addEventListener('toggle', async () => {
            if (!bloc.open || demande) return;
            demande = true;
            corps.insertAdjacentHTML('beforeend', '<p class="edition-note" role="status">Recherche des éditeurs et des autres titres…</p>');
            let f = null, panne = false;
            try { f = (await window.API.ficheEdition(manga.title)).fiche; } catch (e) { panne = true; }
            const contenu = tableau(manga, f);
            corps.innerHTML = String(MH.html`${contenu}${f ? '' : MH.html`<p class="edition-note" role="status">${panne
                ? 'Les éditeurs et les autres titres ne peuvent pas être récupérés pour le moment.'
                : 'Aucune fiche d’édition ne porte exactement ce titre.'}</p>`}`);
            if (panne) demande = false;      // rouvrir réessaie
        });
    }

    window.MHEdition = { lignes, monter };
})();
