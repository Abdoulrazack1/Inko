// ============================================================
// recherche-champs.js — chercher par titre, auteur, ISBN ou catégorie
// ------------------------------------------------------------
// Une source qui sait chercher un critère le déclare (`searchBy`) et le reçoit.
// Pour les autres, on cherche normalement, puis on garde ce qui répond au
// critère. Peu de catalogues libres connaissent les ISBN : le numéro est donc
// d'abord traduit en titre et auteur par Open Library.
//
// Des calculs, sans page. Le hub (manga.controller.js) et le téléphone sans PC
// (sources-embarquees.js) s'en servent : les deux répondent pareil.
// ============================================================
(function (racine, fabrique) {
    /* global module */
    if (typeof module === 'object' && module.exports) module.exports = fabrique();
    else (/** @type {any} */ (racine)).MHChamps = fabrique();
})(typeof window !== 'undefined' ? window : this, function () {
    'use strict';

    const CRITERES = ['title', 'author', 'isbn', 'subject'];

    // Les catégories qu'on tape en français, pour un catalogue classé en anglais.
    const EN_ANGLAIS = {
        amour: 'love', animaux: 'animals', art: 'art', aventure: 'adventure', aventures: 'adventure', biographie: 'biography', conte: 'fairy tales', contes: 'fairy tales',
        cuisine: 'cooking', enfants: 'children', fantastique: 'fantasy', fantasy: 'fantasy', geographie: 'geography', guerre: 'war', histoire: 'history', horreur: 'horror',
        humour: 'humor', jeunesse: 'juvenile', legendes: 'legends', mer: 'sea stories', musique: 'music', mythologie: 'mythology', nouvelles: 'short stories', philosophie: 'philosophy',
        poesie: 'poetry', policier: 'detective', politique: 'politics', psychologie: 'psychology', religion: 'religion', romance: 'love', sciences: 'science', 'science-fiction': 'science fiction',
        theatre: 'drama', voyage: 'travel', voyages: 'travel',
    };

    const plat = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const mots = (t) => plat(t).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

    /** L'ISBN en treize chiffres, ou null. La clé est vérifiée : un numéro au hasard n'en est pas un. */
    function isbn(brut) {
        const n = String(brut || '').replace(/^\s*isbn(?:-1[03])?\s*:?/i, '').replace(/[\s‐-–-]/g, '').toUpperCase();
        const cle13 = (d) => String((10 - [...d.slice(0, 12)].reduce((s, c, i) => s + +c * (i % 2 ? 3 : 1), 0) % 10) % 10);
        if (/^97[89]\d{10}$/.test(n)) return n[12] === cle13(n) ? n : null;
        if (!/^\d{9}[\dX]$/.test(n)) return null;
        if ([...n].reduce((s, c, i) => s + (c === 'X' ? 10 : +c) * (10 - i), 0) % 11) return null;
        const d = '978' + n.slice(0, 9);
        return d + cle13(d);
    }

    /** Le critère d'une recherche : celui qu'on a choisi, ou l'ISBN qu'on reconnaît ; sinon une chaîne vide. */
    const critereDe = (by, q) => (CRITERES.includes(by) ? by : isbn(q) ? 'isbn' : '');

    /** Tous les mots demandés sont dans le champ, un mot de trois lettres ou plus pouvant être incomplet. */
    function contient(champ, demande) {
        const la = mots(champ), voulus = mots(demande);
        return voulus.length > 0 && voulus.every((v) => la.some((m) => m === v || (v.length >= 3 && m.startsWith(v))));
    }

    /** Est-ce ce livre ? Le titre, et l'auteur quand la source le donne. */
    function estLeLivre(m, livre) {
        if (!contient(m.title, livre.titre) && !contient(livre.titre, m.title)) return false;
        const noms = livre.auteurs.flatMap(mots).filter((x) => x.length > 2);
        return !m.author || !noms.length || mots(m.author).some((x) => noms.includes(x));
    }

    /**
     * Le titre et les auteurs d'un ISBN, par Open Library ; null s'il ne le connaît pas.
     * @param {string} numero
     * @param {(url: string) => Promise<any>} lire  rend le JSON d'une adresse
     */
    async function livreDe(numero, lire) {
        const d = await lire(`https://openlibrary.org/search.json?isbn=${numero}&fields=title,author_name&limit=1`);
        const l = d && Array.isArray(d.docs) && d.docs[0];
        return l && l.title ? { titre: String(l.title).slice(0, 200), auteurs: (Array.isArray(l.author_name) ? l.author_name : []).map(String).slice(0, 4) } : null;
    }

    const vide = (plus) => ({ total: 0, results: [], ...plus });

    /**
     * Une recherche dans une source.
     * @param {{ by?: string, q: string, source: any, lancer: (q: string, by?: string) => Promise<any>, livre: (isbn: string) => Promise<any> }} o
     *   `lancer` interroge la source, `livre` rend { titre, auteurs } d'un ISBN.
     */
    async function chercher({ by, q, source, lancer, livre }) {
        const c = critereDe(by, q);
        if (!c) return lancer(q);
        const numero = c === 'isbn' ? isbn(q) : null;
        if (c === 'isbn' && !numero) return vide();
        if ((source.searchBy || []).includes(c)) {
            const la = plat(q).trim();
            return lancer(numero || (c === 'subject' && source.subjectLang === 'en' && Object.hasOwn(EN_ANGLAIS, la) ? EN_ANGLAIS[la] : q), c);
        }
        if (c === 'subject') return vide({ sansCritere: true });
        if (!numero) return garder(await lancer(q), (m) => contient(c === 'title' ? `${m.title} ${m.titleAlt || ''}` : m.author, q));
        const l = await livre(numero);
        if (!l) return vide({ livre: null });
        // Le sous-titre d'une édition ferait manquer toutes les autres.
        const court = { ...l, titre: l.titre.split(/\s*[:(]\s*/)[0] || l.titre };
        return { ...garder(await lancer(court.titre), (m) => estLeLivre(m, court)), livre: l };
    }
    function garder(r, test) {
        const results = ((r && r.results) || []).filter(test);
        return { ...r, results, total: results.length };
    }

    return { CRITERES, isbn, critereDe, contient, estLeLivre, livreDe, chercher };
});
