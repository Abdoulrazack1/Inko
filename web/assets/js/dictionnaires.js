// dictionnaires.js — ROM-03 : dictionnaires hors ligne pour le lecteur de romans
//
// « Définir » ouvrait le Wiktionnaire : sans réseau, rien. On peut désormais
// ajouter des dictionnaires au format StarDict, celui qu'utilisent KOReader,
// GoldenDict et la plupart des liseuses : une archive .zip ou .tar.gz, ou les
// fichiers eux-mêmes (.ifo, .idx, .dict ou .dict.dz). Ils sont gardés sur CET
// appareil (IndexedDB) et consultés sans réseau.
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
    const LANGUES = { fr: 'Français', en: 'Anglais', es: 'Espagnol', de: 'Allemand', it: 'Italien', pt: 'Portugais', ja: 'Japonais', '': 'Autre' };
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

    /** Des fichiers (File) choisis ou téléchargés → { ifo, idx, dict } en octets. */
    async function rassembler(fichiers) {
        const tous = {};
        for (const f of fichiers) {
            let o = new Uint8Array(await f.arrayBuffer());
            const nom = f.name.toLowerCase();
            if (estZip(o)) {
                if (!window.JSZip) await window.MH.charger('assets/vendor/jszip.min.js');
                const zip = await window.JSZip.loadAsync(o);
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
        if (!nIfo || !nIdx || !nDict) throw new Error('Il faut les trois fichiers d’un dictionnaire StarDict : .ifo, .idx et .dict (ou .dict.dz).');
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

    async function ajouter(fichiers, langue) {
        const { ifo, idx, dict } = await rassembler(fichiers);
        const info = lireIfo(ifo);
        const entrees = lireIdx(idx, info.bits64)
            .map(([mot, off, len]) => [cle(mot), off, len])
            .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        if (!entrees.length) throw new Error('Ce dictionnaire ne contient aucun mot.');
        const id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        const fiche = { id, nom: info.nom, mots: entrees.length, types: info.types, langue: langue || '', ajouteLe: Date.now(), octets: dict.length };
        const index = { cles: entrees.map(e => e[0]), off: Float64Array.from(entrees, e => e[1]), len: Uint32Array.from(entrees, e => e[2]) };
        await tx(['dicos', 'index', 'donnees'], 'readwrite', (d, i, o) => {
            d.put(fiche, id); i.put(index, id); o.put(new Blob([dict]), id);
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

    /** Les articles pour `mot` : [{ dico, mot, texte }], les dictionnaires de `langue` d'abord. */
    async function chercher(mot, langue) {
        const dicos = (await liste()).sort((a, b) => (b.langue === langue) - (a.langue === langue));
        const sortie = [];
        for (const d of dicos) {
            const idx = await indexDe(d.id);
            if (!idx) continue;
            for (const v of variantes(mot)) {
                let i = premier(idx.cles, v);
                const trouves = [];
                for (; i < idx.cles.length && idx.cles[i] === v && trouves.length < 5; i++) trouves.push([idx.off[i], idx.len[i]]);
                if (!trouves.length) continue;
                const blob = await tx(['donnees'], 'readonly', (s) => req(s.get(d.id)));
                for (const [off, len] of trouves) {
                    const octets = new Uint8Array(await blob.slice(off, off + len).arrayBuffer());
                    const texte = champs(octets, d.types).map(texteDe).filter(Boolean).join('\n\n');
                    if (texte) sortie.push({ dico: d.nom, mot: v, texte });
                }
                break;
            }
        }
        return sortie;
    }

    const nombre = () => +(localStorage.getItem(COMPTE) || 0);

    // ── Écran de gestion ─────────────────────────────────────

    function taille(o) { return o > 1048576 ? (o / 1048576).toFixed(1).replace('.', ',') + ' Mo' : Math.max(1, Math.round(o / 1024)) + ' Ko'; }

    function ouvrir(/** @type {any} */ { langue } = {}) {
        const corps = document.createElement('div');
        corps.className = 'dico-gestion';
        const options = Object.entries(LANGUES).map(([k, v]) => MH.html`<option value="${k}"${k === (langue || '') ? MH.brut(' selected') : ''}>${v}</option>`);
        corps.innerHTML = MH.html`
            <p class="dico-note">Au format StarDict (celui de KOReader et GoldenDict) : une archive .zip ou .tar.gz, ou les fichiers .ifo, .idx et .dict ensemble. Ils restent sur cet appareil et servent sans réseau.</p>
            <ul class="dico-liste" id="dicoListe"></ul>
            <div class="dico-ajout">
                <label>Langue des mots <select id="dicoLangue">${options}</select></label>
                <button type="button" class="btn btn-secondary btn-sm" id="dicoFichier">Ajouter depuis un fichier…</button>
                <input type="file" id="dicoInput" multiple hidden accept=".zip,.gz,.tgz,.ifo,.idx,.dict,.dz">
            </div>
            <form class="dico-adresse" id="dicoAdresse"${window.INKO_AUTONOME && !window.INKO_HUB ? MH.brut(' hidden') : ''}>
                <label for="dicoLien">Ou l’adresse d’une archive .zip</label>
                <div><input type="url" id="dicoLien" placeholder="https://…/dictionnaire.zip" autocomplete="off" required>
                <button class="btn btn-secondary btn-sm">Télécharger</button></div>
            </form>
            <p class="dico-etat" id="dicoEtat" role="status"></p>`;
        const $ = (s) => corps.querySelector(s);
        const etat = (t) => { $('#dicoEtat').textContent = t; };
        const peindre = async () => {
            let dicos = [];
            try { dicos = await liste(); } catch (e) { etat('Les dictionnaires ne peuvent pas être gardés dans ce navigateur.'); return; }
            $('#dicoListe').innerHTML = dicos.length
                ? MH.html`${dicos.map(d => MH.html`<li><span><strong>${d.nom}</strong> · ${d.mots.toLocaleString('fr-FR')} mots · ${LANGUES[d.langue] || 'Autre'} · ${taille(d.octets || 0)}</span><button type="button" class="btn btn-ghost btn-sm" data-retirer="${d.id}">Retirer</button></li>`)}`
                : MH.html`<li class="dico-vide">Aucun dictionnaire sur cet appareil.</li>`;
        };
        const recevoir = async (fichiers) => {
            if (!fichiers.length) return;
            etat('Lecture du dictionnaire…');
            try {
                const d = await ajouter(fichiers, $('#dicoLangue').value);
                etat(`« ${d.nom} » ajouté : ${d.mots.toLocaleString('fr-FR')} mots.`);
            } catch (e) { etat(e.network ? 'Réseau indisponible.' : (e.data && e.data.error) || e.message || 'Ajout impossible.'); }
            peindre();
        };
        $('#dicoFichier').addEventListener('click', () => $('#dicoInput').click());
        $('#dicoInput').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; recevoir(f); });
        $('#dicoAdresse').addEventListener('submit', async (e) => {
            e.preventDefault();
            const adresse = $('#dicoLien').value.trim();
            etat('Téléchargement…');
            try { const f = await window.API.local.depuisAdresse(adresse); $('#dicoLien').value = ''; recevoir([f]); }
            catch (err) { etat(err.network ? 'Réseau indisponible.' : (err.data && err.data.error) || err.message || 'Téléchargement impossible.'); }
        });
        $('#dicoListe').addEventListener('click', async (e) => {
            const b = e.target.closest('[data-retirer]');
            if (!b) return;
            try { await retirer(b.dataset.retirer); etat('Dictionnaire retiré.'); } catch (err) { etat(err.message); }
            peindre();
        });
        peindre();
        return MH.feuille({ titre: 'Dictionnaires hors ligne', hauteur: 'edition', contenu: corps,
            actions: [{ libelle: 'Fermer', principal: true, onClick: (f) => f.fermer() }] });
    }

    window.MH.dictionnaires = { chercher, ajouter, retirer, liste, nombre, ouvrir, lireIfo, lireIdx, champs, texteDe, cle, variantes, lireTar };
})();
