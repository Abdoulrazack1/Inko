// lib/epub-ecriture.js — le texte d'un chapitre devient un EPUB (INT-01)
// ------------------------------------------------------------
// Une liseuse ne lit pas le HTML d'une source : elle lit des EPUB. Le texte
// est nettoyé (une liste de balises permises, aucun script, aucune adresse
// distante), découpé à ses titres pour que la liseuse ait un sommaire, et ses
// images y sont rangées : le livre se lit ensuite sans réseau.
'use strict';
const cheerio = require('cheerio');
const { zipEntier } = require('./zip-ecriture');

const PERMISES = new Set(['p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'em', 'i', 'b', 'strong', 'u', 's', 'sup', 'sub', 'small',
    'blockquote', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'pre', 'code', 'span', 'div', 'img', 'figure', 'figcaption',
    'table', 'thead', 'tbody', 'tr', 'td', 'th', 'ruby', 'rt', 'rp', 'q', 'cite']);
const EN_LIGNE = new Set(['br', 'em', 'i', 'b', 'strong', 'u', 's', 'sup', 'sub', 'small', 'span', 'code', 'ruby', 'q', 'cite', 'img']);
const JETEES = 'script,style,iframe,object,embed,noscript,template,form,input,button,select,textarea,svg,math,video,audio,link,meta,head,title';
const IMAGES_MAX = 60;
const PARTIE_MAX = 250000;   // au-delà, une vieille liseuse peine à tourner la page
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };

const xml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
    // eslint-disable-next-line no-control-regex -- interdits dans un XML : l'EPUB entier serait refusé
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

