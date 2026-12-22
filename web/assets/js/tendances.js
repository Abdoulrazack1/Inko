// ============================================================
// tendances.js — ce qui arrive en anime, ce qui monte, ce qui commence (DEC-10)
// ------------------------------------------------------------
// La page montre des œuvres à LIRE : pour un anime de la saison, le manga ou le
// roman dont il est tiré. Une série déjà suivie ouvre sa fiche ; les autres
// ouvrent une recherche dans les sources de la personne. Les classements
// viennent d'AniList par le hub (server/lib/tendances.js), les nouveautés par
// source viennent des sources elles-mêmes.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    const $ = (id) => document.getElementById(id);
    const SAISONS = [['WINTER', 'Hiver'], ['SPRING', 'Printemps'], ['SUMMER', 'Été'], ['FALL', 'Automne']];
    const GENRES = [['', 'Tout'], ['manga', 'Mangas'], ['manhwa', 'Manhwas'], ['manhua', 'Manhuas'], ['roman', 'Romans']];
    const VISIBLES = window.matchMedia('(max-width: 560px)').matches ? 6 : 12, JOUR = 864e5;
    const cle = (t) => String(t || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const date = (d, options) => new Intl.DateTimeFormat(MH.locale(), options).format(d);

    /** La saison à montrer d'abord : la prochaine dès qu'elle est à deux semaines. */
    function saisonDuJour(maintenant = new Date()) {
        const d = new Date(maintenant.getTime() + 14 * JOUR);
        return { rang: Math.floor(d.getMonth() / 3), annee: d.getFullYear() };
    }
    /** « Anime dès le 4 janvier », « Épisode 5 vendredi »… */
    function quand(a, maintenant = new Date()) {
        const nom = a.film ? 'Film' : 'Anime';
        if (a.le && a.episode > 1) {
            const d = new Date(a.le);
            return `Épisode ${a.episode} ${d.getTime() - maintenant.getTime() < 6 * JOUR ? date(d, { weekday: 'long' }) : `le ${date(d, { day: 'numeric', month: 'long' })}`}`;
        }
        const debut = a.le ? new Date(a.le) : a.debut ? new Date(a.debut + 'T12:00:00') : null;
        if (!debut) return `${nom} cette saison`;
        return debut > maintenant ? `${nom} dès le ${date(debut, { day: 'numeric', month: 'long' })}` : `${nom} déjà diffusé`;
    }

    let suivies = new Map();
    const chezMoi = (o) => (o.titres || [o.titre]).map((t) => suivies.get(cle(t))).find(Boolean);
    const lien = (o) => {
        if (o.href) return o.href;
        const f = chezMoi(o);
        return f ? `serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}` : `recherche.html?q=${encodeURIComponent(o.titre)}`;
    };
    const couverture = (o) => MH.html`<span class="td-couv">${o.couverture ? MH.html`<img src="${MH.proxify(o.couverture)}" alt="" loading="lazy" decoding="async" data-repli="${MH.placeholderCover(o.titre)}">` : ''}${chezMoi(o) ? MH.html`<span class="td-chez">Dans ta bibliothèque</span>` : ''}</span>`;
    const carte = (o, sous, classe = '') => MH.html`<li><a class="td-carte" href="${lien(o)}">${couverture(o)}<b>${o.titre}</b>${sous ? MH.html`<small class="${classe}">${sous}</small>` : ''}</a></li>`;
    const attente = (n, rail) => MH.html`<ul class="td-grille${rail ? ' rail' : ''}" aria-hidden="true">${Array.from({ length: n }, () => MH.html`<li><span class="td-couv skeleton"></span></li>`)}</ul>`.toString();
    const faits = (o) => [o.genres.slice(0, 2).join(', '), o.note ? `${o.note.toLocaleString(MH.locale(), { maximumFractionDigits: 1 })} / 10` : ''].filter(Boolean).join(' · ');

    // ── Une saison ──
    let saison = saisonDuJour(), tourSaison = 0;
    async function peindreSaison() {
        const zone = $('tdAnime'), moi = ++tourSaison, ici = saisonDuJour();
        $('tdSaison').textContent = `${SAISONS[saison.rang][1]} ${saison.annee}`;
        /** @type {HTMLButtonElement} */ ($('tdApres')).disabled = saison.annee * 4 + saison.rang >= ici.annee * 4 + ici.rang + 1;
        zone.innerHTML = attente(6);
        let r;
        try { r = await window.API.tendancesSaison(SAISONS[saison.rang][0], saison.annee); }
        catch (e) { if (moi === tourSaison) MH.poserEtatErreur(zone, e, { onRetry: peindreSaison, niveau: 3 }); return; }
        if (moi !== tourSaison) return;
        const l = r.oeuvres;
        if (!l.length) { MH.poserEtatVide(zone, { icone: 'calendar', titre: 'Rien d’annoncé pour cette saison', niveau: 3 }); return; }
        const montrer = (tout) => {
            const reste = l.length - VISIBLES;
            zone.innerHTML = MH.html`<ul class="td-grille">${(tout ? l : l.slice(0, VISIBLES)).map((o) => carte(o, quand(o.anime), 'quand'))}</ul>
                ${!tout && reste > 0 ? MH.html`<button type="button" class="btn btn-secondary td-plus">${reste > 1 ? `Voir les ${reste} autres` : 'Voir la dernière'}</button>` : ''}`.toString();
            zone.querySelector('.td-plus')?.addEventListener('click', () => {
                montrer(true);
                /** @type {HTMLElement} */ (zone.querySelectorAll('.td-carte')[VISIBLES]).focus();
            });
        };
        montrer(false);
    }
    function changer(pas) {
        const n = saison.annee * 4 + saison.rang + pas;
        saison = { rang: n % 4, annee: Math.floor(n / 4) };
        peindreSaison();
    }

    // ── Ce qui monte, ce qui commence ──
    let genre = GENRES.some(([g]) => g && g === new URLSearchParams(location.search).get('genre')) ? new URLSearchParams(location.search).get('genre') : '', tourListes = 0;
    async function peindreListes() {
        const moi = ++tourListes, monte = $('tdMonte'), neuf = $('tdNeuf');
        $('tdGenres').innerHTML = MH.html`${GENRES.map(([g, nom]) => MH.html`<button type="button" data-genre="${g}" aria-pressed="${String(g === genre)}">${nom}</button>`)}`.toString();
        monte.innerHTML = '<div class="td-une affiche" aria-hidden="true"><span class="decor"></span></div>';
        neuf.innerHTML = attente(6, true);
        let r;
        try { r = await window.API.tendances(genre); }
        catch (e) { if (moi === tourListes) { MH.poserEtatErreur(monte, e, { onRetry: peindreListes, niveau: 3 }); neuf.innerHTML = ''; } return; }
        if (moi !== tourListes) return;
        const rien = (z, titre) => MH.poserEtatVide(z, { icone: 'search', titre, niveau: 3 });
        if (r.montent.length) {
            // UXD-87 : la première en affiche, dans le décor de sa couverture ; les neuf autres à la suite.
            const image = (o) => (o.couverture ? MH.html`<img src="${MH.proxify(o.couverture)}" alt="" decoding="async" data-repli="${MH.placeholderCover(o.titre)}">` : '');
            const rang = (o, i) => MH.html`<li class="${i ? '' : 'td-une affiche'}">${i ? '' : MH.html`<span class="decor" aria-hidden="true">${image(o)}</span>`}<a class="td-rang" href="${lien(o)}"><span class="td-numero">${i + 1}</span>
                <span class="td-couv">${image(o)}</span>
                <span class="td-dit"><b>${o.titre}</b><small>${faits(o)}</small>${chezMoi(o) ? MH.html`<small>Dans ta bibliothèque</small>` : ''}</span></a></li>`;
            monte.innerHTML = MH.html`<ol class="td-rangs">${r.montent.slice(0, 10).map(rang)}</ol>`.toString();
            const une = monte.querySelector('.td-une');
            window.MHCouleur?.teinter(une, une.querySelector('.decor img'));
        } else rien(monte, 'Rien ne monte ici en ce moment');
        const neuves = r.nouvelles.filter((o) => !r.montent.slice(0, 10).some((x) => x.id === o.id)).slice(0, 12);
        if (neuves.length) neuf.innerHTML = MH.html`<ul class="td-grille rail">${neuves.map((o) => carte(o, o.debut ? MH.html`Depuis ${date(new Date(o.debut + 'T12:00:00'), { month: 'long', year: 'numeric' })}` : ''))}</ul>`.toString();
        else rien(neuf, 'Aucune nouvelle série');
    }

    // ── Les nouveautés de chaque source ──
    let source = '', tourSource = 0;
    async function peindreSource(sources) {
        const zone = $('tdSource'), moi = ++tourSource;
        $('tdSourceChoix').innerHTML = MH.html`${sources.map((s) => MH.html`<button type="button" data-source="${s.id}" aria-pressed="${String(s.id === source)}">${s.name}</button>`)}`.toString();
        zone.innerHTML = attente(6, true);
        let r;
        try { r = await window.API.mangas.searchFor(source, { sort: 'added', limit: 12 }); }
        catch (e) { if (moi === tourSource) MH.poserEtatErreur(zone, e, { onRetry: () => peindreSource(sources), niveau: 3 }); return; }
        if (moi !== tourSource) return;
        const l = (r.results || []).slice(0, 12).map((m) => ({ titre: m.title, titres: [m.title], couverture: m.cover || m.coverThumb, href: `serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(source)}`, sous: m.author || '' }));
        if (!l.length) { MH.poserEtatVide(zone, { icone: 'search', titre: 'Cette source n’annonce rien de neuf', niveau: 3 }); return; }
        zone.innerHTML = MH.html`<ul class="td-grille rail">${l.map((o) => carte(o, o.sous))}</ul>`.toString();
    }

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('catalogue');
        await (window.API?.ready || Promise.resolve());
        const API = window.API;
        if (!API.isLoggedIn()) { $('tdVide').innerHTML = MH.guestNotice(); return; }
        if (window.INKO_AUTONOME && !window.INKO_HUB) {
            MH.poserEtatVide($('tdVide'), { signe: ['熱', 45], titre: 'Les tendances passent par ton hub', texte: 'Relie ce téléphone à Inko sur ton ordinateur pour les voir.' });
            return;
        }
        $('tdPage').hidden = false;
        $('tdAvant').addEventListener('click', () => changer(-1));
        $('tdApres').addEventListener('click', () => changer(1));
        $('tdGenres').addEventListener('click', (e) => {
            const b = /** @type {HTMLElement} */ (e.target).closest('button');
            if (!b || b.dataset.genre === genre) return;
            genre = b.dataset.genre;
            history.replaceState(history.state, '', genre ? `?genre=${genre}` : location.pathname);
            peindreListes();
            /** @type {HTMLElement} */ ($('tdGenres').querySelector('[aria-pressed="true"]')).focus();
        });
        // Les couvertures n'attendent pas la bibliothèque plus d'un instant.
        const favs = await Promise.race([API.me.favorites().catch(() => []), new Promise((ok) => { setTimeout(() => ok([]), 1500); })]);
        suivies = new Map(favs.map((f) => [cle(f.title), f]));
        peindreSaison();
        peindreListes();
        try {
            // Seules les sources qui savent trier par date d'ajout ont quelque chose à dire ici.
            const sources = (await API.sources.list()).filter((s) => MH.isSourceEnabled(s.id) && (s.sorts || []).includes('added')).slice(0, 8);
            if (!sources.length) return;
            source = (sources.find((s) => s.id === API.sources.current) || sources[0]).id;
            $('tdSources').hidden = false;
            $('tdSourceChoix').addEventListener('click', (e) => {
                const b = /** @type {HTMLElement} */ (e.target).closest('button');
                if (!b || b.dataset.source === source) return;
                source = b.dataset.source;
                peindreSource(sources);
                /** @type {HTMLElement} */ ($('tdSourceChoix').querySelector('[aria-pressed="true"]')).focus();
            });
            peindreSource(sources);
        } catch (e) { MH.err?.('tendances.js', e); }
    });

    window.MHTendances = { saisonDuJour, quand };
})();
