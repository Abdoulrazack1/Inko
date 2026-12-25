// ============================================================
// texte-vers-epub.js — texte, Markdown et DOCX deviennent un EPUB (FMT-07)
// ------------------------------------------------------------
// Pour ses propres lectures : un manuscrit, des notes de cours, une
// nouvelle envoyée par une amie. Le lecteur de romans sait lire l'EPUB ;
// plutôt que de lui apprendre trois formats de plus, on convertit ICI, au
// moment d'importer, comme archives.js le fait pour les CBR. Le fichier
// rangé est un EPUB ordinaire, lisible aussi par une liseuse.
//
// Ce qui est gardé : titres (qui découpent les chapitres), paragraphes,
// gras, italique, listes, citations. Ce qui ne l'est pas : images,
// tableaux, notes de bas de page d'un DOCX. Le texte d'abord.
// ============================================================
(function () {
    'use strict';
    if (window.MH?.versEpub) return;

    const FORMATS = /\.(txt|text|md|markdown|docx)$/i;
    const aConvertir = (nom) => FORMATS.test(nom || '');
    const nomEpub = (nom) => String(nom || 'texte').replace(FORMATS, '') + '.epub';

    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    /** UTF-8 si c'en est, sinon Windows-1252 (les vieux .txt de Windows). */
    function decoder(octets) {
        const u8 = octets instanceof Uint8Array ? octets : new Uint8Array(octets);
        try { return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^\uFEFF/, ''); }
        catch (e) { return new TextDecoder('windows-1252').decode(u8); }
    }

    // ── Markdown : le sous-ensemble qu'on écrit vraiment ──
    function enLigne(t) {
        return esc(t)
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (m, a, b) => `<strong>${a || b}</strong>`)
            .replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\*)/g, '$1<em>$2</em>')
            .replace(/(^|[^_\w])_([^_\s][^_]*)_(?!\w)/g, '$1<em>$2</em>');
    }

    /** Markdown → blocs { niveau?, html }. Un titre a un niveau, le reste non. */
    function blocsMarkdown(texte) {
        const blocs = [];
        let para = [], liste = null, citation = [];
        const fermerPara = () => { if (para.length) blocs.push({ html: `<p>${enLigne(para.join(' '))}</p>` }); para = []; };
        const fermerListe = () => { if (liste) blocs.push({ html: `<${liste.t}>${liste.items.map((i) => `<li>${enLigne(i)}</li>`).join('')}</${liste.t}>` }); liste = null; };
        const fermerCitation = () => { if (citation.length) blocs.push({ html: `<blockquote><p>${enLigne(citation.join(' '))}</p></blockquote>` }); citation = []; };
        const tout = () => { fermerPara(); fermerListe(); fermerCitation(); };
        for (const brute of texte.replace(/\r\n?/g, '\n').split('\n')) {
            const l = brute.trimEnd();
            let m;
            if (!l.trim()) { tout(); continue; }
            if ((m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(l))) { tout(); blocs.push({ niveau: m[1].length, texte: m[2], html: enLigne(m[2]) }); continue; }
            if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { tout(); blocs.push({ html: '<hr/>' }); continue; }
            if ((m = /^\s*>\s?(.*)$/.exec(l))) { fermerPara(); fermerListe(); citation.push(m[1]); continue; }
            if ((m = /^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/.exec(l))) {
                fermerPara(); fermerCitation();
                const t = m[1] ? 'ol' : 'ul';
                if (!liste || liste.t !== t) { fermerListe(); liste = { t, items: [] }; }
                liste.items.push(m[2]);
                continue;
            }
            fermerListe(); fermerCitation();
            para.push(l.trim());
        }
        tout();
        return blocs;
    }

    // ── Texte brut : paragraphes séparés par une ligne vide ──
    // « Chapitre 3 », « CHAPTER IV », « Prologue » seuls sur leur ligne font un titre.
    // « Chapitre 1 », « Prologue » : une division, jamais le titre d'un livre (« Livre de la jungle » en est un).
    const NUMERO_SEUL = /^(?:(?:chapitre|chapter|cap[ií]tulo|kapitel|partie|part)\s+(?:\d+|[IVXLC]+)\b|prologue\b|[ée]pilogue\b)/i;
    const TITRE_TEXTE = /^(chapitre|chapter|cap[ií]tulo|kapitel|partie|part|livre|book|prologue|[ée]pilogue|epilogue|interlude)\b[\s\dIVXLCDM.:–-]*.{0,60}$/i;
    function blocsTexte(texte) {
        const blocs = [];
        for (const p of texte.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
            const t = p.trim();
            if (!t) continue;
            if (!t.includes('\n') && t.length <= 80 && TITRE_TEXTE.test(t)) blocs.push({ niveau: 1, texte: t, html: esc(t) });
            else blocs.push({ html: `<p>${esc(t).replace(/\n/g, '<br/>')}</p>` });
        }
        return blocs;
    }

    // ── DOCX : word/document.xml, paragraphes et styles de titre ──
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    function blocsDocx(xml) {
        const doc = new DOMParser().parseFromString(xml, 'application/xml');
        const enfants = (n, nom) => [...n.childNodes].filter((c) => c.namespaceURI === W && c.localName === nom);
        const premier = (n, nom) => n.getElementsByTagNameNS(W, nom)[0] || null;
        const val = (n) => n?.getAttributeNS(W, 'val') ?? n?.getAttribute('w:val');
        const blocs = [];
        let liste = null;
        const fermerListe = () => { if (liste) blocs.push({ html: `<ul>${liste.map((i) => `<li>${i}</li>`).join('')}</ul>` }); liste = null; };
        const corps = premier(doc, 'body');
        if (!corps) return blocs;
        for (const p of corps.getElementsByTagNameNS(W, 'p')) {
            let html = '', brut = '';
            for (const r of p.getElementsByTagNameNS(W, 'r')) {
                const rpr = enfants(r, 'rPr')[0];
                const gras = rpr && enfants(rpr, 'b').length && val(enfants(rpr, 'b')[0]) !== '0';
                const ital = rpr && enfants(rpr, 'i').length && val(enfants(rpr, 'i')[0]) !== '0';
                let t = '';
                for (const c of r.childNodes) {
                    if (c.localName === 't') t += esc(c.textContent);
                    else if (c.localName === 'tab') t += ' ';
                    else if (c.localName === 'br') t += '<br/>';
                }
                brut += r.textContent;
                if (!t) continue;
                if (ital) t = `<em>${t}</em>`;
                if (gras) t = `<strong>${t}</strong>`;
                html += t;
            }
            const ppr = enfants(p, 'pPr')[0];
            const style = String(val(ppr && enfants(ppr, 'pStyle')[0]) || '');
            // « Heading1 », « Titre2 », « Überschrift3 » (accents ôtés) ; « Title » vaut un titre 1.
            const s = style.replace(/[^A-Za-z0-9]/g, '');
            const n = /^(?:heading|titre|berschrift|ttulo)(\d)$/i.exec(s) || (/^Title$/i.test(s) ? [null, '1'] : null);
            if (!brut.trim()) { fermerListe(); continue; }
            if (n) { fermerListe(); blocs.push({ niveau: Number(n[1]), texte: brut.trim(), html }); continue; }
            if (ppr && enfants(ppr, 'numPr').length) { (liste ||= []).push(html); continue; }
            fermerListe();
            blocs.push({ html: `<p>${html}</p>` });
        }
        fermerListe();
        return blocs;
    }

    /**
     * Découpe en chapitres au plus petit niveau de titre présent
     * (# s'il y en a, sinon ##…). Sans titre : un seul chapitre.
     */
    function chapitres(blocs, titreLivre) {
        const niveaux = blocs.filter((b) => b.niveau).map((b) => b.niveau);
        const coupe = niveaux.length ? Math.min(...niveaux) : 0;
        const out = [];
        let cur = null;
        for (const b of blocs) {
            if (coupe && b.niveau === coupe) { cur = { titre: b.texte, html: [`<h1>${b.html}</h1>`] }; out.push(cur); continue; }
            if (!cur) { cur = { titre: titreLivre, html: [] }; out.push(cur); }
            cur.html.push(b.niveau ? `<h${Math.min(6, b.niveau - coupe + 1)}>${b.html}</h${Math.min(6, b.niveau - coupe + 1)}>` : b.html);
        }
        return out.filter((c) => c.html.length);
    }

    const xhtml = (titre, corps, langue) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${esc(langue)}" lang="${esc(langue)}">
