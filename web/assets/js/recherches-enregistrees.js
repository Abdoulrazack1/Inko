// ============================================================
// recherches-enregistrees.js — recherches enregistrées et alertes (DEC-08)
// ------------------------------------------------------------
// « Préviens-moi d'une nouveauté seinen terminée. » Une recherche avec ses
// filtres (titre, type, statut, genres, années, langues, sources) se garde
// sous un nom. Si l'alerte est active, l'application la relance au plus
// une fois par jour et, quand des œuvres nouvelles y entrent, en fait une
// notification (qui part aussi sur les autres appareils).
//
// La recherche et ses filtres vivent dans le navigateur (fusion des
// sources, genres rapprochés sans accents) : c'est donc lui qui relance.
// La toute première vérification ne fait que noter ce qui existe déjà :
// sans cela, la première alerte annoncerait tout le catalogue.
//
// Expose window.MHRecherches.
// ============================================================
(function () {
    'use strict';

    const MAX = 10;              // recherches gardées
    const VUS_MAX = 150;         // œuvres déjà vues, par recherche
    const JOUR = 24 * 3600 * 1000;
    const STATUTS = ['ongoing', 'completed', 'hiatus', 'cancelled'];
    const TYPES = ['manga', 'novel'];

    const F = () => window.MH?.filtresRecherche;
    const ud = () => window.UserData;

    /** Ce qui définit une recherche, lu dans une adresse de recherche.html. */
    function depuisAdresse(params) {
        const p = params instanceof URLSearchParams ? params : new URLSearchParams(params || '');
        const filtres = new URLSearchParams();
        for (const k of ['g', 'an', 'l', 's']) if (p.get(k)) filtres.set(k, p.get(k));
        return {
            q: (p.get('q') || '').trim(),
            type: TYPES.includes(p.get('t')) ? p.get('t') : 'all',
            statut: STATUTS.includes(p.get('st')) ? p.get('st') : 'all',
            filtres: filtres.toString(),
        };
    }

    /** L'adresse qui rouvre la recherche, filtres compris. */
    function adresse(r) {
        const p = new URLSearchParams(r.filtres || '');
        const u = new URLSearchParams({ q: r.q });
        if (r.type && r.type !== 'all') u.set('t', r.type);
        if (r.statut && r.statut !== 'all') u.set('st', r.statut);
        for (const [k, v] of p) u.set(k, v);
        return 'recherche.html?' + u.toString();
    }

    /** Libellé court des critères : « terminé · seinen · 2015–2024 ». */
    function resume(r) {
        const parts = [];
        if (r.type === 'manga') parts.push('mangas');
        if (r.type === 'novel') parts.push('romans');
        const ST = { ongoing: 'en cours', completed: 'terminé', hiatus: 'en pause', cancelled: 'arrêté' };
        if (ST[r.statut]) parts.push(ST[r.statut]);
        const p = new URLSearchParams(r.filtres || '');
        for (const g of (p.get('g') || '').split(',').filter(Boolean)) parts.push(g.startsWith('-') ? 'sans ' + g.slice(1) : g);
        if (p.get('an')) parts.push(p.get('an').replace('-', '–'));
        if (p.get('l')) parts.push(p.get('l').toUpperCase());
        return parts.join(' · ');
    }

    /** Résultats bruts de /search-all, à plat : une entrée par œuvre et par source. */
    function aplatir(groupes) {
        const out = [];
        for (const g of Array.isArray(groupes) ? groupes : []) {
            if (!g || g.error || !Array.isArray(g.items)) continue;
            const isNovel = !!window.MH?.isNovelSource?.(g.source);
            for (const m of g.items) {
                if (!m || m.id == null) continue;
                out.push({
                    cle: `${g.source}:${m.id}`, title: m.title || '', status: m.status || null,
                    year: m.year || null, genres: m.genres || m.tags || [], langues: g.lang ? [g.lang] : [],
                    sources: [{ source: g.source, sourceName: g.sourceName, id: m.id, isNovel }],
                });
            }
        }
        return out;
    }

    /** Applique type, statut et filtres avancés, comme la page de recherche. */
    function filtrer(oeuvres, r) {
        let w = oeuvres || [];
        if (r.type === 'novel') w = w.filter((x) => x.sources.some((s) => s.isNovel));
        else if (r.type === 'manga') w = w.filter((x) => x.sources.some((s) => !s.isNovel));
        if (r.statut && r.statut !== 'all') w = w.filter((x) => x.status === r.statut);
        const f = F();
        return f ? f.appliquer(w, f.lire(new URLSearchParams(r.filtres || ''))) : w;
    }

    // ── Stockage ──
    const liste = () => (ud()?.getRecherches?.() || []).map((r) => ({ ...r }));
    function enregistrer({ nom, q, type, statut, filtres, alerte }) {
        nom = String(nom || '').trim().slice(0, 80) || q;
        const toutes = liste().filter((r) => r.nom.toLowerCase() !== nom.toLowerCase());
        if (toutes.length >= MAX) return { erreur: `${MAX} recherches au plus : retires-en une d’abord.` };
        const r = { id: 'r' + Date.now().toString(36), nom, q, type: type || 'all', statut: statut || 'all', filtres: filtres || '', alerte: !!alerte, vus: [], verifie: 0 };
        ud()?.setRecherches?.([r, ...toutes]);
        return { recherche: r };
    }
    function retirer(id) { ud()?.setRecherches?.(liste().filter((r) => r.id !== id)); }
    function basculerAlerte(id, oui) {
        ud()?.setRecherches?.(liste().map((r) => (r.id === id ? { ...r, alerte: !!oui } : r)));
    }

    /**
     * Relance les recherches dont l'alerte est active et qui n'ont pas été
     * vérifiées depuis un jour. Rend le nombre de notifications envoyées.
     * `chercher(q)` rend les groupes de /search-all ; `notifier(r, nouvelles)`
     * publie l'alerte.
     */
    async function verifier({ maintenant = Date.now(), chercher, notifier } = {}) {
        chercher = chercher || ((q) => window.API.mangas.searchAll(q, 36).then((d) => d.groups || []));
        notifier = notifier || ((r, n) => window.API.me.alerteRecherche({
            nom: r.nom, nombre: n.length, lien: '/' + adresse(r), exemples: n.slice(0, 3).map((x) => x.title.slice(0, 255)),
        }));
        let envoyees = 0;
        const toutes = liste();
        for (const r of toutes) {
            if (!r.alerte || !r.q || maintenant - (r.verifie || 0) < JOUR) continue;
            let trouvees;
            try { trouvees = filtrer(aplatir(await chercher(r.q)), r); }
            catch (e) { continue; }   // source muette : on réessaiera au prochain passage
            const vus = new Set(r.vus || []);
            const nouvelles = trouvees.filter((w) => !vus.has(w.cle));
            if (r.verifie && nouvelles.length) {
                try { await notifier(r, nouvelles); envoyees++; } catch (e) { continue; }
            }
            r.vus = [...nouvelles.map((w) => w.cle), ...(r.vus || [])].slice(0, VUS_MAX);
            r.verifie = maintenant;
        }
        ud()?.setRecherches?.(toutes);
        return envoyees;
    }

    // Relance en tâche de fond, une fois la page posée : sur l'accueil et
    // sur la recherche, les deux pages qui chargent ce module.
    function planifier() {
        if (!window.API?.isLoggedIn?.() || !ud()) return;
        const go = async () => {
            await ud().ready?.();
            if (liste().some((r) => r.alerte)) verifier().catch(() => {});
        };
        const idle = window.requestIdleCallback || ((f) => setTimeout(f, 3000));
        window.addEventListener('load', () => idle(go, { timeout: 10000 }), { once: true });
    }
    planifier();

    window.MHRecherches = { MAX, VUS_MAX, depuisAdresse, adresse, resume, aplatir, filtrer, liste, enregistrer, retirer, basculerAlerte, verifier };
})();
