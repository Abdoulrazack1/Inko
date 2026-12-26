// ============================================================
// anilist-seul.js — tendances, séries proches, illustrations et tomes, sans PC
// ------------------------------------------------------------
// Avec un PC, c'est lui qui demande à AniList, MangaDex et MangaUpdates
// (server/lib/tendances.js, parcours.js, couvertures-tomes.js, edition.js,
// fiches-proposees.js).
// Seul, le téléphone le fait lui-même et rend EXACTEMENT les mêmes formes : les
// pages ne voient pas la différence. Les deux côtés sont comparés par
// server/test/anilist-seul.test.js.
//
// Rien de la bibliothèque ne part, sauf le titre de la fiche ouverte. Les
// réponses se gardent le temps de la visite : AniList accepte trente demandes
// par minute, et une fiche rouverte n'a rien à redemander.
// ============================================================
(function () {
    'use strict';
    const ANILIST = 'https://graphql.anilist.co', IMAGES = 'https://s4.anilist.co/';
    const HEURE = 3600 * 1000, RESERVE = 'inko_fiches_', DELAI = 15000;

    const texte = (t) => String(t || '').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim().slice(0, 200);

    // ── Demander ───────────────────────────────────────────
    const enPanne = (qui, statut) => Object.assign(new Error(statut === 429
        ? `${qui} limite les demandes. Réessaie dans une minute.` : `${qui} ne répond pas pour le moment.`), { status: statut || 502, network: true });

    /** Une réponse JSON, par le code natif quand il est là (un navigateur refuserait MangaUpdates). */
    async function demander(qui, url, corps) {
        // CNF-08 : en mode strict, le téléphone ne contacte personne lui-même.
        if (window.MH?.modeStrict?.()) throw Object.assign(new Error('Mode strict : sans PC, ce téléphone ne contacte pas ce service.'), { code: 'MODE_STRICT' });
        const Http = window.Capacitor?.Plugins?.CapacitorHttp, headers = { Accept: 'application/json', ...(corps ? { 'Content-Type': 'application/json' } : {}) };
        const coupure = new AbortController(), minuterie = setTimeout(() => coupure.abort(), DELAI);
        let statut = 0, data = null;
        try {
            if (Http) {
                const r = await Http.request({ url, method: corps ? 'POST' : 'GET', headers, data: corps, connectTimeout: DELAI, readTimeout: DELAI });
                statut = r.status;
                data = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
            } else {
                const r = await fetch(url, { method: corps ? 'POST' : 'GET', headers, body: corps && JSON.stringify(corps), signal: coupure.signal });
                statut = r.status;
                data = await r.json();
            }
        } catch (e) { throw enPanne(qui, statut); } finally { clearTimeout(minuterie); }
        if (statut === 404) return null;
        if (statut >= 400 || !data) throw enPanne(qui, statut);
        return data;
    }
    async function anilist(query, variables) {
        const r = await demander('AniList', ANILIST, { query, variables });
        if (!r || !r.data) throw enPanne('AniList');
        return r.data;
    }

    // ── Garder ─────────────────────────────────────────────
    const enCours = new Map();
    /** Une seule demande à la fois par clé ; une panne ne se garde pas. */
    function memo(cle, duree, faire) {
        try {
            const g = JSON.parse(sessionStorage.getItem(RESERVE + cle) || 'null');
            if (g && g.fin > Date.now()) return Promise.resolve(g.v);
        } catch (e) { /* réserve illisible : on redemande */ }
        if (enCours.has(cle)) return enCours.get(cle);
        const p = faire().then((v) => {
            const texte = JSON.stringify({ fin: Date.now() + duree, v });
            try { sessionStorage.setItem(RESERVE + cle, texte); } catch (e) {
                // Pleine : on vide la nôtre, le reste de l'application n'y perd rien.
                try { Object.keys(sessionStorage).filter((k) => k.startsWith(RESERVE)).forEach((k) => sessionStorage.removeItem(k)); } catch (_) { /* rien à faire */ }
            }
            return v;
        }).finally(() => enCours.delete(cle));
        enCours.set(cle, p);
        return p;
    }

    // ── AniList : une œuvre, réduite à ce que la page montre ──
    const brut = (t, max) => texte(String(t || '').split('<').map((bout, i) => (i ? bout.slice(bout.indexOf('>') + 1) : bout)).join('')).slice(0, max);
    const deux = (n) => String(n).padStart(2, '0');
    const jour = (d) => (d && d.year && d.month && d.day ? `${d.year}-${deux(d.month)}-${deux(d.day)}` : null);
    const image = (c) => { const u = c && (c.extraLarge || c.large); return typeof u === 'string' && u.startsWith(IMAGES) ? u : null; };
    function oeuvre(m) {
        const t = m.title || {};
        const titres = [...new Set([t.english, t.romaji, t.native, ...(m.synonyms || [])].map((x) => brut(x, 200)).filter(Boolean))].slice(0, 12);
        return {
            id: Number(m.id), titre: titres[0] || '', titres, couverture: image(m.coverImage),
            annee: (m.startDate && m.startDate.year) || null, debut: jour(m.startDate),
            note: Number(m.averageScore) > 0 ? Math.round(m.averageScore) / 10 : null, chapitres: m.chapters || null,
            genres: (m.genres || []).map((g) => brut(g, 40)).slice(0, 3), roman: m.format === 'NOVEL', termine: m.status === 'FINISHED',
            adulte: Boolean(m.isAdult),
        };
    }

    // ── Tendances (DEC-10) ─────────────────────────────────
    const SAISONS = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
    const GENRES = { manga: ', countryOfOrigin: "JP", format_not: NOVEL', manhwa: ', countryOfOrigin: "KR", format_not: NOVEL', manhua: ', countryOfOrigin: "CN", format_not: NOVEL', roman: ', format: NOVEL' };
    const NOUVEAU_JOURS = 180;
    const CHAMPS = 'id siteUrl isAdult format status chapters averageScore genres title { romaji english native } synonyms startDate { year month day } coverImage { extraLarge large }';
    const REQUETE_SAISON = `query ($saison: MediaSeason, $annee: Int) { Page(perPage: 50) { media(type: ANIME, season: $saison, seasonYear: $annee, isAdult: false, sort: POPULARITY_DESC) {
        id format startDate { year month day } nextAiringEpisode { episode airingAt } relations { edges { relationType(version: 2) node { type ${CHAMPS} } } } } } }`;
    const requeteListe = (o) => `query ($depuis: FuzzyDateInt) {
        montent: Page(perPage: 20) { media(type: MANGA, sort: TRENDING_DESC, isAdult: false${o}) { ${CHAMPS} } }
        nouvelles: Page(perPage: 24) { media(type: MANGA, sort: POPULARITY_DESC, startDate_greater: $depuis, isAdult: false${o}) { ${CHAMPS} } } }`;

    /** L'original de chaque anime, une seule fois. */
    function adaptations(animes) {
        const vues = new Map();
        for (const a of animes || []) {
            const liens = ((a.relations || {}).edges || []).filter((e) => e && e.node && e.node.type === 'MANGA');
            const e = liens.find((x) => x.relationType === 'SOURCE') || liens.find((x) => x.relationType === 'ADAPTATION');
            if (!e || vues.has(e.node.id)) continue;
            const p = a.nextAiringEpisode;
            vues.set(e.node.id, { ...oeuvre(e.node), anime: { debut: jour(a.startDate), episode: p ? p.episode : null, le: p ? new Date(p.airingAt * 1000).toISOString() : null, film: a.format === 'MOVIE' } });
        }
        return [...vues.values()].filter((o) => o.titre);
    }
    function tendances(q) {
        const genre = Object.prototype.hasOwnProperty.call(GENRES, String(q.get('genre'))) ? q.get('genre') : '';
        return memo('listes:' + genre, 6 * HEURE, async () => {
            const depuis = Number(new Date(Date.now() - NOUVEAU_JOURS * 864e5).toISOString().slice(0, 10).replace(/-/g, ''));
            const r = await anilist(requeteListe(GENRES[genre] || ''), { depuis });
            const lire = (p) => ((p || {}).media || []).map(oeuvre).filter((o) => o.titre);
            return { montent: lire(r.montent), nouvelles: lire(r.nouvelles) };
        });
    }
    function saison(q) {
        const ici = new Date(), nom = SAISONS.includes(q.get('saison')) ? q.get('saison') : SAISONS[Math.floor(ici.getUTCMonth() / 3)];
        const annee = /^\d{4}$/.test(q.get('annee') || '') ? Number(q.get('annee')) : ici.getUTCFullYear();
        if (annee < 1990 || annee > ici.getUTCFullYear() + 2) return Promise.reject(Object.assign(new Error('Année hors du calendrier.'), { status: 400 }));
        return memo(`saison:${nom}:${annee}`, 6 * HEURE, async () => ({ saison: nom, annee, oeuvres: adaptations(((await anilist(REQUETE_SAISON, { saison: nom, annee })).Page || {}).media) }));
    }

    // ── La fiche : illustration et séries proches, en une seule demande ──
    const REQUETE_FICHE = `query ($s: String) { Media(search: $s, type: MANGA, sort: SEARCH_MATCH) { id title { romaji english } bannerImage coverImage { extraLarge large }
        recommendations(sort: RATING_DESC, perPage: 14) { nodes { mediaRecommendation { id isAdult title { romaji english } coverImage { large extraLarge } } } } } }`;
    const RIEN = { art: { banner: null, cover: null, title: null }, proches: [] };
    function fiche(titre) {
        const t = String(titre || '').trim();
        if (!t) return Promise.resolve(RIEN);
        return memo('fiche:' + t.toLowerCase(), 24 * HEURE, async () => {
            // AniList répond « 404 » quand aucune œuvre ne porte ce titre.
            const r = await demander('AniList', ANILIST, { query: REQUETE_FICHE, variables: { s: t } }), m = r && r.data && r.data.Media;
            if (!m) return RIEN;
            const c = m.coverImage || {}, nom = m.title || {};
            return {
                art: { id: m.id || null, banner: m.bannerImage || null, cover: c.extraLarge || c.large || null, title: nom.romaji || nom.english || null },
                proches: ((m.recommendations || {}).nodes || []).map((n) => n.mediaRecommendation).filter(Boolean).map((x) => ({
                    id: x.id, title: (x.title || {}).romaji || (x.title || {}).english || '', titres: [(x.title || {}).romaji, (x.title || {}).english].filter(Boolean),
                    cover: (x.coverImage || {}).large || (x.coverImage || {}).extraLarge || null, contentRating: x.isAdult ? 'adult' : null,
                })).filter((x) => x.title),
            };
        });
    }

    // ── Les couvertures d'un parcours de lecture (DEC-13) ──
    function parcours(id) {
        return memo('parcours:' + id, 24 * HEURE, async () => {
            const p = (await (await fetch('assets/parcours.json')).json()).find((x) => x.id === id);
            if (!p) throw Object.assign(new Error('Parcours inconnu'), { status: 404 });
            const variables = {}, types = [], corps = [], out = {};
            p.oeuvres.forEach((o, i) => {
                variables['q' + i] = o.q || o.titre;
                types.push(`$q${i}: String`);
                corps.push(`o${i}: Page(perPage: 1) { media(type: MANGA, search: $q${i}, ${o.roman ? 'format: NOVEL' : 'format_not: NOVEL'}, startDate_greater: ${o.an - 2}1231, startDate_lesser: ${o.an + 2}0101, sort: POPULARITY_DESC) { coverImage { extraLarge large } } }`);
            });
            const r = await anilist(`query (${types.join(', ')}) { ${corps.join(' ')} }`, variables);
            p.oeuvres.forEach((o, i) => {
                const u = image((((r['o' + i] || {}).media || [])[0] || {}).coverImage);
                if (u) out[o.cle] = u;
            });
            return { couvertures: out };
        });
    }

    // ── MangaDex : la couverture de chaque tome (FIC-12) ───
    const DEX = 'https://api.mangadex.org', DEX_IMAGES = 'https://uploads.mangadex.org/covers', PAGES = 4, PAR_PAGE = 100;
    const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i, FICHIER = /^[\w-]{1,80}\.(?:jpe?g|png|webp|gif)$/i;
    const norme = (t) => texte(t).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    function ranger(id, lignes) {
        const vues = new Map();
        for (const { attributes: a } of lignes) {
            if (!a || !FICHIER.test(a.fileName || '')) continue;
            const tome = a.volume == null || a.volume === '' ? null : String(a.volume).slice(0, 12);
            const langue = /^[a-z]{2,3}(?:-[a-z]{2,4})?$/i.test(a.locale || '') ? a.locale.toLowerCase() : 'ja';
            const url = `${DEX_IMAGES}/${id}/${a.fileName}`;
            vues.set(tome === null ? url : `${langue} ${tome}`, { tome, langue, url, vignette: `${url}.512.jpg` });
        }
        const rang = (t) => (t === null ? Infinity : Number.isFinite(parseFloat(t)) ? parseFloat(t) : 1e6);
        return [...vues.values()].sort((a, b) => rang(a.tome) - rang(b.tome) || a.langue.localeCompare(b.langue));
    }
    function tomes(q) {
        const id = q.get('source') === 'mangadex' && UUID.test(q.get('id') || '') ? q.get('id').toLowerCase() : null, titre = String(q.get('titre') || '').trim(), voulu = norme(titre);
        if (!id && !titre) return Promise.reject(Object.assign(new Error('titre requis'), { status: 400 }));
        return memo('tomes:' + (id || voulu), 24 * HEURE, async () => {
            let de = id;
            if (!de && voulu) {
                const r = await demander('MangaDex', `${DEX}/manga?${new URLSearchParams({ title: titre.slice(0, 200), limit: '10' })}`);
                const m = ((r && r.data) || []).find((x) => x && UUID.test(x.id) && x.attributes
                    && [x.attributes.title, ...(x.attributes.altTitles || [])].some((t) => Object.values(t || {}).some((v) => norme(v) === voulu)));
                de = m ? m.id : null;
            }
            const lignes = [];
            for (let p = 0; de && p < PAGES; p++) {
                const r = await demander('MangaDex', `${DEX}/cover?${new URLSearchParams({ 'manga[]': de, limit: String(PAR_PAGE), offset: String(p * PAR_PAGE), 'order[createdAt]': 'asc' })}`);
                const page = (r && r.data) || [];
                lignes.push(...page);
                if (page.length < PAR_PAGE) break;
            }
            return { couvertures: de ? ranger(de, lignes) : [], site: de ? `https://mangadex.org/title/${de}` : null };
        });
    }

    // ── MangaUpdates : titres, auteurs, éditeurs (FIC-11) ──
    const MU = 'https://api.mangaupdates.com/v1', ESSAIS = 3;
    const uniques = (l) => [...new Map(l.map(texte).filter(Boolean).map((x) => [norme(x), x])).values()];
    function lireEdition(s) {
        const noms = (l, type) => uniques((l || []).filter((x) => x && (!type || x.type === type)).map((x) => x.name || x.publication_name || x.publisher_name));
        return {
            titres: uniques([s.title, ...(s.associated || []).map((a) => a && a.title)]).slice(0, 30),
            auteurs: noms(s.authors, 'Author'), dessinateurs: noms(s.authors, 'Artist'),
            editeurs: noms(s.publishers, 'Original'), editeursTraduits: noms(s.publishers, 'English'), magazines: noms(s.publications),
            site: /^https:\/\/www\.mangaupdates\.com\//.test(s.url || '') ? s.url : null,
        };
    }
    function edition(q) {
        const titre = String(q.get('titre') || '').trim(), voulu = norme(titre);
        if (!voulu) return Promise.resolve({ fiche: null });
        return memo('edition:' + voulu, 24 * HEURE, async () => {
            const r = await demander('MangaUpdates', MU + '/series/search', { search: titre.slice(0, 200), perpage: 5 });
            const candidats = ((r && r.results) || []).filter((x) => x && x.record && x.record.series_id)
                .sort((a, b) => Number(norme(b.hit_title) === voulu) - Number(norme(a.hit_title) === voulu)).slice(0, ESSAIS);
            for (const c of candidats) {
                const s = await demander('MangaUpdates', `${MU}/series/${encodeURIComponent(c.record.series_id)}`), f = s && lireEdition(s);
                if (f && f.titres.some((t) => norme(t) === voulu)) return { fiche: f };
            }
            return { fiche: null };
        });
    }

    // ── Trouver la fiche d'un livre importé (FMT-09) ──────
    const requete = async (o, nom) => {
        const r = await demander(nom, o.url + (o.params ? '?' + new URLSearchParams(o.params) : ''), o.corps);
        if (!r && !o.absentNul) throw enPanne(nom);
        return r;
    };
    async function propositions(q) {
        const titre = String(q.get('titre') || '').trim().slice(0, 200), livre = q.get('livre') === '1', S = window.MH.fichesServices;
        if (window.MH.modeStrict?.()) await demander('AniList', ANILIST);   // dit pourquoi rien ne part
        const r = await S.chercher(titre, livre, requete);
        if (r.muets.length === Object.keys(S.SERVICES).length) throw Object.assign(new Error('Aucun des trois services ne répond pour le moment.'), { status: 502, network: true });
        return r;
    }
    async function detailFiche(q) {
        const s = window.MH.fichesServices.SERVICES[String(q.get('service'))], fiche = s && s.detail && await s.detail(String(q.get('id') || ''), requete);
        if (!fiche) throw Object.assign(new Error('Fiche introuvable'), { status: 404 });
        return { fiche };
    }

    /** @returns {Promise<any>|undefined} rien quand l'adresse n'est pas de ce ressort */
    function repondre(chemin, q) {
        const p = /^\/parcours\/([\w-]+)\/couvertures$/.exec(chemin);
        if (p) return parcours(p[1]);
        switch (chemin) {
        case '/tendances': return tendances(q);
        case '/tendances/saison': return saison(q);
        case '/artwork': return fiche(q.get('title')).then((f) => f.art, () => RIEN.art);
        case '/anilist/similar': return fiche(q.get('title')).then((f) => ({ items: f.proches }), () => ({ items: [] }));
        case '/fiche/couvertures': return tomes(q);
        case '/fiche/edition': return edition(q);
        case '/fiche/propositions': return window.MH.charger('assets/js/fiches-services.js').then(() => propositions(q));
        case '/fiche/propositions/detail': return window.MH.charger('assets/js/fiches-services.js').then(() => detailFiche(q));
        default: return undefined;
        }
    }

    window.InkoAnilistSeul = { repondre, _calculs: { oeuvre, adaptations, ranger, lireEdition } };
})();
