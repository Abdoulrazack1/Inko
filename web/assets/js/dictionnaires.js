// dictionnaires.js — ROM-03 : dictionnaires hors ligne pour le lecteur de romans
//
// « Définir » ouvrait le Wiktionnaire : sans réseau, rien. On peut désormais
// ajouter des dictionnaires au format StarDict, celui qu'utilisent KOReader,
// GoldenDict et la plupart des liseuses : une archive .zip ou .tar.gz, ou les
// fichiers eux-mêmes (.ifo, .idx, .dict ou .dict.dz). Ils sont gardés sur CET
// appareil (IndexedDB) et consultés sans réseau.
//
// LEC-17 : le format de Yomitan aussi (dictionnaire-yomitan.js), et les mots
// conjugués du japonais et du coréen (dictionnaire-formes.js).
//
// Le contenu d'un article n'est jamais inséré comme du HTML : un article au
// format HTML est réduit à son texte. Un dictionnaire est une donnée.
//
// Fonctions pures exposées pour les tests : lireIfo, lireIdx, champs, texteDe,
// cle, variantes, lireTar.
(function () {
    'use strict';
    if (window.MH.dictionnaires) return;

    const BASE = 'inko-dictionnaires';
    const COMPTE = 'inko_dicos_n';   // nombre de dictionnaires : connu sans ouvrir la base
    const LANGUES = { fr: 'Français', en: 'Anglais', es: 'Espagnol', de: 'Allemand', it: 'Italien', pt: 'Portugais', ja: 'Japonais', ko: 'Coréen', zh: 'Chinois', '': 'Autre' };
    const D_ASIE = ['ja', 'ko', 'zh'];
    const dec = new TextDecoder('utf-8');

    // ── Lecture du format StarDict ───────────────────────────

    /** Le fichier .ifo : « clé=valeur » par ligne, après l'en-tête. */
    function lireIfo(texte) {
        const lignes = String(texte || '').split(/\r?\n/);
        if (!/^StarDict's dict ifo file/.test(lignes[0] || '')) throw new Error('Fichier .ifo illisible : ce n’est pas un dictionnaire StarDict.');
        const o = {};
        for (const l of lignes.slice(1)) { const i = l.indexOf('='); if (i > 0) o[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
        return { nom: o.bookname || 'Dictionnaire', mots: +o.wordcount || 0, types: o.sametypesequence || '', bits64: o.idxoffsetbits === '64' };
    }

    /** Le fichier .idx : mot\0, position, longueur (entiers gros-boutistes). */
    function lireIdx(octets, bits64) {
        const v = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
        const sortie = [];
        let i = 0;
        while (i < octets.length) {
            let fin = i;
            while (fin < octets.length && octets[fin] !== 0) fin++;
            const mot = dec.decode(octets.subarray(i, fin));
            i = fin + 1;
            if (i + (bits64 ? 12 : 8) > octets.length) break;
            const off = bits64 ? v.getUint32(i) * 2 ** 32 + v.getUint32(i + 4) : v.getUint32(i);
            i += bits64 ? 8 : 4;
            const len = v.getUint32(i);
            i += 4;
            sortie.push([mot, off, len]);
        }
        return sortie;
    }

    /** Les champs d'un article, selon `sametypesequence` (ou les types écrits dans l'article). */
    function champs(octets, types) {
        const sortie = [];
        let i = 0;
        const lireChamp = (t, dernier) => {
            if (t === t.toUpperCase() && t !== t.toLowerCase()) {
                // Majuscule : données binaires (image, son…), précédées de leur taille.
                if (dernier && types) { i = octets.length; return; }
                const n = new DataView(octets.buffer, octets.byteOffset + i, 4).getUint32(0);
                i += 4 + n;
                return;
            }
            let fin = i;
            if (dernier && types) fin = octets.length;
            else { while (fin < octets.length && octets[fin] !== 0) fin++; }
            sortie.push({ type: t, texte: dec.decode(octets.subarray(i, fin)) });
            i = fin + 1;
        };
        if (types) {
            for (let k = 0; k < types.length && i < octets.length; k++) lireChamp(types[k], k === types.length - 1);
        } else {
            while (i < octets.length) { const t = String.fromCharCode(octets[i]); i++; lireChamp(t, false); }
        }
        return sortie;
    }

    /** Le texte lisible d'un champ : le balisage (HTML, Pango, XDXF) est retiré. */
    function texteDe(champ) {
        if (!/[hgx]/.test(champ.type)) return champ.texte.trim();
        const doc = new DOMParser().parseFromString('<div>' + champ.texte.replace(/<br\s*\/?>/gi, '\n') + '</div>', 'text/html');
        doc.querySelectorAll('script, style, template, noscript').forEach(n => n.remove());
        doc.querySelectorAll('p, div, li, tr, k, dtrn, def').forEach(n => n.append('\n'));
        return (doc.body.textContent || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    }

    const cle = (mot) => String(mot || '').normalize('NFC').toLowerCase().trim();
    /** Les formes à essayer pour un mot : lui, puis sans marque de pluriel. */
    function variantes(mot) {
        const m = cle(mot).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/^(?:l|d|j|m|n|s|t|qu)['’]/u, '');
        const v = [m];
        if (m.length > 3) {
            if (/[sx]$/.test(m)) v.push(m.slice(0, -1));
            if (/ies$/.test(m)) v.push(m.slice(0, -3) + 'y');
            if (/(?:es|aux)$/.test(m)) v.push(m.replace(/aux$/, 'al').replace(/es$/, ''));
        }
        return [...new Set(v.filter(Boolean))];
    }

    /** Une archive tar : { nom → octets }. Pure. */
    function lireTar(octets) {
        const fichiers = {};
        let i = 0;
        while (i + 512 <= octets.length) {
            const entete = octets.subarray(i, i + 512);
            if (entete.every(b => b === 0)) break;
            const champ = (a, b) => dec.decode(entete.subarray(a, b)).replace(/\0.*$/s, '');
            const nom = (champ(345, 500) ? champ(345, 500) + '/' : '') + champ(0, 100);
            const taille = parseInt(champ(124, 136).trim() || '0', 8) || 0;
            const genre = String.fromCharCode(entete[156] || 48);
            i += 512;
            if (genre === '0' || genre === '\0') fichiers[nom] = octets.subarray(i, i + taille);
            i += Math.ceil(taille / 512) * 512;
        }
        return fichiers;
    }

    async function degonfler(octets) {
        const flux = new Blob([octets]).stream().pipeThrough(new window.DecompressionStream('gzip'));
        return new Uint8Array(await new Response(flux).arrayBuffer());
    }
    const estGzip = (o) => o[0] === 0x1f && o[1] === 0x8b;
    const estZip = (o) => o[0] === 0x50 && o[1] === 0x4b;

    const formes = async () => { if (!window.MHFormes) await window.MH.charger('assets/js/dictionnaire-formes.js'); return window.MHFormes; };

    /** Des fichiers (File) choisis ou téléchargés → { ifo, idx, dict } en octets, ou { zip } d'un dictionnaire Yomitan. */
    async function rassembler(fichiers) {
        const tous = {};
        for (const f of fichiers) {
            let o = new Uint8Array(await f.arrayBuffer());
            const nom = f.name.toLowerCase();
            if (estZip(o)) {
                if (!window.JSZip) await window.MH.charger('assets/vendor/jszip.min.js');
                const zip = await window.JSZip.loadAsync(o);
                if (zip.file('index.json')) {
                    if (!window.MHYomitan) await window.MH.charger('assets/js/dictionnaire-yomitan.js');
                    if (window.MHYomitan.estYomitan(zip)) return { zip };
                }
                for (const e of Object.values(zip.files)) if (!e.dir) tous[e.name.toLowerCase()] = await e.async('uint8array');
            } else if (estGzip(o) && /\.(?:tar\.gz|tgz)$/.test(nom)) {
                Object.entries(lireTar(await degonfler(o))).forEach(([n, c]) => { tous[n.toLowerCase()] = c; });
            } else {
                tous[nom] = o;
            }
            o = null;
        }
        const trouver = (re) => Object.keys(tous).filter(n => re.test(n)).sort()[0];
        const nIfo = trouver(/\.ifo$/), nIdx = trouver(/\.idx(?:\.gz)?$/), nDict = trouver(/\.dict(?:\.dz)?$/);
        if (!nIfo || !nIdx || !nDict) throw new Error('Ce n’est pas un dictionnaire connu : il faut une archive Yomitan, ou les trois fichiers d’un dictionnaire StarDict (.ifo, .idx et .dict).');
        const brut = async (n) => (estGzip(tous[n]) ? degonfler(tous[n]) : tous[n]);
        return { ifo: dec.decode(tous[nIfo]), idx: await brut(nIdx), dict: await brut(nDict) };
    }

    // ── Rangement sur l'appareil ─────────────────────────────

    let base = null;
    function ouvrirBase() {
        if (base) return base;
        base = new Promise((ok, non) => {
            const r = indexedDB.open(BASE, 1);
            r.onupgradeneeded = () => { ['dicos', 'index', 'donnees'].forEach(s => { if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); }); };
            r.onsuccess = () => ok(r.result);
            r.onerror = () => { base = null; non(r.error); };
        });
        return base;
    }
    async function tx(stores, mode, f) {
        const db = await ouvrirBase();
        return new Promise((ok, non) => {
            const t = db.transaction(stores, mode);
            let resultat;
            Promise.resolve(f(...stores.map(s => t.objectStore(s)))).then(r => { resultat = r; }, non);
            t.oncomplete = () => ok(resultat);
            t.onerror = () => non(t.error);
            t.onabort = () => non(t.error || new Error('Espace insuffisant sur l’appareil.'));
        });
    }
    const req = (r) => new Promise((ok, non) => { r.onsuccess = () => ok(r.result); r.onerror = () => non(r.error); });

    async function liste() {
        const tous = await tx(['dicos'], 'readonly', (s) => req(s.getAll()));
        try { localStorage.setItem(COMPTE, String(tous.length)); } catch (e) { /* stockage plein */ }
        return tous.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    }

    async function ajouter(fichiers, langue, avance) {
        const { ifo, idx, dict, zip } = await rassembler(fichiers);
        const yomitan = zip && await window.MHYomitan.lire(zip, { cle, avance });
        const info = yomitan ? { nom: yomitan.nom, types: '' } : lireIfo(ifo);
        const entrees = (yomitan ? yomitan.entrees : lireIdx(idx, info.bits64).map(([mot, off, len]) => [cle(mot), off, len]))
            .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
        if (!entrees.length) throw new Error('Ce dictionnaire ne contient aucun mot.');
        // L'écriture dit la langue mieux que la liste, laissée sur « Français » par qui ne la voit pas.
        const f = await formes(), echantillon = entrees.filter((_, i) => i % Math.ceil(entrees.length / 200) === 0).map((e) => e[0]).join(' ');
        const parle = yomitan?.langue || f.langueDe(echantillon, langue || '');
        const id = 'd' + Date.now().toString(36) + crypto.getRandomValues(new Uint16Array(2)).join('');
        const fiche = { id, nom: info.nom, mots: yomitan ? yomitan.mots : entrees.length, types: info.types, langue: parle, ajouteLe: Date.now(), octets: yomitan ? yomitan.octets : dict.length, ...(yomitan ? { format: 'yomitan' } : {}) };
        const index = { cles: entrees.map(e => e[0]), off: Float64Array.from(entrees, e => e[1]), len: Uint32Array.from(entrees, e => e[2]) };
        await tx(['dicos', 'index', 'donnees'], 'readwrite', (d, i, o) => {
            d.put(fiche, id); i.put(index, id); o.put(yomitan ? yomitan.donnees : new Blob([dict]), id);
        });
        memoire.delete(id);
        await liste();
        return fiche;
    }

    async function retirer(id) {
        await tx(['dicos', 'index', 'donnees'], 'readwrite', (d, i, o) => { d.delete(id); i.delete(id); o.delete(id); });
        memoire.delete(id);
        await liste();
    }

    const memoire = new Map();   // id → index en mémoire, le temps de la page
    async function indexDe(id) {
        if (!memoire.has(id)) memoire.set(id, tx(['index'], 'readonly', (s) => req(s.get(id))));
        return memoire.get(id);
    }
    function premier(cles, k) {
        let a = 0, b = cles.length;
        while (a < b) { const m = (a + b) >> 1; if (cles[m] < k) a = m + 1; else b = m; }
        return a;
    }

    const PAR_CLE = 30, ARTICLES = 6;

    /** Les articles d'un dictionnaire rangés sous `k`, prêts à montrer. */
    async function articlesSous(d, k) {
        const idx = await indexDe(d.id), places = [];
        for (let i = idx ? premier(idx.cles, k) : 0; idx && i < idx.cles.length && idx.cles[i] === k && places.length < PAR_CLE; i++) places.push([idx.off[i], idx.len[i]]);
        if (!places.length) return [];
        const blob = await tx(['donnees'], 'readonly', (s) => req(s.get(d.id)));
        return (await Promise.all(places.map(async ([off, len]) => {
            const octets = new Uint8Array(await blob.slice(off, off + len).arrayBuffer());
            if (d.format === 'yomitan') { const e = JSON.parse(dec.decode(octets)); return { dico: d.nom, mot: e.m, lecture: e.l, types: e.r, score: e.s, texte: e.t }; }
            return { dico: d.nom, mot: k, types: null, score: 0, texte: champs(octets, d.types).map(texteDe).filter(Boolean).join('\n\n') };
        }))).filter((a) => a.texte);
    }

    /** Le même mot, lu pareil, dans le même dictionnaire : un seul article, ses sens numérotés. */
    function reunir(articles) {
        const m = new Map();
        for (const a of articles) {
            const k = [a.dico, a.mot, a.lecture || ''].join('\n');
            if (!m.has(k)) m.set(k, { ...a, textes: [] });
            if (!m.get(k).textes.includes(a.texte)) m.get(k).textes.push(a.texte);
        }
        return [...m.values()].slice(0, ARTICLES).map(({ textes, types, score, ...a }) => ({ ...a, texte: textes.length > 1 ? textes.map((t, i) => `${i + 1}. ${t}`).join('\n') : textes[0] }));
    }

    /** Ceux de la langue d'abord ; pour le chinois et le japonais, qui partagent leurs signes, eux seuls s'il y en a. */
    function pour(dicos, langue) {
        const siens = dicos.filter((d) => d.langue === langue);
        return D_ASIE.includes(langue) && siens.length ? siens : [...siens, ...dicos.filter((d) => d.langue !== langue)];
    }

    /** Le mot qui commence en `debut` : la plus longue piste que les dictionnaires connaissent. */
    async function depuis(texte, debut, fin, langue, dicos) {
        const f = await formes();
        for (const p of f.pistes(texte, debut, fin, langue)) {
            const trouves = [];
            for (const [rang, d] of dicos.entries()) for (const forme of p.formes) {
                for (const a of await articlesSous(d, cle(forme.mot))) {
                    // Une forme conjuguée ne vaut que pour un mot qui se conjugue ainsi.
                    if (forme.types && a.types !== null && !forme.types.some((t) => a.types.split(' ').includes(t))) continue;
                    trouves.push({ a: { ...a, formes: f.direSens(forme.sens) }, tri: [forme.sens.length, rang, -a.score] });
                }
            }
            if (!trouves.length) continue;
            trouves.sort((x, y) => x.tri[0] - y.tri[0] || x.tri[1] - y.tri[1] || x.tri[2] - y.tri[2]);
            return { fin: p.fin, articles: reunir(trouves.map((t) => t.a)) };
        }
        return null;
    }

    const langueDe = async (texte, annoncee) => (await formes()).langueDe(texte, annoncee);

    /** Les articles pour `mot` : [{ dico, mot, lecture?, formes?, texte }], les dictionnaires de `langue` d'abord. */
    async function chercher(mot, langue) {
        const l = await langueDe(mot, langue), dicos = pour(await liste(), l);
        if (D_ASIE.includes(l)) return (await depuis(mot.trim(), 0, mot.trim().length, l, dicos))?.articles || [];
        const sortie = [];
        for (const d of dicos) for (const v of variantes(mot)) {
            const a = await articlesSous(d, v);
            if (a.length) { sortie.push(...a); break; }
        }
        return reunir(sortie);
    }

    /**
     * Le mot placé en `i` dans `texte` : { debut, fin, langue, articles }. Sans
     * article, le mot tel que l'écriture le découpe ; `null` sur un blanc.
     */
    async function aLEndroit(texte, i, langue) {
        const f = await formes(), l = f.langueDe(texte.slice(Math.max(0, i - 40), i + 40), langue), departs = f.morceau(texte, i, l);
        if (!departs.length) return null;
        if (!D_ASIE.includes(l)) {
            const [{ debut, fin }] = departs;
            return { debut, fin, langue: l, articles: await chercher(texte.slice(debut, fin), l) };
        }
        const dicos = pour(await liste(), l);
        for (const { debut, fin } of departs) {
            const r = await depuis(texte, debut, fin, l, dicos);
            if (r && r.fin > i) return { debut, fin: r.fin, langue: l, articles: r.articles };
        }
        return { debut: i, fin: l === 'ko' ? departs[0].fin : i + 1, langue: l, articles: [] };
    }

    const nombre = () => +(localStorage.getItem(COMPTE) || 0);

    window.MH.dictionnaires = { aLEndroit, langueDe, chercher, ajouter, retirer, liste, nombre, LANGUES, D_ASIE, lireIfo, lireIdx, champs, texteDe, cle, variantes, lireTar };
})();
