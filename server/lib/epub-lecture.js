// lib/epub-lecture.js — le sommaire, le texte et les images d'un EPUB sur disque (SRC-12)
// ------------------------------------------------------------
// Le navigateur sait déjà lire un EPUB importé. Un livre pris dans un catalogue
// se lit, lui, comme une source : chapitre par chapitre, depuis le serveur.
//
// Le fichier vient d'ailleurs, on ne lui fait donc pas confiance : le HTML rendu
// est réécrit balise par balise depuis une liste fermée, sans aucun attribut
// d'origine. Rien n'est filtré par expression régulière.
'use strict';
const chemins = require('path').posix;
const cheerio = require('cheerio');
const zip = require('./zip-lecture');

const MAX_TEXTE = 12 * 1024 * 1024, MAX_IMAGE = 15 * 1024 * 1024, MAX_PARTIES = 3000, PROFONDEUR = 150;
const GARDES = new Set(['p', 'em', 'i', 'b', 'strong', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'sup', 'sub', 'table', 'tbody', 'thead', 'tr', 'td', 'th', 'dl', 'dt', 'dd', 'small', 'figure', 'figcaption', 'pre', 'code', 'u', 's']);
const JETES = new Set(['script', 'style', 'link', 'meta', 'title', 'head', 'template', 'iframe', 'object', 'embed', 'audio', 'video', 'form', 'input', 'button', 'select', 'textarea', 'math', 'noscript']);
const BLOCS = new Set([...GARDES, 'div', 'section', 'article', 'main', 'aside', 'header', 'footer', 'nav', 'hr', 'center'].filter((n) => !['em', 'i', 'b', 'strong', 'sup', 'sub', 'small', 'code', 'u', 's'].includes(n)));
const ENVELOPPES = new Set(['html', 'body', 'div', 'section', 'article', 'main']);

const echapper = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const propre = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const local = (n) => String(n.name || '').split(':').pop().toLowerCase();
/** Des entités HTML, et des balises refermées comme en XML : ce qu'on trouve dans un EPUB. */
const analyser = (texte) => cheerio.load(texte, { xml: { xmlMode: false, recognizeSelfClosing: true } });
const nommes = ($, nom, dans) => $(dans || $.root()).find('*').toArray().filter((n) => local(n) === nom);

/** Un nœud et tout ce qu'il contient, dans l'ordre, sans récursion : un livre piégé imbrique des milliers de balises. */
function* parcourir(noeud) {
    const pile = [noeud];
    while (pile.length) {
        const n = pile.pop();
        yield n;
        const e = n.children || [];
        for (let i = e.length - 1; i >= 0; i--) pile.push(e[i]);
    }
}
const texteDe = (n) => { let t = ''; for (const x of parcourir(n)) if (x.type === 'text') t += x.data; return t; };

function resoudre(dossier, lien) {
    const [avant, ancre = ''] = String(lien || '').split('#');
    const lire = (x) => { try { return decodeURIComponent(x); } catch (e) { return x; } };
    return { fichier: avant ? chemins.normalize(chemins.join(dossier, lire(avant))) : '', ancre: lire(ancre) };
}

