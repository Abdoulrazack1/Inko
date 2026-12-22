// ============================================================
// doublons.js — la même œuvre suivie sur deux sources
// ------------------------------------------------------------
// Suivre « One Piece » chez deux sources arrive tout seul : une source qui
// tombe, une recherche « toutes sources » qui ouvre l'autre fiche, un favori
// posé des deux côtés. On se retrouve avec deux cartes, deux progressions qui
// divergent, deux alertes de nouveaux chapitres. Rien ne le signalait.
//
// La bibliothèque repère les titres identiques (même normalisation que
// « Disponible ailleurs », AMEL-102) suivis sur des sources DIFFÉRENTES, et
// propose de fusionner. La fusion, c'est la migration de source (XIII.1) :
// report par numéro de chapitre, la progression la plus avancée gagne,
// annulable sept jours.
(function () {
    'use strict';

    const norm = (t) => (t || '').toLowerCase().normalize('NFD')
        .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');

    /**
     * Groupes de favoris de même titre sur des sources différentes, le plus
     * avancé en premier dans chaque groupe (c'est lui qu'on propose de garder).
     * @param {Array<{mangaId, source, title}>} favoris
     * @param {Object<string, {chapter}>} progression  par mangaId
     */
    function detecterDoublons(favoris, progression = {}) {
        const groupes = new Map();
        for (const f of favoris || []) {
            const cle = norm(f.title);
            if (cle.length < 3) continue;   // « 1 », « X » : trop court pour rapprocher
            if (!groupes.has(cle)) groupes.set(cle, []);
            groupes.get(cle).push(f);
        }
        const avance = (f) => parseFloat(progression[f.mangaId]?.chapter) || 0;
        return [...groupes.values()]
            .filter(g => new Set(g.map(f => f.source)).size > 1)
            .map(g => g.slice().sort((a, b) => avance(b) - avance(a)))
            .map(g => ({ titre: g[0].title, entrees: g.map(f => ({ ...f, chapitre: avance(f) || null })) }));
    }

    /** Le bandeau dans la bibliothèque : il mène à la page des doublons (BIB-18). */
    function signaler(conteneur, favoris, progression) {
        if (!conteneur) return;
        const groupes = detecterDoublons(favoris, progression);
        if (!groupes.length) { conteneur.hidden = true; return; }
        const n = groupes.length;
        conteneur.hidden = false;
        conteneur.innerHTML = `<span>${n} série${n > 1 ? 's' : ''} suivie${n > 1 ? 's' : ''} sur deux sources à la fois.</span>
            <a class="btn btn-ghost btn-sm" href="doublons.html">Comparer et fusionner</a>`;
    }

    /**
     * Garde l'entrée `garde` du groupe et y reporte les autres : c'est la
     * migration de source, annulable sept jours.
     */
    async function fusionner(groupe, garde) {
        const cible = groupe.entrees[garde];
        for (const r of groupe.entrees.filter((_, i) => i !== garde)) {
            await window.API.migrate.lancer({
                de: { source: r.source, mangaId: r.mangaId },
                vers: { source: cible.source, mangaId: cible.mangaId, titre: cible.title, cover: cible.cover },
                conserver: ['favori', 'progression', 'chapitres_lus', 'notes', 'notation', 'signets'],
                lier: true,   // BIB-09 : l'autre source continue d'aider celle qu'on garde
            });
        }
        return cible;
    }

    window.MH = window.MH || {};
    window.MH.doublons = { detecterDoublons, signaler, fusionner, norm };
})();
