// ============================================================
// remplacements-texte.js — renommer un personnage dans un roman (ROM-11)
// ------------------------------------------------------------
// Les traductions de romans changent d'avis : « Lin Feng » au chapitre 12,
// « Lin Fung » au 40, « Young Master Lin » ailleurs. Ou bien on préfère le
// nom d'origine à celui que le traducteur a choisi. Ces règles remplacent un
// mot ou un groupe de mots par un autre, dans tout le texte d'une série (ou
// de toute une source), avant l'affichage.
//
// Le remplacement se fait dans les nœuds de texte du chapitre, après le
// nettoyage (ROM-08) : la recherche, la lecture vocale, la lecture bionique
// et les citations voient le texte tel qu'on le lit.
//
// Règles :
//   · mot entier seulement : « Lin » ne touche pas « Linda » ;
//   · casse respectée : « lin » ne remplace pas « Lin » ;
//   · toutes en même temps : « A → B » et « B → C » ne font pas de A un C ;
//   · la règle de la série passe avant celle de la source pour le même mot.
//
// Elles vivent dans les réglages synchronisés (clé `remplacementsRomans`),
// comme celles du nettoyage : elles suivent le compte d'un appareil à l'autre.
// ============================================================
(function () {
    'use strict';
    const CLE = 'remplacementsRomans';
    const MAX_REGLES = 100;
    const MAX_LONGUEUR = 80;
    const SEPARATEUR = /\s*(?:→|=>|->|=)\s*/;

    const cleSerie = (source, mangaId) => `${source}:${mangaId}`;
    const echapper = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    /** Une ligne « Ancien → Nouveau » ; null si elle ne vaut rien. */
    function lireLigne(ligne) {
        const t = String(ligne || '').trim();
        if (!t) return null;
        const m = t.match(SEPARATEUR);
        if (!m) return null;
        const de = t.slice(0, m.index).trim();
        const vers = t.slice(m.index + m[0].length).trim();
        if (!de || !vers || de === vers || de.length > MAX_LONGUEUR || vers.length > MAX_LONGUEUR) return null;
        return [de, vers];
    }

    /** Les paires, dédoublonnées sur le mot remplacé : la première gagne. */
    function propres(paires) {
        const vus = new Map();
        for (const p of paires || []) {
            if (!Array.isArray(p) || p.length < 2) continue;
            const l = lireLigne(`${p[0]} → ${p[1]}`);
            if (l && !vus.has(l[0])) vus.set(l[0], l);
        }
        return [...vus.values()].slice(0, MAX_REGLES);
    }

    /**
     * Une fonction texte → { texte, n } qui applique toutes les paires d'un
     * coup. null s'il n'y a rien à faire.
     */
    function compiler(paires) {
        const liste = propres(paires);
        if (!liste.length) return null;
        const table = new Map(liste);
        // Le plus long d'abord : « Lin Feng » avant « Lin ».
        const motifs = [...table.keys()].sort((a, b) => b.length - a.length).map(echapper);
        // Le caractère d'avant est repris tel quel : `(?<!…)` fait lever les WebView d'Android 8.
        const re = new RegExp(`(^|[^\\p{L}\\p{N}_])(${motifs.join('|')})(?![\\p{L}\\p{N}_])`, 'gu');
        return (texte) => {
            let n = 0;
            const sortie = String(texte).replace(re, (t, avant, m) => { n++; return avant + table.get(m); });
            return { texte: sortie, n };
        };
    }

    /** Remplace dans les nœuds de texte de `racine`. Rend le nombre de remplacements. */
    function appliquer(racine, paires) {
        const f = compiler(paires);
        if (!f || !racine) return 0;
        let total = 0;
        const it = racine.ownerDocument.createTreeWalker(racine, 4 /* NodeFilter.SHOW_TEXT */, {
            acceptNode: (n) => (n.nodeValue && n.nodeValue.trim() && !n.parentElement?.closest('script, style, code, pre') ? 1 : 2),
        });
        const noeuds = [];
        let n;
        while ((n = it.nextNode())) noeuds.push(n);
        for (const t of noeuds) {
            const r = f(t.nodeValue);
            if (r.n) { t.nodeValue = r.texte; total += r.n; }
        }
        return total;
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
        return { sources: objet(v?.sources), series: objet(v?.series) };
    }
    function ecrire(etat) {
        const nettoyer = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, l]) => [k, propres(l)]).filter(([, l]) => l.length));
        const s = JSON.stringify({ sources: nettoyer(etat.sources), series: nettoyer(etat.series) });
        ecritures++;
        window.Storage?.setPref?.(CLE, s);
        if (window.API?.isLoggedIn?.()) window.API.me.saveSettings({ [CLE]: s }).catch(() => { /* l'appareil les garde */ });
    }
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

    /** Les paires qui valent pour une série : les siennes d'abord, puis celles de la source. */
    function pour(source, mangaId) {
        const e = lire();
        return [...(e.series[cleSerie(source, mangaId)] || []), ...(e.sources[source] || [])];
    }

    function ajouter(source, mangaId, de, vers) {
        const l = lireLigne(`${de} → ${vers}`);
        if (!l) return false;
        const e = lire();
        const k = cleSerie(source, mangaId);
        if (cleInterdite(k)) return false;
        e.series = avec(e.series, k, [l, ...(Object.hasOwn(e.series, k) ? e.series[k] : []).filter((p) => p[0] !== l[0])]);
        ecrire(e);
        return true;
    }

    const enLignes = (paires) => (paires || []).map((p) => `${p[0]} → ${p[1]}`).join('\n');

    /** La feuille « Remplacements » ; `apres()` est appelé après un enregistrement. */
    function ouvrir({ source, sourceNom, mangaId, titre, apres }) {
        const MH = window.MH;
        const e = lire();
        const k = cleSerie(source, mangaId);
        const corps = document.createElement('form');
        corps.className = 'nt rp';
        corps.innerHTML = MH.html`
            <label class="nt-champ"><span>Pour cette série (${titre})</span>
                <textarea name="serie" class="set-input" rows="5" spellcheck="false" placeholder="Lin Fung → Lin Feng">${enLignes(e.series[k])}</textarea></label>
            <label class="nt-champ"><span>Pour toute la source ${sourceNom || source}</span>
                <textarea name="source" class="set-input" rows="3" spellcheck="false">${enLignes(e.sources[source])}</textarea></label>
            <p class="nt-aide">Un remplacement par ligne : <code>Ancien → Nouveau</code> (ou <code>Ancien = Nouveau</code>). Seuls les mots entiers sont remplacés, en respectant les majuscules.</p>
            <p class="nt-erreur" role="alert" hidden></p>`;
        const enregistrer = (f) => {
            const d = new FormData(corps);
            const lignes = (nom) => String(d.get(nom) || '').split('\n').map((x) => x.trim()).filter(Boolean);
            const fausses = [...lignes('serie'), ...lignes('source')].filter((l) => !lireLigne(l));
            const err = corps.querySelector('.nt-erreur');
            if (fausses.length) { err.textContent = `Ligne illisible : ${fausses[0]}`; err.hidden = false; return; }
            if (cleInterdite(k) || cleInterdite(source)) return;
            e.series = avec(e.series, k, lignes('serie').map(lireLigne));
            e.sources = avec(e.sources, source, lignes('source').map(lireLigne));
            ecrire(e);
            f.fermer();
            MH.toast?.('Remplacements enregistrés');
            apres?.();
        };
        const f = MH.feuille({
            titre: 'Remplacements', hauteur: 'edition', contenu: corps,
            actions: [{ libelle: 'Annuler', onClick: (x) => x.fermer() }, { libelle: 'Enregistrer', principal: true, onClick: enregistrer }],
        });
        corps.addEventListener('submit', (ev) => { ev.preventDefault(); enregistrer(f); });
    }

    window.MH = window.MH || {};
    window.MH.remplacements = { lireLigne, propres, compiler, appliquer, lire, pour, ajouter, ouvrir, recevoir, MAX_REGLES };
})();
