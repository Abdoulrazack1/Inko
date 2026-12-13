// ============================================================
// prechauffe.js — préparer les prochains chapitres, sur secteur et en Wi-Fi
// ------------------------------------------------------------
// Télécharger pour le trajet du lendemain, c'est y penser la veille, série par
// série. Or le meilleur moment est connu : le téléphone branché, sur le Wi-Fi
// de la maison. Avec l'option, Inko y met en file les DEUX chapitres qui
// suivent la position de chacune des cinq séries lues le plus récemment.
//
// ── Conditions, toutes requises ─────────────────────────────
//   · sur secteur (`navigator.getBattery`) — inconnu = non : on ne vide pas
//     une batterie pour un confort ;
//   · pas sur le réseau mobile, et pas en mode économie de données ;
//   · au plus une fois toutes les six heures.
// La file existante fait le reste : un chapitre à la fois, reprise après
// coupure, et le plafond de stockage s'il y en a un.
//
// ── FEA-13 : une fenêtre qui glisse, pas une pile qui grossit ──
//   · combien par série : 2 (défaut), 5 ou 10 — réglé sur la page
//     Téléchargements, propre à l'appareil ;
//   · ce qui a été préparé ici porte la marque `auto`. Une fois la position
//     de la série passée au-delà, il est retiré (au plus une fois par heure,
//     sans condition de secteur : retirer ne coûte rien). Un chapitre
//     téléchargé À LA MAIN n'est jamais touché.
(function () {
    'use strict';

    const CLE_DERNIER = 'inko_prechauffe_dernier';
    const INTERVALLE = 6 * 3600 * 1000;
    const SERIES = 5, PAR_SERIE = 2;
    const CHOIX_PAR_SERIE = [2, 5, 10];
    const CLE_MENAGE = 'inko_prechauffe_menage';
    const MENAGE = 3600 * 1000;

    /** Combien de chapitres préparer par série (préférence propre à l'appareil). */
    function parSerie() {
        let n = PAR_SERIE;
        try { n = parseInt(window.Storage?.getPref?.('prechauffeN'), 10); } catch (e) { /* défaut */ }
        return CHOIX_PAR_SERIE.includes(n) ? n : PAR_SERIE;
    }

    /** Ce qui a été préparé d'avance et que la position a dépassé. */
    function depasses(metas, positions) {
        return (metas || []).filter(m => {
            if (!m.auto) return false;
            const ici = positions[m.mangaId];
            const n = parseFloat(m.chapterNum);
            return Number.isFinite(ici) && Number.isFinite(n) && n < ici;
        });
    }

    const dedans = (l) => new Set(Object.values(l || {}).flatMap(x => (x || []).map(c => c.chapterId)));

    async function menage(prog) {
        const positions = {};
        Object.entries(prog || {}).forEach(([id, p]) => { const n = parseFloat(p?.chapter); if (Number.isFinite(n)) positions[id] = n; });
        let retires = 0;
        const metas = await window.Downloads.list(), aRetirer = new Set(depasses(metas, positions));
        // DL-02 : sans les signets ou les lectures, on ne sait pas ce qu'il
        // faut garder : on ne retire alors rien de plus.
        const signets = await window.API.me.bookmarks?.().then(l => new Set((l || []).map(b => b.chapterId))).catch(() => null);
        const n = window.MHDl?.apresLecture?.();
        if (n != null && signets) {
            const lus = dedans(await window.API.me.readChapters());
            window.MHDl.lusARetirer(metas, { lus, positions, signets }, n).forEach(m => aRetirer.add(m));
        }
        for (const m of aRetirer) {
            if (signets?.has(m.chapterId)) continue;
            try { await window.Downloads.remove(m.chapterId); retires++; } catch (e) { /* la suivante */ }
        }
        return retires;
    }

    /** Toutes les conditions sont-elles réunies ? */
    function conditionsReunies({ secteur, reseau, economie }) {
        if (secteur !== true) return false;
        if (economie) return false;
        return reseau !== 'cellular' && reseau !== 'aucun' && reseau !== 'none';
    }

    /** Les `n` chapitres qui suivent la position, pas encore téléchargés. */
    // La fenêtre se compte AVANT d'écarter ce qui est là : sinon chaque passage
    // en ajoutait `n` de plus. Et un numéro publié par deux équipes, ou en deux
    // langues, n'y tient qu'une place.
    function chapitresAPrechauffer(chapitres, position, dejaLa, n = PAR_SERIE, langue = '') {
        const num = (c) => parseFloat(c.chapter), parNumero = new Map();
        const vaut = (c) => (dejaLa.has(c.id) ? 2 : 0) + (langue && c.lang === langue ? 1 : 0);
        (chapitres || []).filter(c => Number.isFinite(num(c)) && num(c) > position).forEach(c => {
            const avant = parNumero.get(num(c));
            if (!avant || vaut(c) > vaut(avant)) parNumero.set(num(c), c);
        });
        return [...parNumero.values()]
            .sort((a, b) => num(a) - num(b))
            .slice(0, n)
            .filter(c => !dejaLa.has(c.id));
    }

    async function etat() {
        let secteur = null, reseau = 'inconnu';
        try { secteur = navigator.getBattery ? !!(await navigator.getBattery()).charging : null; } catch (e) { secteur = null; }
        try {
            if (window.INKO_NATIF?.reseau) reseau = (await window.INKO_NATIF.reseau()).type || 'inconnu';
            else if (navigator.connection?.type) reseau = navigator.connection.type;
        } catch (e) { /* inconnu */ }
        return { secteur, reseau, economie: !!navigator.connection?.saveData };
    }

    function actif() { return window.Storage?.getPref?.('prechauffe') === '1'; }

    async function lancer({ force = false } = {}) {
        const suivies = !!window.MHDl?.autoActif?.(), retire = window.MHDl?.apresLecture?.() != null;
        if (!(actif() || suivies || retire) || !window.API?.isLoggedIn?.() || !window.DlFile || !window.Downloads) return { lance: false, raison: 'inactif' };
        let dernier = 0;
        try { dernier = Number(localStorage.getItem(CLE_DERNIER)) || 0; } catch (e) { /* stockage bloqué */ }
        // Le ménage d'abord : il ne dépend ni du secteur ni du réseau.
        let menageAt = 0;
        try { menageAt = Number(localStorage.getItem(CLE_MENAGE)) || 0; } catch (e) { /* stockage bloqué */ }
        let prog = null;
        if (force || Date.now() - menageAt >= (retire ? MENAGE / 12 : MENAGE)) {
            try { localStorage.setItem(CLE_MENAGE, String(Date.now())); } catch (e) { /* tant pis */ }
            try { prog = await window.API.me.progress(); await menage(prog); } catch (e) { window.MH?.err?.('prechauffe.js', e); }
        }
        if (!force && Date.now() - dernier < INTERVALLE) return { lance: false, raison: 'recent' };
        // Les séries choisies (DL-01) attendent dans la file, qui applique ses
        // propres conditions ; les « prochains chapitres » exigent secteur et Wi-Fi.
        const prepare = actif() && conditionsReunies(await etat());
        if (!prepare && !suivies) return { lance: false, raison: 'conditions' };
        try { localStorage.setItem(CLE_DERNIER, String(Date.now())); } catch (e) { /* tant pis */ }

        if (!prog) prog = await window.API.me.progress();
        const n = parSerie();
        const series = !prepare ? [] : Object.entries(prog || {}).map(([id, p]) => ({ mangaId: id, ...p }))
            .filter(p => p.source && !window.MH?.isNovelSource?.(p.source) && Number.isFinite(parseFloat(p.chapter)))
            .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
            .slice(0, SERIES).map(s => ({ ...s, n }));
        const dejaLa = new Set((await window.Downloads.list()).map(c => c.chapterId));
        // La progression ne porte ni titre ni couverture : la file les affiche.
        const fiches = new Map();
        try { ((await window.API.me.favorites()) || []).forEach(f => fiches.set(f.mangaId, f)); } catch (e) { /* sans titres */ }
        for (const f of window.MHDl?.seriesAuto?.([...fiches.values()]) || []) {
            if (window.MH?.isNovelSource?.(f.source)) continue;
            const deja = series.find(s => s.mangaId === f.mangaId), voulu = window.MHDl.avance();
            if (deja) deja.n = Math.max(deja.n, voulu);
            // Jamais commencée : à partir du premier chapitre.
            else series.push({ mangaId: f.mangaId, source: f.source, chapter: prog?.[f.mangaId]?.chapter ?? -1, n: voulu });
        }
        const langues = window.Storage?.getPref?.('readingLang') || 'fr,en';
        let ajoutes = 0;
        for (const s of series) {
            try {
                const r = await window.API.mangas.chaptersFor(s.source, s.mangaId, { lang: langues });
                const lot = chapitresAPrechauffer(r.results || [], parseFloat(s.chapter), dejaLa, s.n, String(langues).split(',')[0]);
                ajoutes += window.DlFile.ajouter(lot.map(c => ({ auto: true,
                    chapterId: c.id, mangaId: s.mangaId, chapterNum: c.chapter,
                    mangaTitle: fiches.get(s.mangaId)?.title || '', cover: fiches.get(s.mangaId)?.cover || '', source: s.source,
                })));
            } catch (e) { /* source muette : la suivante */ }
        }
        return { lance: true, ajoutes };
    }

    window.MH = window.MH || {};
    window.MH.prechauffe = { conditionsReunies, chapitresAPrechauffer, lancer, etat, parSerie, depasses, CHOIX_PAR_SERIE };

    if (typeof document === 'undefined' || !document.addEventListener) return;
    document.addEventListener('DOMContentLoaded', () => {
        // Pas au premier affichage : la page a mieux à faire pendant dix secondes.
        setTimeout(() => { lancer().catch(() => {}); }, 10000);
        // Et au moment où l'on branche le téléphone.
        navigator.getBattery?.().then(b => b.addEventListener('chargingchange', () => {
            if (b.charging) lancer().catch(() => {});
        })).catch(() => {});
    });
})();
