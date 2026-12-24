// ============================================================
// recherches-criteres.js — ce qu'une recherche enregistrée retient (DEC-08)
// ------------------------------------------------------------
// Des calculs, sans page ni réseau. Le navigateur s'en sert pour la page
// Recherche, et le hub pour relancer les recherches quand Inko est fermé
// (server/lib/recherches-relances.js) : un seul code, donc une seule réponse
// à « cette œuvre répond-elle à ma recherche ? ».
// ============================================================
(function (racine, fabrique) {
    /* global module */
    if (typeof module === 'object' && module.exports) module.exports = fabrique();
    else racine.MHCriteres = fabrique();
})(typeof window !== 'undefined' ? window : this, function () {
    'use strict';

    // Œuvres retenues par recherche. Le téléphone seul range tout dans les
    // réglages, qui ont une taille limite ; le hub a sa table et en garde plus.
    const VUS_MAX = 600;
    const JOUR = 24 * 3600 * 1000;

    /** L'auteur suivi par cette recherche, ou une chaîne vide (DEC-14). */
    const auteurDe = (r) => new URLSearchParams(r.filtres || '').get('au') || '';

    /** L'adresse qui rouvre la recherche, filtres compris. */
    function adresse(r) {
        const p = new URLSearchParams(r.filtres || '');
        if (p.get('au')) return 'auteur.html?nom=' + encodeURIComponent(p.get('au'));
        const u = new URLSearchParams({ q: r.q });
        if (r.type && r.type !== 'all') u.set('t', r.type);
        if (r.statut && r.statut !== 'all') u.set('st', r.statut);
        for (const [k, v] of p) u.set(k, v);
        return 'recherche.html?' + u.toString();
    }

    /**
     * Résultats bruts de /search-all, à plat : une entrée par œuvre et par source.
     * `estRoman(source)` dit si une source ouvre un lecteur de texte.
     */
    function aplatir(groupes, /** @type {any} */ estRoman = () => false) {
        const out = [];
        for (const g of Array.isArray(groupes) ? groupes : []) {
            if (!g || g.error || !Array.isArray(g.items)) continue;
            const isNovel = !!estRoman(g.source);
            for (const m of g.items) {
                if (!m || m.id == null) continue;
                out.push({
                    cle: `${g.source}:${m.id}`, title: m.title || '', status: m.status || null,
                    year: m.year || null, genres: m.genres || m.tags || [], auteurs: m, langues: g.lang ? [g.lang] : [],
                    sources: [{ source: g.source, sourceName: g.sourceName, id: m.id, isNovel }],
                });
            }
        }
        return out;
    }

    /**
     * Applique type, statut et filtres avancés, comme la page de recherche.
     * `F` est recherche-filtres.js, `A` noms-auteurs.js.
     */
    function filtrer(oeuvres, r, /** @type {any} */ { F, A } = {}) {
        let w = oeuvres || [];
        if (r.type === 'novel') w = w.filter((x) => x.sources.some((s) => s.isNovel));
        else if (r.type === 'manga') w = w.filter((x) => x.sources.some((s) => !s.isNovel));
        if (r.statut && r.statut !== 'all') w = w.filter((x) => x.status === r.statut);
        const nom = auteurDe(r);
        if (nom) {
            const parTitre = new Map();
            for (const x of w) if (A?.memeAuteur(x.auteurs, nom)) parTitre.set(A.cleTitre(x.title), { ...x, cle: 'au:' + A.cleTitre(x.title) });
            return [...parTitre.values()];
        }
        return F ? F.appliquer(w, F.lire(new URLSearchParams(r.filtres || ''))) : w;
    }

    /**
     * « source:id » en sept caractères (FNV-1a, 32 bits). Une recherche sans
     * filtre ramène des centaines d'œuvres : garder leurs adresses entières
     * remplirait les réglages, et en oublier les annoncerait chaque jour.
     */
    function empreinte(cle) {
        let h = 0x811c9dc5;
        for (let i = 0; i < cle.length; i++) h = Math.imul(h ^ cle.charCodeAt(i), 0x01000193);
        return (h >>> 0).toString(36);
    }

    /** Cette recherche est-elle à relancer ? Une fois par jour au plus. */
    const due = (r, maintenant = Date.now()) => !!r.alerte && !!r.q && maintenant - (r.verifie || 0) >= JOUR;

    /** Les sources qui ont répondu, même par une liste vide. */
    const repondantes = (groupes) => (Array.isArray(groupes) ? groupes : [])
        .filter((g) => g && !g.error && Array.isArray(g.items)).map((g) => String(g.source));

    /**
     * Ce qui est arrivé depuis la dernière fois : { nouvelles, vus, sources }.
     * `nouvelles` est ce qui s'annonce, `vus` et `sources` ce qui se retient.
     *
     * Deux choses se notent sans s'annoncer, parce qu'elles arrivent d'un
     * bloc et n'ont rien de neuf : ce que rend la toute première
     * vérification, et ce que rend une source qui n'avait encore jamais
     * répondu à cette recherche (installée depuis, ou en panne ce jour-là).
     */
    function comparer(r, trouvees, groupes, max = VUS_MAX) {
        const vus = new Set(r.vus || []);
        const inconnues = trouvees.filter((w) => !vus.has(empreinte(w.cle)) && !vus.has(w.cle));   // les clés entières datent d'avant les empreintes
        // Une recherche gardée avant cette règle n'a pas de `sources` : on les croit toutes connues.
        const connues = Array.isArray(r.sources) ? new Set(r.sources) : null;
        const neuve = (w) => !connues || w.sources.some((s) => connues.has(String(s.source)));
        return {
            nouvelles: r.verifie ? inconnues.filter(neuve) : [],
            // Ce qui répond aujourd'hui d'abord : c'est ce qui reviendra demain.
            vus: [...new Set([...trouvees.map((w) => empreinte(w.cle)), ...(r.vus || [])])].slice(0, max),
            sources: [...new Set([...(r.sources || []), ...repondantes(groupes)])].slice(0, 60),
        };
    }

    /** Ce que dit la notification. */
    const alerte = (r, nouvelles) => ({
        nom: r.nom, nombre: nouvelles.length, lien: '/' + adresse(r), exemples: nouvelles.slice(0, 3).map((x) => x.title.slice(0, 255)),
    });

    /** La notification d'une recherche ou d'un auteur suivi (DEC-14) qui a des nouveautés, ou null si le lien mène ailleurs. */
    function message({ nom, nombre, lien, exemples }) {
        if (!/^\/(recherche|auteur)\.html\?[^\s<>"]*$/.test(String(lien || ''))) return null;
        const auteur = lien.startsWith('/auteur.html');
        const n = Number(nombre);
        const ex = (Array.isArray(exemples) ? exemples : []).map((t) => String(t).trim()).filter(Boolean).slice(0, 3);
        return {
            type: 'recherche_alerte', groupKey: 'recherche:' + String(nom).slice(0, 80),
            title: auteur ? `${nom} : ${n} nouvelle${n > 1 ? 's' : ''} œuvre${n > 1 ? 's' : ''}` : `« ${nom} » : ${n} nouveauté${n > 1 ? 's' : ''}`,
            body: ex.length ? ex.join(', ') + (n > ex.length ? '…' : '') : auteur ? 'À lire dans tes sources.' : 'De nouvelles œuvres répondent à ta recherche.',
            link: lien,
        };
    }

    return { VUS_MAX, JOUR, auteurDe, adresse, aplatir, filtrer, empreinte, due, repondantes, comparer, alerte, message };
});
