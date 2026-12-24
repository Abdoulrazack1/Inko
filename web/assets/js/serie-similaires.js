// serie-similaires.js — « Dans le même genre », sous la fiche d'une série (ING-04).
(function () {
    'use strict';
    const MH = window.MH, API = window.API;

    // Chaque suggestion est cliquable DÈS LE DÉPART (vers la recherche améliorée,
    // qui dédoublonne par titre et affiche des vrais résultats) : jamais de carte
    // morte « pas sur tes sources ». En arrière-plan on cherche la correspondance
    // sur les sources installées (comparaison souple) et, si trouvée, on fait
    // pointer la carte directement sur la fiche + un badge « ✓ source ».
    let similarItems = null;   // null = pas encore chargé
    function normTitle(t) {
        return (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
    }
    // Comparaison souple : égalité normalisée, ou l'un contient l'autre (sous-titres,
    // éditions, saisons) — plus tolérant que l'égalité stricte qui ne matchait presque rien.
    function titleMatch(a, b) {
        const na = normTitle(a), nb = normTitle(b);
        if (!na || !nb) return false;
        if (na === nb) return true;
        if (na.length >= 5 && nb.length >= 5 && (na.includes(nb) || nb.includes(na))) return true;
        return false;
    }
    /** @param {{title: string}} manga */
    async function loadSimilar(manga) {
        const block = document.getElementById('similarBlock');
        const row = document.getElementById('similarRow');
        const sub = document.getElementById('similarSub');
        if (!block || !row || !manga?.title) return;
        if (similarItems === null) {
            try { similarItems = (await API.art.similar(manga.title)).items || []; }
            catch (e) { similarItems = []; }
        }
        if (!similarItems.length) return;   // rien de pertinent : on ne montre pas un bloc vide
        // Même règle que l'accueil : le contenu adulte n'est pas suggéré tant
        // qu'il n'est pas autorisé dans les Paramètres.
        // DEC-05 : ni les genres masqués.
        const items = similarItems.filter((m) => (MH.nsfwAllowed() || !MH.isAdultManga(m)) && !MH.masquage?.masque(m, 'anilist')).slice(0, 12);
        if (!items.length) return;
        if (sub) sub.textContent = `Parce que tu lis « ${manga.title} »`;

        row.innerHTML = items.map((m, i) => `
            <a class="sim-card" data-idx="${i}" href="recherche.html?q=${encodeURIComponent(m.title)}">
                <div class="sim-vignette">
                    <img src="${MH.esc(MH.proxify(m.cover || ''))}" alt="" loading="lazy" data-repli="cacher">
                </div>
                <div class="sim-nom">${MH.esc(m.title)}</div>
                <div class="sim-badge" data-badge="${i}"></div>
            </a>`).join('');
        block.hidden = false;

        // La vérification interroge toutes les sources pour chaque carte : on
        // ne la lance que si le bloc est réellement vu, et en priorité basse
        // (le serveur fait passer le lecteur devant).
        if ('IntersectionObserver' in window) {
            const io = new IntersectionObserver((es) => {
                if (!es.some(e => e.isIntersecting)) return;
                io.disconnect();
                verifyExistence(items, row);
            }, { rootMargin: '200px' });
            io.observe(block);
        } else verifyExistence(items, row);
    }

    // Recherche silencieuse : si une correspondance existe sur une source installée,
    // on surclasse la carte en lien direct vers la fiche. Jamais de rétrogradation.
    async function verifyExistence(items, row) {
        let next = 0;
        const CONC = 2;
        const worker = async () => {
            while (next < items.length) {
                const i = next++;
                const card = row.querySelector(`.sim-card[data-idx="${i}"]`);
                if (!card) continue;
                try {
                    const data = await API.mangas.searchAll(items[i].title, 12, { fond: true });
                    for (const g of (data.groups || [])) {
                        if (g.error || !g.items) continue;
                        const hit = g.items.find(m => titleMatch(items[i].title, m.title));
                        if (hit) { upgradeSimCard(card, { source: g.source, sourceName: g.sourceName, id: hit.id }); break; }
                    }
                } catch (e) { /* la carte garde son lien de recherche : toujours utile */ }
            }
        };
        await Promise.all(Array.from({ length: Math.min(CONC, items.length) }, worker));
    }

    function upgradeSimCard(card, match) {
        card.setAttribute('href', `serie.html?id=${encodeURIComponent(match.id)}&source=${encodeURIComponent(match.source)}`);
        const badge = card.querySelector('.sim-badge');
        if (badge) { badge.innerHTML = MH.html`${MH.brut(MH.icon('check', 12))}<span>${match.sourceName || match.source}</span>`; }
    }

    window.MHSimilaires = { charger: loadSimilar, memeTitre: titleMatch, verifier: verifyExistence };
})();
