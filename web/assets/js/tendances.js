// ============================================================
// tendances.js — ce qui arrive en anime, ce qui monte, ce qui commence (DEC-10)
// ------------------------------------------------------------
// La page montre des œuvres à LIRE : pour un anime de la saison, le manga ou le
// roman dont il est tiré. Une série déjà suivie ouvre sa fiche ; les autres
// ouvrent une recherche dans les sources de la personne. Les classements
// viennent d'AniList, par le hub (server/lib/tendances.js) ou, sans lui, par
// le téléphone (anilist-seul.js) ; les nouveautés par
// source viennent des sources elles-mêmes.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    const $ = (id) => document.getElementById(id);
    const SAISONS = [['WINTER', 'Hiver'], ['SPRING', 'Printemps'], ['SUMMER', 'Été'], ['FALL', 'Automne']];
    const GENRES = [['', 'Tout'], ['manga', 'Mangas'], ['manhwa', 'Manhwas'], ['manhua', 'Manhuas'], ['roman', 'Romans']];
    const TELEPHONE = window.matchMedia('(max-width: 560px)').matches, VISIBLES = TELEPHONE ? 6 : 12, SUITE = 6, JOUR = 864e5;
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
    const faits = (o) => [o.genres.slice(0, 2).map(window.MHGenres.nom).join(', '), o.note ? `${o.note.toLocaleString(MH.locale(), { maximumFractionDigits: 1 })} / 10` : ''].filter(Boolean).join(' · ');

    // ── AniList ne répond pas ──
    // Le classement, les séries qui commencent et la saison viennent du même
    // site : quand tout manque, une seule carte le dit, et la page passe tout
    // de suite à ce qui marche sans lui (les sources, les parcours).
    const pannes = { listes: null, saison: null };
    const section = (id) => /** @type {HTMLElement} */ ($(id).closest('section'));
    function noterPanne(partie, erreur) {
        pannes[partie] = erreur;
        const tout = !!(pannes.listes && pannes.saison), zone = $('tdPanne'), etait = !zone.hidden;
        zone.hidden = !tout;
        $('tdGenres').hidden = tout;
        section('tdMonte').hidden = section('tdAnime').hidden = tout;
        if (!tout) { zone.innerHTML = ''; return; }
        if (etait) return;
        const coupe = navigator.onLine === false;
        const recommencer = () => { noterPanne('listes', null); noterPanne('saison', null); peindreListes(); peindreSaison(); };
        // Le PC éteint ou en panne n'est pas AniList : la phrase commune le dit.
        if (!coupe && !/AniList/.test(erreur.message || '')) { MH.poserEtatErreur(zone, erreur, { onRetry: recommencer }); return; }
        const el = MH.poserEtatVide(zone, {
            signe: ['黙', 285], titre: coupe ? 'Pas de réseau' : 'AniList ne répond pas',
            texte: coupe ? 'Les tendances viennent d’internet. Tes chapitres téléchargés se lisent sans.' : 'Le classement et la saison viennent de ce site. Ce n’est pas ta connexion.',
            actions: [{ libelle: 'Réessayer', onClick: recommencer },
                coupe ? { libelle: 'Mes téléchargements', href: 'downloads.html' } : { libelle: 'Ouvrir le catalogue', href: 'catalogue.html' }],
        });
        el.setAttribute('role', 'alert');
    }

    // ── Une saison ──
    let saison = saisonDuJour(), tourSaison = 0;
    async function peindreSaison() {
        const zone = $('tdAnime'), moi = ++tourSaison, ici = saisonDuJour();
        $('tdSaison').textContent = `${SAISONS[saison.rang][1]} ${saison.annee}`;
        /** @type {HTMLButtonElement} */ ($('tdApres')).disabled = saison.annee * 4 + saison.rang >= ici.annee * 4 + ici.rang + 1;
        zone.innerHTML = attente(6);
        let r;
        try { r = await window.API.tendancesSaison(SAISONS[saison.rang][0], saison.annee); }
        catch (e) { if (moi === tourSaison) { MH.poserEtatErreur(zone, e, { onRetry: peindreSaison, niveau: 3 }); noterPanne('saison', e); } return; }
        if (moi !== tourSaison) return;
        noterPanne('saison', null);
        const l = r.oeuvres;
        if (!l.length) { MH.poserEtatVide(zone, { signe: ['暦', 45], titre: 'Rien d’annoncé pour cette saison', niveau: 3 }); return; }
        const { jours, reste } = laSemaine(l);
        zone.innerHTML = jours ? MH.html`<h3 class="td-sous">Les épisodes de la semaine</h3>${semaine(jours)}${reste.length ? MH.html`<h3 class="td-sous">Le reste de la saison</h3>` : ''}<div class="td-reste"></div>`.toString() : '<div class="td-reste"></div>';
        if (jours) brancherSemaine(zone);
        suiteEnDeux(zone.querySelector('.td-reste'), reste, (o) => carte(o, quand(o.anime), 'quand'));
    }
    /** Une grille qui montre le début, et le reste d'un geste. */
    function suiteEnDeux(zone, l, dessiner, { classe = 'td-grille', n = VISIBLES, apres = () => {} } = {}) {
        const montrer = (tout) => {
            const suite = l.length - n;
            zone.innerHTML = MH.html`<ul class="${classe}">${(tout ? l : l.slice(0, n)).map(dessiner)}</ul>
                ${!tout && suite > 0 ? MH.html`<button type="button" class="btn btn-secondary td-plus">${suite > 1 ? `Voir les ${suite} autres` : 'Voir la dernière'}</button>` : ''}`.toString();
            zone.querySelector('.td-plus')?.addEventListener('click', () => {
                montrer(true);
                /** @type {HTMLElement} */ (zone.querySelectorAll('li > a')[n]).focus();
            });
            apres();
        };
        montrer(false);
    }

    // ── La semaine : ce qui passe chaque jour ──
    /**
     * Range par jour les épisodes des sept jours qui viennent. Sous quatre
     * épisodes, sept colonnes seraient presque vides : tout reste en grille.
     */
    function laSemaine(l, maintenant = new Date()) {
        const jours = Array.from({ length: 7 }, (_, i) => ({ date: new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate() + i), oeuvres: [] }));
        const fin = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate() + 7), reste = [];
        for (const o of l) {
            const d = o.anime.le ? new Date(o.anime.le) : null;
            if (d && d >= jours[0].date && d < fin) jours.filter((x) => x.date <= d).pop().oeuvres.push(o);
            else reste.push(o);
        }
        if (l.length - reste.length < 4) return { jours: null, reste: l };
        jours.forEach((j) => j.oeuvres.sort((a, b) => a.anime.le.localeCompare(b.anime.le)));
        return { jours, reste };
    }
    const PAR_JOUR = 4;
    const nomDuJour = (d, i) => { const n = date(d, { weekday: 'short' }); return i ? n[0].toUpperCase() + n.slice(1) : 'Auj.'; };
    /** « Ven. 4 » à l'écran, « vendredi 4 décembre » pour un lecteur d'écran. */
    const jourDit = (d, i) => MH.html`<span aria-hidden="true">${nomDuJour(d, i)}</span><b aria-hidden="true">${d.getDate()}</b><span class="a11y-invisible">${date(d, { weekday: 'long', day: 'numeric', month: 'long' })}</span>`;
    const episode = (o) => MH.html`<li><a class="td-ep" href="${lien(o)}">${couverture(o)}<span class="td-ep-dit"><b>${o.titre}</b><small>${o.anime.episode ? `Ép. ${o.anime.episode}` : o.anime.film ? 'Film' : 'Anime'} · ${date(new Date(o.anime.le), { hour: '2-digit', minute: '2-digit' })}</small></span></a></li>`;
    function semaine(jours) {
        const choisi = Math.max(0, jours.findIndex((j) => j.oeuvres.length));
        return MH.html`<div class="td-semaine">
            <div class="td-jours" role="group" aria-label="Jour">${jours.map((j, i) => MH.html`<button type="button" data-jour="${i}" aria-pressed="${String(i === choisi)}"${j.oeuvres.length ? '' : ' disabled'}>${jourDit(j.date, i)}</button>`)}</div>
            ${jours.map((j, i) => MH.html`<div class="td-jour${i === choisi ? ' choisi' : ''}${i ? '' : ' auj'}" data-jour="${i}">
                <h4>${jourDit(j.date, i)}</h4>
                ${j.oeuvres.length ? MH.html`<ul${j.oeuvres.length > PAR_JOUR ? MH.brut(' class="abrege"') : ''}>${j.oeuvres.map(episode)}</ul>` : MH.html`<p>Rien</p>`}
                ${j.oeuvres.length > PAR_JOUR ? MH.html`<button type="button" class="btn btn-ghost btn-sm td-encore">${j.oeuvres.length - PAR_JOUR} de plus</button>` : ''}
            </div>`)}
        </div>`;
    }
    function brancherSemaine(zone) {
        zone.querySelector('.td-semaine').addEventListener('click', (e) => {
            const b = /** @type {HTMLElement} */ (e.target).closest('button');
            if (!b) return;
            if (b.classList.contains('td-encore')) {
                const l = b.previousElementSibling;
                l.classList.remove('abrege');
                b.remove();
                /** @type {HTMLElement} */ (l.children[PAR_JOUR].firstElementChild).focus();
                return;
            }
            zone.querySelectorAll('.td-jours button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
            zone.querySelectorAll('.td-jour').forEach((x) => x.classList.toggle('choisi', /** @type {HTMLElement} */ (x).dataset.jour === b.dataset.jour));
        });
    }
    function changer(pas) {
        const n = saison.annee * 4 + saison.rang + pas;
        saison = { rang: n % 4, annee: Math.floor(n / 4) };
        peindreSaison();
    }

    // ── Ce qui monte, ce qui commence ──
    let genre = GENRES.some(([g]) => g && g === new URLSearchParams(location.search).get('genre')) ? new URLSearchParams(location.search).get('genre') : '', tourListes = 0;
    // La place de ce qui vient, tenue dès l'ouverture : rien ne descend ensuite.
    function reserver() {
        $('tdMonte').innerHTML = '<div class="td-podium" aria-hidden="true"><div class="td-une affiche"></div><div class="td-deux affiche"></div><div class="td-deux affiche"></div></div>';
        $('tdNeuf').innerHTML = attente(6, true);
        section('tdNeuf').hidden = false;
    }
    async function peindreListes() {
        const moi = ++tourListes, monte = $('tdMonte'), neuf = $('tdNeuf');
        $('tdGenres').innerHTML = MH.html`${GENRES.map(([g, nom]) => MH.html`<button type="button" data-genre="${g}" aria-pressed="${String(g === genre)}">${nom}</button>`)}`.toString();
        reserver();
        let r;
        try { r = await window.API.tendances(genre); }
        catch (e) { if (moi === tourListes) { MH.poserEtatErreur(monte, e, { onRetry: peindreListes, niveau: 3 }); section('tdNeuf').hidden = true; noterPanne('listes', e); } return; }
        if (moi !== tourListes) return;
        noterPanne('listes', null);
        const rien = (z, titre) => MH.poserEtatVide(z, { signe: ['熱', 20], titre, niveau: 3 });
        if (r.montent.length) {
            // UXD-105 : les trois premières sur un podium, chacune à la couleur de sa couverture ; les autres en liste.
            const image = (o) => (o.couverture ? MH.html`<img src="${MH.proxify(o.couverture)}" alt="" decoding="async" data-repli="${MH.placeholderCover(o.titre)}">` : '');
            const geste = (o) => MH.html`<span class="td-geste">${chezMoi(o) ? 'Ouvrir la fiche' : 'Chercher dans mes sources'}</span>`;
            const rang = (o, i) => MH.html`<li class="${i > 2 ? '' : i ? 'td-deux affiche' : 'td-une affiche'}">${i > 2 ? '' : MH.html`<span class="decor" aria-hidden="true">${image(o)}</span>`}<a class="td-rang" href="${lien(o)}"><span class="td-numero">${i + 1}</span>
                <span class="td-couv">${image(o)}</span>
                <span class="td-dit"><b>${o.titre}</b><small>${faits(o)}</small>${chezMoi(o) && i ? MH.html`<small>Dans ta bibliothèque</small>` : ''}${i ? '' : geste(o)}</span></a></li>`;
            const suite = r.montent.slice(3);
            monte.innerHTML = MH.html`<ol class="td-podium">${r.montent.slice(0, 3).map(rang)}</ol>
                ${suite.length ? MH.html`<ol class="td-rangs" start="4">${suite.slice(0, SUITE).map((o, i) => rang(o, i + 3))}</ol>` : ''}
                ${suite.length > SUITE ? MH.html`<button type="button" class="btn btn-secondary td-plus">Voir la suite du classement</button>` : ''}`.toString();
            monte.querySelectorAll('.affiche').forEach((z) => window.MHCouleur?.teinter(z, z.querySelector('.decor img')));
            monte.querySelector('.td-plus')?.addEventListener('click', (e) => {
                const l = monte.querySelector('.td-rangs');
                l.insertAdjacentHTML('beforeend', String(MH.html`${suite.slice(SUITE).map((o, i) => rang(o, i + 3 + SUITE))}`));
                /** @type {HTMLElement} */ (e.currentTarget).remove();
                /** @type {HTMLElement} */ (l.children[SUITE].querySelector('a')).focus();
            });
        } else rien(monte, 'Rien ne monte ici en ce moment');
        const neuves = r.nouvelles.filter((o) => !r.montent.slice(0, 3 + SUITE).some((x) => x.id === o.id)).slice(0, 12);
        if (neuves.length) {
            suiteEnDeux(neuf, neuves, (o) => MH.html`<li><a class="td-neuve affiche" href="${lien(o)}"><span class="td-dit"><b>${o.titre}</b><small>${o.genres.slice(0, 2).map(window.MHGenres.nom).join(', ')}</small>${o.debut ? MH.html`<small>${`Depuis ${date(new Date(o.debut + 'T12:00:00'), { month: 'long', year: 'numeric' })}`}</small>` : ''}</span>${couverture(o)}</a></li>`,
                { classe: 'td-neuves', n: TELEPHONE ? 12 : 6, apres: () => neuf.querySelectorAll('.td-neuve').forEach((z) => window.MHCouleur?.teinter(z, z.querySelector('img'))) });
        }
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
        if (!l.length) { MH.poserEtatVide(zone, { signe: ['源', 200], titre: 'Cette source n’annonce rien de neuf', niveau: 3 }); return; }
        zone.innerHTML = MH.html`<ul class="td-grille rail">${l.map((o) => carte(o, o.sous))}</ul>`.toString();
    }

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('catalogue');
        await (window.API?.ready || Promise.resolve());
        const API = window.API;
        if (!API.isLoggedIn()) { $('tdVide').innerHTML = MH.guestNotice(); return; }
        reserver();
        $('tdAnime').innerHTML = attente(6);
        $('tdPage').hidden = false;
        $('tdGenres').hidden = false;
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
        const saisonPeinte = peindreSaison();
        // Un site lent ne retient pas la suite plus d'un instant après le classement.
        peindreListes().then(() => Promise.race([saisonPeinte, new Promise((ok) => { setTimeout(ok, 1500); })]))
            .finally(() => $('tdPage').classList.remove('attend'));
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

    window.MHTendances = { saisonDuJour, quand, laSemaine };
})();
