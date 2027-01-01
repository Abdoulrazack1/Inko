// ============================================================
// liseuse.js — envoyer un livre ou des chapitres à sa liseuse (INT-06)
// ------------------------------------------------------------
// Kindle et PocketBook reçoivent des EPUB et des PDF par courriel, jamais une
// archive d'images. Les planches sont donc converties ICI : réduites à la
// taille d'un écran de liseuse, en gris, les bandes verticales découpées, puis
// réunies dans un EPUB à pages fixes. Le hub ne fait que poster
// (server/lib/liseuse.js).
//
// Une série trop lourde pour un courriel part en plusieurs, coupée entre deux
// planches. Sans courriel réglé sur le hub, le même fichier s'enregistre : il se
// copie sur la liseuse avec un câble.
//
// Chargé au premier envoi, avec JSZip déjà sur la page.
// ============================================================
(function () {
    'use strict';
    // INT-06 : envoyer un livre à sa liseuse par courriel.
    const { appel, lire } = API.sources;
    API.liseuse = {
        etat:   ()             => lire('/me/liseuse'),
        import: (id, adresse)  => appel('POST', '/me/liseuse/import/' + encodeURIComponent(id), { adresse }),
        async envoyer(fichier, { adresse, titre }) {
            const fd = new FormData();
            fd.append('adresse', adresse); fd.append('titre', titre); fd.append('fichier', fichier, 'livre.epub');
            const r = await fetch(API.base + '/me/liseuse', { method: 'POST', credentials: 'include', headers: API.token ? { Authorization: 'Bearer ' + API.token } : {}, body: fd });
            if (!r.ok) { const d = await r.json().catch(() => ({})); throw Object.assign(new Error(d.error || 'Envoi impossible.'), { status: r.status, code: d.code, data: d }); }
            return r.json();
        },
    };
    if (window.MH?.liseuse) return;

    // Un Kindle Paperwhite ou une Kobo Libra : au-delà, la liseuse réduit elle-même.
    const LARGEUR = 1264, HAUTEUR = 1680, QUALITE = 0.8;
    const BANDE = 2.2;           // au-delà de ce rapport, c'est une bande verticale
    const MO = 1048576;
    const IMAGE = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;
    const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const naturel = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' }).compare;
    const nomFichier = (titre) => `${String(titre || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'livre'}.epub`;

    // ── Les planches ────────────────────────────────────────
    /**
     * Où couper une bande verticale : à la hauteur d'une page, reculée jusqu'à une
     * ligne unie s'il y en a une, pour ne pas trancher un dessin.
     * @param {number} hauteur
     * @param {number} page   hauteur d'une page, dans la même unité
     * @param {(y: number) => boolean} unie
     * @returns {{ y: number, h: number }[]}
     */
    function tranches(hauteur, page, unie) {
        const out = [];
        let y = 0;
        while (hauteur - y > page * 1.15) {
            let coupe = y + page;
            for (let k = coupe; k > y + page * 0.6; k--) if (unie(k)) { coupe = k; break; }
            out.push({ y, h: coupe - y });
            y = coupe;
        }
        out.push({ y, h: hauteur - y });
        return out;
    }
    /** `unie(y)` d'une image : lue sur une réduction, une ligne d'une seule teinte. */
    function lignesUnies(img) {
        const w = 48, h = Math.max(1, Math.round(img.height * w / img.width)), pas = img.height / h;
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0, w, h);
        const d = g.getImageData(0, 0, w, h).data;
        const oui = new Uint8Array(h);
        for (let y = 0; y < h; y++) {
            let min = 255, max = 0;
            for (let x = 0; x < w; x++) { const v = d[(y * w + x) * 4 + 1]; if (v < min) min = v; if (v > max) max = v; }
            oui[y] = max - min < 14 ? 1 : 0;
        }
        return (y) => !!oui[Math.min(h - 1, Math.round(y / pas))];
    }
    /** Une image → une ou plusieurs pages JPEG à la taille d'une liseuse. */
    async function enPages(blob, { gris }) {
        const img = await window.createImageBitmap(blob);
        const morceaux = img.height > img.width * BANDE ? tranches(img.height, img.width * HAUTEUR / LARGEUR, lignesUnies(img)) : [{ y: 0, h: img.height }];
        const pages = [];
        for (const m of morceaux) {
            // Une double page se regarde liseuse couchée : elle garde ses détails.
            const [L, H] = img.width > m.h * 1.1 ? [HAUTEUR, LARGEUR] : [LARGEUR, HAUTEUR];
            const k = Math.min(1, L / img.width, H / m.h);
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(m.h * k));
            const g = c.getContext('2d');
            g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);   // un PNG transparent virerait au noir
            g.drawImage(img, 0, m.y, img.width, m.h, 0, 0, c.width, c.height);
            if (gris) { g.globalCompositeOperation = 'saturation'; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); }
            const jpeg = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', QUALITE));
            pages.push({ jpeg, w: c.width, h: c.height });
            c.width = c.height = 0;   // rend la mémoire tout de suite
        }
        img.close?.();
        return pages;
    }

    /** Coupe la suite de pages en volumes qui tiennent chacun dans un courriel. */
    function volumes(pages, max) {
        const out = [[]];
        let poids = 0;
        for (const p of pages) {
            const n = p.jpeg.size + 1024;   // la page, sa feuille XHTML et son entrée de catalogue
            if (poids + n > max && out[out.length - 1].length) { out.push([]); poids = 0; }
            out[out.length - 1].push(p);
            poids += n;
        }
        return out;
    }

    /** Un EPUB 3 à pages fixes, comme Kindle et Kobo l'attendent pour une bande dessinée. */
    async function epubImages({ titre, auteur, langue, pages, droiteAGauche }) {
        const zip = new window.JSZip();
        const n4 = (i) => String(i + 1).padStart(4, '0');
        const id = 'urn:uuid:' + (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${crypto.getRandomValues(new Uint32Array(2)).join('')}`);
        zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
        zip.file('META-INF/container.xml', '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
        const page = (t, tete, corps) => `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><meta charset="utf-8"/><title>${esc(t)}</title>${tete}</head><body>${corps}</body></html>`;
        pages.forEach((p, i) => {
            zip.file(`OEBPS/img/${n4(i)}.jpg`, p.jpeg, { compression: 'STORE' });
            zip.file(`OEBPS/p${n4(i)}.xhtml`, page(`${i + 1}`, `<meta name="viewport" content="width=${p.w}, height=${p.h}"/><style>html,body{margin:0;padding:0}img{display:block;width:${p.w}px;height:${p.h}px}</style>`, `<img src="img/${n4(i)}.jpg" alt="Page ${i + 1}"/>`));
        });
        const reperes = pages.map((p, i) => [p.chapitre, i]).filter(([c, i]) => c && (i === 0 || c !== pages[i - 1].chapitre));
        const table = reperes.length ? reperes : [[titre, 0]];
        zip.file('OEBPS/nav.xhtml', page(titre, '', `<nav epub:type="toc"><ol>${table.map(([c, i]) => `<li><a href="p${n4(i)}.xhtml">${esc(c)}</a></li>`).join('')}</ol></nav>`));
        const max = pages.reduce((m, p) => (p.w * p.h > m.w * m.h ? p : m), pages[0]);
        zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" prefix="rendition: http://www.idpf.org/vocab/rendition/#">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">${esc(id)}</dc:identifier><dc:title>${esc(titre)}</dc:title>${auteur ? `<dc:creator>${esc(auteur)}</dc:creator>` : ''}<dc:language>${esc(langue || 'fr')}</dc:language>
<meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>
<meta property="rendition:layout">pre-paginated</meta><meta property="rendition:orientation">auto</meta><meta property="rendition:spread">none</meta>
<meta name="fixed-layout" content="true"/><meta name="book-type" content="comic"/><meta name="original-resolution" content="${max.w}x${max.h}"/><meta name="cover" content="i0001"/>
<meta name="primary-writing-mode" content="${droiteAGauche ? 'horizontal-rl' : 'horizontal-lr'}"/>
</metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
${pages.map((p, i) => `<item id="p${n4(i)}" href="p${n4(i)}.xhtml" media-type="application/xhtml+xml"/><item id="i${n4(i)}" href="img/${n4(i)}.jpg" media-type="image/jpeg"${i ? '' : ' properties="cover-image"'}/>`).join('\n')}
</manifest>
<spine${droiteAGauche ? ' page-progression-direction="rtl"' : ''}>${pages.map((p, i) => `<itemref idref="p${n4(i)}"/>`).join('')}</spine>
</package>`);
        return zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE' });
    }

    /**
     * Des images → un ou plusieurs EPUB. `images` : [{ lire: () => Promise<Blob|null>, chapitre? }].
     * Une image illisible est comptée, pas inventée.
     */
    async function convertir(images, o) {
        const pages = [];
        let manquantes = 0;
        for (let i = 0; i < images.length; i++) {
            if (o.arret?.()) return null;
            o.avance?.(i, images.length);
            try {
                const b = await images[i].lire();
                if (!b) throw new Error('absente');
                for (const p of await enPages(b, o)) pages.push({ ...p, chapitre: images[i].chapitre });
            } catch (e) { manquantes++; }
        }
        if (!pages.length) throw new Error('Aucune planche lisible à envoyer');
        const lots = volumes(pages, o.max);
        const livres = [];
        for (let i = 0; i < lots.length; i++) {
            const titre = lots.length > 1 ? `${o.titre} (${i + 1}/${lots.length})` : o.titre;
            livres.push({ titre, blob: await epubImages({ ...o, titre, pages: lots[i] }) });
        }
        return { livres, manquantes };
    }

    // ── Les textes ──────────────────────────────────────────
    const GARDEES = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'EM', 'STRONG', 'I', 'B', 'BR', 'HR', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'SUP', 'SUB']);
    /** Le texte d'un chapitre en XHTML sobre : des paragraphes, des titres, rien d'autre. */
    function enXhtml(contenu) {
        const brut = String(contenu || '');
        if (!/<[a-z][^>]*>/i.test(brut)) return brut.split(/\n\s*\n|\n/).map((l) => l.trim()).filter(Boolean).map((l) => `<p>${esc(l)}</p>`).join('\n');
        const doc = new DOMParser().parseFromString(brut, 'text/html');
        const rendre = (n) => {
            if (n.nodeType === 3) return esc(n.nodeValue);
            if (n.nodeType !== 1 || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|IFRAME|SVG)$/i.test(n.nodeName)) return '';
            const dedans = [...n.childNodes].map(rendre).join(''), nom = n.nodeName;
            if (/^(BR|HR)$/.test(nom)) return `<${nom.toLowerCase()}/>`;
            if (GARDEES.has(nom)) return `<${nom.toLowerCase()}>${dedans}</${nom.toLowerCase()}>`;
            return nom === 'DIV' && dedans.trim() && !/<(p|h\d|ul|ol|blockquote|hr)\b/.test(dedans) ? `<p>${dedans}</p>` : dedans;
        };
        return [...doc.body.childNodes].map(rendre).join('').trim();
    }
    async function livreTexte(chapitres, o) {
        const chap = chapitres.map((c) => ({ titre: o.nomDe(c), html: [`<h1>${esc(o.nomDe(c))}</h1>`, enXhtml(c.text)] }));
        return { livres: [{ titre: o.titre, blob: await window.MH.versEpub.monter({ titre: o.titre, auteur: o.auteur, langue: o.langue || 'fr', chap }) }], manquantes: 0 };
    }

    // ── La feuille ──────────────────────────────────────────
    function enregistrer(livres) {
        for (const l of livres) {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(l.blob);
            a.download = l.nom || nomFichier(l.titre);
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        }
    }

    /**
     * @param {{ titre: string, images?: boolean, importe?: number|string,
     *   preparer: (o: any) => Promise<{ livres: {titre: string, blob: Blob, nom?: string}[], manquantes: number }|null> }} o
     *   `importe` : un EPUB ou un PDF déjà sur le hub, envoyé tel quel.
     */
    async function ouvrir(o) {
        const Prefs = window.Storage;
        if (!window.MH.feuille) await window.MH.charger('assets/js/feuille.js');
        window.MH.poserStyle('mh-liseuse-css', `
        .lz{display:grid;gap:var(--sp-4);max-width:560px}
        .lz p{margin:0}
        .lz-titre{font-family:var(--font-head);font-size:var(--t-xl);font-weight:700;overflow-wrap:anywhere}
        .lz-champ{display:grid;gap:var(--sp-1);font-size:var(--t-s)}
        .lz-champ .champ{width:100%;box-sizing:border-box}
        .lz-champ small,.lz-aide{color:var(--text2);font-size:var(--t-s);line-height:1.5}
        .lz-aide strong{color:var(--text);overflow-wrap:anywhere}
        .lz-options{border-top:1px solid var(--border)}
        .lz-ligne{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-4);min-height:48px;
            border-bottom:1px solid var(--border);font-size:var(--t-s);cursor:pointer}
        .lz-etat:empty,.lz-erreur:empty{display:none}
        .lz-erreur{color:var(--red-text);font-size:var(--t-s)}
        .lz-jauge{height:3px;background:var(--border2)}
        .lz-jauge[hidden]{display:none}
        .lz-jauge i{display:block;height:100%;width:0;background:var(--text);transition:width var(--transition)}`);
        let etat = { possible: false, expediteur: null, pieceMax: 18 * MO };
        try { etat = await window.API.liseuse.etat(); } catch (e) { /* sans hub : le fichier s'enregistre */ }

        const form = document.createElement('form');
        form.className = 'lz';
        form.noValidate = true;
        const bascule = (nom, libelle, oui) => window.MH.html`<label class="lz-ligne"><span>${libelle}</span><input type="checkbox" class="bascule" name="${nom}"${oui ? window.MH.brut(' checked') : ''}></label>`;
        form.innerHTML = window.MH.html`
            <p class="lz-titre">${o.titre}</p>
            ${etat.possible ? window.MH.html`<label class="lz-champ"><span>Adresse de ta liseuse</span>
                <input class="champ" type="email" name="adresse" placeholder="nom@kindle.com" autocomplete="off" autocapitalize="none" spellcheck="false" value="${Prefs?.getPref?.('liseuse_adresse') || ''}">
                <small>Elle se trouve dans les réglages de la liseuse : @kindle.com ou @pbsync.com.</small></label>
                ${etat.expediteur ? window.MH.html`<p class="lz-aide">Kindle n’ouvre que les courriels approuvés. Ajoute <strong>${etat.expediteur}</strong> dans ton compte Amazon, une seule fois.</p>` : ''}`
        : window.INKO_NATIF?.dansApp ? window.MH.html`<p class="lz-aide">Envoie le livre à l’application de ta liseuse, comme Kindle, ou enregistre-le pour le copier avec un câble.</p>` : window.MH.html`<p class="lz-aide">Ce hub ne sait pas encore envoyer de courriels. Enregistre le fichier, puis copie-le sur ta liseuse avec un câble.</p>`}
            ${o.images ? window.MH.html`<div class="lz-options">${bascule('droite', 'Se lit de droite à gauche', Prefs?.getPref?.('readingDir') !== 'ltr')}${bascule('gris', 'En gris, plus léger', Prefs?.getPref?.('liseuse_gris') !== 'non')}</div>` : ''}
            <p class="lz-etat" role="status"></p>
            <div class="lz-jauge" hidden><i></i></div>
            <p class="lz-erreur" role="alert"></p>`;
        const etatTxt = form.querySelector('.lz-etat'), jauge = form.querySelector('.lz-jauge'), erreur = form.querySelector('.lz-erreur');
        const dire = (t, part) => {
            etatTxt.textContent = t;
            jauge.hidden = part == null;
            if (part != null) jauge.firstElementChild.style.width = Math.round(part * 100) + '%';
        };
        let occupe = false, ferme = false;
        const preparer = () => o.preparer({
            titre: o.titre, max: etat.pieceMax * 0.96, arret: () => ferme,
            gris: !!form.elements.gris?.checked, droiteAGauche: !!form.elements.droite?.checked,
            avance: (i, n) => dire(`Conversion : ${i + 1} sur ${n}`, i / n),
        });
        const travailler = async (f, quoi) => {
            if (occupe) return;
            occupe = true; erreur.textContent = '';
            if (form.elements.gris) Prefs?.setPref?.('liseuse_gris', form.elements.gris.checked ? 'oui' : 'non');
            try { if (await quoi() !== false && !ferme) f.fermer(); }
            catch (e) { dire(''); erreur.textContent = e.network ? 'Le hub ne répond pas. Réessaie dans un instant.' : (e.data?.error || e.message); }
            finally { occupe = false; }
        };
        // Dans l'app Android : la feuille de partage donne le fichier à l'application Kindle, à un courriel, à Drive… (MOB-31)
        const partageable = !!window.INKO_NATIF?.dansApp && !!navigator.canShare?.({ files: [new File([], 'x.epub')] });
        const partager = (f) => travailler(f, async () => {
            dire('Préparation…');
            const r = await preparer();
            if (!r) return false;
            for (const l of r.livres) await navigator.share({ files: [new File([l.blob], l.nom || nomFichier(l.titre), { type: l.blob.type })] });
        });
        const surPlace = (f) => travailler(f, async () => {
            dire('Préparation…');
            const r = await preparer();
            if (!r) return false;
            enregistrer(r.livres);
            window.MH.toast(r.livres.length > 1 ? `${r.livres.length} fichiers enregistrés` : 'Fichier enregistré');
        });
        const poster = (f) => travailler(f, async () => {
            const adresse = form.elements.adresse.value.trim();
            if (!adresse) { erreur.textContent = 'Écris d’abord l’adresse de ta liseuse.'; form.elements.adresse.focus(); return false; }
            let manquantes = 0;
            if (o.importe != null) { dire('Envoi…'); await window.API.liseuse.import(o.importe, adresse); }
            else {
                dire('Préparation…');
                const r = await preparer();
                if (!r) return false;
                manquantes = r.manquantes;
                for (let i = 0; i < r.livres.length; i++) {
                    if (ferme) return false;
                    dire(r.livres.length > 1 ? `Envoi : ${i + 1} sur ${r.livres.length}` : 'Envoi…', i / r.livres.length);
                    await window.API.liseuse.envoyer(r.livres[i].blob, { adresse, titre: r.livres[i].titre });
                }
            }
            Prefs?.setPref?.('liseuse_adresse', adresse);
            window.MH.toast('Envoyé. Le livre arrive sur ta liseuse dans quelques minutes.' + (manquantes ? ` ${manquantes} planche${manquantes > 1 ? 's' : ''} illisible${manquantes > 1 ? 's' : ''}, non incluse${manquantes > 1 ? 's' : ''}.` : ''), 5000);
        });
        const f = window.MH.feuille({
            titre: 'Envoyer à ma liseuse', hauteur: 'filtres', contenu: form, onFermeture: () => { ferme = true; },
            actions: etat.possible
                ? [{ libelle: 'Enregistrer le fichier', onClick: surPlace }, { libelle: 'Envoyer', principal: true, onClick: poster }]
                : partageable ? [{ libelle: 'Enregistrer le fichier', onClick: surPlace }, { libelle: 'Envoyer', principal: true, onClick: partager }]
                : [{ libelle: 'Annuler', onClick: (x) => x.fermer() }, { libelle: 'Enregistrer le fichier', principal: true, onClick: surPlace }],
        });
        form.addEventListener('submit', (e) => { e.preventDefault(); if (etat.possible) poster(f); });
        return f;
    }

    /** Un fichier importé : EPUB et PDF partent tels quels, une archive est convertie. */
    function importe(it) {
        const meta = it.meta || {};
        const images = it.type === 'cbz';
        return ouvrir({
            titre: it.title, images, importe: images ? null : it.id,
            preparer: async (o) => {
                const fichier = await window.API.local.contenu(it.id);
                if (!images) return { livres: [{ titre: it.title, blob: fichier, nom: nomFichier(it.title).replace(/epub$/, it.type) }], manquantes: 0 };
                const zip = await window.JSZip.loadAsync(fichier);
                const noms = Object.values(zip.files).filter((e) => !e.dir && IMAGE.test(e.name) && !/(^|\/)(__MACOSX|\.)/.test(e.name)).map((e) => e.name).sort(naturel);
                const dossiers = new Set(noms.map((n) => n.split('/').slice(0, -1).join('/')));
                return convertir(noms.map((n) => ({ lire: () => zip.file(n).async('blob'), chapitre: dossiers.size > 1 ? n.split('/').slice(-2)[0] : '' })),
                    { ...o, auteur: (meta.auteurs || [])[0], langue: meta.langue });
            },
        });
    }

    /** Des chapitres téléchargés d'une même série ; `lirePage(chapitre, i)` rend une planche, ou null. */
    async function chapitres(liste, titre, lirePage) {
        const nomDe = (c) => c.chapterTitle || `Chapitre ${c.chapterNum}`;
        const images = liste.some((c) => c.kind !== 'novel');
        if (!images && !window.MH.versEpub) await window.MH.charger('assets/js/texte-vers-epub.js');
        return ouvrir({
            titre, images,
            preparer: (o) => (images
                ? convertir(liste.filter((c) => c.kind !== 'novel').flatMap((c) => c.pages.map((_, i) => ({ lire: () => lirePage(c, i), chapitre: nomDe(c) }))), { ...o, langue: liste[0].lang })
                : livreTexte(liste, { ...o, nomDe, langue: liste[0].lang })),
        });
    }

    window.MH.liseuse = { importe, chapitres, _internes: { tranches, volumes, enXhtml, epubImages, enPages, convertir } };
})();
