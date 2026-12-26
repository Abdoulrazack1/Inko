// ============================================================
// catalogue-tete.js — les cinq plus populaires, en tête du catalogue (UXD-109)
// ------------------------------------------------------------
// Le catalogue s'ouvrait sur vingt-quatre couvertures de même taille : rien ne
// disait par où commencer. Les cinq premières du classement ouvrent la page,
// en grand et dans leur couleur ; la grille reprend à la sixième.
//
// Sur PC, une affiche : la série montrée du doigt (ou au clavier) y donne son
// résumé, et sa couverture grandit. Au téléphone, cinq cartes qui défilent.
// Même balisage pour les deux : c'est `catalogue-tete.css` qui choisit.
// ============================================================
(function () {
    'use strict';

    const COMBIEN = 5;
    const RENVOIENT = ['mangadex'];   // les sources qui citent des chapitres publiés ailleurs
    const MINIMUM = 12;   // en dessous, il n'y a pas de classement à montrer
    const STATUTS = { ongoing: 'En cours', completed: 'Terminé', hiatus: 'En pause', cancelled: 'Annulé' };

    const lien = (m, src) => `serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(src)}`;
    const couverture = (m) => MH.brut(MH.cover(m.cover, MH.placeholderCover(m.id)));
    const pauvre = (m) => !m.author && !m.status && !(m.tags || []).length;

    /**
     * Sépare les cinq premières du reste. Une œuvre pour adultes encore voilée
     * reste dans la grille : on ne l'affiche pas en grand.
     * @param {any[]} liste   résultats, dans l'ordre du classement
     * @param {(m: any) => boolean} voilee
     */
    function prendre(liste, voilee) {
        if (!Array.isArray(liste) || liste.length < MINIMUM) return null;
        const tete = [], src = API.sources.current;
        // MBW-11 : une série qu'Inko ne peut pas faire lire garde sa place dans la grille, pas ici.
        liste.forEach((m, i) => { if (tete.length < COMBIEN && m.cover && !voilee(m) && !API.sources.ailleurs(src, m.id)) tete.push({ m, rang: i + 1 }); });
        if (tete.length < COMBIEN) return null;
        const prises = new Set(tete.map((t) => t.m));
        return { tete, reste: liste.filter((m) => !prises.has(m)) };
    }

    const faits = (m) => [m.ailleurs ? 'Chez l’éditeur' : '', m.author, m.year, STATUTS[m.status]].filter(Boolean).join(' · ');

    function dire({ m, rang }, /** @type {any} */ { src, nom, suivies }) {
        const resume = (m.description || '').trim(), dits = faits({ ...m, ailleurs: 0 });
        const genres = (m.tags || []).filter(Boolean).slice(0, 3);
        return MH.html`<p class="ct-rang">${`N° ${rang} sur ${nom}`}</p>
            <h3 class="ct-titre"><a href="${lien(m, src)}">${m.title || m.id}</a></h3>
            ${dits ? MH.html`<p class="ct-faits">${dits}</p>` : ''}
            ${resume ? MH.html`<p class="ct-resume" lang="">${resume.slice(0, 400)}</p>`
                : m.lue ? '' : MH.html`<p class="ct-resume" aria-hidden="true"><span class="skeleton">&nbsp;</span><span class="skeleton">&nbsp;</span></p>`}
            ${m.ailleurs ? MH.html`<p class="ct-ailleurs">${`Rien à lire dans Inko : ${m.ailleurs} chapitre(s) sur le site de l’éditeur.`}</p>` : ''}
            ${genres.length ? MH.html`<p class="ct-genres" data-no-i18n>${genres.map((g) => MH.html`<span>${window.MHGenres.nom(g)}</span>`)}</p>` : ''}
            <div class="ct-gestes"><a class="btn btn-primary" href="${lien(m, src)}">Voir la série</a>
                ${!suivies ? '' : suivies.has(String(m.id))
                    ? MH.html`<span class="ct-suivie">${MH.brut(MH.icon('check', 18))}<span>Dans ta bibliothèque</span></span>`
                    : MH.html`<button type="button" class="btn btn-ghost" data-ct-suivre>Suivre</button>`}</div>`;
    }

    function html(tete, contexte) {
        const { src, nom } = contexte;
        return MH.html`<section class="cat-tete" aria-labelledby="ctNom">
            <h2 class="ct-nom" id="ctNom">${`Les plus populaires sur ${nom}`}</h2>
            <div class="affiche ct-scene">
                <span class="decor" aria-hidden="true"><img src="${couverture(tete[0].m)}" alt="" data-repli="${MH.placeholderCover(tete[0].m.id)}"></span>
                <div class="ct-dit">${dire(tete[0], contexte)}</div>
                <ol class="ct-cinq">${tete.map(({ m, rang }, i) => MH.html`<li class="ct-une affiche${i ? '' : ' choisie'}">
                    <a href="${lien(m, src)}"><b>${rang}</b>
                        <span class="ct-couv"><img src="${couverture(m)}" alt="" decoding="async" data-repli="${MH.placeholderCover(m.id)}"></span>
                        <span class="ct-mot"><strong>${m.title || m.id}</strong><small>${faits(m)}</small></span></a></li>`)}</ol>
            </div></section>`.toString();
    }

    /** La place du bloc, pendant que la source répond. */
    function attendre(grille) {
        grille.insertAdjacentHTML('afterbegin', '<div class="cat-tete ct-attente" aria-hidden="true"><div class="ct-scene skeleton"></div></div>');
    }

    /** @param {HTMLElement} bloc @param {{m:any, rang:number}[]} tete @param {{src:string, nom:string, suivies?:Set<string>|null}} contexte */
    function brancher(bloc, tete, contexte) {
        const { src } = contexte;
        const dit = /** @type {HTMLElement} */ (bloc.querySelector('.ct-dit'));
        const scene = /** @type {HTMLElement} */ (bloc.querySelector('.ct-scene'));
        const decor = /** @type {HTMLElement} */ (bloc.querySelector('.decor'));
        const unes = /** @type {HTMLElement[]} */ ([...bloc.querySelectorAll('.ct-une')]);
        let choisie = 0, tempo = 0;

        const peindre = () => { dit.innerHTML = String(dire(tete[choisie], contexte)); };
        // La fiche complète n'est demandée que pour ce qu'on regarde : la liste
        // d'une source donne rarement le résumé.
        async function completer(i) {
            const t = tete[i];
            if (t.m.lue || t.m.description) return;
            t.m.lue = true;
            try {
                const f = await API.mangas.getFrom(src, t.m.id);
                for (const c of ['description', 'author', 'status', 'year', 'tags']) {
                    if (f?.[c] && !(Array.isArray(t.m[c]) ? t.m[c].length : t.m[c])) t.m[c] = f[c];
                }
            } catch (e) { MH.err?.('catalogue-tete.js', e); }
            if (!bloc.isConnected) return;
            const petit = unes[i].querySelector('small');
            if (petit) petit.textContent = faits(t.m);
            // Ne rien remplacer sous le doigt : un bouton qui a le focus le garde.
            if (i === choisie && !dit.contains(document.activeElement)) peindre();
        }
        function choisir(i) {
            if (i === choisie) return;
            choisie = i;
            unes.forEach((u, j) => u.classList.toggle('choisie', j === i));
            peindre();
            const img = /** @type {HTMLImageElement} */ (decor.lastElementChild).cloneNode();
            const neuve = /** @type {HTMLImageElement} */ (img);
            neuve.src = String(couverture(tete[i].m));
            neuve.dataset.repli = MH.placeholderCover(tete[i].m.id);
            neuve.className = 'ct-fondu';
            decor.appendChild(neuve);
            while (decor.children.length > 2) decor.firstElementChild?.remove();
            window.MHCouleur?.teinter(scene, neuve);
            completer(i);
        }

        unes.forEach((u, i) => {
            window.MHCouleur?.teinter(u, u.querySelector('img'));
            // Un court délai : traverser la rangée ne fait pas défiler les cinq.
            u.addEventListener('mouseenter', () => { clearTimeout(tempo); tempo = window.setTimeout(() => choisir(i), 90); });
            u.addEventListener('mouseleave', () => clearTimeout(tempo));
            u.addEventListener('focusin', () => choisir(i));
        });
        window.MHCouleur?.teinter(scene, decor.querySelector('img'));

        dit.addEventListener('click', async (e) => {
            const b = /** @type {HTMLButtonElement|null} */ (/** @type {Element} */ (e.target).closest('[data-ct-suivre]'));
            if (!b) return;
            const { m } = tete[choisie];
            b.disabled = true;
            try {
                await API.me.addFavorite(m.id, { title: m.title, cover: m.cover || null, source: src });
                contexte.suivies?.add(String(m.id));
                if (!MH.signalerDoublonAjout?.(m.title, src, m.id)) MH.toast('Ajouté à ta bibliothèque');
                if (tete[choisie].m !== m) return;
                peindre();
                /** @type {HTMLElement|null} */ (dit.querySelector('.btn-primary'))?.focus();
            } catch (err) { b.disabled = false; MH.toastErreur(err); }
        });

        completer(0);
        // La grille peut arriver avant la liste des sources : « mangadex » devient « MangaDex ».
        if (contexte.nom === src) API.sources.list().then((l) => {
            const nom = (l || []).find((s) => s.id === src)?.name;
            if (!nom || nom === src || !bloc.isConnected) return;
            contexte.nom = nom;
            /** @type {HTMLElement} */ (bloc.querySelector('.ct-nom')).textContent = `Les plus populaires sur ${nom}`;
            /** @type {HTMLElement} */ (dit.querySelector('.ct-rang')).textContent = `N° ${tete[choisie].rang} sur ${nom}`;
        }).catch((e) => MH.err?.('catalogue-tete.js', e));
        // Au téléphone les cinq cartes se voient ensemble : celles dont la liste
        // ne dit que le titre sont complétées, une à la fois.
        (async () => { for (let i = 1; i < tete.length; i++) if (pauvre(tete[i].m)) await completer(i); })();
        // MBW-11 : ces cinq-là ont-elles des chapitres ? Seules les sources qui
        // renvoient vers l'éditeur le disent ; la réponse sert quatorze jours.
        (async () => {
            if (!RENVOIENT.includes(src)) return;
            const lang = window.Storage?.getPref?.('readingLang') || 'fr,en';
            for (let i = 0; i < tete.length && bloc.isConnected; i++) {
                const { m } = tete[i];
                if (API.sources.ailleurs(src, m.id) === null) try { await API.mangas.chaptersFor(src, m.id, { lang, prio: 'low' }); } catch (e) { return; }
                m.ailleurs = API.sources.ailleurs(src, m.id);
                if (!m.ailleurs) continue;
                /** @type {HTMLElement} */ (unes[i].querySelector('small')).textContent = faits(m);
                if (i === choisie && !dit.contains(document.activeElement)) peindre();
            }
        })();
        // `getFavSet` attend la session : demandé avant, « Suivre » manquait à la première page ouverte.
        MH.getFavSet().then((s) => { if (!API.isLoggedIn()) return; contexte.suivies = s; if (bloc.isConnected && !dit.contains(document.activeElement)) peindre(); });
    }

    window.MHCatTete = { prendre, html, attendre, brancher };
})();