<head><meta charset="utf-8"/><title>${esc(titre)}</title></head>
<body>
${corps}
</body>
</html>`;

    function uuid() {
        if (crypto.randomUUID) return crypto.randomUUID();
        const b = crypto.getRandomValues(new Uint8Array(16));
        b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
        const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    }

    const nomChapitre = (i) => `chap${String(i + 1).padStart(3, '0')}.xhtml`;

    /**
     * Monte l'EPUB 3 (avec une table NCX pour les liseuses plus anciennes).
     * Un livre converti (FMT-06) apporte en plus ses images, sa couverture,
     * son sommaire et sa fiche ; un texte s'en passe.
     */
    async function monter({ titre, auteur, langue = 'fr', chap, images = [], couverture = '', sommaire = [], description = '', sujets = [], editeur = '', date = '', serie = '', numero = '' }) {
        const zip = new JSZip();
        zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
        zip.file('META-INF/container.xml', '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
        const id = 'urn:uuid:' + uuid();
        const fichiers = chap.map((c, i) => ({ ...c, nom: nomChapitre(i), id: `c${i + 1}` }));
        const table = sommaire.length ? sommaire : fichiers.map((c) => ({ titre: c.titre, lien: c.nom }));
        for (const c of fichiers) zip.file('OEBPS/' + c.nom, xhtml(c.titre, c.html.join('\n'), langue));
        for (const i of images) zip.file('OEBPS/' + i.nom, i.octets, { compression: 'STORE' });
        zip.file('OEBPS/nav.xhtml', xhtml(titre, `<nav epub:type="toc" id="toc"><h1>Sommaire</h1><ol>${table.map((c) => `<li><a href="${esc(c.lien)}">${esc(c.titre)}</a></li>`).join('')}</ol></nav>`, langue));
        zip.file('OEBPS/toc.ncx', `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${esc(id)}"/></head>
