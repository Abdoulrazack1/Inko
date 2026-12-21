// ============================================================
// metadonnees-fichier.js — ce que les fichiers disent d’eux-mêmes (FMT-03)
// ------------------------------------------------------------
// Un CBZ porte souvent un ComicInfo.xml (série, numéro, auteurs, genres), un
// EPUB son paquet OPF (Dublin Core, plus la série façon Calibre ou EPUB 3).
// On les lit à l’import, chez la personne, et on envoie au hub un petit objet
// déjà trié ; le hub ne fait que le borner (local.controller.js).
// ============================================================
(function () {
    'use strict';

    const net = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    const liste = (v) => [...new Set(net(v).split(/[,;]/).map(net).filter(Boolean))];
    const nombre = (v) => { const s = net(v).replace(',', '.'); return /^\d+(\.\d+)?$/.test(s) ? s.replace(/^0+(?=\d)/, '').replace(/\.0+$/, '') : ''; };
    const annee = (v) => { const m = net(v).match(/\b(1[5-9]\d\d|20\d\d)\b/); return m ? Number(m[1]) : null; };

    /** Retire les champs vides : l’objet envoyé reste minimal. */
    function compact(o) {
        const r = {};
        for (const [k, v] of Object.entries(o)) {
            if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
            r[k] = v;
        }
        return r;
    }

    function xml(texte) {
        const doc = new DOMParser().parseFromString(String(texte || ''), 'application/xml');
        return doc.getElementsByTagName('parsererror').length ? null : doc;
    }
    // Les espaces de noms varient d’un outil à l’autre (dc:, opf:, aucun) :
    // on compare le nom local, sans préfixe.
    function tous(racine, nom) {
        return [...racine.getElementsByTagName('*')].filter((e) => (e.localName || e.nodeName).toLowerCase() === nom.toLowerCase());
    }
    const premier = (racine, nom) => net(tous(racine, nom)[0]?.textContent);

    /** ComicInfo.xml (format ComicRack, repris par Komga, Kavita, Mylar…). */
    function comicInfo(texte) {
        const doc = xml(texte);
        if (!doc) return {};
        const r = doc.documentElement;
        const auteurs = [];
        for (const role of ['Writer', 'Penciller', 'Inker', 'Colorist', 'CoverArtist']) {
            for (const n of liste(premier(r, role))) if (!auteurs.includes(n)) auteurs.push(n);
        }
        return compact({
            titre: premier(r, 'Title'),
            serie: premier(r, 'Series'),
            numero: nombre(premier(r, 'Number')),
            tome: nombre(premier(r, 'Volume')),
            auteurs,
            genres: [...new Set([...liste(premier(r, 'Genre')), ...liste(premier(r, 'Tags'))])],
            resume: premier(r, 'Summary').slice(0, 2000),
            annee: annee(premier(r, 'Year')),
            langue: premier(r, 'LanguageISO').toLowerCase().slice(0, 12),
            editeur: premier(r, 'Publisher'),
        });
    }

    /** Paquet OPF d’un EPUB : Dublin Core, série Calibre ou EPUB 3. */
    function opf(texte) {
        const doc = xml(texte);
        if (!doc) return {};
        const meta = tous(doc, 'metadata')[0] || doc.documentElement;
        const metas = tous(meta, 'meta');
        const parNom = (n) => net(metas.find((m) => m.getAttribute('name') === n)?.getAttribute('content'));
        // EPUB 3 : <meta property="belongs-to-collection" id="c">Série</meta>
        // puis <meta refines="#c" property="group-position">3</meta>.
        const collection = metas.find((m) => m.getAttribute('property') === 'belongs-to-collection');
        const position = collection && metas.find((m) => m.getAttribute('refines') === '#' + collection.getAttribute('id')
            && m.getAttribute('property') === 'group-position');
        return compact({
            titre: premier(meta, 'title'),
            serie: parNom('calibre:series') || net(collection?.textContent),
            numero: nombre(parNom('calibre:series_index') || position?.textContent),
            auteurs: [...new Set(tous(meta, 'creator').map((e) => net(e.textContent)).filter(Boolean))],
            genres: [...new Set(tous(meta, 'subject').flatMap((e) => liste(e.textContent)))],
            // Le résumé d’un EPUB est souvent du HTML échappé : on n’en garde que le texte.
            resume: net(premier(meta, 'description').replace(/<[^>]*>/g, ' ')).slice(0, 2000),
            annee: annee(premier(meta, 'date')),
            langue: premier(meta, 'language').toLowerCase().slice(0, 12),
            editeur: premier(meta, 'publisher'),
        });
    }

    /**
     * Le titre à montrer : celui du fichier s’il en déclare un, sinon la série
     * et son numéro (« Berserk n° 3 »), sinon `defaut`.
     */
    function titre(m, defaut) {
        if (m && m.serie) {
            const rang = m.tome ? ` T. ${m.tome}` : (m.numero ? ` n° ${m.numero}` : '');
            if (m.titre && m.titre.toLowerCase() !== m.serie.toLowerCase()) return m.serie + rang + ' — ' + m.titre;
            return m.serie + rang;
        }
        return (m && m.titre) || defaut || '';
    }

    window.MH = window.MH || {};
    window.MH.metaFichier = { comicInfo, opf, titre };
})();
