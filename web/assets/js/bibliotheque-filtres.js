// bibliotheque-filtres.js — filtrer et trier la bibliothèque, et dire ce qui est filtré
window.MHBiblio = window.MHBiblio || {};
window.MHBiblio.filtres = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;

    let extrasPrets = false;
    // Densité d'affichage (compact/confort) + Export de la bibliothèque
    function wireLibExtras() {
        // appelé à l'ouverture ET par le miroir local : une seule fois, sinon
        // chaque bouton agirait en double
        if (extrasPrets) return;
        extrasPrets = true;
        const grid = document.getElementById('libGrid');
        const dBtn = document.getElementById('btnLibDensity');
        const gridIcon = MH.icon('grid', 15);
        const apply = (compact) => {
            grid?.classList.toggle('lib2-grid--compact', compact);
            if (dBtn) { dBtn.classList.add('ic-btn'); dBtn.innerHTML = gridIcon + (compact ? 'Confort' : 'Compact'); }
        };
        let compact = false;
        try { compact = window.Storage?.getPref?.('libDensity') === 'compact'; } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
        apply(compact);
        dBtn?.addEventListener('click', () => {
            compact = !compact;
            window.Storage?.setPref?.('libDensity', compact ? 'compact' : 'comfort');
            apply(compact);
        });

        // Import : restaure une sauvegarde JSON
        const iBtn = document.getElementById('btnLibImport');
        const iFile = document.getElementById('libImportFile');
        iBtn?.addEventListener('click', () => {
            if (!API.isLoggedIn()) { MH.toast?.('Connecte-toi pour importer'); return; }
            iFile?.click();
        });
        iFile?.addEventListener('change', async () => {
            const f = iFile.files?.[0];
            if (!f) return;
            try {
                const texte = await f.text();
                // Audit AMEL-34 : l'export CSV existait, l'import correspondant
                // non — on pouvait sortir sa bibliothèque mais pas la remettre.
                // Le même bouton accepte désormais les deux formats, reconnus
                // au CONTENU et non à l'extension : un fichier renommé reste
                // lisible, et un JSON déguisé en .csv ne casse pas.
                let delaiRecharge = 700;
                if (/^\s*[[{]/.test(texte)) {
                    const data = JSON.parse(texte);
                    if (!await MH.confirm('Restaurer cette sauvegarde ? Tes favoris, progression et listes seront fusionnés avec les données importées.', { okText: 'Restaurer' })) { iFile.value = ''; return; }
                    const r = await API.me.importData(data);
                    const ecartees = MH.resumeIgnores ? MH.resumeIgnores(r && r.imported) : '';
                    MH.toast?.('Sauvegarde restaurée' + (ecartees ? ' — ' + ecartees : ''), ecartees ? 8000 : undefined);
                    if (ecartees) delaiRecharge = 7000;   // le temps de lire ce qui a été écarté
                } else {
                    await MH.charger('assets/js/bibliotheque-import.js');
                    await window.MHImporterCsv(texte, L.favs);
                }
                setTimeout(() => window.location.reload(), delaiRecharge);
            } catch (e) {
                // DAT-08 : un import refusé l'est entièrement ; le message le dit.
                if (e?.data?.code === 'IMPORT_REFUSE') MH.toast?.(e.message, 5200);
                else MH.toastErreur(e, { quoi: e instanceof SyntaxError ? 'Ce fichier n’est pas une sauvegarde d’Inko.' : 'Import impossible.' });
            } finally { iFile.value = ''; }
        });

        const xBtn = document.getElementById('btnLibExport');
        xBtn?.addEventListener('click', async () => {
            xBtn.disabled = true; const lbl = xBtn.textContent; xBtn.textContent = '…';
            try {
                const data = await API.me.exportData();
                const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `inko-bibliotheque-${new Date().toISOString().slice(0, 10)}.json`;
                document.body.appendChild(a); a.click(); a.remove();
                URL.revokeObjectURL(url);
                MH.toast?.('Sauvegarde téléchargée');
            } catch (e) { MH.toastErreur(e, { quoi: 'Sauvegarde impossible.' }); }
            finally { xBtn.disabled = false; xBtn.textContent = lbl; }
        });

        // Export CSV (audit N36) : format lisible ailleurs (tableur, migration)
        // en plus de la sauvegarde JSON complète. BOM + « ; » pour Excel FR.
        document.getElementById('btnLibExportCsv')?.addEventListener('click', () => {
            if (!L.favs.length) { MH.toast?.('Ta bibliothèque est vide'); return; }
            // SEC-26 : un titre qui commence par = + - @ est lu comme une
            // FORMULE par le tableur. Les titres viennent des sources et des
            // fichiers importés : une apostrophe en tête les neutralise, et
            // l'import ci-dessous la retire.
            const esc = v => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
            // Audit AMEL-34 : deux colonnes étaient MORTES. `f.rating` n'existe
            // plus (la note vit dans la table `ratings` depuis la migration 5)
            // et `f.last_chapter` n'a jamais été le bon nom — l'API renvoie
            // `lastChapter`. Les deux sortaient donc vides pour tout le monde.
            // On exporte ce qui existe réellement, catégorie comprise : c'est
            // ce que l'import saura relire.
            const rows = [
                ['titre', 'source', 'statut', 'categorie', 'dernier_chapitre', 'id'],
                ...L.favs.map(f => [f.title || f.mangaId, f.source || '', f.status || '',
                    f.category || '', f.lastChapter ?? '', f.mangaId]),
            ];
            const csv = '﻿' + rows.map(r => r.map(esc).join(';')).join('\r\n');
            const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
            const a = document.createElement('a');
            a.href = url;
            a.download = `inko-bibliotheque-${new Date().toISOString().slice(0, 10)}.csv`;
            document.body.appendChild(a); a.click(); a.remove();
            URL.revokeObjectURL(url);
            MH.toast?.('CSV téléchargé');
        });
    }

    function filtresActifs() {
        const out = [];
        if (L.kindFilter && L.kindFilter !== 'all') {
            out.push({ l: L.kindFilter === 'novel' ? 'Romans' : 'Mangas', off: () => { L.kindFilter = 'all'; } });
        }
        if (L.filter.type === 'status') {
            out.push({ l: (L.STATUS[L.filter.value] || [L.filter.value])[0], off: () => { L.filter = { type: 'all', value: null }; } });
        }
        if (L.sourceFilter) out.push({ l: L.sourceFilter, off: () => { L.sourceFilter = null; } });
        if (L.unreadOnly) out.push({ l: 'Non lus', off: () => { L.unreadOnly = false; } });
        if (L.budget) out.push({ l: `À finir : ${L.BUDGETS.find(b => b.min === L.budget)?.libelle.toLowerCase()}`, off: () => { L.budget = null; } });
        if (L.voirArchives) out.push({ l: 'Archivées', off: () => { L.voirArchives = false; } });
        const q = (document.getElementById('libSearch')?.value || '').trim();
        if (q) {
            out.push({ l: `« ${q} »`, off: () => {
                const champ = document.getElementById('libSearch');
                if (champ) champ.value = '';
            } });
        }
        return out;
    }

    /** Relâche tout, d'un seul geste. */
    function effacerFiltres() {
        filtresActifs().forEach((f) => f.off());
        L.render();
    }

    function renderResumeFiltres() {
        const zone = document.getElementById('libFilterSummary');
        if (!zone) return;
        const actifs = filtresActifs();
        if (!actifs.length) { zone.hidden = true; zone.innerHTML = ''; return; }
        zone.hidden = false;
        zone.innerHTML = `<span class="lib2-resume-label">Filtres actifs</span>`
            + actifs.map((f, i) => `
                <button type="button" class="lib2-resume-chip" data-off="${i}"
                        aria-label="Retirer le filtre ${MH.esc(f.l)}">
                    ${MH.esc(f.l)}${MH.icon('fermer', 14)}
                </button>`).join('')
            + `<button type="button" class="lib2-resume-tout" id="libFiltersClear">Tout effacer</button>`;

        zone.querySelectorAll('[data-off]').forEach((b) => {
            b.addEventListener('click', () => {
                // On relit la liste au clic : l'index vaut pour l'état AFFICHÉ,
                // et cet état a pu changer entre le rendu et le clic.
                const liste = filtresActifs();
                liste[Number(b.dataset.off)]?.off();
                L.render();
            });
        });
        zone.querySelector('#libFiltersClear')?.addEventListener('click', effacerFiltres);
    }

    function renderFilters() {
        renderResumeFiltres();
        const el = document.getElementById('libFilters');
        if (!el) return;
        const sc = {}, cc = {};
        const vis = L.favsVisibles();
        vis.forEach(f => { if (f.status) sc[f.status] = (sc[f.status] || 0) + 1; });
        vis.forEach(f => { if (f.category) cc[f.category] = (cc[f.category] || 0) + 1; });

        const chip = (type, val, label, count, on) =>
            `<button class="lib2-chip ${on ? 'on' : ''}" aria-pressed="${!!on}" data-ftype="${type}" data-fval="${MH.esc(val == null ? '' : val)}">${MH.esc(label)}${count != null ? `<span class="cnt">${count}</span>` : ''}</button>`;

        // Segment Mangas / Romans (n'apparaît que si la biblio contient des deux)
        const nManga = vis.filter(f => !MH.isNovelSource(f.source)).length;
        const nNovel = vis.filter(f => MH.isNovelSource(f.source)).length;
        let kindHtml = '';
        if (nManga && nNovel) {
            const k = (val, label, count) =>
                `<button class="lib2-kind ${L.kindFilter === val ? 'on' : ''}" aria-pressed="${L.kindFilter === val}" data-kind="${val}">${label}<span class="cnt">${count}</span></button>`;
            kindHtml = `<div class="lib2-kinds">${k('all', 'Tout', vis.length)}${k('manga', 'Mangas', nManga)}${k('novel', 'Romans', nNovel)}</div>`;
        }

        let html = '<div class="lib-filter-group"><div class="lib-filter-label">Statut</div><div class="lib-filter-chips">'
            + chip('all', '', 'Tous', L.favsOfKind().length, L.filter.type === 'all');
        Object.keys(L.STATUS).forEach(s => { if (sc[s]) html += chip('status', s, L.STATUS[s][0], sc[s], L.filter.type === 'status' && L.filter.value === s); });
        html += '</div></div>';
        void cc;

        // Filtre par source (n'apparaît que si la biblio compte plusieurs sources)
        const srcCount = {};
        L.favsOfKind().forEach(f => { const s = f.source || 'mangadex'; srcCount[s] = (srcCount[s] || 0) + 1; });
        let srcHtml = '';
        const sources = Object.keys(srcCount);
        if (sources.length > 1) {
            srcHtml = '<div class="lib-filter-group"><div class="lib-filter-label">Source</div><div class="lib-filter-chips">' +
                `<button class="lib2-chip ${!L.sourceFilter ? 'on' : ''}" aria-pressed="${!L.sourceFilter}" data-src="">Toutes</button>` +
                sources.sort().map(s => `<button class="lib2-chip ${L.sourceFilter === s ? 'on' : ''}" aria-pressed="${L.sourceFilter === s}" data-src="${MH.esc(s)}">${MH.esc(L.nomSource(s))}<span class="cnt">${srcCount[s]}</span></button>`).join('')
                + '</div></div>';
        }
        // Bascule « Non lus uniquement »
        const unreadHtml = `<div class="lib-filter-group"><div class="lib-filter-label">Lecture</div><div class="lib-filter-chips">
            <button class="lib2-chip ${L.unreadOnly ? 'on' : ''}" aria-pressed="${!!L.unreadOnly}" id="chipUnread" title="N'afficher que les séries avec des chapitres non lus">Avec des non-lus</button></div></div>`;
        const budgetHtml = `<div class="lib-filter-group"><div class="lib-filter-label">À finir en</div><div class="lib-filter-chips">
            ${L.BUDGETS.map(b => `<button class="lib2-chip ${L.budget === b.min ? 'on' : ''}" aria-pressed="${L.budget === b.min}" data-budget="${b.min}"
                title="${L.tempsMesure ? `D'après ton rythme mesuré : ${L.minutesParChapitre} min par chapitre` : 'Estimé à 6 min par chapitre, le temps que ton rythme soit mesuré'}">${b.libelle}<span class="cnt">${b.detail}</span></button>`).join('')}
            </div></div>`;
        const kindGroup = kindHtml ? `<div class="lib-filter-group"><div class="lib-filter-label">Type</div>${kindHtml}</div>` : '';
        el.innerHTML = kindGroup + html + srcHtml + unreadHtml + budgetHtml
            + (filtresActifs().length ? '<button type="button" class="lib-filter-reset" id="libFilterReset">Tout effacer</button>' : '');
        el.querySelector('#libFilterReset')?.addEventListener('click', () => { effacerFiltres(); renderFilters(); });
        const nb = filtresActifs().filter(f => !f.l.startsWith('«')).length;
        const badge = document.getElementById('libFilterCount');
        if (badge) { badge.hidden = !nb; badge.textContent = String(nb); }
        document.getElementById('btnLibFilters')?.classList.toggle('is-active', nb > 0);

        el.querySelectorAll('[data-src]').forEach(ch => ch.addEventListener('click', () => {
            L.sourceFilter = ch.dataset.src || null;
            renderFilters(); L.render();
        }));

        el.querySelectorAll('.lib2-kind').forEach(ch => ch.addEventListener('click', () => {
            L.kindFilter = ch.dataset.kind;
            renderFilters(); L.render();
        }));
        el.querySelector('#chipUnread')?.addEventListener('click', () => {
            L.unreadOnly = !L.unreadOnly; renderFilters(); L.render();
        });
        el.querySelectorAll('[data-budget]').forEach(ch => ch.addEventListener('click', () => {
            L.budget = L.budget === +ch.dataset.budget ? null : +ch.dataset.budget;
            renderFilters(); L.render();
        }));
        el.querySelectorAll('.lib2-chip:not(#chipUnread):not([data-budget])').forEach(ch => ch.addEventListener('click', () => {
            L.filter = { type: ch.dataset.ftype, value: ch.dataset.fval || null };
            renderFilters(); L.render();
        }));
    }

    // Panneau « Filtres » et menu « ⋯ » : un seul ouvert à la fois, fermés
    // par un clic ailleurs ou Échap.
    function wirePopovers() {
        const paires = [['btnLibFilters', 'libFilterPanel'], ['btnLibMore', 'libMoreMenu']];
        const fermerReel = () => paires.forEach(([b, p]) => {
            const pop = document.getElementById(p); if (!pop || pop.closest('.mh-feuille')) return;
            pop.hidden = true;
            document.getElementById(b)?.setAttribute('aria-expanded', 'false');
        });
        // Un seul des deux est ouvert a la fois, donc une seule entree
        // d'historique a la fois : le bouton retour d'Android referme le
        // panneau au lieu de quitter la bibliotheque.
        let rendre = () => {};
        const fermer = () => { rendre(); fermerReel(); };
        paires.forEach(([b, p]) => {
            const btn = document.getElementById(b), pop = document.getElementById(p);
            if (!btn || !pop) return;
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const ouvrir = pop.hidden;
                fermer();
                if (ouvrir && !window.MHBiblioMobile?.ouvrir(pop, btn)) {
                    pop.hidden = false;
                    btn.setAttribute('aria-expanded', 'true');
                    rendre = window.MH?.surcouche ? MH.surcouche(fermerReel) : fermerReel;
                }
            });
            pop.addEventListener('click', (e) => e.stopPropagation());
        });
        window.MHVues.brancher();
        for (const id of ['btnLibRattrapage', 'btnLibRetraits']) document.getElementById(id)?.addEventListener('click', () => MH.charger('assets/js/rattrapage.js').then(() => MH.rattrapage.ouvrir(L.favs)).catch((e) => MH.toastErreur(e)));
        // Une action du menu « ⋯ » le referme.
        document.getElementById('libMoreMenu')?.addEventListener('click', (e) => { if (e.target.closest('.lib-menu-item')) fermer(); });
        document.addEventListener('click', fermer);
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fermer(); });
    }

    return { effacerFiltres, filtresActifs, renderFilters, renderResumeFiltres, wireLibExtras, wirePopovers };
};
