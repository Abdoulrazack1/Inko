// ============================================================
// archives.js — CBR, CB7 et CBT convertis en CBZ avant l’import (FMT-01)
// ------------------------------------------------------------
// Le lecteur intégré lit le ZIP (JSZip). Plutôt que de lui apprendre trois
// formats de plus, on convertit ICI, chez la personne, au moment d’importer :
// le fichier rangé est un CBZ ordinaire, lisible partout, et le serveur
// n’ouvre toujours aucune archive envoyée (voir import.js, AMEL-25).
//
// Le décodeur (libarchive.js : libarchive compilé en WebAssembly, licence
// BSD, enveloppe MIT) n’est chargé qu’à la première archive de ce genre :
// 1 Mo que la plupart ne téléchargent jamais. Il tourne dans un Worker.
// ============================================================
(function () {
    'use strict';

    const AUTRES = /\.(cbr|cb7|cbt|rar|7z|tar)$/i;
    const IMAGE = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;
    const COMPAGNONS = /(^|\/)comicinfo\.xml$/i;
    // Fichiers parasites que les outils d’archivage glissent dans les dossiers.
    const PARASITE = /(^|\/)(__macosx\/|\.)|(^|\/)thumbs\.db$/i;

    /** Ce fichier doit-il être converti avant l’import ? */
    function aConvertir(nom) { return AUTRES.test(nom || ''); }

    /** Nom du CBZ produit : même nom, extension changée. */
    function nomCbz(nom) { return String(nom || 'archive').replace(AUTRES, '') + '.cbz'; }

    /**
     * Tri naturel des chemins : « 2.jpg » avant « 10.jpg », dossier par dossier.
     * C’est l’ordre de lecture attendu, quel que soit l’ordre dans l’archive.
     */
    const comparer = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' }).compare;

    /**
     * Garde les planches et ComicInfo.xml, écarte le reste, dans l’ordre de lecture.
     * @param {{chemin: string}[]} entrees
     */
    function trier(entrees) {
        const gardees = entrees.filter((e) => !PARASITE.test(e.chemin) && (IMAGE.test(e.chemin) || COMPAGNONS.test(e.chemin)));
        return gardees.sort((a, b) => comparer(a.chemin, b.chemin));
    }

    let charge = null;
    function decodeur() {
        if (!charge) {
            const base = new URL('assets/vendor/libarchive/', document.baseURI).href;
            charge = new Promise((ok, non) => {
                const s = document.createElement('script');
                s.type = 'module';
                s.src = base + 'charger.js';
                s.onload = () => (window.INKO_LIBARCHIVE ? ok(window.INKO_LIBARCHIVE) : non(new Error('libarchive')));
                s.onerror = () => { s.remove(); non(new Error('libarchive')); };
                document.head.append(s);
            }).then((A) => { A.init({ workerUrl: base + 'worker-bundle.js' }); return A; })
                .catch((e) => { charge = null; throw e; });
        }
        return charge;
    }

    function erreur(message) { const e = new Error(message); e.conversion = true; return e; }

    /**
     * Lit l’archive et renvoie un CBZ (File). `progression(p)` reçoit 0..1.
     * Une archive chiffrée, abîmée ou sans image est refusée avec un message clair.
     * @param {File} fichier
     * @param {(p: number) => void} [progression]
     */
    async function versCbz(fichier, progression) {
        if (typeof JSZip === 'undefined') throw erreur('Le compresseur (JSZip) n’est pas chargé.');
        let Archive;
        try { Archive = await decodeur(); }
        catch (e) { throw erreur('Le décodeur d’archives n’a pas pu se charger. Recharge la page, puis réessaie.'); }

        let archive;
        try { archive = await Archive.open(fichier); }
        catch (e) { throw erreur('Archive illisible : le fichier est peut-être abîmé.'); }
        try {
            if (archive.hasEncryptedData && await archive.hasEncryptedData()) throw erreur('Archive protégée par un mot de passe : Inko ne peut pas l’ouvrir.');
            let liste;
            try { liste = await archive.getFilesArray(); }
            catch (e) { throw erreur('Archive illisible : le fichier est peut-être abîmé.'); }
            const entrees = trier(liste.map((x) => ({ chemin: (x.path || '') + (x.file && x.file.name || ''), fichier: x.file })));
            const planches = entrees.filter((e) => IMAGE.test(e.chemin));
            if (!planches.length) throw erreur('Aucune image dans cette archive.');

            const zip = new JSZip();
            let n = 0;
            for (const e of entrees) {
                let contenu;
                try { contenu = await e.fichier.extract(); }
                catch (err) { throw erreur(`Impossible d’extraire « ${e.chemin} » : l’archive est peut-être abîmée.`); }
                // Les images sont déjà compressées : les ranger telles quelles va plus vite.
                zip.file(e.chemin, contenu, { compression: IMAGE.test(e.chemin) ? 'STORE' : 'DEFLATE' });
                n++;
                if (progression) progression(0.8 * n / entrees.length);
            }
            const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.comicbook+zip' },
                (m) => { if (progression) progression(0.8 + 0.2 * (m.percent / 100)); });
            return new File([blob], nomCbz(fichier.name), { type: 'application/zip', lastModified: fichier.lastModified || Date.now() });
        } finally {
            try { await archive.close(); } catch (e) { /* déjà fermée */ }
        }
    }

    window.MH = window.MH || {};
    window.MH.archives = { aConvertir, nomCbz, trier, versCbz };
})();
