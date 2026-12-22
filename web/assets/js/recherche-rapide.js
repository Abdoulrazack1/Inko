// recherche-rapide.js — les suggestions du champ de recherche de l'en-tête
//
// Sorti de global.js (ARC-01) : chargé par `MH.charger` au premier focus.
(function () {
    'use strict';
    const MH = window.MH, esc = MH.esc, cover = MH.cover;

    /* ── Live search ─────────────────────────────────────── */
    window.MH.rechercheRapide = function (input, dropdown) {

        let selIdx = -1;   // option surlignée au clavier (audit R1)
        dropdown.tabIndex = -1;   // une zone qui défile prend la tabulation d'elle-même

        function openDropdown()  { dropdown.classList.add('open');    input.setAttribute('aria-expanded', 'true'); }
        function closeDropdown() { dropdown.classList.remove('open'); input.setAttribute('aria-expanded', 'false'); selIdx = -1; input.removeAttribute('aria-activedescendant'); }

        function options() { return [...dropdown.querySelectorAll('a.search-result-item')]; }
        function highlight() {
            const opts = options();
            opts.forEach((o, i) => {
                o.classList.toggle('kbd-active', i === selIdx);
                o.style.background = i === selIdx ? 'var(--bg4)' : '';
                o.setAttribute('aria-selected', i === selIdx ? 'true' : 'false');
            });
            if (selIdx >= 0 && opts[selIdx]) {
                input.setAttribute('aria-activedescendant', opts[selIdx].id);
                opts[selIdx].scrollIntoView({ block: 'nearest' });
            } else input.removeAttribute('aria-activedescendant');
        }

        function render(results, q) {
            selIdx = -1;
            if (!results.length) {
                window.MH.poserEtatVide(dropdown, {
                    titre: 'Aucun résultat', densite: 'compact',
                    texte: q ? `Rien ne correspond à « ${q} ».` : '',
                });
            } else {
                dropdown.innerHTML = results.map((m, i) => `
                  <a href="serie.html?id=${encodeURIComponent(m.id)}" class="search-result-item" role="option" tabindex="-1" id="searchOpt${i}" aria-selected="false">
                      <img src="${cover(m.coverThumb, m.cover)}" alt="" loading="lazy" data-repli="masquer">
                      <div class="search-result-info">
                          <div class="title">${esc(m.title)}</div>
                          <div class="meta">${esc(m.author || '')} ${m.year ? `· ${m.year}` : ''}</div>
                      </div>
                  </a>`).join('');
            }
            if (q && q.length > 0) {
                dropdown.innerHTML += `<a href="catalogue.html?q=${encodeURIComponent(q)}" class="search-result-item" role="option" tabindex="-1" id="searchOptAll" aria-selected="false" style="justify-content:center;color:var(--accent-text, var(--orange));font-size:var(--t-s);font-weight:500;border-top:1px solid var(--border);padding:10px">Voir tous les résultats →</a>`;
            }
            openDropdown();
        }

        let timeout, lastQ;
        let popularCache = null;   // audit R4 : les suggestions « populaires » du focus ne sont chargées qu'une fois
        // Audit R3 : quand le catalogue est en mode « Toutes les sources »,
        // la recherche rapide interroge l'agrégat multi-sources — fini le
        // « Aucun résultat » sur un titre présent sur une autre source.
        function allSourcesMode() {
            try { return localStorage.getItem('inko_cat_allsrc') === '1'; } catch (e) { return false; }
        }
        async function go(q) {
            lastQ = q;
            try {
                let results;
                if (q && allSourcesMode() && API.mangas.searchAll) {
                    const data = await API.mangas.searchAll(q, 4);
                    // Dédoublonne par titre normalisé, 6 suggestions max
                    const seen = new Set();
                    results = (data.results || []).filter(m => {
                        const k = (m.title || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
                        if (!k || seen.has(k)) return false;
                        seen.add(k); return true;
                    }).slice(0, 6);
                } else if (q) {
                    const data = await API.mangas.search({ q, limit: 6 });
                    results = data.results || [];
                } else {
                    if (!popularCache) popularCache = (await API.mangas.popular({ limit: 6 })).results || [];
                    results = popularCache;
                }
                if (q === lastQ && document.activeElement === input) render(results, q);
            } catch(e) {
                dropdown.innerHTML = `<div style="padding:14px;text-align:center;color:#ef4444;font-size:var(--t-s)">Erreur de recherche</div>`;
                openDropdown();
            }
        }

        input.addEventListener('focus', () => go(input.value.trim()));
        // Tab passe à la commande suivante : les suggestions se parcourent aux
        // flèches. Elles interceptaient la tabulation, une par une, et restaient
        // ouvertes derrière. Un clic sur l'une d'elles lui donne le focus.
        input.addEventListener('blur', (e) => {
            if (!dropdown.contains(/** @type {Node|null} */ (e.relatedTarget))) { clearTimeout(timeout); closeDropdown(); }
        });
        input.addEventListener('input', () => {
            clearTimeout(timeout);
            const q = input.value.trim();
            timeout = setTimeout(() => go(q), 250);
        });
        document.addEventListener('click', e => {
            if (!input.closest('.header-search').contains(e.target)) closeDropdown();
        });
        input.addEventListener('keydown', e => {
            const open = dropdown.classList.contains('open');
            // Audit R1 : navigation clavier dans les suggestions
            if (e.key === 'ArrowDown' && open) {
                e.preventDefault();
                selIdx = Math.min(options().length - 1, selIdx + 1);
                highlight(); return;
            }
            if (e.key === 'ArrowUp' && open) {
                e.preventDefault();
                selIdx = Math.max(-1, selIdx - 1);
                highlight(); return;
            }
            if (e.key === 'Escape') { closeDropdown(); input.blur(); return; }
            if (e.key === 'Enter') {
                const opts = options();
                if (open && selIdx >= 0 && opts[selIdx]) {
                    const choix = opts[selIdx].href;   // AVANT de fermer : fermer oublie la sélection
                    closeDropdown();
                    window.location.href = choix;
                    return;
                }
                if (input.value.trim()) {
                    closeDropdown();
                    window.location.href = `recherche.html?q=${encodeURIComponent(input.value.trim())}`;
                }
            }
        });
        // Le champ a déjà le focus : c'est lui qui a demandé ce fichier.
        if (document.activeElement === input) go(input.value.trim());
    };
})();
