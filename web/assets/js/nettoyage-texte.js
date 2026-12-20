// ============================================================
// nettoyage-texte.js — publicités et notes des sources retirées du texte (ROM-08)
// ------------------------------------------------------------
// Les sites de romans glissent dans les chapitres des lignes qui ne sont pas
// l'histoire : « Read the latest chapters at… », « Translator: … », « Please
// support us on Patreon ». On retire le PARAGRAPHE qui les porte.
//
// Trois niveaux de règles :
//   · des motifs connus, actifs par défaut, appliqués aux seuls paragraphes
//     courts (une ligne de publicité n'est jamais un paragraphe de 400 signes :
//     on ne risque pas d'emporter une phrase du récit qui citerait « Patreon ») ;
//   · des règles pour une source ;
//   · des règles pour une série.
// Une règle est un texte à trouver (sans casse ni accents), ou une expression
// régulière écrite entre barres obliques : /^Chapitre \d+ traduit par/i.
//
// Les règles vivent dans les réglages synchronisés (clé `nettoyageRomans`) :
// elles suivent le compte d'un appareil à l'autre.
// ============================================================
(function () {
    'use strict';
    const CLE = 'nettoyageRomans';
    const COURT = 300;          // longueur au-delà de laquelle un motif connu ne retire rien
    const LONG = 1500;          // au-delà, même une règle à soi ne retire rien : ce serait tout un pan du récit
    const MAX_REGLES = 100;
    const MAX_LONGUEUR = 200;

    const CONNUS = [
        /\b(read|find|visit)\b.{0,40}\b(latest|newest|new|updated|first|original|authorized|more)\b.{0,40}\b(chapters?|novels?|releases?)\b.{0,40}\b(at|on|in)\b/i,
        /\b(this|the)\s+(chapter|content|novel)\s+(is|was)\s+(updated|uploaded|taken|stolen|published)\b.{0,40}\b(by|from|at|on)\b/i,
        /\b(translator|translated by|editor|edited by|proofreader|tl|ed|tl note|t\/n)\s*[:：]/i,
        /\b(please|kindly)\b.{0,30}\b(support|read|visit|comment|rate|vote)\b.{0,60}\b(patreon|ko-?fi|website|site|us|translator|original)\b/i,
        /\b(patreon\.com|ko-fi\.com|discord\.gg)\b/i,
        /\bif you (find|see|notice) any errors?\b/i,
        /\btip:\s*you can use (left|right|a|d)\b.{0,40}\bkeyboard\b/i,
        /\b(stolen|pirated) (content|from)\b/i,
        /\bnovel(bin|full|updates|-bin)\.(com|net|org)\b/i,
        /\b(traduit|traduction|relu|correction)\s+par\s*[:：]?\s*\S+/i,
        /\b(retrouvez|lisez)\b.{0,40}\b(chapitres?)\b.{0,40}\b(sur|chez)\b/i,
    ];

    const plier = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

    /** Une règle saisie, compilée ; null si elle ne vaut rien (vide, trop longue, expression invalide). */
    function compiler(texte) {
        const t = String(texte || '').trim();
        if (!t || t.length > MAX_LONGUEUR) return null;
        const m = t.match(/^\/(.+)\/([imsu]*)$/);
        if (m) {
            try { const re = new RegExp(m[1], m[2].includes('i') ? m[2] : m[2] + 'i'); return (s) => re.test(s); }
            catch (e) { return null; }
        }
        const p = plier(t);
        return p.length < 3 ? null : (s) => plier(s).includes(p);
    }

    /** Une clé qui toucherait au prototype des objets (source ou série malveillante). */
    const cleInterdite = (k) => k === '__proto__' || k === 'constructor' || k === 'prototype';
    /** La table refaite avec `k` → `v` : la clé reçue n'y est jamais écrite comme propriété. */
    const avec = (table, k, v) => Object.fromEntries([...Object.entries(table).filter(([c]) => c !== k), [k, v]]);

    let ecritures = 0;   // écritures locales, pour ne pas les écraser par une réponse plus ancienne

    function lire() {
        let v = window.Storage?.getPref?.(CLE);
        try { v = typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { v = null; }
        const objet = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
        return { connus: v?.connus !== false, sources: objet(v?.sources), series: objet(v?.series) };
    }
    function ecrire(etat) {
        const propre = (o) => Object.fromEntries(Object.entries(o)
            .map(([k, l]) => [k, [...new Set((Array.isArray(l) ? l : []).map((x) => String(x).trim()).filter(Boolean))].slice(0, MAX_REGLES)])
            .filter(([, l]) => l.length));
        const s = JSON.stringify({ connus: etat.connus !== false, sources: propre(etat.sources || {}), series: propre(etat.series || {}) });
        ecritures++;
        window.Storage?.setPref?.(CLE, s);
        if (window.API?.isLoggedIn?.()) window.API.me.saveSettings({ [CLE]: s }).catch(() => { /* l'appareil les garde */ });
    }
    /** Les règles du compte, venues d'un autre appareil. */
    async function recevoir() {
        if (!window.API?.isLoggedIn?.()) return;
        let r;
        // Une règle écrite pendant la lecture du hub gagne : la réponse, partie
        // avant elle, ne doit pas la défaire (constaté quand le hub répond lentement).
        const avant = ecritures;
        try { r = await window.API.me.settings(); } catch (e) { return; }
        if (ecritures !== avant) return;
        const v = r?.[CLE];
        if (typeof v === 'string') window.Storage?.setPref?.(CLE, v);
    }

    const cleSerie = (source, mangaId) => `${source}:${mangaId}`;

    /** Les paragraphes du texte : les blocs qui portent du texte sans contenir d'autre bloc. */
    function paragraphes(racine) {
        return [...racine.querySelectorAll('p, div, li, blockquote, h2, h3, h4, h5, h6, center, span')]
            .filter((n) => !n.classList.contains('novel-chap-title') && !n.querySelector('p, div, li, blockquote, h1, h2, h3, h4, h5, h6, img'))
            .filter((n) => n.tagName !== 'SPAN' || n.parentElement === racine);
    }

    /**
     * Retire du texte les paragraphes visés. Rend { retires: [{ texte, regle }] }.
     * `regles` : { connus, source: [..], serie: [..] }.
     */
    function appliquer(racine, regles) {
        const perso = [...(regles.serie || []), ...(regles.source || [])].map((t) => [t, compiler(t)]).filter(([, f]) => f);
        const retires = [];
        const regleDe = (texte) => {
            const p = texte.length <= LONG && perso.find(([, f]) => f(texte));
            if (p) return p[0];
            return regles.connus !== false && texte.length <= COURT && CONNUS.some((re) => re.test(texte)) ? 'connu' : null;
        };
        // Des lignes nues séparées de <br> (Gutenberg, certains sites) : chaque
        // ligne compte comme un paragraphe ; on n'emporte jamais le bloc entier.
        const lignes = (bloc) => {
            for (const t of [...bloc.childNodes].filter((x) => x.nodeType === 3)) {
                const texte = t.textContent.replace(/\s+/g, ' ').trim();
                const regle = texte && regleDe(texte);
                if (!regle) continue;
                retires.push({ texte: texte.slice(0, 160), regle });
                const suivant = t.nextSibling;
                t.remove();
                if (suivant && suivant.nodeName === 'BR') suivant.remove();
            }
        };
        for (const n of paragraphes(racine)) {
            if (!n.isConnected) continue;
            if (n.querySelector(':scope > br')) { lignes(n); continue; }
            const texte = (n.textContent || '').replace(/\s+/g, ' ').trim();
            const regle = texte && regleDe(texte);
            if (!regle) continue;
            retires.push({ texte: texte.slice(0, 160), regle });
            n.remove();
        }
        if (racine.querySelector(':scope > br')) lignes(racine);
        return { retires };
    }

    /** Les règles qui s'appliquent à une série d'une source. */
    function reglesPour(source, mangaId) {
        const e = lire();
        return { connus: e.connus, source: e.sources[source] || [], serie: e.series[cleSerie(source, mangaId)] || [] };
    }

    /** Ajoute une règle (« Masquer ce passage »). portee : 'serie' | 'source'. */
    function ajouter(source, mangaId, texte, portee = 'serie') {
        const t = String(texte || '').replace(/\s+/g, ' ').trim().slice(0, MAX_LONGUEUR);
        if (!compiler(t)) return false;
        const e = lire();
        const nom = portee === 'source' ? 'sources' : 'series';
        const k = portee === 'source' ? source : cleSerie(source, mangaId);
        if (cleInterdite(k)) return false;
        e[nom] = avec(e[nom], k, [...(Object.hasOwn(e[nom], k) ? e[nom][k] : []), t]);
        ecrire(e);
        return true;
    }

    /** La feuille « Nettoyage du texte » ; `apres()` est appelé après un enregistrement. */
    function ouvrir({ source, sourceNom, mangaId, titre, retires = [], apres }) {
        const MH = window.MH;
        const e = lire();
        const k = cleSerie(source, mangaId);
        const corps = document.createElement('form');
        corps.className = 'nt';
        corps.innerHTML = MH.html`
            <label class="nt-connus"><input type="checkbox" name="connus" ${e.connus ? 'checked' : ''}>
                <span>Retirer les publicités et notes connues<small>« Read the latest chapters at… », « Translator: … », liens Patreon. Seules les lignes courtes sont visées.</small></span></label>
            <label class="nt-champ"><span>Pour cette série (${titre})</span>
                <textarea name="serie" class="set-input" rows="4" spellcheck="false">${(e.series[k] || []).join('\n')}</textarea></label>
            <label class="nt-champ"><span>Pour toute la source ${sourceNom || source}</span>
                <textarea name="source" class="set-input" rows="4" spellcheck="false">${(e.sources[source] || []).join('\n')}</textarea></label>
            <p class="nt-aide">Une règle par ligne : un texte à trouver, ou une expression entre barres obliques, comme <code>/^Chapitre \\d+ traduit/</code>. Le paragraphe qui la contient est retiré.</p>
            ${retires.length ? MH.html`<details class="nt-retires"><summary>${retires.length} passage${retires.length > 1 ? 's' : ''} retiré${retires.length > 1 ? 's' : ''} de ce chapitre</summary>
                <ul>${retires.map((r) => MH.html`<li><span>${r.texte}</span><small>${r.regle === 'connu' ? 'motif connu' : r.regle}</small></li>`)}</ul></details>` : ''}
            <p class="nt-erreur" role="alert" hidden></p>`;
        const enregistrer = (f) => {
            const d = new FormData(corps);
            const lignes = (n) => String(d.get(n) || '').split('\n').map((x) => x.trim()).filter(Boolean);
            const fausses = [...lignes('serie'), ...lignes('source')].filter((l) => !compiler(l));
            const err = corps.querySelector('.nt-erreur');
            if (fausses.length) { err.textContent = `Règle illisible : ${fausses[0]}`; err.hidden = false; return; }
            if (cleInterdite(k) || cleInterdite(source)) return;
            e.connus = !!d.get('connus');
            e.series = avec(e.series, k, lignes('serie'));
            e.sources = avec(e.sources, source, lignes('source'));
            ecrire(e);
            f.fermer();
            MH.toast?.('Nettoyage enregistré');
            apres?.();
        };
        const f = MH.feuille({
            titre: 'Nettoyage du texte', hauteur: 'edition', contenu: corps,
            actions: [{ libelle: 'Annuler', onClick: (x) => x.fermer() }, { libelle: 'Enregistrer', principal: true, onClick: enregistrer }],
        });
        corps.addEventListener('submit', (ev) => { ev.preventDefault(); enregistrer(f); });
    }

    window.MH = window.MH || {};
    window.MH.nettoyage = { appliquer, reglesPour, ajouter, ouvrir, recevoir, compiler, lire, CONNUS };
})();