const page = (titre, corps, langue) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${xml(langue)}" lang="${xml(langue)}">
<head><title>${xml(titre)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>${corps}</body></html>`;

const STYLE = 'body{margin:0 4%}p{margin:0;text-indent:1.2em}h1,h2,h3{margin:2em 0 1em;text-align:center;line-height:1.25}h1+p,h2+p,h3+p,hr+p{text-indent:0}hr{margin:1.5em 30%}blockquote{margin:1em 5%}img{max-width:100%;height:auto}figure{margin:1em 0;text-align:center}\n';

/** HTML d'une source → parties { titre, corps } en XHTML, et les images à joindre. */
async function decouper(html, obtenirImage) {
    const $ = cheerio.load(String(html || ''), null, false);
    $(JETEES).remove();
    const images = [];
    for (const el of $('*').toArray()) {
        if (el.tagName === 'img') {
            const src = String($(el).attr('src') || $(el).attr('data-src') || ''), alt = String($(el).attr('alt') || '');
            const img = images.length < IMAGES_MAX && /^https?:\/\//i.test(src) && obtenirImage ? await obtenirImage(src).catch(() => null) : null;
            if (!img || !EXT[img.type]) { $(el).remove(); continue; }
            const nom = `image-${images.length + 1}.${EXT[img.type]}`;
            images.push({ nom, type: img.type, buf: img.buf });
            el.attribs = { src: nom, alt };
            continue;
        }
        if (!PERMISES.has(el.tagName)) { $(el).replaceWith($(el).contents()); continue; }
        el.attribs = {};
    }
    const parties = [];
    let partie = null, taille = 0, ligne = '';
    const poser = (rendu, titre) => {
        if (!partie || (titre && !partie.queTitres) || taille > PARTIE_MAX) {
            partie = { titre: titre || null, corps: '', queTitres: true };
            parties.push(partie);
            taille = 0;
        }
        if (!titre) partie.queTitres = false; else if (!partie.titre) partie.titre = titre;
        partie.corps += rendu + '\n';
        taille += rendu.length;
    };
    // Un texte posé sans paragraphe n'est pas permis au premier niveau d'un
    // EPUB : ce qui se suit devient un paragraphe, un double saut l'arrête.
    const fermerLigne = () => { if (ligne.replace(/<br\/>/g, '').trim()) poser(`<p>${ligne.replace(/^(\s|<br\/>)+|(\s|<br\/>)+$/g, '')}</p>`); ligne = ''; };
    // Beaucoup de sources enveloppent tout dans un seul bloc : on regarde dedans.
    let noeuds = $.root().contents().toArray();
    for (let blocs = noeuds.filter((n) => n.type === 'tag'); blocs.length === 1 && blocs[0].tagName === 'div'; blocs = noeuds.filter((n) => n.type === 'tag')) noeuds = $(blocs[0]).contents().toArray();
    for (const n of noeuds) {
        if (n.type === 'text') { ligne += xml(n.data); continue; }
        if (n.type !== 'tag') continue;
        if (EN_LIGNE.has(n.tagName)) {
            if (n.tagName === 'br' && /<br\/>\s*$/.test(ligne)) fermerLigne(); else ligne += $.xml(n);
            continue;
        }
        fermerLigne();
        const titre = /^h[1-3]$/.test(n.tagName) ? $(n).text().replace(/\s+/g, ' ').trim() : '';
        // Un paragraphe vide n'est qu'un écart : la feuille de style s'en charge.
        if (!$(n).text().trim() && n.tagName !== 'hr' && !$(n).find('img').length) continue;
        poser($.xml(n), titre);
    }
    fermerLigne();
    return { parties, images };
}

/**
 * @param {{ id: string, titre: string, serie?: string, numero?: any, auteur?: string, langue?: string, html: string,
 *           couverture?: { buf: Buffer, type: string } | null, obtenirImage?: (url: string) => Promise<any> }} o
 * @returns {Promise<Buffer>}
 */
async function epubDeTexte({ id, titre, serie, numero, auteur, langue = 'fr', html, couverture = null, obtenirImage }) {
    const { parties, images } = await decouper(html, obtenirImage);
    if (!parties.length) throw new Error('Ce chapitre est vide');
    const couv = couverture && EXT[couverture.type] ? { nom: `couverture.${EXT[couverture.type]}`, ...couverture } : null;
    const fichiers = parties.map((p, i) => ({ nom: `partie-${i + 1}.xhtml`, titre: p.titre || (i ? `${titre} (${i + 1})` : titre), corps: p.corps }));
    const lang = /^[a-z]{2,3}(-[a-z0-9]+)*$/i.test(langue || '') ? langue : 'fr';
    const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">${xml(id)}</dc:identifier><dc:title>${xml(titre)}</dc:title><dc:language>${lang}</dc:language>${auteur ? `<dc:creator>${xml(auteur)}</dc:creator>` : ''}
<meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>${serie ? `
<meta property="belongs-to-collection" id="serie">${xml(serie)}</meta><meta refines="#serie" property="collection-type">series</meta>${numero != null ? `<meta refines="#serie" property="group-position">${xml(numero)}</meta>` : ''}
<meta name="calibre:series" content="${xml(serie)}"/>${numero != null ? `<meta name="calibre:series_index" content="${xml(numero)}"/>` : ''}` : ''}${couv ? '<meta name="cover" content="couverture"/>' : ''}
</metadata>
<manifest><item id="nav" href="sommaire.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="sommaire.ncx" media-type="application/x-dtbncx+xml"/><item id="style" href="style.css" media-type="text/css"/>
${couv ? `<item id="couverture" href="${couv.nom}" media-type="${couv.type}" properties="cover-image"/>\n` : ''}${fichiers.map((f, i) => `<item id="p${i + 1}" href="${f.nom}" media-type="application/xhtml+xml"/>`).join('')}
${images.map((m, i) => `<item id="i${i + 1}" href="${m.nom}" media-type="${m.type}"/>`).join('')}</manifest>
<spine toc="ncx">${fichiers.map((f, i) => `<itemref idref="p${i + 1}"/>`).join('')}</spine></package>`;
    const ncx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${xml(id)}"/></head><docTitle><text>${xml(titre)}</text></docTitle>
<navMap>${fichiers.map((f, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${xml(f.titre)}</text></navLabel><content src="${f.nom}"/></navPoint>`).join('')}</navMap></ncx>`;
    const T = { comprimer: true };
    return zipEntier([
        ['mimetype', 'application/epub+zip'],   // en tête et sans compression : c'est à cela qu'une liseuse reconnaît un EPUB
        ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/livre.opf" media-type="application/oebps-package+xml"/></rootfiles></container>', T],
        ['OEBPS/livre.opf', opf, T],
        ['OEBPS/sommaire.ncx', ncx, T],
        ['OEBPS/sommaire.xhtml', page(titre, `<nav epub:type="toc"><h1>${xml(titre)}</h1><ol>${fichiers.map((f) => `<li><a href="${f.nom}">${xml(f.titre)}</a></li>`).join('')}</ol></nav>`, lang), T],
        ['OEBPS/style.css', STYLE, T],
        ...fichiers.map((f) => [`OEBPS/${f.nom}`, page(f.titre, f.corps, lang), T]),
        ...(couv ? [[`OEBPS/${couv.nom}`, couv.buf]] : []),
        ...images.map((m) => [`OEBPS/${m.nom}`, m.buf]),
    ]);
}

module.exports = { epubDeTexte, _decouper: decouper };
