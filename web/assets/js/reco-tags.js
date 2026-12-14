// ============================================================
// reco-tags.js — recommandations par tags croisés, calculées ici
// ------------------------------------------------------------
// La recommandation de l'accueil partait d'UNE série — la dernière lue — et
// d'UN de ses genres : après un chapitre de shōjo entre deux seinens, tout
// l'accueil devenait shōjo. Elle ne savait rien du reste de l'historique.
//
// Ici, un profil : les genres de TOUT ce qu'on a lu, pondérés par la note
// qu'on a donnée, l'avancement, et l'ancienneté (une lecture d'il y a un an
// pèse moitié moins). Puis des candidats qui CROISENT deux genres forts du
// profil — « action + fantasy », pas « action » tout court — classés par
// affinité avec l'ensemble. Aucun service tiers : tout part de l'historique
// local et des recherches de la source.
//
// Les genres d'une série ne sont connus qu'en ouvrant sa fiche : chaque fiche
// chargée les laisse en cache (api.js, `noterTagsSerie` — api.js est chargé
// sur toutes les pages), et le profil s'en sert.
(function () {
    'use strict';

    const CLE = 'inko_tags_series';
    const cle = (source, id) => `${source || ''}|${id}`;

    function lireCache() {
        try { return JSON.parse(localStorage.getItem(CLE) || '{}') || {}; } catch (e) { return {}; }
    }
    function tagsDe(source, id) { return lireCache()[cle(source, id)] || null; }

    /**
     * Profil de genres. `lectures` : [{ tags, note (0-10|null), chapitre,
     * joursDepuis }]. Rend [{ tag, poids }] trié, le plus fort d'abord.
     */
    function profilTags(lectures) {
        const p = new Map();
        for (const l of lectures || []) {
            if (!l?.tags?.length) continue;
            const note = Number.isFinite(l.note) ? l.note : null;
            // Une série notée bas fait BAISSER ses genres ; non notée : neutre.
            const facteurNote = note === null ? 1 : (note - 4) / 3;          // 10 → 2, 7 → 1, 4 → 0, 1 → -1
            const facteurAvance = 1 + Math.min(1, Math.log10(1 + (l.chapitre || 0)) / 2);   // 1 à 2
            const facteurAge = Math.pow(0.5, (l.joursDepuis || 0) / 365);   // demi-vie d'un an
            const w = facteurNote * facteurAvance * facteurAge;
            // Un genre parmi douze compte moins qu'un genre parmi deux.
            const part = w / Math.sqrt(l.tags.length);
            for (const t of l.tags) p.set(t, (p.get(t) || 0) + part);
        }
        return [...p.entries()].map(([tag, poids]) => ({ tag, poids }))
            .filter(x => x.poids > 0)
            .sort((a, b) => b.poids - a.poids);
    }

    /** Paires des trois genres les plus forts : ce qu'on va chercher. */
    function pairesCroisees(profil) {
        const top = profil.slice(0, 3).map(x => x.tag);
        const out = [];
        for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) out.push([top[i], top[j]]);
        return out;
    }

    /** Affinité d'un candidat avec le profil, et les genres qui la portent. */
    function affinite(tags, profil) {
        const poids = new Map(profil.map(x => [x.tag, x.poids]));
        const communs = (tags || []).filter(t => poids.has(t));
        if (communs.length < 2) return { score: 0, communs };   // « croisés » : au moins deux
        const s = communs.reduce((n, t) => n + poids.get(t), 0) / Math.sqrt((tags || []).length);
        return { score: s, communs: communs.sort((a, b) => poids.get(b) - poids.get(a)) };
    }

    window.MH = window.MH || {};

    // ── FEA-19 : ce que recommandent les lecteurs d'AniList ──
    // Les genres croisés disent « ça te ressemble » ; les recommandations
    // d'AniList disent « ceux qui ont aimé la même série que toi ont aimé
    // ça ». Les deux signaux se renforcent : un candidat que les deux
    // désignent passe devant, et on dit pourquoi.
    //
    // Les titres ne se recoupent qu'approximativement d'un catalogue à
    // l'autre (romaji, anglais, ponctuation) : on compare une forme pliée —
    // sans casse, sans accents, sans ponctuation.
    function plierTitre(t) {
        return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
            .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    }

    /**
     * `recos` : [{ origine, titres: [..] }] — pour chaque série aimée, les
     * titres que recommande AniList. Rend une Map titre plié → origine (la
     * première série aimée qui le recommande).
     */
    function indexAniList(recos) {
        const idx = new Map();
        for (const r of recos || []) {
            for (const t of r.titres || []) {
                const k = plierTitre(t);
                if (k.length >= 3 && !idx.has(k)) idx.set(k, r.origine);
            }
        }
        return idx;
    }

    /** L'origine AniList d'un candidat (titre ou titre alternatif), ou null. */
    function origineAniList(m, idx) {
        if (!idx || !idx.size) return null;
        for (const t of [m?.title, ...(Array.isArray(m?.titleAlt) ? m.titleAlt : [m?.titleAlt])]) {
            const k = plierTitre(t);
            if (k && idx.has(k)) return idx.get(k);
        }
        return null;
    }

    /**
     * Renforce les candidats que recommande aussi AniList. `candidats` :
     * [{ m, score, communs }]. Le bonus double le score et ajoute le meilleur
     * score de la liste : un candidat désigné par les deux signaux passe
     * devant tous ceux qui n'en ont qu'un.
     */
    function renforcer(candidats, idx) {
        const max = Math.max(0, ...candidats.map(c => c.score));
        return candidats.map(c => {
            const origine = origineAniList(c.m, idx);
            return origine ? { ...c, score: c.score * 2 + max, anilist: origine } : c;
        }).sort((a, b) => b.score - a.score);
    }

    window.MH.recoTags = { tagsDe, profilTags, pairesCroisees, affinite, plierTitre, indexAniList, origineAniList, renforcer };
})();
