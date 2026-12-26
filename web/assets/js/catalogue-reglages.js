// catalogue-reglages.js — les filtres du catalogue : colonne, feuille du téléphone et résumé
window.MHCatalogue = window.MHCatalogue || {};
window.MHCatalogue.reglages = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;

    function replierGroupe(zone) {
        if (!zone || (zone.id === 'filterGenres' && document.getElementById('filterGenreSearch')?.value.trim())) return;
        const tags = [...zone.querySelectorAll('.filter-tag')];
        zone.querySelector('.filter-plus')?.remove();
        const court = !L.EN_FEUILLE.matches || tags.length <= L.TAGS_VISIBLES + 3;
        const ouvert = zone.dataset.ouvert === '1' || court;
        tags.forEach((b, i) => { b.hidden = !ouvert && i >= L.TAGS_VISIBLES && !L.activeTags.has(b.dataset.tag) && !L.excludedTags.has(b.dataset.tag); });
        if (court) return;
        const plus = document.createElement('button');
        plus.type = 'button';
        plus.className = 'filter-plus';
        plus.setAttribute('aria-expanded', String(ouvert));
        plus.textContent = ouvert ? 'Moins' : `Tout voir (${tags.length})`;
        plus.addEventListener('click', (e) => {
            e.stopPropagation();
            zone.dataset.ouvert = ouvert ? '' : '1';
            replierGroupe(zone);
            zone.querySelector('.filter-plus').focus();
        });
        zone.appendChild(plus);
    }

    function renderFilterSidebar() {
        // Tous les tags disponibles, répartis par groupe (genre / thème / format).
        // Plus de plafond : MangaDex expose 25 genres + 38 thèmes + 12 formats,
        // tous filtrables (includedTags accepte n'importe quel tag).
        const byGroup = (g) => L.allTags.filter(t => (t.group || 'genre') === g);
        const genres = L.allTags.filter(t => !t.group || t.group === 'genre');
        L.renderTagGroup(document.getElementById('filterGenres'), genres,
            'Pas de filtres par genre pour cette source.');
        // Sections thèmes/format masquées quand la source n'en fournit pas
        const themes = byGroup('theme');
        const formats = byGroup('format');
        L.renderTagGroup(document.getElementById('filterThemes'), themes, '');
        L.renderTagGroup(document.getElementById('filterFormats'), formats, '');
        L.toggleSection('filterThemes', themes.length);
        L.toggleSection('filterFormats', formats.length);
        L.genresLus = true;
        L.syncSectionsFiltres();

        const statusEl = document.getElementById('filterStatus');
        if (statusEl) {
            statusEl.innerHTML = MH.html`${Object.entries(L.NOMS_STATUT).map(([v, nom]) =>
                MH.html`<button type="button" class="filter-status-btn${L.activeStatus.has(v) ? ' active' : ''}" aria-pressed="${String(L.activeStatus.has(v))}" data-status="${v}">${nom}</button>`)}`;
        }

        const demoEl = document.getElementById('filterDemo');
        if (demoEl) {
            demoEl.innerHTML = MH.html`${['shounen', 'seinen', 'shoujo', 'josei'].map((d) => L.caseFiltre('demo', d, L.capitale(d), L.activeDemo.has(d)))}`;
        }
        // La recherche de genres se lie APRES le rendu des tags : avant, la
        // liste est vide et il n'y aurait rien a filtrer.
        initRechercheGenres();
        renderResumeFiltres();
    }

    function renderFiltresEtendus() {
        // Année : liste déroulante plutôt que saisie libre. L'API attend une
        // année EXACTE ; un champ texte inviterait à taper « 2020-2024 », qui
        // ne renverrait rien sans expliquer pourquoi.
        const selY = document.getElementById('filterYear');
        if (selY && selY.options.length <= 1) {
            const courante = new Date().getFullYear();
            for (let a = courante; a >= 1960; a--) {
                const o = document.createElement('option');
                o.value = String(a); o.textContent = String(a);
                selY.appendChild(o);
            }
        }
        if (selY) {
            selY.value = L.activeYear || '';
            if (!selY.dataset.lie) {
                selY.dataset.lie = '1';
                selY.addEventListener('change', () => {
                    L.activeYear = selY.value;
                    L.currentPage = 1; L.runSearch(); renderResumeFiltres();
                });
            }
        }

        const zoneL = document.getElementById('filterLang');
        if (zoneL && !zoneL.dataset.lie) {
            zoneL.dataset.lie = '1';
            zoneL.innerHTML = L.LANGUES.map(([c, n]) =>
                '<button type="button" class="filter-tag" data-lang="' + c + '" aria-pressed="false">' + MH.esc(n) + '</button>').join('');
            zoneL.addEventListener('click', (e) => {
                const b = e.target.closest('[data-lang]'); if (!b) return;
                const c = b.dataset.lang;
                if (L.activeLangs.has(c)) L.activeLangs.delete(c); else L.activeLangs.add(c);
                L.majEtatChips(zoneL, 'lang', L.activeLangs);
                L.currentPage = 1; L.runSearch(); renderResumeFiltres();
            });
        }
        if (zoneL) L.majEtatChips(zoneL, 'lang', L.activeLangs);

        const zoneR = document.getElementById('filterRating');
        if (zoneR && !zoneR.dataset.lie) {
            zoneR.dataset.lie = '1';
            zoneR.innerHTML = MH.html`${L.CLASSIFICATIONS.map(([c, n]) => L.caseFiltre('rating', c, n, false))}`;
            zoneR.addEventListener('change', (e) => {
                const i = e.target.closest('[data-rating]'); if (!i) return;
                if (i.checked) L.activeRatings.add(i.dataset.rating); else L.activeRatings.delete(i.dataset.rating);
                L.currentPage = 1; L.runSearch(); renderResumeFiltres();
            });
        }
        if (zoneR) {
            zoneR.querySelectorAll('[data-rating]').forEach(i => { i.checked = L.activeRatings.has(i.dataset.rating); });
        }
    }

    // ── Résumé des filtres actifs ────────────────────────────
    // Ce qui filtre se voit au-dessus des couvertures — au téléphone aussi, la
    // feuille refermée — et se retire d'un geste. Le bouton de chaque filtre
    // dit en plus ce qu'il retient.
    function renderResumeFiltres() {
        const bloc = document.getElementById('filterSummary');
        const zone = document.getElementById('filterActiveChips');
        if (!bloc || !zone) return;
        // MangaDex identifie ses genres par UUID : le resume affichait
        // « ea2bc92d-1c26-4930-9b7c-d5c0dc1b6869 » la ou l'utilisateur avait
        // coche « Historical ». Illisible, et impossible a retirer sciemment.
        const nomTag = (id) => window.MHGenres.nom((L.allTags.find(t => t.id === id) || {}).name || id);
        const nomLangue = (v) => (L.LANGUES.find(x => x[0] === v) || [null, v])[1];
        const nomClasse = (v) => (L.CLASSIFICATIONS.find(x => x[0] === v) || [null, v])[1];
        const actifs = [];
        L.activeTags.forEach(t    => actifs.push({ k: 'tag', v: t, l: nomTag(t) }));
        L.excludedTags.forEach(t  => actifs.push({ k: 'sans', v: t, l: 'sans ' + nomTag(t) }));
        L.activeStatus.forEach(v  => actifs.push({ k: 'statut', v, l: L.NOMS_STATUT[v] || v }));
        L.activeDemo.forEach(v    => actifs.push({ k: 'demo', v, l: L.capitale(v) }));
        L.activeLangs.forEach(v   => actifs.push({ k: 'langue', v, l: nomLangue(v) }));
        L.activeRatings.forEach(v => actifs.push({ k: 'classification', v, l: nomClasse(v) }));
        if (L.activeYear) actifs.push({ k: 'annee', v: L.activeYear, l: L.activeYear });

        bloc.hidden = !actifs.length;
        const groupeDe = (id) => ({ theme: 'themes', format: 'formats' })[(L.allTags.find(t => t.id === id) || {}).group] || 'genres';
        const noms = {};
        for (const a of actifs) {
            const g = a.k === 'tag' || a.k === 'sans' ? groupeDe(a.v) : a.k === 'demo' ? 'public' : a.k;
            (noms[g] = noms[g] || []).push(a.l);
        }
        window.MHCatFiltres?.peindre(document.getElementById('filtersSidebar'), noms);
        zone.innerHTML = actifs.map(a =>
            '<button type="button" class="filter-active-chip" data-off="' + MH.esc(a.k) + '" data-val="' + MH.esc(a.v) + '"'
            + ' aria-label="Retirer le filtre ' + MH.esc(a.l) + '">' + MH.esc(a.l) + MH.icon('fermer', 14) + '</button>').join('');
        if (!zone.dataset.lie) {
            zone.dataset.lie = '1';
            zone.addEventListener('click', (e) => {
                const b = e.target.closest('[data-off]'); if (!b) return;
                const off = b.dataset.off, val = b.dataset.val;
                if (off === 'tag')                 L.activeTags.delete(val);
                else if (off === 'sans')           L.excludedTags.delete(val);
                else if (off === 'statut')         L.activeStatus.delete(val);
                else if (off === 'demo')           L.activeDemo.delete(val);
                else if (off === 'langue')         L.activeLangs.delete(val);
                else if (off === 'classification') L.activeRatings.delete(val);
                else if (off === 'annee')          L.activeYear = '';
                L.currentPage = 1;
                renderFiltresEtendus();
                renderFilterSidebar();
                L.runSearch();
                renderResumeFiltres();
            });
        }
    }

    // Recherche dans la liste des genres : des dizaines de tags, sans quoi
    // trouver « Psychological » demande de parcourir toute la liste.
    function initRechercheGenres() {
        const inp = document.getElementById('filterGenreSearch');
        const zone = document.getElementById('filterGenres');
        if (!inp || !zone || inp.dataset.lie) return;
        inp.dataset.lie = '1';
        inp.addEventListener('input', () => {
            const q = inp.value.trim().toLowerCase();
            let visibles = 0;
            const plus = zone.querySelector('.filter-plus');
            if (plus) plus.hidden = !!q;
            zone.querySelectorAll('.filter-tag').forEach(b => {
                const ok = !q || (b.textContent + ' ' + (b.dataset.nom || '')).toLowerCase().includes(q);
                b.hidden = !ok;
                if (ok) visibles++;
            });
            let vide = zone.querySelector('.filter-empty');
            if (!visibles) {
                if (!vide) {
                    vide = document.createElement('div');
                    vide.className = 'filter-empty';
                    vide.textContent = 'Aucun genre ne correspond';
                    zone.appendChild(vide);
                }
                vide.hidden = false;
            } else if (vide) { vide.hidden = true; }
            if (!q) replierGroupe(zone);
        });
    }

    // ── IX.6 : les filtres passent dans une feuille montante ──
    // Sur téléphone, la rangée de filtres repousserait le catalogue hors de
    // l'écran. On ouvre donc les mêmes filtres dans une feuille.
    //
    // Le nœud est DÉPLACÉ, pas recopié. Recopier le balisage aurait dupliqué
    // dix-huit contrôles et tous leurs gestionnaires — deux jeux de filtres à
    // tenir synchronisés, et le premier écart passe inaperçu. Déplacer garde
    // un seul état, celui qui marche déjà.
    function initFeuilleFiltres() {
        const barre = document.getElementById('filtersSidebar');
        if (!barre || !window.MH?.feuille) return;

        // `matchMedia` plutôt qu'un écouteur `resize` : `resize` se déclenche à
        // chaque pixel (et pas du tout quand la fenêtre change autrement —
        // rotation, mode fenêtré, outils de développement). La requête média,
        // elle, prévient exactement quand on FRANCHIT la frontière, une seule
        // fois. Vérifié : avec `resize`, passer de 375 à 1274 px laissait la
        // rangée masquée et le bouton affiché.
        const mq = window.matchMedia('(max-width: 900px)');
        const surTelephone = () => mq.matches;
        const bouton = document.getElementById('btnFiltresFeuille');
        const nombre = document.getElementById('catFiltresN');
        window.MHCatFiltres?.monter(barre);
        if (!bouton || !nombre) return;

        // Le compteur sur le bouton dit ce qui est actif SANS ouvrir la
        // feuille : sans lui, il faut ouvrir pour savoir si on filtre.
        const compter = () => L.activeTags.size + L.excludedTags.size + L.activeStatus.size + L.activeDemo.size
            + L.activeLangs.size + L.activeRatings.size + (L.activeYear ? 1 : 0);
        const majBouton = () => {
            const n = compter();
            nombre.textContent = String(n);
            nombre.hidden = !n;
        };

        let ouverte = null;
        // « Voir les résultats » ne disait pas CE QU'on allait voir : on
        // réglait trois filtres à l'aveugle, on refermait, et l'on découvrait
        // une grille vide. Les filtres s'appliquent déjà en direct derrière la
        // feuille ; le bouton en rapporte maintenant le compte.
        let etatRecherche = 'pret';
        L.surEtatRecherche = (etat) => {
            etatRecherche = etat;
            ouverte?.majPied(0, L.libelleVoirResultats(etat));
        };
        const placer = () => {
            ['filterGenres', 'filterThemes', 'filterFormats'].forEach((id) => replierGroupe(document.getElementById(id)));
            if (surTelephone()) {
                bouton.hidden = false;
                barre.hidden = !ouverte;
            } else {
                bouton.hidden = true;
                barre.hidden = false;
                if (ouverte) { ouverte.fermer(); ouverte = null; }
            }
            majBouton();
        };

        bouton.addEventListener('click', () => {
            if (ouverte) return;
            const parent = barre.parentElement;
            const suivant = barre.nextSibling;
            barre.hidden = false;
            ouverte = window.MH.feuille({
                titre: 'Filtres',
                hauteur: 'filtres',
                contenu: barre,
                actionTete: { libelle: 'Effacer', onClick: () => {
                    // On réutilise le bouton d'effacement DÉJÀ câblé plutôt que
                    // de réécrire la remise à zéro : deux implémentations de la
                    // même chose finissent toujours par diverger.
                    document.getElementById('filtersReset')?.click();
                    majBouton();
                } },
                actions: [{ libelle: L.libelleVoirResultats(etatRecherche), principal: true, onClick: ({ fermer }) => fermer() }],
                onFermeture: () => {
                    // Le nœud RETOURNE à sa place : la feuille ne le possède
                    // pas, elle l'emprunte. Sans ça, revenir en mode bureau
                    // laisserait la page sans ses filtres.
                    if (suivant) parent.insertBefore(barre, suivant); else parent.appendChild(barre);
                    ouverte = null;
                    placer();
                },
            });
        });

        // Deux déclencheurs, pour la même raison que le repli de `feuille.js` :
        // ce qui décide de CE QUE VOIT l'utilisateur ne doit pas dépendre d'un
        // seul mécanisme.
        //   · `matchMedia change` — l'API juste, qui prévient exactement au
        //     franchissement de la frontière ;
        //   · `resize` — filet, pour les environnements qui redimensionnent
        //     sans émettre l'événement de média. Constaté : un changement de
        //     fenêtre piloté par l'outil de test fait bien basculer
        //     `mq.matches`, sans jamais déclencher `change` — la barre restait
        //     alors dans l'état de la largeur précédente.
        if (mq.addEventListener) mq.addEventListener('change', placer);
        else if (mq.addListener) mq.addListener(placer);   // WebView ancien
        let _tempoPlacer = null;
        window.addEventListener('resize', () => {
            // Groupé : `resize` se déclenche à chaque pixel, et replacer la
            // barre cinquante fois pendant un glissé de fenêtre ne sert à rien.
            clearTimeout(_tempoPlacer);
            _tempoPlacer = setTimeout(placer, 120);
        });
        placer();
        // Le compteur suit les changements de filtre, quelle qu'en soit
        // l'origine (clic, URL, contexte restauré).
        document.addEventListener('change', majBouton, true);
        document.addEventListener('click', () => setTimeout(majBouton, 0), true);
    }

    return { initFeuilleFiltres, renderFilterSidebar, renderFiltresEtendus, renderResumeFiltres, replierGroupe };
};
