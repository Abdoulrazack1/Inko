// ============================================================
// lecteur-seul.js — qui lit sur ce téléphone, et ce qu'il peut ouvrir (MOB-32)
// ------------------------------------------------------------
// Sans PC, le téléphone tient ses profils lui-même (profils-seul.js). Ce
// fichier passe sur toutes les pages, après les sources et la bibliothèque :
//
//   · une page restée ouverte sur un autre profil se recharge, sinon elle
//     enregistrerait sa bibliothèque par-dessus celle du profil ouvert ;
//   · sur un profil enfant, les règles du hub (parental-regles.js)
//     s'appliquent aux sources du téléphone, les réglages passent par un autre
//     profil, et ce que les autres ont gardé sur l'appareil ne se voit pas.
//
// Avec un PC relié, c'est lui qui tient les comptes : rien ici ne s'applique.
// ============================================================
(function () {
    'use strict';
    const REGISTRE = 'inko_lecteurs', BASE = 'inko-lecteurs', MAGASIN = 'lecteurs';
    // Ajouter une source, relier un PC ou tout effacer sortirait du profil enfant.
    const RESERVEES = /^(?:parametres|sources|demenager|connexion)(?:\.html)?$/;

    function lire() {
        try {
            const r = JSON.parse(localStorage.getItem(REGISTRE) || 'null');
            return r && Array.isArray(r.liste) ? r : null;
        } catch (e) { return null; }
    }
    const ouvert = () => { const r = window.INKO_HUB ? null : lire(); return (r && r.liste.find((p) => p.id === r.actuel)) || null; };
    const moi = ouvert(), regles = moi && moi.parental;

    // ── Le rangement des profils fermés ─────────────────────
    function base() {
        return new Promise((ok, ko) => {
            const q = indexedDB.open(BASE, 1);
            q.onupgradeneeded = () => q.result.createObjectStore(MAGASIN, { keyPath: 'id' });
            q.onsuccess = () => ok(q.result);
            q.onerror = () => ko(q.error);
        });
    }
    /** Un geste dans le rangement ; rend son résultat une fois l'écriture finie. */
    async function ranger(mode, geste) {
        const bd = await base();
        try {
            return await new Promise((ok, ko) => {
                const t = bd.transaction(MAGASIN, mode), q = geste(t.objectStore(MAGASIN));
                t.oncomplete = () => ok(q.result);
                t.onerror = t.onabort = () => ko(t.error || new Error('Plus assez de place sur cet appareil.'));
            });
        } finally { bd.close(); }
    }

    window.InkoLecteurSeul = {
        REGISTRE, lire, ouvert, ranger,
        enfant: !!regles,
        /** Ce que ce profil peut voir de ce qui est gardé sur l'appareil. */
        async visibles(genre, liste, cleDe) {
            if (!regles || !liste.length) return liste;
            const r = await ranger('readonly', (m) => m.get('caches-' + moi.id)).catch(() => null);
            const caches = new Set((r && r[genre]) || []);
            return liste.filter((x) => !caches.has(String(cleDe(x))));
        },
    };
    if (window.INKO_HUB) return;

    // ── Une page qui n'est plus celle du profil ouvert ──────
    const change = () => { const o = ouvert(); return (o && o.id) !== (moi && moi.id) && !(moi === null && o && o.id === 1); };
    window.addEventListener('pageshow', (e) => { if (e.persisted && change()) location.reload(); });
    window.addEventListener('storage', (e) => { if (e.key === REGISTRE && change()) location.reload(); });
    if (!regles) return;

    // ── Profil enfant ───────────────────────────────────────
    const R = window.InkoParental, S = window.INKO_SOURCES_EMBARQUEES;
    const renvoyer = () => location.replace('profils.html?reserve=1');
    window.INKO_changerHub = renvoyer;
    if (RESERVEES.test(location.pathname.split('/').pop() || '')) { renvoyer(); return; }

    // Une source qu'il n'a pas ne peut pas rester celle qui s'ouvre d'office.
    try {
        if (regles.sources && !regles.sources.includes(localStorage.getItem('mh_source') || 'mangadex')) localStorage.setItem('mh_source', regles.sources[0]);
    } catch (e) { /* stockage refusé : la source se choisit à la main */ }

    if (!S || !R) return;
    const refus = (code, error) => Object.assign(new Error(error), { status: 403, data: { error, code } });
    const direct = S.repondre;
    S.repondre = async (path) => {
        const chemin = String(path).split('?')[0];
        if (chemin === '/sources') return (await direct(path)).filter((s) => R.sourcePermise(regles, s));
        const m = /^\/(?:sources\/([^/]+)\/)?(mangas|chapters)(?:\/(.*))?$/.exec(chemin);
        if (!m && chemin !== '/search-all') return direct(path);
        if (!R.ouvertA(regles, new Date().getHours())) throw refus('HORS_HORAIRE', R.messageFerme(regles));
        await S.pret;
        if (!m) return R.filtrerListe(regles, await direct(path), S.parId);
        const source = S.parId(decodeURIComponent(m[1] || 'mangadex'));
        if (source && !R.sourcePermise(regles, source)) throw refus('SOURCE_INTERDITE', R.SOURCE_FERMEE);
        const r = await direct(path);
        if (m[2] !== 'mangas' || /\/chapters$/.test(m[3] || '')) return r;
        if (r && Array.isArray(r.results)) return R.filtrerListe(regles, r, S.parId);
        if (r && !R.oeuvrePermise(regles, r)) throw refus('CLASSIFICATION', R.OEUVRE_FERMEE);
        return r;
    };
})();
