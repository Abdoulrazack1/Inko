// ============================================================
// parcours-suivi.js — où j'en suis dans un parcours de lecture (DEC-13)
// ------------------------------------------------------------
// Deux façons d'avoir lu une œuvre : elle est « Terminée » dans la
// bibliothèque, ou la personne dit l'avoir lue ailleurs. Le parcours suivi et
// ces coches vivent dans UserData, donc sur tous les appareils.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    const cle = (t) => String(t || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const autonome = () => Boolean(window.INKO_AUTONOME && !window.INKO_HUB);

    /** Les parcours. Seul sur un téléphone, ceux livrés avec l'application. */
    let promesse = null;
    function lire() {
        if (!promesse) {
            promesse = (autonome() ? fetch('assets/parcours.json').then((r) => r.json()) : window.API.parcours().then((r) => r.parcours));
            promesse.catch(() => { promesse = null; });
        }
        return promesse;
    }
    const couvertures = (id) => (autonome() ? Promise.resolve({}) : window.API.parcoursCouvertures(id).then((r) => r.couvertures).catch(() => ({})));

    const memoire = () => window.UserData.getParcours();
    /** Dans la langue de l'interface, sans passer par le dictionnaire. */
    const dans = (o, champ) => (MH.lang === 'en' && o[champ + '_en']) || o[champ];

    /**
     * Un parcours et la bibliothèque, réunis.
     * @param {any} p
     * @param {any[]} favoris
     * @param {string[]} lues  cochées à la main
     */
    function avancement(p, favoris, lues = memoire().lues) {
        const parTitre = new Map();
        for (const f of favoris || []) for (const t of [f.title, f.perso?.title]) if (t && !parTitre.has(cle(t))) parTitre.set(cle(t), f);
        const oeuvres = p.oeuvres.map((o) => {
            const favori = [o.titre, ...(o.aussi || [])].map((t) => parTitre.get(cle(t))).find((f) => f && Boolean(o.roman) === Boolean(MH.isNovelSource?.(f.source)));
            const finie = favori?.status === 'completed';
            return { ...o, favori: favori || null, finie, lue: finie || lues.includes(o.cle) };
        });
        const prochaine = oeuvres.find((o) => !o.lue) || null;
        return { oeuvres, faites: oeuvres.filter((o) => o.lue).length, total: oeuvres.length, prochaine };
    }
    const lien = (o) => (o.favori
        ? `serie.html?id=${encodeURIComponent(o.favori.mangaId)}&source=${encodeURIComponent(o.favori.source || '')}`
        : `recherche.html?q=${encodeURIComponent(o.titre)}`);
    /** Un segment par œuvre ; le compte est écrit à côté. */
    const segments = (a) => MH.html`<span class="pc-segments" aria-hidden="true">${a.oeuvres.map((o) => MH.html`<i class="${o.lue ? 'fait' : ''}"></i>`)}</span>`;

    window.MHParcours = { lire, couvertures, avancement, lien, segments, dans };
})();
