// serie-secours.js — FIC-08 : la source ne répond plus, la série continue ailleurs
// ------------------------------------------------------------
// La fiche savait dire « cette source ne répond pas » et proposer une
// recherche : il restait à retrouver l'œuvre, puis le chapitre, puis à
// déménager la série à la main. Ici, les autres sources sont interrogées tout
// de suite, chacune dit si elle a LE chapitre où l'on s'est arrêté, et un geste
// y transporte la série avec sa progression. Ce geste s'annule depuis la
// nouvelle fiche, pendant sept jours.
// Titre exactement identique, ou rien : une autre œuvre serait pire qu'une panne.
(function () {
    'use strict';
    const MH = window.MH, API = window.API, MEMO = 'inko_bascule';
    const nombre = (x) => (x == null || x === '' || !Number.isFinite(parseFloat(x)) ? null : parseFloat(x));

    /** Ce qu'une source permet : le chapitre où reprendre, et jusqu'où elle va. Pure, testée. */
    function correspondance(chapitres, arret) {
        const l = (chapitres || []).filter((c) => nombre(c.chapter) !== null).sort((a, b) => nombre(a.chapter) - nombre(b.chapter));
        const n = nombre(arret);
        if (!l.length) return null;
        const exact = n === null ? null : l.find((c) => nombre(c.chapter) === n) || null;
        return { total: new Set(l.map((c) => nombre(c.chapter))).size, dernier: nombre(l[l.length - 1].chapter), exact, chapitre: exact || (n === null ? l[0] : l.find((c) => nombre(c.chapter) > n)) || null };
    }
    /** La meilleure d'abord : celle qui a le bon chapitre, puis celle qui va le plus loin. */
    const ranger = (l) => l.sort((a, b) => Number(!!b.c.exact) - Number(!!a.c.exact) || b.c.dernier - a.c.dernier);

    const memoire = new Map();   // d'un onglet de la fiche à l'autre, on ne redemande pas
    function chercher(o) {
        const k = JSON.stringify([o.titre, o.source, o.arret]);
        if (!memoire.has(k)) memoire.set(k, interroger(o).catch((e) => { memoire.delete(k); throw e; }));
        return memoire.get(k);
    }
    async function interroger({ titre, source, arret }) {
        await MH.charger('assets/js/source-secours.js');
        const { norm, candidates } = MH.sourceSecours;
        const roman = MH.isNovelSource(source), cible = norm(titre);
        const sources = (await API.sources.list()) || [];
        const liste = candidates(sources, source, { estRoman: (id) => MH.isNovelSource(id) !== roman, activee: (id) => MH.isSourceEnabled(id) });
        const trouves = await Promise.all(liste.map(async (s) => {
            try {
                const m = ((await API.mangas.searchFor(s.id, { q: titre, limit: 6 })).results || []).find((x) => norm(x.title) === cible);
                const r = m && await API.mangas.chaptersFor(s.id, m.id, {});
                const c = r && correspondance(r.results || r.chapters, arret);
                return c && { source: s.id, nom: s.name || s.id, id: m.id, titre: m.title, cover: m.cover || m.coverThumb || '', c };
            } catch (e) { return null; }   // muette aussi : simplement pas proposée
        }));
        return ranger(trouves.filter(Boolean));
    }

    async function connu(id) {
        let favs = [], prog = {};
        try { [favs, prog] = await Promise.all([API.me.favorites(), API.me.progress()]); } catch (e) { favs = window.Storage?.getCachedLibrary?.()?.favs || []; }
        return { fav: favs.find((f) => String(f.mangaId) === String(id)) || null, arret: prog?.[id]?.chapter ?? null };
    }
    async function silence(source) {
        try {
            const s = (await API.sources.health()).find((x) => x.id === source);
            return s?.okAt ? MH.html`<p class="sec-depuis">Dernière réponse le ${MH.date(s.okAt, 'jourHeure')}.</p>` : '';
        } catch (e) { return ''; }
    }

    const ligne = (t, arret, i, peutSuivre) => {
        const u = MH.unitLabel(t.source, { short: true });
        const dit = t.c.exact ? `${u} ${arret} disponible` : arret == null ? '' : t.c.chapitre ? `${u} ${arret} absent, reprend au ${nombre(t.c.chapitre.chapter)}` : `s’arrête au ${t.c.dernier}, avant ton ${u.toLowerCase()} ${arret}`;
        return MH.html`<li class="sec-ligne" data-i="${i}"><div class="sec-texte"><b>${t.nom}</b><span>${dit ? MH.html`<span${MH.brut(t.c.exact ? ' class="sec-bon"' : '')}>${dit}</span> · ` : ''}<span>${`${t.c.total} chapitre${t.c.total > 1 ? 's' : ''}`}</span></span></div>
            <div class="sec-gestes">${peutSuivre ? MH.html`<button type="button" class="btn ${i ? 'btn-secondary' : 'btn-primary'} btn-sm" data-suivre>Continuer ici</button>` : ''}
            ${t.c.chapitre ? MH.html`<a class="btn ${peutSuivre || i ? 'btn-ghost' : 'btn-primary'} btn-sm" href="${MH.readerHref(t.id, t.c.chapitre.id, t.source)}">${peutSuivre ? 'Lire seulement' : 'Lire'}</a>` : ''}</div></li>`;
    };

    /**
     * Pose les autres sources dans `hote`.
     * @param {HTMLElement} hote
     * @param {{ id: string, source: string, titre?: string, cover?: string }} o
     */
    async function proposer(hote, o) {
        const { fav, arret } = await connu(o.id);
        const titre = o.titre || fav?.title;
        if (!titre) return false;
        const bloc = document.createElement('section');
        bloc.className = 'sec';
        bloc.setAttribute('aria-labelledby', 'secTitre');
        hote.querySelector('.sec')?.remove();
        hote.append(bloc);
        if (hote.id === 'serieHero') {   // la fiche entière manque : ce que la bibliothèque sait de la série en tient lieu
            hote.classList.add('sec-hero');
            // Il y a une couverture à montrer : elle prend la place de l'œuvre d'art.
            const message = hote.querySelector('.mh-etat-vide');
            if (message) message.className = 'mh-etat-vide';
            const repli = MH.placeholderCover(o.id);
            hote.insertAdjacentHTML('afterbegin', MH.html`<div class="sec-couv"><img src="${MH.brut(MH.cover(fav?.cover, repli))}" alt="" data-repli="${repli}"></div><h1 class="serie-title">${titre}</h1>`.toString());
        }
        const tete = MH.html`<h2 id="secTitre">La lire ailleurs</h2>${await silence(o.source)}`;
        bloc.innerHTML = MH.html`${tete}<div class="sec-attente"></div>`.toString();
        MH.squelette(bloc.querySelector('.sec-attente'), { n: 2, type: 'ligne' });
        let l;
        try { l = await chercher({ titre, source: o.source, arret }); } catch (e) { l = []; }
        const peutSuivre = !!fav && !window.INKO_MOI_LOCAL;
        // Un seul bouton plein à l'écran : continuer ailleurs vaut mieux que réessayer.
        if (l.length) hote.querySelector('.mh-vide-actions .btn-primary')?.classList.replace('btn-primary', 'btn-secondary');
        bloc.innerHTML = MH.html`${tete}${l.length ? MH.html`${peutSuivre ? MH.html`<p>« Continuer ici » y emmène la série avec ta progression, tes notes et tes signets.</p>` : ''}
            <ul>${l.map((t, i) => ligne(t, arret, i, peutSuivre))}</ul>` : MH.html`<p role="status">Aucune autre source activée ne propose exactement ce titre.</p>`}`.toString();
        bloc.addEventListener('click', async (e) => {
            const b = /** @type {HTMLButtonElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-suivre]'));
            if (!b) return;
            const t = l[Number(/** @type {HTMLElement} */ (b.closest('.sec-ligne')).dataset.i)];
            bloc.querySelectorAll('button').forEach((x) => { x.disabled = true; });
            b.textContent = 'Un instant…';
            try {
                const r = await API.migrate.lancer({ de: { source: o.source, mangaId: o.id }, vers: { source: t.source, mangaId: t.id, titre: t.titre, cover: t.cover }, conserver: ['favori', 'progression', 'chapitres_lus', 'notes', 'notation', 'signets'] });
                sessionStorage.setItem(MEMO, JSON.stringify({ migration: r.id, id: t.id, nom: t.nom, absents: (r.chapitresAbsents || []).length, retour: `serie.html?id=${encodeURIComponent(o.id)}&source=${encodeURIComponent(o.source)}` }));
                location.replace(`serie.html?id=${encodeURIComponent(t.id)}&source=${encodeURIComponent(t.source)}`);
            } catch (err) {
                bloc.querySelectorAll('button').forEach((x) => { x.disabled = false; });
                b.textContent = 'Continuer ici';
                MH.toastErreur(err);
            }
        });
        return true;
    }

    /** Sur la nouvelle fiche : dire ce qui vient de se passer, et pouvoir revenir. */
    function confirmer(id) {
        let m = null;
        try { m = JSON.parse(sessionStorage.getItem(MEMO) || 'null'); sessionStorage.removeItem(MEMO); } catch (e) { return; }
        if (!m || String(m.id) !== String(id)) return;
        MH.bandeau(`Série suivie sur ${m.nom}, avec ta progression${m.absents ? `. ${m.absents} chapitre${m.absents > 1 ? 's lus n’y sont' : ' lu n’y est'} pas` : ''}`, {
            action: 'Annuler', duree: 12000,
            onAction: async () => {
                try { await API.migrate.annuler(m.migration); location.replace(m.retour); } catch (e) { MH.toastErreur(e); }
            },
        });
    }

    window.MHSecours = { chercher, correspondance, ranger, proposer, confirmer, MEMO };
})();
