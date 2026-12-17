// ============================================================
// suivi.js — ce que les pages partagent sur les services de suivi (SUI-01 à SUI-05)
// ------------------------------------------------------------
// MH.suivi.services()   → la liste du hub (mise en cache le temps de la page)
// MH.suivi.connectes()  → ceux où la personne a un compte qui marche
// MH.suivi.STATUTS      → libellés des statuts, ceux de la bibliothèque
// MH.suivi.CHAMPS       → libellés des champs d'une entrée
// ============================================================
(function () {
    'use strict';
    window.MH = window.MH || {};
    if (window.MH.suivi) return;

    const STATUTS = { reading: 'En cours', completed: 'Terminé', planned: 'À lire', paused: 'En pause', dropped: 'Abandonné' };
    const CHAMPS = { statut: 'Statut', chapitre: 'Chapitre', volume: 'Volume', note: 'Note', debut: 'Commencé le', fin: 'Fini le', relectures: 'Relectures' };
    let cache = null;

    function services(forcer) {
        if (!cache || forcer) cache = API.suivi.liste().then((r) => (r && r.services) || []).catch((e) => { cache = null; throw e; });
        return cache;
    }
    const connectes = async () => (await services()).filter((s) => s.compte && s.compte.etat === 'ok');
    const oublier = () => { cache = null; };
    /** Une valeur d'entrée, lisible. */
    function valeur(champ, v) {
        if (v == null || v === '') return '—';
        if (champ === 'statut') return STATUTS[v] || v;
        if (champ === 'note') return `${Number(v).toLocaleString(window.MH.locale ? MH.locale() : 'fr-FR')} / 10`;
        if (champ === 'debut' || champ === 'fin') return window.MH.date ? MH.date(v, 'longue') : v;
        return String(v);
    }

    /** Le message d'une erreur, tel que le hub l'a écrit pour la personne. */
    const texte = (e) => (!e ? '' : e.network ? 'Le hub ne répond pas. Vérifie qu’il est allumé.'
        : (e.data && e.data.error) || e.message || 'Une erreur est survenue.');

    window.MH.suivi = { services, connectes, oublier, valeur, texte, STATUTS, CHAMPS };
})();
