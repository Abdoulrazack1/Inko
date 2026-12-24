// ============================================================
// bibliotheque-lot.js — marquer lu, télécharger, exporter une sélection (BIB-06)
// ------------------------------------------------------------
// La sélection multiple de la bibliothèque savait changer le statut, la
// catégorie, les étiquettes, migrer et retirer. Trois gestes manquaient :
//
//   · Marquer lu — rattraper d'un coup les séries lues ailleurs. Seul
//     l'ÉCART est marqué, et c'est lui qu'« Annuler » retire : ce qui était
//     lu avant le geste le reste.
//   · Télécharger — les prochains chapitres non lus de chaque série, dans la
//     file commune (`dl-file.js`), qui continue même hors de cette page.
//     Les romans se téléchargent depuis leur lecteur : ils sont comptés à part.
//   · Exporter — un tableau CSV des séries choisies, qu'un tableur ouvre tel
//     quel (BOM UTF-8, séparateur point-virgule, comme l'export d'historique).
//
// Les séries sont traitées l'une après l'autre : vingt requêtes de chapitres
// lancées d'un coup vers la même source, c'est le refus assuré.
(function () {
    'use strict';
    if (window.MHLot) return;

    // « 12.5 », « 12v2 », « Extra » : on trie sur ce qu'on lit, le reste à la fin.
    function numero(c) {
        const n = parseFloat(String(c?.chapter ?? '').replace(',', '.'));
        return Number.isFinite(n) ? n : Infinity;
    }

    // Les chapitres non lus, du plus ancien au plus récent.
    function aLire(chapitres, lus) {
        return (chapitres || []).filter(c => c && c.id != null && !lus.has(String(c.id)))
            .slice().sort((a, b) => numero(a) - numero(b));
    }

    function cellule(v) {
        const s = String(v ?? '');
        // Une cellule qui commence par = + - @ serait exécutée comme formule
        // par le tableur : on la neutralise avec une apostrophe.
        const sur = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
        return /[";\n\r]/.test(sur) ? `"${sur.replace(/"/g, '""')}"` : sur;
    }

    const COLONNES = ['Titre', 'Source', 'Identifiant', 'Statut', 'Chapitres lus', 'Catégorie', 'Étiquettes', 'Ajoutée le'];

    function csv(series, { statuts = {}, lus = {} } = {}) {
        const lignes = [COLONNES.join(';')];
        for (const f of series) {
            lignes.push([
                f.title || f.mangaId, f.source || '', f.mangaId,
                statuts[f.status] || f.status || '',
                (lus[f.mangaId] || []).length,
                f.category || '', (f.etiquettes || []).join(', '),
                f.addedAt ? String(f.addedAt).slice(0, 10) : '',
            ].map(cellule).join(';'));
        }
        return '\ufeff' + lignes.join('\r\n') + '\r\n';
    }

    function nomFichier(maintenant = new Date()) {
        const p = (n) => String(n).padStart(2, '0');
        return `inko-selection-${maintenant.getFullYear()}-${p(maintenant.getMonth() + 1)}-${p(maintenant.getDate())}.csv`;
    }

    function exporter(series, options) {
        const blob = new Blob([csv(series, options)], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = nomFichier();
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        return series.length;
    }

    function langue() { return window.Storage?.getPref?.('readingLang') || 'fr,en'; }

    async function chapitres(f) {
        const d = await window.API.mangas.chaptersFor(f.source, f.mangaId, { lang: langue() });
        return Array.isArray(d) ? d : (d?.results || []);
    }

    async function lusDe() {
        const tout = await window.API.me.readChapters();
        const parSerie = {};
        for (const [id, l] of Object.entries(tout || {})) parSerie[id] = new Set((l || []).map(c => String(c.chapterId)));
        return parSerie;
    }

    async function marquerLus(series, /** @type {any} */ { surProgres } = {}) {
        const lus = await lusDe();
        const bilan = { chapitres: 0, series: 0, echecs: 0, annulation: [] };
        let i = 0;
        for (const f of series) {
            surProgres?.(++i, series.length);
            try {
                const nouveaux = aLire(await chapitres(f), lus[f.mangaId] || new Set());
                if (!nouveaux.length) continue;
                await window.API.me.markChaptersBulk(f.mangaId, nouveaux.map(c => ({ chapterId: c.id, chapter: c.chapter })));
                bilan.chapitres += nouveaux.length;
                bilan.series++;
                bilan.annulation.push({ mangaId: f.mangaId, ids: nouveaux.map(c => c.id) });
            } catch (e) { bilan.echecs++; window.MH?.err?.('bibliotheque-lot.js', e); }
        }
        return bilan;
    }

    async function annulerMarquage(annulation) {
        for (const a of annulation) await window.API.me.unmarkChaptersBulk(a.mangaId, a.ids);
    }

    // n = nombre de chapitres par série ; 0 = tous les non lus.
    async function telecharger(series, n, /** @type {any} */ { surProgres } = {}) {
        const bilan = { ajoutes: 0, romans: 0, echecs: 0 };
        if (!window.DlFile) throw new Error('File de téléchargement indisponible');
        const lus = await lusDe();
        let i = 0;
        for (const f of series) {
            surProgres?.(++i, series.length);
            if (window.MH?.isNovelSource?.(f.source)) { bilan.romans++; continue; }
            try {
                const tous = aLire(await chapitres(f), lus[f.mangaId] || new Set());
                const restants = [];
                for (const c of tous) if (!(await window.Downloads?.has?.(c.id))) restants.push(c);
                const lot = n > 0 ? restants.slice(0, n) : restants;
                bilan.ajoutes += window.DlFile.ajouter(lot.map(c => ({
                    chapterId: c.id, mangaId: f.mangaId, chapterNum: c.chapter,
                    mangaTitle: f.title || '', cover: f.cover || '', source: f.source,
                })));
            } catch (e) { bilan.echecs++; window.MH?.err?.('bibliotheque-lot.js', e); }
        }
        return bilan;
    }

    // Combien de chapitres par série : une feuille, trois choix.
    function choisirQuantite(nbSeries) {
        return new Promise((resolve) => {
            let rendu = null;
            const contenu = document.createElement('div');
            contenu.className = 'lot-quantite';
            contenu.innerHTML = String(window.MH.html`
                <p>Les prochains chapitres non lus de ${nbSeries} série(s) iront dans la file de téléchargement.</p>
                <label><input type="radio" name="lotN" value="5" checked> Les 5 prochains de chaque série</label>
                <label><input type="radio" name="lotN" value="10"> Les 10 prochains</label>
                <label><input type="radio" name="lotN" value="0"> Tous les non lus</label>`);
            window.MH.feuille({
                titre: 'Télécharger la sélection', hauteur: 'rapide', contenu,
                actions: [
                    { libelle: 'Télécharger', principal: true, onClick: (x) => { rendu = parseInt(contenu.querySelector('input:checked').value, 10); x.fermer(); } },
                    { libelle: 'Annuler', onClick: (x) => x.fermer() },
                ],
                onFermeture: () => resolve(rendu),
            });
        });
    }

    window.MHLot = { numero, aLire, cellule, csv, nomFichier, exporter, marquerLus, annulerMarquage, telecharger, choisirQuantite, COLONNES };
})();
