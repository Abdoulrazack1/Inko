// dl-regles.js — DL-01, DL-02, DL-03 : ce qui se télécharge seul, quand, et ce qui s'en va.
// Trois règles propres à l'APPAREIL (le téléphone et le PC n'ont ni la même
// place ni le même réseau), toutes désactivées d'origine. La file
// (`dl-file.js`) demande ici si elle peut avancer ; le passage régulier
// (`prechauffe.js`) demande quelles séries suivre et quoi retirer.
(function () {
    'use strict';

    const CLE_SERIES = 'inko_dl_auto';
    const N_AUTO = [1, 3, 5, 10];
    const GARDER = [0, 3, 5, 10];
    const pref = (k) => { try { return window.Storage?.getPref?.(k); } catch (e) { return null; } };

    // ── DL-01 : séries et catégories suivies ────────────────
    function auto() {
        try {
            const o = JSON.parse(localStorage.getItem(CLE_SERIES) || '{}') || {};
            return { series: o.series && typeof o.series === 'object' ? o.series : {}, categories: Array.isArray(o.categories) ? o.categories : [] };
        } catch (e) { return { series: {}, categories: [] }; }
    }
    const garder = (o) => { try { localStorage.setItem(CLE_SERIES, JSON.stringify(o)); } catch (e) { /* stockage refusé */ } };
    const serieAuto = (id) => !!auto().series[id];
    function basculerSerie(id) {
        const o = auto();
        if (o.series[id]) delete o.series[id]; else o.series[id] = 1;
        garder(o);
        return !!o.series[id];
    }
    const choisirCategories = (l) => garder({ ...auto(), categories: [...new Set(l)] });
    const autoActif = () => { const o = auto(); return Object.keys(o.series).length > 0 || o.categories.length > 0; };
    const avance = () => { const n = parseInt(pref('dlAutoN'), 10); return N_AUTO.includes(n) ? n : 3; };
    /** Les favoris concernés : choisis un à un, ou par leur catégorie. */
    const seriesAuto = (favoris) => { const o = auto(); return (favoris || []).filter((f) => o.series[f.mangaId] || (f.category && o.categories.includes(f.category))); };

    // ── DL-03 : conditions ──────────────────────────────────
    const conditions = () => ({ wifi: pref('dlWifi') === '1', secteur: pref('dlSecteur') === '1', plage: plageValide(pref('dlPlage')) });
    const plageValide = (p) => (/^([01]?\d|2[0-3])-([01]?\d|2[0-3])$/.test(p || '') ? p : '');
    /** « 22-7 » passe minuit. La fin est exclue ; début = fin vaut toute la journée. */
    function dansPlage(plage, heure) {
        if (!plage) return true;
        const [d, f] = plage.split('-').map(Number);
        return d === f || (d < f ? heure >= d && heure < f : heure >= d || heure < f);
    }
    /**
     * Ce qui manque pour télécharger, ou '' si tout est réuni. Un ordinateur ne
     * dit ni son réseau ni sa batterie : on ne bloque que sur ce qu'on SAIT.
     */
    function obstacle(c, e, heure) {
        if (c.wifi && (e.economie || e.reseau === 'cellular')) return 'wifi';
        if (c.secteur && e.secteur === false) return 'secteur';
        return dansPlage(c.plage, heure) ? '' : 'plage';
    }
    async function etat() {
        let secteur = null, reseau = 'inconnu';
        try { if (navigator.getBattery) secteur = !!(await navigator.getBattery()).charging; } catch (e) { /* inconnu */ }
        try {
            if (window.INKO_NATIF?.reseau) reseau = (await window.INKO_NATIF.reseau()).type || 'inconnu';
            else if (navigator.connection?.type) reseau = navigator.connection.type;
        } catch (e) { /* inconnu */ }
        return { secteur, reseau, economie: !!navigator.connection?.saveData };
    }
    // « Télécharger quand même » : jusqu'à la fermeture de la page. `null` : on
    // n'a rien demandé ici — l'application Android garde alors ce qu'on lui a dit.
    let passer = null;
    // Un chapitre mis en file TOUT SEUL ne passe jamais par le réseau mobile.
    const attente = async (item) => { const c = conditions(); c.wifi = c.wifi || !!item?.auto; return passer || !(c.wifi || c.secteur || c.plage) ? '' : obstacle(c, await etat(), new Date().getHours()); };
    const passerOutre = () => { passer = true; };
    const reprendreRegles = () => { passer = false; };

    // ── DL-02 : supprimer après lecture ─────────────────────
    /** null = jamais ; 0 = dès qu'il est lu ; n = une fois n chapitres plus loin. */
    function apresLecture() { const v = pref('dlApresLecture'), n = parseInt(v, 10); return GARDER.includes(n) ? n : null; }
    /**
     * Les chapitres téléchargés à retirer. Jamais un chapitre non lu, jamais
     * un chapitre marqué d'un signet.
     */
    function lusARetirer(metas, { lus, positions, signets }, n) {
        if (n == null) return [];
        return (metas || []).filter((m) => {
            if (!lus.has(m.chapterId) || signets.has(m.chapterId)) return false;
            if (n === 0) return true;
            const num = parseFloat(m.chapterNum), ici = positions[m.mangaId];
            return Number.isFinite(num) && Number.isFinite(ici) && ici - num >= n;
        });
    }

    window.MHDl = { auto, serieAuto, basculerSerie, choisirCategories, autoActif, avance, seriesAuto, conditions, dansPlage, obstacle, etat, attente, passerOutre, reprendreRegles, apresLecture, lusARetirer, force: () => passer };
})();
