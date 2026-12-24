// dictionnaire-yomitan.js — LEC-17 : lire un dictionnaire au format de Yomitan
// ------------------------------------------------------------
// JMdict, CC-CEDICT, KRDICT et presque tous les dictionnaires japonais, chinois
// et coréens libres existent sous cette forme : une archive .zip avec
// `index.json` et des paquets `term_bank_1.json`, `kanji_bank_1.json`…
//
// On en tire la même chose que d'un dictionnaire StarDict : des clés triées et
// un bloc d'articles, gardés sur l'appareil. Un article devient du TEXTE : la
// mise en page prévue par le format n'est jamais insérée dans la page.
//
// Un paquet à la fois : JMdict fait plus de cent mégaoctets une fois ouvert,
// un téléphone ne le tiendrait pas d'un seul tenant.
(function () {
    'use strict';

    const TEXTE_MAX = 4000;
    const enc = new TextEncoder();
    const BLOC = new Set(['div', 'p', 'tr', 'ul', 'ol', 'table', 'details', 'summary']);

    /** Le texte d'une définition : chaîne, liste, ou « contenu structuré ». */
    function texteDe(c, profondeur = 0) {
        if (c == null || profondeur > 40) return '';
        if (typeof c === 'string' || typeof c === 'number') return String(c);
        if (Array.isArray(c)) return c.map((x) => texteDe(x, profondeur + 1)).join('');
        if (c.type === 'text') return String(c.text || '');
        if (c.type === 'image' || c.tag === 'img' || c.tag === 'rt' || c.tag === 'rp') return '';
        if (c.tag === 'br') return '\n';
        const dedans = texteDe(c.content, profondeur + 1);
        if (c.tag === 'li') return `\n• ${dedans.trim()}`;
        if (c.tag === 'td' || c.tag === 'th') return dedans + ' ';
        return BLOC.has(c.tag) ? `\n${dedans}\n` : dedans;
    }
    const propre = (t) => t.replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim().slice(0, TEXTE_MAX);

    /** Des synonymes se suivent sur une ligne ; des définitions longues, une par ligne. */
    function definitions(liste) {
        const l = liste.map((x) => propre(texteDe(x))).filter(Boolean);
        return propre(l.join(l.every((x) => x.length < 40 && !x.includes('\n')) ? ', ' : '\n'));
    }

    /** « v5k vt » → « v5 » ; ce qui ne se conjugue pas ne dit rien. */
    function types(regles) {
        const t = new Set();
        for (const r of String(regles || '').split(/\s+/)) {
            if (/^v5/.test(r)) t.add('v5');
            else if (/^v1|^vz/.test(r)) t.add('v1');
            else if (/^vs/.test(r)) t.add('vs');
            else if (r === 'vk') t.add('vk');
            else if (/^adj(?:-i)?$/.test(r)) t.add('adj');
        }
        return [...t].join(' ');
    }

    /** Une ligne de `term_bank` : { m: mot, l: lecture, r: types, s: score, t: texte }. */
    function terme(ligne, version) {
        if (!Array.isArray(ligne) || typeof ligne[0] !== 'string' || !ligne[0]) return null;
        const [mot, lecture, , regles, score] = ligne;
        const t = definitions(version >= 3 && Array.isArray(ligne[5]) ? ligne[5] : ligne.slice(5));
        return t ? { m: mot, l: lecture && lecture !== mot ? String(lecture) : '', r: types(regles), s: Number(score) || 0, t } : null;
    }
    /** Une ligne de `kanji_bank` : le caractère, ses lectures, ses sens. Après les mots. */
    function kanji(ligne) {
        if (!Array.isArray(ligne) || typeof ligne[0] !== 'string') return null;
        const t = definitions(Array.isArray(ligne[4]) ? ligne[4] : ligne.slice(4));
        return t ? { m: ligne[0], l: [ligne[1], ligne[2]].filter((x) => typeof x === 'string' && x).join(' ').split(/\s+/).slice(0, 8).join('・'), r: '', s: -1e6, t } : null;
    }

    const estYomitan = (zip) => !!zip.file('index.json') && Object.keys(zip.files).some((n) => /^(?:term|kanji)_bank_\d+\.json$/.test(n));

    /**
     * @param {any} zip archive ouverte par JSZip
     * @param {{ cle: (mot: string) => string, avance?: (fait: number, total: number) => void }} o
     */
    async function lire(zip, { cle, avance }) {
        let index;
        try { index = JSON.parse(await zip.file('index.json').async('string')); } catch (e) { throw new Error('Ce dictionnaire est abîmé : son fichier index.json ne se lit pas.'); }
        const version = Number(index.format || index.version) || 1;
        const rang = (n) => Number(/\d+/.exec(n)[0]);
        const paquets = Object.keys(zip.files).filter((n) => /^(?:term|kanji)_bank_\d+\.json$/.test(n)).sort((a, b) => Number(b[0] === 't') - Number(a[0] === 't') || rang(a) - rang(b));   // les mots avant les caractères
        const blocs = [], entrees = [];
        let place = 0, mots = 0;
        for (const [k, nom] of paquets.entries()) {
            avance?.(k, paquets.length);
            let lignes;
            try { lignes = JSON.parse(await zip.file(nom).async('string')); } catch (e) { continue; }   // un paquet abîmé ne perd pas les autres
            const morceaux = [];
            for (const l of Array.isArray(lignes) ? lignes : []) {
                const e = nom[0] === 't' ? terme(l, version) : kanji(l);
                if (!e) continue;
                const o = enc.encode(JSON.stringify(e));
                morceaux.push(o);
                const a = cle(e.m), b = nom[0] === 't' ? cle(e.l) : '';
                entrees.push([a, place, o.length]);
                if (b && b !== a) entrees.push([b, place, o.length]);
                place += o.length;
                mots++;
            }
            blocs.push(new Blob(morceaux));
        }
        const langue = /^[a-z]{2}/.exec(String(index.sourceLanguage || '').toLowerCase())?.[0] || '';
        return { nom: String(index.title || 'Dictionnaire').slice(0, 120), langue, mots, entrees, donnees: new Blob(blocs), octets: place };
    }

    window.MHYomitan = { definitions, estYomitan, kanji, lire, terme, types };
})();