<docTitle><text>${esc(titre)}</text></docTitle><navMap>${table.map((c, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(c.titre)}</text></navLabel><content src="${esc(c.lien)}"/></navPoint>`).join('')}</navMap></ncx>`);
        const maintenant = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
        const champ = (nom, v) => (v ? `<dc:${nom}>${esc(v)}</dc:${nom}>\n` : '');
        const fiche = [].concat(auteur || []).map((a) => champ('creator', a)).join('') + champ('description', description) + sujets.map((s) => champ('subject', s)).join('')
            + champ('publisher', editeur) + champ('date', date)
            + (serie ? `<meta name="calibre:series" content="${esc(serie)}"/>\n${numero ? `<meta name="calibre:series_index" content="${esc(numero)}"/>\n` : ''}` : '')
            + (couverture ? '<meta name="cover" content="couverture"/>\n' : '');
        zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">${esc(id)}</dc:identifier>
<dc:title>${esc(titre)}</dc:title>
${fiche}<dc:language>${esc(langue)}</dc:language>
<meta property="dcterms:modified">${maintenant}</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
${fichiers.map((c) => `<item id="${c.id}" href="${c.nom}" media-type="application/xhtml+xml"/>`).join('\n')}
${images.map((im, i) => `<item id="${im.nom === couverture ? 'couverture' : `i${i + 1}`}" href="${im.nom}" media-type="${im.type}"${im.nom === couverture ? ' properties="cover-image"' : ''}/>`).join('\n')}
</manifest>
<spine toc="ncx">${fichiers.map((c) => `<itemref idref="${c.id}"/>`).join('')}</spine>
</package>`);
        return zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE' });
    }

    /** Le fichier converti, prêt à importer. Lève si rien n'est lisible. */
    async function versEpub(fichier) {
        if (typeof JSZip === 'undefined') throw new Error('Conversion indisponible sur cette page');
        const nom = fichier.name || 'texte.txt';
        const base = nom.replace(FORMATS, '').replace(/[._]+/g, ' ').trim() || 'Sans titre';
        let blocs, titre = base, auteur = '';
        if (/\.docx$/i.test(nom)) {
            const zip = await JSZip.loadAsync(await fichier.arrayBuffer());
            const doc = zip.file('word/document.xml');
            if (!doc) throw new Error('Ce DOCX ne contient pas de texte lisible');
            blocs = blocsDocx(await doc.async('string'));
            const core = await zip.file('docProps/core.xml')?.async('string');
            if (core) {
                const c = new DOMParser().parseFromString(core, 'application/xml');
                titre = c.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'title')[0]?.textContent?.trim() || titre;
                auteur = c.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'creator')[0]?.textContent?.trim() || '';
            }
        } else {
            const texte = decoder(await fichier.arrayBuffer());
            blocs = /\.(md|markdown)$/i.test(nom) ? blocsMarkdown(texte) : blocsTexte(texte);
            // Un seul titre de premier niveau tout en haut : c'est le titre du livre.
            const h1 = blocs.filter((b) => b.niveau === 1);
            // Sauf « Chapitre 1 » : le livre garde alors le nom du fichier.
            if (h1.length === 1 && blocs[0] === h1[0] && !NUMERO_SEUL.test(h1[0].texte)) { titre = h1[0].texte; blocs.shift(); }
        }
        const chap = chapitres(blocs, titre);
        if (!chap.length) throw new Error('Fichier vide : rien à importer');
        const blob = await monter({ titre, auteur, chap });
        return new File([blob], nomEpub(nom), { type: 'application/epub+zip' });
    }

    window.MH = window.MH || {};
    window.MH.versEpub = { esc, aConvertir, nomEpub, nomChapitre, versEpub, monter, decoder, blocsMarkdown, blocsTexte, blocsDocx, chapitres };
})();
