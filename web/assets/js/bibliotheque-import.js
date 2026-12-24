// bibliotheque-import.js — remettre un tableau CSV dans la bibliothèque (AMEL-34, ING-04).
(function () {
    'use strict';
    const MH = window.MH, API = window.API;

    // ── Import CSV (audit AMEL-34) ───────────────────────────
    // Symétrique de l'export : mêmes colonnes, même séparateur. Il sert aussi à
    // faire entrer une liste venue d'ailleurs (tableur, autre lecteur), d'où
    // la tolérance sur l'ordre des colonnes et sur le séparateur (csv.js).
    window.MHImporterCsv = async function (/** @type {string} */ texte, /** @type {any[]} */ favs) {
        await MH.charger('assets/js/csv.js');
        const lignes = MH.lireCsv(texte);
        if (lignes.length < 2) throw new Error('CSV vide ou sans données');
        const entete = lignes[0].map(h => h.trim().toLowerCase());
        const col = (...noms) => {
            for (const n of noms) { const i = entete.indexOf(n); if (i >= 0) return i; }
            return -1;
        };
        const iId = col('id', 'manga_id', 'mangaid');
        const iTitre = col('titre', 'title', 'nom');
        if (iId < 0 && iTitre < 0) {
            throw new Error('colonnes attendues : au moins « id » ou « titre »');
        }
        const iSrc = col('source'), iStatut = col('statut', 'status'), iCat = col('categorie', 'category');

        const entrees = lignes.slice(1).map(l => ({
            mangaId: iId >= 0 ? (l[iId] || '').trim() : '',
            title:   iTitre >= 0 ? (l[iTitre] || '').trim() : '',
            source:  iSrc >= 0 ? (l[iSrc] || '').trim() : '',
            status:  iStatut >= 0 ? (l[iStatut] || '').trim() : '',
            category: iCat >= 0 ? (l[iCat] || '').trim() : '',
        // Sans identifiant, on ne peut RIEN rattacher de façon fiable : deux
        // œuvres peuvent porter le même titre sur deux sources. On ignore la
        // ligne plutôt que de deviner et de créer un doublon.
        })).filter(e => e.mangaId);

        if (!entrees.length) throw new Error('aucune ligne exploitable (colonne « id » requise)');
        const dejaLa = new Set(favs.map(f => String(f.mangaId)));
        const nouvelles = entrees.filter(e => !dejaLa.has(String(e.mangaId)));

        if (!await MH.confirm(
            `${entrees.length} ligne(s) lue(s) : ${nouvelles.length} à ajouter, `
            + `${entrees.length - nouvelles.length} déjà dans ta bibliothèque (statut et catégorie mis à jour).`,
            { okText: 'Importer' })) return;

        let ok = 0, ko = 0;
        for (const e of entrees) {
            try {
                // `addFavorite(mangaId, meta)` — deux arguments, pas un objet.
                // Lui passer un objet en premier a produit un favori dont
                // l'identifiant valait littéralement « [object Object] »,
                // découvert en testant l'aller-retour CSV.
                await API.me.addFavorite(e.mangaId, {
                    source: e.source || undefined,
                    title:  e.title  || undefined,
                });
                if (e.status) await API.me.setLibrary(e.mangaId, e.status);
                if (e.category) await API.me.setCategory(e.mangaId, { category: e.category });
                ok++;
            } catch (err) { ko++; }
        }
        MH.toast?.(ko ? `${ok} importée(s), ${ko} en échec` : `${ok} série(s) importée(s)`);
    };
})();
