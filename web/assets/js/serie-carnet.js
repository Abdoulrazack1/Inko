// ============================================================
// serie-carnet.js — l'onglet « Carnet » de la fiche série (FIC-15)
// ------------------------------------------------------------
// Les notes prises en lisant et les signets posés sur les chapitres
// vivaient chacun de leur côté : les notes dans le journal, les signets
// dans la bibliothèque. Sur la fiche, on les réunit, chapitre par
// chapitre, avec un lien qui rouvre la page notée.
//
// Expose window.MHCarnetSerie = { entrees, rendre }.
// ============================================================
(function () {
    'use strict';

    const num = (v) => {
        const n = parseFloat(v);
        return Number.isFinite(n) ? n : null;
    };
    const temps = (v) => {
        const t = typeof v === 'number' ? v : Date.parse(v || '');
        return Number.isFinite(t) ? t : 0;
    };

    /**
     * Réunit notes et signets d'une série en une liste ordonnée :
     * d'abord les notes épinglées, puis les notes sur la série entière,
     * puis les chapitres dans l'ordre de lecture ; à chapitre égal, le
     * signet avant les notes, et les notes de la plus ancienne à la plus
     * récente (l'ordre où on les a écrites).
     */
    function entrees(notes, signets, mangaId) {
        const liste = [];
        for (const n of Array.isArray(notes) ? notes : []) {
            if (!n || (mangaId && n.mangaId && n.mangaId !== mangaId)) continue;
            liste.push({
                type: 'note', id: n.id, chapitreId: n.chapterId || null,
                chapitre: num(n.chapterNum), page: n.page || null,
                texte: String(n.body || '') || (n.image ? 'Une image, à voir dans le journal.' : ''), epingle: !!n.pinned, quand: temps(n.createdAt),
                source: n.source || null,
            });
        }
        for (const b of Array.isArray(signets) ? signets : []) {
            if (!b || !b.chapterId || (mangaId && b.mangaId !== mangaId)) continue;
            liste.push({
                type: 'signet', id: 'bm:' + b.chapterId, chapitreId: b.chapterId,
                chapitre: num(b.chapterNum), page: null, texte: String(b.label || ''),
                epingle: false, quand: temps(b.at), source: b.source || null,
            });
        }
        const rang = (e) => (e.epingle ? 0 : !e.chapitreId ? 1 : 2);
        return liste.sort((a, b) => {
            if (rang(a) !== rang(b)) return rang(a) - rang(b);
            if (rang(a) === 2) {
                const ca = a.chapitre == null ? Infinity : a.chapitre;
                const cb = b.chapitre == null ? Infinity : b.chapitre;
                if (ca !== cb) return ca - cb;
                if (a.type !== b.type) return a.type === 'signet' ? -1 : 1;
            }
            return a.quand - b.quand;
        });
    }

    function ligne(e, mangaId, source) {
        const H = window.MH;
        const chap = e.chapitre != null ? `Chapitre ${String(e.chapitre).replace('.', ',')}` : (e.chapitreId ? 'Chapitre' : 'Sur la série');
        const ou = e.page ? `${chap}, page ${e.page}` : chap;
        const lien = e.chapitreId
            ? H.html`<a class="carnet-lien" href="${H.readerHref(mangaId, e.chapitreId, e.source || source, e.page)}">${ou}</a>`
            : H.html`<span class="carnet-lien">${ou}</span>`;
        const marque = e.type === 'signet' ? 'Signet' : (e.epingle ? 'Épinglée' : 'Note');
        return H.html`<li class="carnet-entree carnet-${e.type}" data-id="${e.id}">
            <div class="carnet-tete"><span class="carnet-marque">${marque}</span>${lien}${e.quand ? H.html`<span class="carnet-date">${H.date(new Date(e.quand).toISOString(), 'courte')}</span>` : ''}</div>
            ${e.texte ? H.html`<p class="carnet-texte">${e.texte}</p>` : ''}
        </li>`;
    }

    /** Remplit `el` avec le carnet de la série. Rend le nombre d'entrées. */
    async function rendre(el, { mangaId, source }) {
        const H = window.MH;
        if (!window.API?.isLoggedIn?.()) {
            el.innerHTML = H.html`<div class="carnet-vide">Connecte-toi pour retrouver ici tes notes et tes signets.</div>`.toString();
            return 0;
        }
        el.innerHTML = '<div class="carnet-vide">Chargement…</div>';
        let notes = [];
        try { notes = (await API.me.notes({ manga: mangaId, limit: 1000 }))?.notes || []; }
        catch (e) { H.toastErreur?.(e); }
        await window.UserData?.ready?.();
        const signets = window.UserData?.getBookmarks?.() || [];
        const liste = entrees(notes, signets, mangaId);
        el.innerHTML = H.html`<div class="carnet-serie">
            <div class="carnet-entete">
                <h2 class="chapters-block-title">Mon carnet</h2>
                <a class="section-link" href="notes.html">Tout le journal →</a>
            </div>
            ${liste.length
                ? H.html`<ol class="carnet-liste">${liste.map((e) => ligne(e, mangaId, source))}</ol>`
                : H.html`<div class="carnet-vide">Aucune note ni signet sur cette série. Dans le lecteur, le bouton Notes en ajoute une ; l'icône de signet, dans la liste des chapitres, marque un chapitre.</div>`}
        </div>`.toString();
        return liste.length;
    }

    window.MHCarnetSerie = { entrees, rendre };
})();
