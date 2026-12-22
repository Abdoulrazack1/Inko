// ============================================================
// livre-vers-epub.js — MOBI, AZW3 et FB2 deviennent un EPUB (FMT-06)
// ------------------------------------------------------------
// Les livres achetés sans verrou ou tirés d'une vieille liseuse arrivent
// souvent dans ces formats. Comme archives.js pour les CBR et
// texte-vers-epub.js pour les DOCX, on convertit ICI, au moment d'importer :
// ce qui est rangé est un EPUB ordinaire, que le lecteur et les liseuses
// savent déjà ouvrir.
//
// Un livre verrouillé (DRM) n'est pas ouvert : on le dit, et c'est tout.
//
// Gardé : chapitres et sommaire, images, couverture, titre, auteurs, gras,
// italique, notes. Pas gardé : polices et mise en page de l'éditeur.
//
// Formats décrits par le wiki MobileRead (« MOBI », « KF8 », « PDB ») et par
// le schéma FictionBook 2.
// ============================================================
(function () {
    'use strict';
    const V = window.MH?.versEpub;
    if (!V || window.MH.livreVersEpub) return;

    const FORMATS = /\.(mobi|azw3?|prc|fb2|fbz|fb2\.zip)$/i;
    const aConvertir = (nom) => FORMATS.test(nom || '');
    const nomEpub = (nom) => String(nom || 'livre').replace(FORMATS, '') + '.epub';
    const esc = V.esc;
    const MAX_TEXTE = 60 * 1024 * 1024;
    const erreurVerrou = () => new Error('Ce livre est protégé : il ne s’ouvre qu’avec l’application de son éditeur');

    // ── Octets ──
    /** Une suite d'octets devient un texte d'un caractère par octet : les positions du livre y restent justes. */
    function enBinaire(o) {
        let s = '';
        for (let i = 0; i < o.length; i += 0x8000) s += String.fromCharCode.apply(null, o.subarray(i, i + 0x8000));
        return s;
    }
    function enOctets(s) {
        const o = new Uint8Array(s.length);
        for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i);
        return o;
    }
    function coller(liste) {
        const o = new Uint8Array(liste.reduce((n, x) => n + x.length, 0));
        let i = 0;
        for (const x of liste) { o.set(x, i); i += x.length; }
        return o;
    }
    const vue = (o) => new DataView(o.buffer, o.byteOffset, o.byteLength);
    const mot = (o, i, n) => enBinaire(o.subarray(i, i + n));

    const IMAGES = [
        ['image/jpeg', 'jpg', (o) => o[0] === 0xFF && o[1] === 0xD8],
        ['image/png', 'png', (o) => mot(o, 1, 3) === 'PNG'],
        ['image/gif', 'gif', (o) => mot(o, 0, 4) === 'GIF8'],
        ['image/webp', 'webp', (o) => mot(o, 0, 4) === 'RIFF' && mot(o, 8, 4) === 'WEBP'],
    ];
    /** Range les images du livre à mesure qu'on les rencontre, une seule fois chacune. */
    function albumDe(lire) {
        const images = [], noms = new Map();
        return {
            images,
            nom(cle) {
                if (!noms.has(cle)) {
                    const octets = lire(cle), genre = octets && IMAGES.find((g) => g[2](octets));
                    if (genre) images.push({ nom: `img${String(images.length + 1).padStart(4, '0')}.${genre[1]}`, type: genre[0], octets });
                    noms.set(cle, genre ? images[images.length - 1].nom : null);
                }
                return noms.get(cle);
            },
        };
    }

    // ── HTML du livre → XHTML propre ──
    const GARDES = new Set(['p', 'div', 'span', 'section', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'em', 'strong', 'i', 'b', 'u', 's', 'small', 'big', 'sub', 'sup',
        'cite', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'figure', 'figcaption',
        'a', 'ruby', 'rt', 'rp', 'del', 'ins']);
    const JETES = new Set(['script', 'style', 'title', 'head', 'template', 'iframe', 'object', 'embed', 'audio', 'video', 'form', 'input', 'button', 'select', 'textarea', 'math', 'noscript']);
    const propre = (t) => String(t || '').replace(/\s+/g, ' ').trim();
    // Les caractères de contrôle, interdits en XML, traînent dans les vieux livres.
    // eslint-disable-next-line no-control-regex
    const texteXml = (t) => esc(String(t).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ''));
    const idXml = (t) => { const s = String(t).replace(/[^\w.-]/g, '_'); return /^[A-Za-z_]/.test(s) ? s : '_' + s; };

    /** Ce qu'une feuille de style dit d'un mot ou d'un paragraphe ; le reste (marges, polices) revient au lecteur. */
    function styleUtile(css) {
        const garde = [];
        for (const d of String(css || '').split(';')) {
            const m = /^\s*(font-style|font-weight|font-variant|text-align|text-decoration|text-transform|vertical-align)\s*:\s*([a-z0-9-]+)/i.exec(d);
            if (m && !/^(normal|400|inherit|initial|none|left|start|justify|baseline)$/i.test(m[2])) garde.push(`${m[1].toLowerCase()}:${m[2].toLowerCase()}`);
        }
        return garde.join(';');
    }
    function reglesDe(css) {
        const regles = new Map();
        for (const m of String(css).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
            const style = styleUtile(m[2]);
            if (!style) continue;
            for (const s of m[1].split(',').map((x) => x.trim())) {
                if (/^(?:[a-z][a-z0-9]*)?(?:\.[\w-]+)?$/i.test(s) && s) regles.set(s, [regles.get(s), style].filter(Boolean).join(';'));
            }
        }
        return regles;
    }

    /** Recopie ce qui est permis. `liens(n)` et `image(n)` traduisent les renvois propres à chaque format. */
    function rendre(noeud, { regles, liens, image }, profondeur = 0) {
        let out = '';
        for (const n of noeud.childNodes) {
            if (n.nodeType === 3 || n.nodeType === 4) { out += texteXml(n.nodeValue); continue; }
            if (n.nodeType !== 1) continue;
            const nom = n.localName.toLowerCase();
            if (JETES.has(nom)) continue;
            if (nom === 'br' || nom === 'hr') { out += `<${nom}/>`; continue; }
            if (nom === 'img' || nom === 'image') {
                const src = image(n);
                if (src) out += `<img src="${esc(src)}" alt="${texteXml(n.getAttribute('alt') || '')}"/>`;
                continue;
            }
            const dedans = profondeur > 200 ? texteXml(n.textContent) : rendre(n, { regles, liens, image }, profondeur + 1);
            if (!GARDES.has(nom)) { out += nom === 'center' ? `<div style="text-align:center">${dedans}</div>` : dedans; continue; }
            let attributs = '';
            if (n.id) attributs += ` id="${idXml(n.id)}"`;
            else if (nom === 'a' && n.getAttribute('name')) attributs += ` id="${idXml(n.getAttribute('name'))}"`;
            if (nom === 'a') { const h = liens(n); if (h) attributs += ` href="${esc(h)}"`; }
            for (const a of ['colspan', 'rowspan']) if (/^\d{1,3}$/.test(n.getAttribute(a) || '')) attributs += ` ${a}="${n.getAttribute(a)}"`;
            const classes = String(n.getAttribute('class') || '').split(/\s+/).filter(Boolean);
            const aligne = /^(center|right)$/i.test(n.getAttribute('align') || '') ? `text-align:${n.getAttribute('align').toLowerCase()}` : '';
            const style = [regles.get(nom), ...classes.flatMap((c) => [regles.get('.' + c), regles.get(`${nom}.${c}`)]), aligne, styleUtile(n.getAttribute('style'))].filter(Boolean).join(';');
            if (style) attributs += ` style="${esc(style)}"`;
            out += `<${nom}${attributs}>${dedans}</${nom}>`;
        }
        return out;
    }
    const VIDES_XML = /<(a|span|div|p|i|b|em|strong|h[1-6]|td|th|li)((?:\s[^<>]*)?)\/>/gi;   // « <a id="x"/> » n'est pas fermé pour un lecteur HTML
    const analyser = (html) => new DOMParser().parseFromString(html.replace(VIDES_XML, '<$1$2></$1>'), 'text/html').body;

    // ── Palm : l'enveloppe des MOBI ──
    function palm(o) {
        const v = vue(o), n = o.length > 78 ? v.getUint16(76) : 0, debuts = [];
        for (let i = 0; i < n && 78 + i * 8 + 4 <= o.length; i++) debuts.push(v.getUint32(78 + i * 8));
        return { type: mot(o, 60, 8), nombre: debuts.length, bloc: (i) => (i >= 0 && i < debuts.length ? o.subarray(debuts[i], debuts[i + 1] ?? o.length) : null) };
    }

    /** Compression PalmDOC : des renvois vers ce qui vient d'être écrit. */
    function deplier(o) {
        let s = new Uint8Array(8192), n = 0;
        const poser = (b) => { if (n === s.length) { const g = new Uint8Array(n * 2); g.set(s); s = g; } s[n++] = b; };
        for (let i = 0; i < o.length;) {
            const b = o[i++];
            if (b === 0 || (b >= 9 && b < 0x80)) poser(b);
            else if (b <= 8) { for (let k = 0; k < b && i < o.length; k++) poser(o[i++]); }
            else if (b >= 0xC0) { poser(32); poser(b ^ 0x80); }
            else {
                const m = ((b << 8) | (o[i++] || 0)) & 0x3FFF, recul = m >> 3;
                if (!recul || recul > n) continue;
                for (let k = (m & 7) + 3; k > 0; k--) poser(s[n - recul]);
            }
        }
        return s.subarray(0, n);
    }

    /** Compression HUFF/CDIC : un dictionnaire de morceaux, eux-mêmes parfois compressés. */
    function dictionnaire(huff, cdics) {
        const v = vue(huff), t1 = v.getUint32(8), t2 = v.getUint32(12), courts = [], mini = [0], maxi = [0], mots = [];
        for (let i = 0; i < 256; i++) { const x = v.getUint32(t1 + i * 4); courts.push([x & 0x1F, x & 0x80, x >>> 8]); }
        for (let i = 0; i < 32; i++) { mini.push(v.getUint32(t2 + i * 8)); maxi.push(v.getUint32(t2 + i * 8 + 4)); }
        for (const c of cdics) {
            const w = vue(c), entete = w.getUint32(4), total = w.getUint32(8), corps = c.subarray(entete), vc = vue(corps);
            for (let i = 0, k = Math.min(1 << w.getUint32(12), total - mots.length); i < k; i++) {
                const p = vc.getUint16(i * 2), l = vc.getUint16(p);
                mots.push({ octets: corps.subarray(p + 2, p + 2 + (l & 0x7FFF)), pret: !!(l & 0x8000) });
            }
        }
        const ouvrir = (o, profondeur = 0) => {
            const sortie = [], bits = o.length * 8;
            for (let i = 0; i < bits;) {
                let code = 0;
                for (let k = 0, d = i >> 3; k < 5; k++) code = code * 256 + (o[d + k] || 0);
                code = Math.floor(code / 2 ** (8 - (i & 7))) % 2 ** 32;      // 32 bits à partir du bit i
                let [long, fini, borne] = courts[code >>> 24];
                if (!fini) { while (long < 32 && Math.floor(code / 2 ** (32 - long)) < mini[long]) long++; borne = maxi[long]; }
                if (!long || (i += long) > bits) break;
                const m = mots[borne - Math.floor(code / 2 ** (32 - long))];
                if (!m) break;
                if (!m.pret) {
                    if (profondeur > 40) break;
                    m.octets = ouvrir(m.octets, profondeur + 1); m.pret = true;
                }
                sortie.push(m.octets);
            }
            return coller(sortie);
        };
        return ouvrir;
    }

    /** Ce que certains livres ajoutent au bout de chaque bloc de texte : on le coupe. */
    function sansQueue(o, drapeaux) {
        let fin = o.length;
        for (let d = drapeaux >>> 1; d; d >>>= 1) {
            if (!(d & 1)) continue;
            let n = 0;
            for (const b of o.subarray(Math.max(0, fin - 4), fin)) { if (b & 0x80) n = 0; n = (n << 7) | (b & 0x7F); }
            fin = Math.max(0, fin - n);
        }
        if (drapeaux & 1 && fin) fin = Math.max(0, fin - (o[fin - 1] & 3) - 1);
        return o.subarray(0, fin);
    }

    function entete(o) {
        const v = vue(o), t = { compression: v.getUint16(0), attendu: v.getUint32(4), blocs: v.getUint16(8), verrou: v.getUint16(12), version: 0, codage: 1252, fiche: new Map() };
        if (mot(o, 16, 4) !== 'MOBI') return t;
        const long = v.getUint32(20), lire = (i) => (i + 4 <= long + 16 && i + 4 <= o.length ? v.getUint32(i) : 0xFFFFFFFF);
        Object.assign(t, {
            codage: lire(28), version: lire(36), image: lire(108), huff: lire(112), huffs: lire(116), fdst: lire(192),
            queue: long >= 228 ? lire(240) & 0xFFFF : 0, ncx: lire(244), fragments: lire(248), squelettes: lire(252),
            nom: o.subarray(lire(84), lire(84) + Math.min(lire(88), 1000)),
            langue: ({ 9: 'en', 12: 'fr', 7: 'de', 10: 'es', 16: 'it', 17: 'ja', 22: 'pt', 19: 'nl', 25: 'ru' })[lire(92) & 0xFF] || '',
        });
        if (lire(128) & 0x40 && mot(o, 16 + long, 4) === 'EXTH') {
            let p = 16 + long + 12;
            for (let i = v.getUint32(16 + long + 8); i > 0 && p + 8 <= o.length; i--) {
                const type = v.getUint32(p), l = v.getUint32(p + 4);
                if (l < 8) break;
                t.fiche.set(type, [...(t.fiche.get(type) || []), o.subarray(p + 8, p + l)]);
                p += l;
            }
        }
        return t;
    }

    // ── INDX : les tables d'un MOBI (sommaire, morceaux du livre) ──
    function nombre(o, i) {
        let n = 0, k = i;
        while (k < o.length) { const b = o[k++]; n = n * 128 + (b & 0x7F); if (b & 0x80) break; }
        return [n, k];
    }
    function table(bloc, debut) {
        const tete = bloc(debut);
        if (!tete || mot(tete, 0, 4) !== 'INDX') return { lignes: [], texte: () => null };
        const v = vue(tete), tagx = v.getUint32(4), pages = v.getUint32(24), textes = v.getUint32(52);
        const colonnes = [];
        const octets = v.getUint32(tagx + 8);
        for (let i = tagx + 12; i < tagx + v.getUint32(tagx + 4); i += 4) colonnes.push(tete.subarray(i, i + 4));
        const lignes = [];
        for (let r = 1; r <= pages; r++) {
            const o = bloc(debut + r);
            if (!o || mot(o, 0, 4) !== 'INDX') break;
            const w = vue(o), idxt = w.getUint32(20);
            for (let i = 0, n = w.getUint32(24); i < n; i++) {
                const p = w.getUint16(idxt + 4 + i * 2), long = o[p], commandes = p + 1 + long, valeurs = new Map(), a = [];
                let c = commandes, q = commandes + octets;
                for (const [tag, nb, masque, fin] of colonnes) {
                    if (fin & 1) { c++; continue; }
                    const x = o[c] & masque;
                    if (!x) continue;
                    const plusieurs = (masque & (masque - 1)) !== 0;
                    if (x === masque && plusieurs) { const [l, s] = nombre(o, q); q = s; a.push([tag, 0, l]); }
                    else a.push([tag, nb * (x / (masque & -masque)), 0]);
                }
                for (const [tag, n2, l] of a) {
                    const vals = [], borne = q + l;
                    for (let k = 0; n2 ? k < n2 : q < borne; k++) { const [x, s] = nombre(o, q); vals.push(x); q = s; if (s >= o.length) break; }
                    valeurs.set(tag, vals);
                }
                lignes.push({ nom: mot(o, p + 1, long), valeurs });
            }
        }
        const texte = (i) => {
            const o = bloc(debut + pages + 1 + (i >>> 16));
            if (!o || (i >>> 16) >= textes) return null;
            const [l, p] = nombre(o, i & 0xFFFF);
            return o.subarray(p, p + l);
        };
        return { lignes, texte };
    }

    /** Un endroit du texte où poser un repère sans couper une balise en deux. */
    function horsBalise(s, p) {
        const ouvre = s.lastIndexOf('<', p), ferme = s.lastIndexOf('>', p - 1);
        return ouvre > ferme && ouvre < p ? ouvre : p;
    }
    /** Pose les repères du livre dans une de ses pages, qui commence à `debut`. */
    function avecReperes(page, debut, reperes) {
        let out = '', i = 0;
        for (const p of reperes) {
            if (p < debut || p > debut + page.length) continue;
            out += page.slice(i, p - debut) + `<a id="repere${p}"></a>`; i = p - debut;
        }
        return out + page.slice(i);
    }

    /** Le rang de la partie où tombe cette position. */
    const rangDe = (parties, pos) => { let i = 0; while (i + 1 < parties.length && parties[i + 1].debut <= pos) i++; return i; };

    async function mobi(octets, nomFichier) {
        const p = palm(octets);
        if (!/^(BOOKMOBI|TEXtREAd)$/.test(p.type) || !p.nombre) {
            if (/^(\uFFFD|\u00EA)?DRMION|^CONT/.test(mot(octets, 0, 8))) throw new Error('Format KFX non pris en charge : seuls MOBI et AZW3 s’importent');
            throw new Error('Ce fichier n’est pas un livre MOBI');
        }
        let t = entete(p.bloc(0)), base = 0;
        const premier = t;
        if (t.verrou) throw erreurVerrou();
        // Un fichier « double » porte aussi la version récente du livre (KF8) : on la préfère.
        const frontiere = t.version < 8 && t.fiche.get(121)?.[0];
        if (frontiere?.length === 4) {
            const n = vue(frontiere).getUint32(0), o = n !== 0xFFFFFFFF && p.bloc(n);
            if (o && mot(o, 16, 4) === 'MOBI') { const u = entete(o); if (u.version >= 8 && !u.verrou) { t = u; base = n; } }
        }
        const bloc = (i) => p.bloc(base + i);
        const lire = new TextDecoder(t.codage === 65001 ? 'utf-8' : 'windows-1252');

        // 1. Le texte entier, bout à bout
        let ouvrir = (o) => o;
        if (t.compression === 2) ouvrir = deplier;
        else if (t.compression === 17480) ouvrir = dictionnaire(bloc(t.huff), Array.from({ length: t.huffs - 1 }, (_, i) => bloc(t.huff + 1 + i)).filter(Boolean));
        else if (t.compression !== 1) throw new Error('Compression inconnue : ce livre ne peut pas être converti');
        const morceaux = [];
        for (let i = 1, total = 0; i <= t.blocs; i++) {
            const o = bloc(i);
            if (!o) break;
            const m = ouvrir(sansQueue(o, t.queue || 0));
            morceaux.push(m.slice());
            if ((total += m.length) > MAX_TEXTE) throw new Error('Ce livre est trop volumineux pour être converti');
            if (i % 200 === 0) await new Promise((r) => setTimeout(r));      // l'écran respire
        }
        const brut = enBinaire(coller(morceaux));
        // Le livre annonce sa longueur : un texte mal déplié ou coupé n'est pas rangé comme s'il était entier.
        if (Math.abs(brut.length - t.attendu) > Math.max(4096, t.attendu * 0.02)) throw new Error('Ce livre est abîmé : son texte n’a pas pu être lu en entier');

        // 2. Les parties du livre, et les endroits visés par un lien ou par le sommaire
        const album = albumDe((n) => (premier.image === 0xFFFFFFFF ? null : p.bloc(premier.image + n)));
        const ncx = t.ncx === undefined || t.ncx === 0xFFFFFFFF ? { lignes: [] } : table(bloc, t.ncx);
        const entrees = ncx.lignes.map((l) => ({ titre: propre(lire.decode(ncx.texte(l.valeurs.get(3)?.[0] ?? 0) || new Uint8Array())), niveau: l.valeurs.get(4)?.[0] || 0, v: l.valeurs })).filter((e) => e.titre);
        const g = t.version >= 8 && t.squelettes !== 0xFFFFFFFF ? kf8(brut, t, bloc, entrees) : kf7(brut, entrees);
        const cible = (pos) => { const i = rangDe(g.parties, pos); return { i, lien: `${V.nomChapitre(g.rangs[i])}#repere${pos}` }; };

        // 3. Chaque partie, réécrite proprement
        const outils = {
            regles: g.regles,
            liens: (n) => { const pos = g.position(n); if (pos != null) return cible(pos).lien; const h = n.getAttribute('href') || ''; return /^(https?:|mailto:)/i.test(h) ? h : ''; },
            image: (n) => { const i = g.image(n); return i == null ? null : album.nom(i); },
        };
        const lus = g.parties.map((x) => analyser(lire.decode(enOctets(x.html))));
        // Une page vide (deux sauts de suite) ne compte pas : ses repères visent la suivante.
        // Beaucoup de MOBI recopient leur sommaire en première ou dernière page : le lecteur a déjà le sien.
        const estSommaire = (b) => {
            const liens = [...b.querySelectorAll('a')].filter((a) => g.position(a) != null);
            return entrees.length > 1 && liens.length >= entrees.length && liens.reduce((n, a) => n + a.textContent.length, 0) > b.textContent.trim().length * 0.6;
        };
        const pleins = lus.map((b) => !!(b.textContent.trim() || b.querySelector('img, image')) && !estSommaire(b));
        g.rangs = pleins.map((_, i) => pleins.slice(0, i).filter(Boolean).length);
        const chap = lus.flatMap((b, i) => (pleins[i] ? [{ titre: propre(b.querySelector('h1, h2, h3')?.textContent).slice(0, 200), html: [rendre(b, outils)] }] : []));
        if (!chap.length) throw new Error('Ce livre n’a pas de texte');
        const dernier = chap.length - 1;
        g.rangs = g.rangs.map((r) => Math.min(r, dernier));
        const sommaire = entrees.filter((e) => e.pos != null).map((e) => { const c = cible(e.pos); const r = g.rangs[c.i]; chap[r].titre ||= e.titre; return { titre: e.titre, lien: c.lien, niveau: e.niveau }; });

        const champs = (n) => (premier.fiche.get(n) || t.fiche.get(n) || []).map((o) => propre(lire.decode(o))).filter(Boolean);
        const couv = (premier.fiche.get(201) || t.fiche.get(201))?.[0];
        return {
            titre: champs(503)[0] || propre(t.nom && lire.decode(t.nom)) || nomFichier, auteurs: champs(100), langue: (champs(524)[0] || t.langue || 'fr').slice(0, 10),
            description: propre(analyser(champs(103)[0] || '').textContent), sujets: champs(105), editeur: champs(101)[0], date: (champs(106)[0] || '').replace(/T.*$/, ''),
            chap, sommaire, images: album.images, couverture: couv?.length === 4 ? album.nom(vue(couv).getUint32(0)) : null,
        };
    }

    /** Le vieux format : un seul HTML, coupé par des sauts de page, avec des liens en « position dans le fichier ». */
    function kf7(brut, entrees) {
        for (const e of entrees) e.pos = horsBalise(brut, e.v.get(1)?.[0] ?? 0);
        const vises = [...brut.matchAll(/\bfilepos=["']?0*(\d+)/gi)].map((m) => horsBalise(brut, +m[1]));
        const reperes = [...new Set([...vises, ...entrees.map((e) => e.pos)])].filter((x) => x < brut.length).sort((a, b) => a - b);
        const coupes = [...new Set([0, ...[...brut.matchAll(/<\s*(?:mbp:)?pagebreak[^>]*>/gi)].map((m) => m.index), ...entrees.filter((e) => !e.niveau).map((e) => e.pos)])].sort((a, b) => a - b);
        return {
            regles: new Map(), rangs: [],
            parties: coupes.map((d, i) => {
                const fin = coupes[i + 1] ?? brut.length;
                return { debut: d, html: avecReperes(brut.slice(d, fin), d, reperes.filter((r) => r < fin)) };
            }),
            position: (n) => (/^\d+$/.test(n.getAttribute('filepos') || '') ? horsBalise(brut, +n.getAttribute('filepos')) : null),
            image: (n) => { const r = parseInt(n.getAttribute('recindex') || n.getAttribute('hirecindex') || n.getAttribute('lowrecindex'), 10); return r > 0 ? r - 1 : null; },
        };
    }

    /** Le format récent (AZW3) : des pages découpées en squelettes et fragments, à remonter d'abord. */
    function kf8(brut, t, bloc, entrees) {
        // Les « flux » : le texte d'abord, puis les feuilles de style et les dessins.
        const f = t.fdst !== 0xFFFFFFFF && bloc(t.fdst);
        let flux = [brut];
        if (f && mot(f, 0, 4) === 'FDST') {
            const v = vue(f);
            flux = Array.from({ length: v.getUint32(8) }, (_, i) => (12 + i * 8 + 8 <= f.length ? brut.slice(v.getUint32(12 + i * 8), v.getUint32(16 + i * 8)) : ''));
        }
        const texte = flux[0], regles = reglesDe(flux.slice(1).filter((x) => !/^\s*<(\?xml|svg)/.test(x)).join('\n'));
        const fragments = table(bloc, t.fragments).lignes.map((l) => ({ ou: parseInt(l.nom, 10), long: l.valeurs.get(6)?.[1] || 0 }));
        const parties = [];
        let k = 0;
        for (const l of table(bloc, t.squelettes).lignes) {
            const [debut, long] = l.valeurs.get(6) || [0, 0];
            let page = texte.slice(debut, debut + long), suite = debut + long;
            for (let i = l.valeurs.get(1)?.[0] || 0; i > 0 && k < fragments.length; i--, k++) {
                const x = fragments[k], la = x.ou - debut;
                page = page.slice(0, la) + texte.slice(suite, suite + x.long) + page.slice(la);
                suite += x.long;
            }
            parties.push({ debut, page });
        }
        if (!parties.length) parties.push({ debut: 0, page: texte });
        // Un lien vise un fragment et un décalage : on le ramène à une position du livre remonté.
        const sure = (pos) => { const x = parties[rangDe(parties, pos)]; return x.debut + horsBalise(x.page, Math.min(pos - x.debut, x.page.length)); };
        const lieu = (fid, dec) => (fragments[fid] ? sure(fragments[fid].ou + dec) : null);
        const position = (h) => { const m = /^kindle:pos:fid:([0-9a-v]+):off:([0-9a-v]+)/i.exec(h || ''); return m ? lieu(parseInt(m[1], 32), parseInt(m[2], 32)) : null; };
        for (const e of entrees) e.pos = e.v.get(6) ? lieu(e.v.get(6)[0], e.v.get(6)[1] || 0) : null;
        const vises = parties.flatMap((x) => [...x.page.matchAll(/kindle:pos:fid:[0-9a-v]+:off:[0-9a-v]+/gi)].map((m) => position(m[0])));
        const reperes = [...new Set([...vises, ...entrees.map((e) => e.pos)])].filter((x) => x != null).sort((a, b) => a - b);
        return {
            regles, rangs: [],
            parties: parties.map((x, i) => {
                const fin = parties[i + 1]?.debut ?? Infinity;
                return { debut: x.debut, html: avecReperes(x.page, x.debut, reperes.filter((r) => r < fin)) };
            }),
            position: (n) => position(n.getAttribute('href')),
            image: (n) => { const m = /^kindle:embed:([0-9a-v]+)/i.exec(n.getAttribute('src') || n.getAttribute('xlink:href') || n.getAttribute('href') || ''); return m ? parseInt(m[1], 32) - 1 : null; },
        };
    }

    // ── FB2 : un seul XML, avec ses notes et ses images dedans ──
    const EN_HTML = { emphasis: 'em', strong: 'strong', strikethrough: 's', sub: 'sub', sup: 'sup', code: 'code', p: 'p', v: 'p', subtitle: 'h4', cite: 'blockquote', epigraph: 'blockquote', annotation: 'blockquote',
        table: 'table', tr: 'tr', td: 'td', th: 'th' };
    const enfants = (n, nom) => [...(n?.children || [])].filter((c) => c.localName === nom);
    const chemin = (n, ...noms) => noms.reduce((x, nom) => enfants(x, nom)[0], n);
    const vise = (n) => { const a = [...n.attributes].find((x) => x.localName === 'href'); return a ? a.value.trim() : ''; };

    function fb2(octets, nomFichier) {
        const declare = /encoding=["']([\w-]+)["']/i.exec(mot(octets, 0, 200));
        let xml;
        try { xml = new TextDecoder(declare ? declare[1] : 'utf-8').decode(octets); } catch (e) { xml = V.decoder(octets); }
        const racine = new DOMParser().parseFromString(xml.replace(/^\uFEFF/, ''), 'application/xml').documentElement;
        if (!racine || racine.localName !== 'FictionBook') throw new Error('Ce fichier FB2 est illisible');

        const binaires = new Map(enfants(racine, 'binary').map((b) => [b.getAttribute('id'), b]));
        const album = albumDe((id) => { try { return enOctets(atob(binaires.get(id).textContent.replace(/\s+/g, ''))); } catch (e) { return null; } });
        const corps = enfants(racine, 'body'), texte = corps.filter((b) => !/^(notes|comments|footnotes)$/i.test(b.getAttribute('name') || ''));
        const notes = new Map(corps.filter((b) => !texte.includes(b)).flatMap((b) => [...b.getElementsByTagNameNS('*', 'section')]).filter((s) => s.id || s.getAttribute('id')).map((s) => [s.getAttribute('id'), s]));

        /** Une page : le texte, puis les notes qu'elle appelle, au même endroit. */
        function page(noeuds, base) {
            const appelees = new Set();
            const ecrire = (n, niveau) => {
                if (n.nodeType === 3 || n.nodeType === 4) return texteXml(n.nodeValue);
                if (n.nodeType !== 1 || niveau > 60) return '';
                const dedans = () => [...n.childNodes].map((x) => ecrire(x, niveau + (n.localName === 'section' ? 1 : 0))).join('');
                const id = n.getAttribute('id') ? ` id="${idXml(n.getAttribute('id'))}"` : '';
                const nom = n.localName;
                if (nom === 'image') { const src = album.nom(vise(n).replace(/^#/, '')); return src ? `<img${id} src="${src}" alt="${texteXml(n.getAttribute('alt') || '')}"/>` : ''; }
                if (nom === 'empty-line') return '<br/>';
                if (nom === 'title') { const h = Math.min(6, niveau); return `<h${h}>${enfants(n, 'p').map((p) => [...p.childNodes].map((x) => ecrire(x, niveau)).join('')).join('<br/>')}</h${h}>`; }
                if (nom === 'text-author' || nom === 'date') return `<p style="text-align:right">${dedans()}</p>`;
                if (nom === 'a') {
                    const h = vise(n), cle = h.replace(/^#/, '');
                    if (notes.has(cle)) { appelees.add(cle); return `<a epub:type="noteref" href="#${idXml(cle)}">${dedans()}</a>`; }
                    return /^(https?:|mailto:)/i.test(h) ? `<a href="${esc(h)}">${dedans()}</a>` : `<span>${dedans()}</span>`;
                }
                const h = EN_HTML[nom];
                if (h) return `<${h}${id}>${dedans()}</${h}>`;
                return id ? `<div${id}>${dedans()}</div>` : dedans();      // section, poem, stanza, style
            };
            const html = noeuds.map((n) => ecrire(n, base)).join('\n');
            const bas = [...appelees].map((c) => `<aside epub:type="footnote" id="${idXml(c)}">${[...notes.get(c).childNodes].map((x) => ecrire(x, 6)).join('')}</aside>`).join('\n');
            return [html, bas].filter(Boolean);
        }
        const titreDe = (s) => {
            const t = propre(enfants(enfants(s, 'title')[0], 'p').map((p) => p.textContent).join(' ')).slice(0, 200);
            if (t) return t;
            // Des convertisseurs écrivent le titre comme un premier paragraphe en gras.
            const un = [...s.children].find((x) => x.localName !== 'image' && x.localName !== 'empty-line'), gras = un?.localName === 'p' && enfants(un, 'strong')[0];
            return gras && propre(gras.textContent) === propre(un.textContent) && un.textContent.length < 120 ? propre(un.textContent) : '';
        };

        const chap = [];
        const descendre = (s, niveau) => {
            const sous = enfants(s, 'section');
            // Une partie faite de chapitres : on en sort son titre et son épigraphe, puis chaque chapitre.
            if (sous.length > 1 && niveau < 3 && sous.every((x) => titreDe(x))) {
                const avant = [...s.children].filter((x) => x.localName !== 'section');
                if (avant.length) chap.push({ titre: titreDe(s), niveau, html: page(avant, 1) });
                for (const x of sous) descendre(x, niveau + 1);
            } else chap.push({ titre: titreDe(s), niveau, html: page([s], 0) });
        };
        for (const b of texte) {
            const avant = [...b.children].filter((x) => x.localName !== 'section');
            if (avant.some((x) => x.textContent.trim() || x.localName === 'image')) chap.push({ titre: titreDe(b), niveau: 0, html: page(avant, 1) });
            for (const s of enfants(b, 'section')) descendre(s, 0);
        }
        const plein = chap.filter((c) => {
            const { body } = new DOMParser().parseFromString(c.html.join(''), 'text/html');
            return body.textContent.trim() || body.querySelector('img');
        });
        if (!plein.length) throw new Error('Ce livre n’a pas de texte');

        const info = chemin(racine, 'description', 'title-info'), publie = chemin(racine, 'description', 'publish-info'), dire = (n) => propre(n?.textContent);
        const couv = chemin(info, 'coverpage', 'image');
        const serie = enfants(info, 'sequence')[0];
        return {
            titre: dire(chemin(info, 'book-title')) || nomFichier, langue: dire(chemin(info, 'lang')).slice(0, 10) || 'fr',
            auteurs: enfants(info, 'author').map((a) => propre(['first-name', 'middle-name', 'last-name'].map((x) => dire(chemin(a, x))).join(' ')) || dire(chemin(a, 'nickname'))).filter(Boolean),
            sujets: dire(chemin(info, 'keywords')).split(/[,;]/).map(propre).filter(Boolean), description: dire(chemin(info, 'annotation')), editeur: dire(chemin(publie, 'publisher')), date: chemin(info, 'date')?.getAttribute('value') || dire(chemin(info, 'date')),
            serie: serie?.getAttribute('name') || '', numero: serie?.getAttribute('number') || '',
            chap: plein, sommaire: plein.map((c, i) => ({ titre: c.titre, lien: V.nomChapitre(i), niveau: c.niveau })).filter((e) => e.titre),
            images: album.images, couverture: couv ? album.nom(vise(couv).replace(/^#/, '')) : null,
        };
    }

    /** Le fichier converti, prêt à importer. Lève si le livre est verrouillé ou illisible. */
    async function versEpub(fichier) {
        if (typeof JSZip === 'undefined') throw new Error('Conversion indisponible sur cette page');
        const nom = fichier.name || 'livre.mobi', base = nom.replace(FORMATS, '').replace(/[._]+/g, ' ').trim() || 'Sans titre';
        let octets = new Uint8Array(await fichier.arrayBuffer());
        let livre;
        if (/\.(fb2|fbz|fb2\.zip)$/i.test(nom)) {
            if (octets[0] === 0x50 && octets[1] === 0x4B) {
                const dedans = Object.values((await JSZip.loadAsync(octets)).files).find((f) => /\.fb2$/i.test(f.name));
                if (!dedans) throw new Error('Ce fichier FB2 est illisible');
                octets = await dedans.async('uint8array');
            }
            livre = fb2(octets, base);
        } else livre = await mobi(octets, base);
        livre.chap = livre.chap.map((c, i) => ({ ...c, titre: c.titre || (livre.chap.length > 1 ? `Partie ${i + 1}` : livre.titre) }));
        return new File([await V.monter({ ...livre, auteur: livre.auteurs })], nomEpub(nom), { type: 'application/epub+zip' });
    }

    window.MH.livreVersEpub = { aConvertir, nomEpub, versEpub, deplier, dictionnaire, sansQueue, reglesDe };
})();
