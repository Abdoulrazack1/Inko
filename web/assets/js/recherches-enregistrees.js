// ============================================================
// recherches-enregistrees.js — recherches enregistrées et alertes (DEC-08)
// ------------------------------------------------------------
// « Préviens-moi d'une nouveauté seinen terminée. » Une recherche avec ses
// filtres (titre, type, statut, genres, années, langues, sources) se garde
// sous un nom. Si l'alerte est active, elle est relancée une fois par jour
// et, quand des œuvres nouvelles y entrent, elle devient une notification.
//
// C'est le hub qui relance, qu'Inko soit ouvert ou non
// (server/lib/recherches-relances.js). Ce module s'en charge quand le
// téléphone lit sans hub, ou quand le hub est trop ancien pour le faire :
// c'est le même calcul (recherches-criteres.js).
//
// DEC-14 : suivre un auteur est la même chose, avec son nom pour critère
// (`au=` dans les filtres). Seules ses œuvres comptent, et une œuvre déjà
// connue qui arrive sur une source de plus n'est pas une nouveauté.
//
// Expose window.MHRecherches.
// ============================================================
(function () {
    'use strict';

    const MAX = 10;              // recherches gardées
    const STATUTS = ['ongoing', 'completed', 'hiatus', 'cancelled'];
    const TYPES = ['manga', 'novel'];

    const { VUS_MAX, JOUR, empreinte, auteurDe, adresse, due, comparer, alerte } = window.MHCriteres;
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

    /** Libellé court des critères : « terminé · seinen · 2015–2024 ». */
    function resume(r) {
        const parts = [];
        if (auteurDe(r)) parts.push('auteur');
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

    const aplatir = (groupes) => window.MHCriteres.aplatir(groupes, (s) => window.MH?.isNovelSource?.(s));
    const filtrer = (oeuvres, r) => window.MHCriteres.filtrer(oeuvres, r, { F: window.MH?.filtresRecherche, A: window.MHAuteur });

    // ── Stockage ──
    const liste = () => (ud()?.getRecherches?.() || []).map((r) => ({ ...r }));
    function enregistrer(/** @type {any} */ { nom, q, type, statut, filtres, alerte }) {
        nom = String(nom || '').trim().slice(0, 80) || q;
        const toutes = liste().filter((r) => r.nom.toLowerCase() !== nom.toLowerCase());
        // Dix recherches et dix auteurs : l'un ne prend pas la place de l'autre.
        const auteur = !!auteurDe({ filtres });
        if (toutes.filter((r) => !!auteurDe(r) === auteur).length >= MAX) return { erreur: auteur ? `${MAX} auteurs suivis au plus : retires-en un d’abord.` : `${MAX} recherches au plus : retires-en une d’abord.` };
        const r = { id: 'r' + Date.now().toString(36), nom, q, type: type || 'all', statut: statut || 'all', filtres: filtres || '', alerte: !!alerte, vus: [], verifie: 0 };
        ud()?.setRecherches?.([r, ...toutes]);
        return { recherche: r };
    }
    function retirer(id) { ud()?.setRecherches?.(liste().filter((r) => r.id !== id)); }
    function basculerAlerte(id, oui) {
        ud()?.setRecherches?.(liste().map((r) => (r.id === id ? { ...r, alerte: !!oui } : r)));
    }

    // ── DEC-14 : suivre un auteur ──
    const auteurSuivi = (nom) => liste().find((r) => auteurDe(r) && window.MHAuteur?.memeNom(auteurDe(r), nom)) || null;
    /**
     * Suit `nom`. Les titres déjà affichés sont connus : ils ne feront pas
     * d'alerte. `sources` : celles qui viennent de répondre.
     */
    function suivreAuteur(nom, titres = [], sources) {
        const r = enregistrer({ nom, q: nom, filtres: new URLSearchParams({ au: nom }).toString(), alerte: true });
        if (r.erreur) return r;
        const vus = titres.map((t) => empreinte('au:' + window.MHAuteur.cleTitre(t))).slice(0, VUS_MAX);
        ud()?.setRecherches?.(liste().map((x) => (x.id === r.recherche.id ? { ...x, vus, verifie: Date.now(), ...(sources && { sources }) } : x)));
        return r;
    }

    /**
     * Relance les recherches dont l'alerte est active et qui n'ont pas été
     * vérifiées depuis un jour. Rend le nombre de notifications envoyées.
     * `chercher(q)` rend les groupes de /search-all ; `notifier(r, nouvelles)`
     * publie l'alerte.
     */
    async function verifier(/** @type {any} */ { maintenant = Date.now(), chercher, notifier } = {}) {
        chercher = chercher || ((q) => window.API.mangas.searchAll(q, 36).then((d) => d.groups || []));
        notifier = notifier || ((r, n) => window.API.me.alerteRecherche(alerte(r, n)));
        let envoyees = 0;
        const toutes = liste();
        // La comparaison des noms vit avec la page d'un auteur : chargée si besoin.
        if (!window.MHAuteur && toutes.some((r) => r.alerte && auteurDe(r))) await window.MH?.charger?.('assets/js/noms-auteurs.js').catch(() => {});
        for (const r of toutes) {
            if (!due(r, maintenant) || (auteurDe(r) && !window.MHAuteur)) continue;
            let groupes;
            try { groupes = await chercher(r.q); }
            catch (e) { continue; }   // source muette : on réessaiera au prochain passage
            const { nouvelles, vus, sources } = comparer(r, filtrer(aplatir(groupes), r), groupes);
            if (nouvelles.length) {
                try { await notifier(r, nouvelles); envoyees++; } catch (e) { continue; }
            }
            r.vus = vus;
            r.sources = sources;
            r.verifie = maintenant;
        }
        ud()?.setRecherches?.(toutes);
        return envoyees;
    }

    /** Demande au hub de relancer ce qui doit l'être ; le navigateur s'en charge s'il ne sait pas le faire. */
    async function relancer() {
        if (window.INKO_AUTONOME) return verifier();
        await ud().envoyer?.();   // le hub lit les réglages : la recherche qu'on vient de garder doit y être
        try { await window.API.me.relancerRecherches(); }
        catch (e) { if (e.status === 404) return verifier(); throw e; }
        return 0;
    }

    // Le hub passe toutes les heures. La page ne le lui rappelle qu'une fois
    // par jour : il était peut-être éteint à l'heure dite.
    const RAPPEL = 'inko_recherches_relance';
    function rappelDu(maintenant = Date.now()) {
        if (window.INKO_AUTONOME) return true;   // chaque recherche sait quand elle a été vérifiée
        try {
            if (maintenant - Number(localStorage.getItem(RAPPEL) || 0) < JOUR) return false;
            localStorage.setItem(RAPPEL, String(maintenant));
        } catch (e) { /* stockage fermé : on demande quand même */ }
        return true;
    }

    // En tâche de fond, une fois la page posée : sur l'accueil, la
    // recherche et la page d'un auteur, qui chargent ce module.
    function planifier() {
        if (!window.API?.isLoggedIn?.() || !ud()) return;
        const go = async () => {
            await ud().ready?.();
            if (liste().some((r) => r.alerte) && rappelDu()) relancer().catch(() => {});
        };
        const idle = window.requestIdleCallback || ((f) => setTimeout(f, 3000));
        window.addEventListener('load', () => idle(go, { timeout: 10000 }), { once: true });
    }
    planifier();

    window.MHRecherches = { MAX, VUS_MAX, depuisAdresse, adresse, resume, aplatir, filtrer, liste, enregistrer, retirer, basculerAlerte, auteurSuivi, suivreAuteur, verifier, relancer };
})();
