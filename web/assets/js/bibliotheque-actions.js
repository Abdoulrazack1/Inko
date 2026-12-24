// bibliotheque-actions.js — agir sur les séries choisies : retirer, ranger, marquer, télécharger (ING-04).
//
// Chargé au premier geste sur une sélection. Le travail long vit dans
// `bibliotheque-lot.js` ; ici, les questions posées et le retour à l'écran.
window.MHActionsLot = function (/** @type {any} */ page) {
    'use strict';
    const MH = window.MH, API = window.API;
    const { selected, STATUS, menuPres, seriesChoisies, setSelectMode, render, renderFilters, renderCatTabs, renderSummary, renderBulkBar, loadLibrary, choisirCategorie } = page;

    // Progression des actions groupées (audit N50) — réutilise le compteur de la barre
    function bulkProgress(done, total) {
        const c = document.getElementById('bulkCount');
        if (c) c.textContent = `${done} / ${total}…`;
    }
    // Retrait en lot (audit DAT-03, incident du 9 novembre) : un seul appel,
    // tout ou rien, et un « Annuler ». La question dit quand TOUTE la
    // bibliothèque est visée — « retirer 497 série(s) » ne le disait pas.
    async function bulkDelete() {
        if (!selected.size) { MH.toast?.('Rien de sélectionné'); return; }
        const ids = [...selected];
        const tout = ids.length > 1 && ids.length >= page.favs.length;
        const ok = await MH.confirm(
            tout ? `Retirer TOUTE ta bibliothèque (${ids.length} séries sur ${page.favs.length}) ?`
                : `Retirer ${ids.length} série(s) de ta bibliothèque ?`,
            { title: 'Retirer de la bibliothèque', danger: true, okText: tout ? `Retirer les ${ids.length}` : 'Retirer' });
        if (!ok) return;
        const compte = document.getElementById('bulkCount');
        if (compte) compte.textContent = `Retrait de ${ids.length}…`;
        let lot = null;
        let retires = ids;
        try {
            const r = await API.me.removeFavorites(ids);
            lot = r && r.lot;
        } catch (e) {
            if (e.status !== 404) { MH.toastErreur(e); renderSummary(); return; }
            // un PC pas encore mis à jour n'a pas le retrait en lot : un par un,
            // en ne comptant que ce qui a réellement été retiré
            retires = [];
            let done = 0;
            for (const id of ids) {
                bulkProgress(++done, ids.length);
                try { await API.me.removeFavorite(id); retires.push(id); }
                catch (x) { window.MH?.err?.('bibliotheque-actions.js', x); }
            }
        }
        const partis = new Set(retires.map(String));
        page.favs = page.favs.filter(f => !partis.has(String(f.mangaId)));
        try { const set = await MH.getFavSet?.(); partis.forEach(id => set?.delete(id)); } catch (e) { window.MH?.err?.('bibliotheque-actions.js', e); }
        window.Storage?.cacheLibrary?.(page.favs);
        if (!page.favs.length) window.Storage?.clearLibraryCache?.();   // vidée à la demande : le miroir suit
        setSelectMode(false);
        renderSummary(); renderFilters(); render();
        const message = `${partis.size} série(s) retirée(s)` + (partis.size < ids.length ? ` — ${ids.length - partis.size} en échec` : '');
        if (lot && MH.annuler) {
            MH.annuler(message, {
                surAnnulation: async () => {
                    const r = await API.me.restaurerCorbeille({ lot });
                    await loadLibrary();
                    renderSummary(); renderFilters(); render();
                    MH.toast?.(`${r.restaures} série(s) remise(s) dans ta bibliothèque`);
                },
            });
        } else MH.toast?.(message);
    }
    function bulkStatus(el) {
        menuPres(el, `Statut de ${selected.size} série${selected.size > 1 ? 's' : ''}`, Object.keys(STATUS).map((s) => ({ ico: ICONES_STATUT[s], libelle: STATUS[s][0], act: () => poserStatut(s) })));
    }
    const ICONES_STATUT = { reading: 'book', completed: 'check', planned: 'bookmark', paused: 'pause', dropped: 'interdit' };
    // Audit N50 : un retour arrière, plutôt qu'une question à chaque fois.
    async function poserStatut(statut) {
        const avant = seriesChoisies().filter((f) => f.status !== statut).map((f) => [f, f.status || 'planned']);
        const poser = async (paires) => {
            let faits = 0;
            for (const [f, s] of paires) {
                bulkProgress(++faits, paires.length);   // retour visuel (audit N50)
                try { await API.me.setLibrary(f.mangaId, s); f.status = s; } catch (e) { /* on continue */ }
            }
            renderCatTabs(); renderFilters(); render();
        };
        await poser(avant.map(([f]) => [f, statut]));
        setSelectMode(false);
        const changees = avant.filter(([f]) => f.status === statut);
        if (!avant.length) { MH.toast('Ces séries ont déjà ce statut'); return; }
        MH.annuler(changees.length < avant.length ? `${changees.length} séries sur ${avant.length} ont changé de statut` : `${changees.length} série${changees.length > 1 ? 's' : ''} : ${STATUS[statut][0]}`,
            { surAnnulation: () => poser(changees) });
    }

    // ── Marquer lu, télécharger, exporter (BIB-06) ─────────────
    async function bulkLu() {
        const series = seriesChoisies();
        if (!series.length) { MH.toast?.('Rien de sélectionné'); return; }
        if (!await MH.confirm(`Marquer lus tous les chapitres de ${series.length} série(s) ?`, { okText: 'Marquer lu' })) return;
        let bilan;
        try { await MH.charger('assets/js/bibliotheque-lot.js'); bilan = await window.MHLot.marquerLus(series, { surProgres: bulkProgress }); }
        catch (e) { MH.toastErreur(e); renderBulkBar(); return; }
        try { page.lus = await API.me.readChapters(); } catch (e) { /* l'affichage se rattrapera au prochain chargement */ }
        setSelectMode(false);
        render();
        const message = bilan.chapitres
            ? `${bilan.chapitres} chapitre(s) marqué(s) lu(s) dans ${bilan.series} série(s)` + (bilan.echecs ? ` — ${bilan.echecs} en échec` : '')
            : (bilan.echecs ? `Aucun chapitre marqué — ${bilan.echecs} série(s) en échec` : 'Ces séries étaient déjà entièrement lues');
        if (!bilan.chapitres) { MH.toast?.(message); return; }
        MH.bandeau(message, {
            action: 'Annuler', duree: 8000,
            onAction: async () => {
                try {
                    await window.MHLot.annulerMarquage(bilan.annulation);
                    page.lus = await API.me.readChapters();
                    render();
                    MH.toast?.('Marquage annulé');
                } catch (e) { MH.toastErreur(e); }
            },
        });
    }
    async function bulkTelecharger() {
        const series = seriesChoisies();
        if (!series.length) { MH.toast?.('Rien de sélectionné'); return; }
        try { await MH.charger('assets/js/bibliotheque-lot.js'); } catch (e) { MH.toastErreur(e); return; }
        const n = await window.MHLot.choisirQuantite(series.length);
        if (n === null || n === undefined) return;
        let bilan;
        try { bilan = await window.MHLot.telecharger(series, n, { surProgres: bulkProgress }); }
        catch (e) { MH.toastErreur(e); renderBulkBar(); return; }
        setSelectMode(false);
        const morceaux = [bilan.ajoutes ? `${bilan.ajoutes} chapitre(s) en file d'attente` : 'Aucun nouveau chapitre à télécharger'];
        if (bilan.romans) morceaux.push(`${bilan.romans} roman(s) à télécharger depuis leur lecteur`);
        if (bilan.echecs) morceaux.push(`${bilan.echecs} série(s) en échec`);
        MH.bandeau(morceaux.join(' — '), bilan.ajoutes ? { action: 'Voir la file', onAction: () => { location.href = 'downloads.html'; } } : {});
    }
    async function bulkExporter() {
        const series = seriesChoisies();
        if (!series.length) { MH.toast?.('Rien de sélectionné'); return; }
        try { await MH.charger('assets/js/bibliotheque-lot.js'); } catch (e) { MH.toastErreur(e); return; }
        const statuts = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, v[0]]));
        const n = window.MHLot.exporter(series, { statuts, lus: page.lus || {} });
        MH.toast?.(`${n} série(s) exportée(s) en tableau`);
    }

    // ── Catégorie en masse (audit AMEL-33) ───────────────────
    // `favorites.category` alimente déjà les puces de filtrage et s'affiche sur
    // les cartes, mais ne pouvait être posée QUE série par série depuis la
    // fiche. Ranger 358 séries à la main n'est pas une option ; c'est
    // exactement ce à quoi sert la sélection multiple.
    // ── Étiquettes en masse (audit FEA-21) ───────────────────
    // « à-relire, prêté » ajoute ; « -prêté » retire. Le serveur rend les
    // étiquettes sous leur forme unique (minuscules, sans #) : c'est celle-là
    // qu'on applique localement, pour que l'affichage et la base concordent.
    async function bulkEtiquettes() {
        if (!selected.size) { MH.toast?.('Rien de sélectionné'); return; }
        const saisie = await MH.prompt(`Étiquettes pour ${selected.size} série(s), séparées par des virgules. Un moins devant en retire une (ex. à-relire, -prêté).`,
            { title: 'Étiquettes', placeholder: 'à-relire, prêté', okText: 'Appliquer' });
        if (saisie === null || !String(saisie).trim()) return;
        const morceaux = String(saisie).split(/[,;]/).map(x => x.trim()).filter(Boolean);
        const ajouter = morceaux.filter(x => !x.startsWith('-'));
        const retirer = morceaux.filter(x => x.startsWith('-')).map(x => x.slice(1));
        const ids = [...selected];
        try {
            const r = await API.me.etiquettes(ids, ajouter, retirer);
            ids.forEach(id => {
                const f = page.favs.find(x => x.mangaId === id);
                if (!f) return;
                const apres = (f.etiquettes || []).filter(t => !(r.retirer || []).includes(t));
                for (const a of (r.ajouter || [])) if (!apres.includes(a)) apres.push(a);
                f.etiquettes = apres.slice(0, 12);
            });
            window.Storage?.cacheLibrary?.(page.favs);
            MH.toast?.(`Étiquettes mises à jour sur ${r.count} série(s)`);
        } catch (e) { MH.toastErreur?.(e); return; }
        setSelectMode(false);
        render();
    }

    async function bulkCategory() {
        if (!selected.size) { MH.toast?.('Rien de sélectionné'); return; }
        // On CHOISIT parmi les catégories existantes (retaper un nom à
        // l'identique créait des doublons à une faute près), ou on en crée une.
        const cat = await choisirCategorie(selected.size);
        if (cat === undefined) return;   // annulé (≠ null, qui retire)
        const valeur = String(cat || '').trim();

        const ids = [...selected];
        let ko = 0;
        try {
            // Une seule requête pour toute la sélection (avant : une par série).
            await API.me.setCategoryBulk(ids, valeur || null);
            ids.forEach(id => { const f = page.favs.find(x => x.mangaId === id); if (f) f.category = valeur || null; });
            if (valeur) page.garderCategorie(valeur);
        } catch (e) { ko = ids.length; MH.toastErreur?.(e); }
        window.Storage?.cacheLibrary?.(page.favs);
        MH.toast?.(ko ? `${ids.length - ko} rangée(s), ${ko} en échec`
            : valeur ? `${ids.length} série(s) rangée(s) dans « ${valeur} »`
                : `Catégorie retirée de ${ids.length} série(s)`);
        setSelectMode(false);
        renderFilters(); render();
    }

    return { lu: bulkLu, telecharger: bulkTelecharger, categorie: bulkCategory, statut: bulkStatus, etiquettes: bulkEtiquettes, exporter: bulkExporter, retirer: bulkDelete };
};
