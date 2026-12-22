// ============================================================
// assets/js/lien-serie.js — FEA-24 : « Ouvrir dans Inko » depuis un lien
// ------------------------------------------------------------
// Partager une page de série depuis le navigateur du téléphone (ou coller son
// adresse dans la recherche) lançait une recherche TEXTE sur l'URL entière :
// « https://mangadex.org/title/… » ne correspond à aucun titre, et la page
// répondait « aucun résultat » à un lien parfaitement valide.
//
// On reconnaît donc l'adresse d'une série des sources connues et on en tire
// ce que l'extension appelle son identifiant — la même règle que l'extension
// applique à ses propres liens (`slugFromUrl`, `fictionIdFromUrl`, …).
// Un lien de CHAPITRE ouvre la série : c'est l'endroit d'où l'on choisit.
// ============================================================
(function () {
    'use strict';

    // [source, hôte, motif du chemin → identifiant, autres sources possibles]
    const REGLES = [
        ['mangadex',    /(^|\.)mangadex\.org$/,     /^\/title\/([0-9a-f-]{36})(?:\/|$)/i],
        ['weebcentral', /(^|\.)weebcentral\.com$/,  /^\/series\/([A-Za-z0-9]+)(?:\/|$)/],
        ['sushiscan',   /(^|\.)sushiscan\.(net|fr)$/, /^\/(?:catalogue|manga)\/([^/?#]+)/],
        ['royalroad',   /(^|\.)royalroad\.com$/,    /^\/fiction\/(\d+)(?:\/|$)/],
        ['novelbin',    /(^|\.)novel-?bin\.[a-z]+$/, /^\/(?:novel-bin|b)\/([^/?#]+)/i],
        ['novelfull',   /(^|\.)novelfull\.com$/,    /^\/([a-z0-9-]+)(?:\.html$|\/)/i],
        ['chireads',    /(^|\.)chireads\.com$/,     /^\/category\/translatedtales\/([^/?#]+)/],
        ['internet-archive', /(^|\.)archive\.org$/,  /^\/(?:details|download)\/([A-Za-z0-9][\w.-]+)/],
        ['gallica',     /(^|\.)gallica\.bnf\.fr$/,  /^\/ark:\/12148\/(b(?:pt|tv|d)[0-9a-z]+)(?:[/.]|$)/],
        ['gutenberg',   /(^|\.)gutenberg\.org$/,    /^\/(?:ebooks|cache\/epub|files)\/(\d+)(?:[/.]|$)/, ['gutenberg-fr']],
    ];
    // Des pages de novelfull qui ont la forme d'une série sans en être une.
    const NOVELFULL_PAGES = /^(index|genre|latest-release-novel|hot-novel|completed-novel|most-popular|search|author|tag|contact|privacy-policy|tos|dmca)$/i;

    /** La première adresse http(s) d'un texte partagé (souvent « Titre — https://… »). */
    function premiereUrl(texte) {
        const m = String(texte || '').match(/https?:\/\/[^\s<>"«»]+/i);
        return m ? m[0].replace(/[).,;!?…]+$/, '') : null;
    }

    /** `{ source, id, autres }` si le texte contient le lien d'une série connue, sinon `null`. */
    function lienSerie(texte) {
        const brut = premiereUrl(texte);
        if (!brut) return null;
        let u;
        try { u = new URL(brut); } catch (e) { return null; }
        const hote = u.hostname.toLowerCase();
        for (const [source, reHote, reChemin, autres = []] of REGLES) {
            if (!reHote.test(hote)) continue;
            const m = u.pathname.match(reChemin);
            if (!m) return null;
            let id;
            try { id = decodeURIComponent(m[1]); } catch (e) { id = m[1]; }
            if (!id || (source === 'novelfull' && NOVELFULL_PAGES.test(id))) return null;
            return { source, id, autres };
        }
        return null;
    }

    window.MH = window.MH || {};
    window.MH.lienSerie = lienSerie;
    window.MH.lienSerie.premiereUrl = premiereUrl;
})();
