// bibliotheque-groupes.js — regrouper la bibliothèque en sections repliables (BIB-14)
//
// Une longue grille triée ne dit pas « qu'est-ce que je lis en ce moment »
// ni « qu'est-ce que j'ai sur telle source ». Regrouper découpe la même
// liste, dans l'ordre du tri choisi, en sections qui se replient. Le rendu
// par tranches de la bibliothèque reste le même : les en-têtes de section
// sont des lignes de plus dans la liste à peindre.
(function () {
    'use strict';
    if (window.MHGroupes) return;

    const STATUTS = ['reading', 'planned', 'paused', 'completed', 'dropped'];
    const NOMS_STATUT = { reading: 'En cours', planned: 'À lire', paused: 'En pause', completed: 'Terminé', dropped: 'Abandonné' };
    const MODES = {
        statut: 'Par statut',
        source: 'Par source',
        auteur: 'Par auteur',
        categorie: 'Par catégorie',
        type: 'Mangas et romans',
        saga: 'Par saga',
    };

    /** La clé et le libellé de la section d'une série. `vide` passe en dernier. */
    function section(f, par, ctx = {}) {
        if (par === 'statut') {
            const s = STATUTS.includes(f.status) ? f.status : '';
            return { cle: s || '~', libelle: NOMS_STATUT[s] || 'Sans statut', rang: s ? STATUTS.indexOf(s) : 99 };
        }
        if (par === 'source') {
            const s = f.source || 'mangadex';
            return { cle: s, libelle: (ctx.nomSource ? ctx.nomSource(s) : '') || s };
        }
        if (par === 'auteur') {
            // L'auteur n'est connu que s'il a été saisi dans la fiche de la série.
            const a = String(f.perso?.author || f.author || '').trim();
            return a ? { cle: a.toLowerCase(), libelle: a } : { cle: '~', libelle: 'Auteur non renseigné', vide: true };
        }
        if (par === 'categorie') {
            const c = String(f.category || '').trim();
            return c ? { cle: c.toLowerCase(), libelle: c } : { cle: '~', libelle: 'Sans catégorie', vide: true };
        }
        if (par === 'saga') {
            return f.saga ? { cle: f.saga.toLowerCase(), libelle: f.saga } : { cle: '~', libelle: 'Hors saga', vide: true };
        }
        if (par === 'type') {
            const roman = ctx.estRoman ? ctx.estRoman(f.source) : false;
            return roman ? { cle: 'roman', libelle: 'Romans', rang: 1 } : { cle: 'manga', libelle: 'Mangas', rang: 0 };
        }
        return null;
    }

    /**
     * La liste à peindre : un en-tête par section, suivi de ses séries, sauf
     * quand la section est repliée. L'ordre interne suit la liste reçue.
     * @param {object[]} liste  @param {string} par
     * @param {{replies?:Set<string>, nomSource?:Function, estRoman?:Function}} ctx
     */
    function aplatir(liste, par, ctx = {}) {
        if (!MODES[par]) return liste;
        const sections = new Map();
        for (const f of liste) {
            const s = section(f, par, ctx);
            if (!sections.has(s.cle)) sections.set(s.cle, { ...s, series: [] });
            sections.get(s.cle).series.push(f);
        }
        const coll = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
        const ordre = [...sections.values()].sort((a, b) => {
            if (a.vide !== b.vide) return a.vide ? 1 : -1;
            if (a.rang !== undefined || b.rang !== undefined) return (a.rang ?? 50) - (b.rang ?? 50);
            return coll.compare(a.libelle, b.libelle);
        });
        const replies = ctx.replies || new Set();
        const sortie = [];
        for (const s of ordre) {
            const replie = replies.has(s.cle);
            // Dans une saga, l'ordre de lecture passe avant le tri choisi.
            if (par === 'saga' && !s.vide) s.series.sort((a, b) => (a.sagaRang ?? 999) - (b.sagaRang ?? 999));
            sortie.push({ __groupe: true, cle: s.cle, libelle: s.libelle, n: s.series.length, replie });
            if (!replie) sortie.push(...s.series);
        }
        return sortie;
    }

    // Les sections repliées se retiennent par mode : replier « Terminé » ne
    // doit pas replier une catégorie qui porterait le même nom.
    const PREF = 'bib_groupes_replies';
    function replies(par) {
        try { return new Set(JSON.parse(window.Storage?.getPref?.(PREF) || '{}')[par] || []); } catch (e) { return new Set(); }
    }
    function basculer(par, cle) {
        let tout = {};
        try { tout = JSON.parse(window.Storage?.getPref?.(PREF) || '{}') || {}; } catch (e) { tout = {}; }
        const s = new Set(tout[par] || []);
        if (s.has(cle)) s.delete(cle); else s.add(cle);
        tout[par] = [...s].slice(0, 200);
        window.Storage?.setPref?.(PREF, JSON.stringify(tout));
        return s.has(cle);
    }

    /** L'en-tête d'une section, en pleine largeur dans la grille. */
    function entete(g) {
        return window.MH.html`<div class="lib-groupe" role="heading" aria-level="2">
            <button type="button" class="lib-groupe-tete" data-groupe="${g.cle}" aria-expanded="${g.replie ? 'false' : 'true'}">
                <span class="lib-groupe-chevron" aria-hidden="true">${g.replie ? '▸' : '▾'}</span>
                <span class="lib-groupe-nom">${g.libelle}</span>
                <span class="lib-groupe-n">${g.n} série${g.n > 1 ? 's' : ''}</span>
            </button></div>`.toString();
    }

    window.MHGroupes = { MODES, section, aplatir, replies, basculer, entete };
})();
