// ============================================================
// auteur.js — la page d'un auteur (DEC-03)
// ------------------------------------------------------------
// « Du même auteur » menait à une recherche par titre sur le nom : on y
// trouvait surtout des œuvres dont le TITRE contenait le nom. Ici, chaque
// source cherche le nom, et seules restent les œuvres dont un auteur est
// bien celui-là. Une œuvre présente sur plusieurs sources n'a qu'une carte.
//
// Le nom se compare sans casse, accents ni ponctuation, et dans n'importe
// quel ordre : « Oda Eiichiro » et « Eiichirō Oda » sont la même personne.
// ============================================================
(function () {
    'use strict';

    const mots = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
        .replace(/[^a-z0-9Ѐ-ӿ぀-ヿ一-鿿가-힯]+/g, ' ').trim().split(' ').filter(Boolean);
    const cleMots = (t) => mots(t).sort().join(' ');

    function auteursDe(m) {
        const brut = [].concat(m.authors || [], m.author || [], m.artists || [], m.artist || []);
        return brut.map((a) => (typeof a === 'string' ? a : (a && (a.name || a.nom)) || '')).filter(Boolean);
    }
    /** `m` est-elle de cet auteur ? Un nom d'auteur peut en réunir plusieurs (« A, B »). */
    function memeAuteur(m, nom) {
        const cible = cleMots(nom);
        if (!cible) return false;
        // Le nom entier d'abord (« ODA, Eiichiro »), puis chaque nom d'une liste.
        return auteursDe(m).some((a) => cleMots(a) === cible || a.split(/\s*[,;&/]\s*|\s+et\s+|\s+and\s+/i).some((x) => cleMots(x) === cible));
    }

    const cleTitre = (t) => mots(t).join(' ');
    /** Une carte par œuvre, toutes sources réunies, de la plus récente à la plus ancienne. */
    function regrouper(groupes, nom) {
        const parTitre = new Map();
        for (const g of groupes || []) {
            for (const m of g.items || []) {
                if (!memeAuteur(m, nom)) continue;
                const k = cleTitre(m.title);
                if (!k) continue;
                if (!parTitre.has(k)) parTitre.set(k, { title: m.title, cover: m.cover || m.coverThumb || '', year: +m.year || null, status: m.status || null, sources: [] });
                const w = parTitre.get(k);
                if (!w.cover && (m.cover || m.coverThumb)) w.cover = m.cover || m.coverThumb;
                if (!w.year && +m.year) w.year = +m.year;
                if (!w.sources.some((s) => s.source === g.source)) w.sources.push({ source: g.source, sourceName: g.sourceName || g.source, id: m.id });
            }
        }
        return [...parTitre.values()].sort((a, b) => (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title));
    }

    window.MHAuteur = { memeAuteur, regrouper, auteursDe };
    if (!document.getElementById('auPage')) return;

    const STATUT = { ongoing: 'En cours', completed: 'Terminé', hiatus: 'En pause', cancelled: 'Annulé' };
    const nom = (new URLSearchParams(location.search).get('nom') || '').trim().slice(0, 120);
    const href = (s) => `serie.html?id=${encodeURIComponent(s.id)}&source=${encodeURIComponent(s.source)}`;

    function carte(w, fav) {
        const p = w.sources[0];
        const dans = w.sources.some((s) => fav.has(String(s.id)));
        const meta = [w.year, w.status && STATUT[w.status]].filter(Boolean).join(' · ');
        return MH.html`<div class="se-card au-carte">
            <a class="se-cover" href="${href(p)}" tabindex="-1" aria-hidden="true">
                <img src="${MH.brut(MH.cover(w.cover, MH.placeholderCover(p.id)))}" alt="" loading="lazy">
                ${dans && MH.html`<span class="se-lib-badge">Dans ta bibliothèque</span>`}
            </a>
            <div class="se-title"><a class="se-card-lien" href="${href(p)}">${w.title}</a></div>
            ${meta && MH.html`<div class="se-meta">${meta}</div>`}
            <div class="se-sources">${w.sources.map((s) => MH.html`<a class="se-src-chip" href="${href(s)}">${s.sourceName}</a>`)}</div>
        </div>`;
    }

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage?.('auteur');
        const titre = document.getElementById('auNom');
        const zone = document.getElementById('auListe');
        const etat = document.getElementById('auEtat');
        if (!nom) {
            titre.textContent = 'Auteur';
            zone.replaceChildren(MH.etatVide({ titre: 'Aucun auteur choisi', texte: 'Ouvre une série, puis « Du même auteur ».', actions: [{ libelle: 'Chercher une œuvre', href: 'recherche.html' }] }));
            zone.removeAttribute('aria-busy');
            return;
        }
        titre.textContent = nom;
        document.title = `Inko — ${nom}`;
        document.getElementById('auRecherche').href = 'recherche.html?q=' + encodeURIComponent(nom);

        let sources = [];
        try { sources = ((await API.sources.list()) || []).filter((s) => (s.capabilities || []).includes('search') && (!MH.isSourceEnabled || MH.isSourceEnabled(s.id))); } catch (e) { sources = []; }
        const groupes = [], echecs = [];
        let fav = new Set();
        try { await window.UserData?.ready?.(); fav = await MH.getFavSet(); } catch (e) { fav = new Set(); }
        const peindre = (fini) => {
            // Dans l’ordre des sources, pas dans l’ordre d’arrivée : le titre
            // retenu pour une œuvre ne dépend pas de la source la plus rapide.
            const oeuvres = regrouper(groupes.filter(Boolean), nom);
            etat.textContent = fini
                ? `${oeuvres.length} œuvre(s) sur ${sources.length - echecs.length} source(s)${echecs.length ? ` ; sans réponse : ${echecs.join(', ')}` : ''}.`
                : `${oeuvres.length} œuvre(s) pour l’instant, d’autres sources répondent encore…`;
            if (oeuvres.length) zone.innerHTML = MH.html`<div class="se-grid">${oeuvres.map((w) => carte(w, fav))}</div>`;
            else if (fini) zone.replaceChildren(MH.etatVide({ signe: ['筆', 326], titre: 'Aucune œuvre trouvée', texte: 'Tes sources ne connaissent pas d’œuvre signée de ce nom. Certaines ne cherchent que dans les titres.', actions: [{ libelle: 'Chercher ce nom dans les titres', href: 'recherche.html?q=' + encodeURIComponent(nom) }] }));
            if (fini) zone.removeAttribute('aria-busy');
        };
        await Promise.all(sources.map(async (s, i) => {
            try {
                const r = await API.mangas.searchFor(s.id, { q: nom, limit: 36 });
                // DEC-05 : les œuvres écartées et les genres masqués n'y reviennent pas.
                groupes[i] = { source: s.id, sourceName: s.name, items: MH.masquage ? MH.masquage.filtrer(r.results || [], s.id) : (r.results || []) };
            } catch (e) { echecs.push(s.name || s.id); }
            peindre(false);
        }));
        peindre(true);
        MH.contenuPret?.('auteur');
    });
})();