function ouvrir(chemin) {
    let liste;
    try { liste = new Map(zip.entrees(chemin).map((e) => [e.nom, e])); } catch (e) { throw new Error('Ce livre est illisible'); }
    const octets = (nom, max) => zip.lire(chemin, liste.get(nom), max);
    const texte = (nom) => { const b = octets(nom, MAX_TEXTE); return b ? b.toString('utf8').replace(/^\uFEFF/, '') : ''; };

    if (liste.has('META-INF/license.lcpl') || liste.has('META-INF/rights.xml')) throw new Error('Ce livre est protégé : il ne s’ouvre qu’avec l’application de son éditeur');
    const conteneur = cheerio.load(texte('META-INF/container.xml'), { xml: true });
    const opf = (nommes(conteneur, 'rootfile')[0] || { attribs: {} }).attribs['full-path'];
    if (!opf || !liste.has(opf)) throw new Error('Ce fichier n’est pas un EPUB');
    const $ = cheerio.load(texte(opf), { xml: true });
    const dossier = chemins.dirname(opf);

    const manifeste = new Map(nommes($, 'item').map((n) => [n.attribs.id, { fichier: resoudre(dossier, n.attribs.href).fichier, type: n.attribs['media-type'] || '', role: (n.attribs.properties || '').split(/\s+/) }]));
    const dos = nommes($, 'spine')[0];
    const parties = nommes($, 'itemref').filter((n) => n.attribs.linear !== 'no').map((n) => manifeste.get(n.attribs.idref))
        .filter((x) => x && liste.has(x.fichier)).slice(0, MAX_PARTIES).map((x) => x.fichier);
    if (!parties.length) throw new Error('Ce livre n’a pas de texte');

    // ── Fiche ──
    const champs = (nom) => nommes($, nom, nommes($, 'metadata')[0]).map((n) => propre($(n).text())).filter(Boolean);
    const parMeta = nommes($, 'meta').find((n) => n.attribs.name === 'cover');
    const couverture = [...manifeste.values()].find((x) => x.role.includes('cover-image')) || (parMeta && manifeste.get(parMeta.attribs.content)) || null;
    const fiche = {
        titre: champs('title')[0] || '', auteurs: champs('creator'), langues: champs('language'), sujets: champs('subject'),
        annee: +(/\d{4}/.exec(champs('date')[0] || '') || [])[0] || null,
        description: propre(cheerio.load(champs('description')[0] || '').text()),
        couverture: couverture && /^image\//.test(couverture.type) ? couverture.fichier : null,
    };

    // ── Sommaire : celui du livre (EPUB 3, puis EPUB 2) ──
    function sommaire() {
        const nav = [...manifeste.values()].find((x) => x.role.includes('nav'));
        if (nav) {
            const n$ = analyser(texte(nav.fichier));
            const navs = nommes(n$, 'nav');
            const tete = navs.find((n) => n.attribs['epub:type'] === 'toc') || navs[0];
            if (tete) return nommes(n$, 'a', tete).filter((a) => a.attribs.href).map((a) => ({ titre: propre(n$(a).text()), ...resoudre(chemins.dirname(nav.fichier), a.attribs.href) }));
        }
        const ncx = (dos && manifeste.get(dos.attribs.toc)) || [...manifeste.values()].find((x) => x.type === 'application/x-dtbncx+xml');
        if (!ncx) return [];
        const x$ = cheerio.load(texte(ncx.fichier), { xml: true });
        return nommes(x$, 'navpoint').map((n) => {
            const enfant = (nom) => x$(n).children().toArray().find((e) => local(e) === nom);
            return { titre: propre(x$(enfant('navlabel')).text()), ...resoudre(chemins.dirname(ncx.fichier), (enfant('content') || { attribs: {} }).attribs.src) };
        });
    }

    /** Les éléments d'une partie, une fois ôtées les enveloppes qui les tiennent tous. */
    function elements(fichier) {
        const p$ = analyser(texte(fichier));
        let racine = nommes(p$, 'body')[0] || p$.root()[0];
        for (let i = 0; i < 20; i++) {
            const enfants = (racine.children || []).filter((n) => n.type === 'tag' || (n.type === 'text' && n.data.trim()));
            if (enfants.length !== 1 || !ENVELOPPES.has(local(enfants[0]))) return enfants;
            racine = enfants[0];
        }
        return racine.children || [];
    }
    const contient = (n, ancre) => { for (const x of parcourir(n)) if (x.type === 'tag' && (x.attribs.id === ancre || x.attribs.name === ancre)) return true; return false; };

    let chapitres = null;
    function lister() {
        if (chapitres) return chapitres;
        const debuts = [];
        let vus = null, vuFichier = null;
        for (const e of sommaire().slice(0, MAX_PARTIES)) {
            const partie = parties.indexOf(e.fichier);
            if (partie < 0 || !e.titre) continue;
            let rang = 0;
            if (e.ancre) {
                if (vuFichier !== e.fichier) { vus = elements(e.fichier); vuFichier = e.fichier; }
                rang = Math.max(0, vus.findIndex((n) => contient(n, e.ancre)));
            }
            // Plusieurs entrées au même endroit, ou un renvoi en arrière : une seule suffit.
            const d = debuts.at(-1);
            if (d && (partie < d.partie || (partie === d.partie && rang <= d.rang))) continue;
            debuts.push({ titre: e.titre.slice(0, 200), partie, rang });
        }
        if (debuts.length > 1) { debuts[0].partie = 0; debuts[0].rang = 0; chapitres = debuts; }   // page de titre comprise
        else if (parties.length < 2) chapitres = [{ titre: 'Le livre entier', partie: 0, rang: 0 }];
        else chapitres = parties.map((f, i) => ({ titre: titreDe(elements(f)) || `Partie ${i + 1}`, partie: i, rang: 0 }));
        return chapitres;
    }
    function titreDe(noeuds) {
        for (const n of parcourir({ children: noeuds })) if (n.type === 'tag' && /^h[1-4]$/.test(local(n)) && propre(texteDe(n))) return propre(texteDe(n)).slice(0, 200);
        return '';
    }

    // ── Texte d'un chapitre ──
    function rendre(noeuds, dossierPartie, image, profondeur = 0) {
        let out = '';
        for (const n of noeuds) {
            if (n.type === 'text') { out += echapper(n.data); continue; }
            if (n.type !== 'tag') continue;
            const nom = local(n);
            if (JETES.has(nom)) continue;
            if (nom === 'br' || nom === 'hr') { out += `<${nom}>`; continue; }
            if (nom === 'img' || nom === 'image') {
                const { fichier } = resoudre(dossierPartie, n.attribs.src || n.attribs['xlink:href'] || n.attribs.href);
                if (fichier && liste.has(fichier) && zip.IMAGE.test(fichier)) out += `<img src="${echapper(image(fichier))}" alt="${echapper(n.attribs.alt || '')}" loading="lazy">`;
                continue;
            }
            const enfants = n.children || [];
            const dedans = profondeur > PROFONDEUR ? echapper(texteDe(n)) : rendre(enfants, dossierPartie, image, profondeur + 1);
            if (GARDES.has(nom)) out += dedans.trim() ? `<${nom}>${dedans}</${nom}>` : '';
            // Certains éditeurs écrivent leurs paragraphes en <div>.
            else if (nom === 'div' && dedans.trim() && !enfants.some((e) => e.type === 'tag' && BLOCS.has(local(e)))) out += `<p>${dedans}</p>`;
            else out += dedans;
        }
        return out;
    }
    function chapitre(i, image) {
        const c = lister()[i], suivant = lister()[i + 1];
        if (!c) return null;
        let html = '';
        const fin = suivant ? suivant.partie : parties.length - 1;
        for (let p = c.partie; p <= fin; p++) {
            const noeuds = elements(parties[p]).slice(p === c.partie ? c.rang : 0, suivant && p === suivant.partie ? suivant.rang : undefined);
            // Le lecteur écrit déjà le titre du chapitre : on ne le répète pas.
            if (p === c.partie && noeuds[0] && /^h[1-4]$/.test(local(noeuds[0])) && propre(texteDe(noeuds[0])).toLowerCase() === c.titre.toLowerCase()) noeuds.shift();
            html += rendre(noeuds, chemins.dirname(parties[p]), image) + '\n';
        }
        return { titre: c.titre, html: html.trim() };
    }

    return { fiche, parties, chapitres: lister, chapitre, image: (nom) => (zip.IMAGE.test(nom) ? octets(nom, MAX_IMAGE) : null) };
}

module.exports = { ouvrir };
