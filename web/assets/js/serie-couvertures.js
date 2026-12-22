// serie-couvertures.js — les couvertures de tous les tomes (FIC-12)
//
// Une rangée sur la fiche, puis chaque couverture en grand : on passe de l'une
// à l'autre du doigt ou des flèches, on touche pour agrandir, et celle qu'on
// préfère devient la couverture de la série dans sa bibliothèque.
//
// Une série de MangaDex les montre seule. Pour une autre source, il faut
// demander : le hub envoie alors le titre à MangaDex.
(function () {
    'use strict';
    const MH = window.MH;
    const image = (u) => MH.proxify(u) || u;
    function nomLangue(c) {
        try { const n = new Intl.DisplayNames([document.documentElement.lang || 'fr'], { type: 'language' }).of(c); return n[0].toUpperCase() + n.slice(1); } catch (e) { return c; }
    }
    const nomDe = (c) => (c.tome === null ? 'Illustration' : `Tome ${c.tome}`);
    /** La langue de départ : la sienne si elle en a assez, sinon celle qui en a le plus. */
    function langueDe(liste, prefere) {
        const n = new Map();
        for (const c of liste) n.set(c.langue, (n.get(c.langue) || 0) + 1);
        const max = Math.max(0, ...n.values());
        if ((n.get(prefere) || 0) >= max / 2) return { langues: [...n.keys()], langue: prefere };
        return { langues: [...n.keys()], langue: [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || '' };
    }

    function voir(liste, depart, o) {
        const choisir = o.choisir();
        const { boite, fermer } = MH.fenetre(MH.html`<div class="couv-vue" role="dialog" aria-modal="true" aria-label="Couvertures des tomes">
            <div class="couv-piste" tabindex="0" aria-label="Fais défiler, ou utilise les flèches">${liste.map((c) => MH.html`<figure class="couv-page"><img src="${image(c.url)}" alt="${nomDe(c)}" loading="lazy" draggable="false"></figure>`)}</div>
            ${[-1, 1].map((n) => MH.html`<button type="button" class="couv-cote" data-pas="${n}" aria-label="${n < 0 ? 'Couverture précédente' : 'Couverture suivante'}">${MH.brut(MH.icon('chevron', 20))}</button>`)}
            <div class="couv-barre"><b data-nom aria-live="polite"></b><span data-rang></span>
                ${choisir ? MH.html`<button type="button" class="btn btn-secondary btn-sm" data-choisir>Choisir comme couverture</button>` : ''}
                <button type="button" class="btn btn-ghost btn-sm" data-fermer>Fermer</button></div></div>`, { voile: 'couv-voile' });
        const piste = /** @type {HTMLElement} */ (boite.querySelector('.couv-piste')), pages = [...piste.children];
        // `vise` : la page demandée d'un bouton. Le défilement part de l'ancienne, qui ne doit pas reprendre la main.
        let i = depart, vise = -1;
        const dire = () => { boite.querySelector('[data-nom]').textContent = nomDe(liste[i]); boite.querySelector('[data-rang]').textContent = `${i + 1} sur ${liste.length}`; boite.querySelectorAll('.couv-cote').forEach((b) => { /** @type {HTMLButtonElement} */ (b).disabled = !liste[i + Number(b.dataset.pas)]; }); };
        const aller = (n, doux = true) => {
            i = vise = Math.max(0, Math.min(liste.length - 1, n));
            piste.scrollTo({ left: i * piste.clientWidth, behavior: doux && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
            dire();
        };
        const reduire = () => pages.forEach((p) => p.classList.remove('grand'));
        piste.addEventListener('scroll', () => {
            const n = Math.round(piste.scrollLeft / Math.max(1, piste.clientWidth));
            if (Math.abs(piste.scrollLeft - n * piste.clientWidth) >= 4) return;
            if (n === vise) vise = -1;
            else if (vise < 0 && n !== i) { i = n; reduire(); dire(); }
        }, { passive: true });
        for (const g of ['pointerdown', 'wheel']) piste.addEventListener(g, () => { vise = -1; }, { passive: true });
        boite.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); reduire(); aller(i + (e.key === 'ArrowRight' ? 1 : -1)); }
        });
        boite.querySelectorAll('.couv-cote').forEach((b) => b.addEventListener('click', () => { reduire(); aller(i + Number(b.dataset.pas)); piste.focus({ preventScroll: true }); }));
        // Un toucher agrandit autour du doigt ; un autre revient.
        piste.addEventListener('click', (e) => {
            const p = /** @type {HTMLElement} */ (e.target).closest('.couv-page'); if (!p) return;
            const r = p.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
            if (p.classList.toggle('grand')) p.scrollTo(x * (p.scrollWidth - p.clientWidth), y * (p.scrollHeight - p.clientHeight));
        });
        boite.querySelector('[data-fermer]').addEventListener('click', () => fermer());
        boite.querySelector('[data-choisir]')?.addEventListener('click', async (e) => {
            const b = /** @type {HTMLButtonElement} */ (e.currentTarget);
            b.disabled = true;
            try { await choisir(liste[i].url); fermer(); } catch (err) { b.disabled = false; MH.toastErreur(err); }
        });
        aller(depart, false);
        piste.focus({ preventScroll: true });
    }

    function peindre(bloc, reponse, o) {
        const { langues, langue } = langueDe(reponse.couvertures, o.langue || 'fr');
        bloc.innerHTML = MH.html`<div class="chapters-block-header"><h2 class="chapters-block-title">Couvertures des tomes</h2>
                ${langues.length > 1 ? MH.html`<div class="couv-langues" role="group" aria-label="Langue des couvertures">${langues.map((l) => MH.html`<button type="button" data-langue="${l}">${nomLangue(l)}</button>`)}</div>` : ''}</div>
            <div class="couv-rangee"></div>
            <p class="edition-note">Images de <a class="link-orange" href="${reponse.site}" target="_blank" rel="noopener noreferrer">MangaDex</a>.</p>`;
        const rangee = bloc.querySelector('.couv-rangee');
        let liste = [];
        const poser = (l) => {
            liste = reponse.couvertures.filter((c) => c.langue === l);
            bloc.querySelectorAll('[data-langue]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.langue === l)));
            rangee.innerHTML = MH.html`${liste.map((c, i) => MH.html`<button type="button" class="couv" data-i="${i}"><img src="${image(c.vignette)}" alt="" loading="lazy" data-repli="${MH.placeholderCover(c.url)}"><span>${nomDe(c)}</span></button>`)}`;
            rangee.scrollLeft = 0;
        };
        bloc.addEventListener('click', (e) => {
            const l = e.target.closest('[data-langue]'), c = e.target.closest('.couv');
            if (l) poser(l.dataset.langue);
            else if (c) voir(liste, Number(c.dataset.i), o);
        });
        poser(langue);
    }

    /** @param {{ bloc: HTMLElement|null, manga: any, source: string, langue?: string, choisir: () => ((url: string) => Promise<void>)|null }} o */
    function monter(o) {
        const { bloc, manga, source } = o;
        if (!bloc) return;
        const chercher = async (demande) => {
            if (demande) bloc.querySelector('button').disabled = true;
            let r = null;
            try { r = await window.API.ficheCouvertures({ source, id: manga.id, titre: manga.title }); }
            catch (e) { if (demande) { bloc.querySelector('button').disabled = false; MH.toast('MangaDex ne répond pas pour le moment.'); } return; }
            if (!bloc.isConnected) return;
            if (r?.couvertures?.length) { bloc.hidden = false; peindre(bloc, r, o); }
            else if (demande) bloc.innerHTML = MH.html`<h2 class="chapters-block-title">Couvertures des tomes</h2><p class="edition-note" role="status">MangaDex n’a aucune couverture pour ce titre exact.</p>`;
        };
        if (source === 'mangadex') { chercher(false); return; }
        bloc.hidden = false;
        bloc.innerHTML = MH.html`<div class="chapters-block-header"><h2 class="chapters-block-title">Couvertures des tomes</h2><button type="button" class="btn btn-secondary btn-sm">Les chercher</button></div>
            <p class="edition-note">Le titre de la série sera envoyé à MangaDex.</p>`;
        bloc.querySelector('button').addEventListener('click', () => chercher(true));
    }

    window.MHCouvertures = { monter, langueDe };
})();
