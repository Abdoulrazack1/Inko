// ============================================================
// sources-mortes.js — « SushiScan ne donne plus rien : migrer ses 83 séries ? »
// ------------------------------------------------------------
// Audit FEA-08 (et EXT-11, point 4). Quand une source meurt, ses séries
// restent dans la bibliothèque, l'air de rien : pas de nouveau chapitre, mais
// pas d'erreur visible non plus, sauf dans le détail d'un scan. On s'en
// aperçoit des semaines plus tard. La migration en masse existe (migration.js,
// aperçu des correspondances relu avant de lancer) ; il manquait de la
// PROPOSER au bon moment.
//
// D'où vient la date : le scan des mises à jour (server/lib/updates.js) ne
// pose `favorites.checked_at` que lorsqu'une série a rendu ses chapitres. Le
// plus récent `checked_at` des séries d'une source est donc son dernier
// succès, gardé en base — il survit aux redémarrages, contrairement à la
// santé tenue en mémoire par le serveur.
//
// Trois garde-fous contre la fausse alerte :
//  1. seules comptent les séries que le scan examine vraiment (ni terminées,
//     ni abandonnées, notifications non coupées) ; les autres n'ont pas de
//     date récente, et c'est normal ;
//  2. il faut la preuve que les scans tournent : une autre série vérifiée
//     depuis moins de 3 jours, ou le serveur qui voit la source échouer en ce
//     moment. Un PC resté éteint dix jours n'a pas tué ses sources ;
//  3. une source qui a répondu récemment (santé du serveur) est vivante.
//
// La phrase ne dit pas « en panne » : une source qui répond par une liste
// vide (œuvre retirée, balisage changé) ne pose pas non plus de date. Ce que
// l'on sait, c'est qu'elle ne donne plus de chapitres.
(function () {
    'use strict';

    const JOUR = 86400000;
    const DELAI_JOURS = 7;        // muette depuis une semaine : on propose
    const PREUVE_JOURS = 3;       // un scan a tourné depuis moins de 3 jours
    const CLE = 'inko_sources_mortes_plus_tard';

    const temps = (v) => {
        const n = v ? new Date(v).getTime() : NaN;
        return Number.isFinite(n) ? n : null;
    };
    const examinee = (f) => !['completed', 'dropped'].includes(f.status) && f.notify !== false;

    /**
     * Les sources dont on n'a plus rien tiré depuis `jours` jours.
     * @param {Array} favoris  ce que rend GET /me/favorites
     * @param {{maintenant?: number, connues?: string[]|null, sante?: Array, jours?: number}} o
     *   connues : identifiants des sources installées (null = inconnu) ;
     *   sante   : GET /extensions/health ({ id, okAt, streak, pauseMs }).
     * @returns {Array<{source, series, raison: 'absente'|'muette', jours?: number}>}
     */
    function sourcesMortes(favoris, { maintenant = Date.now(), connues = null, sante = [], jours = DELAI_JOURS } = {}) {
        const seuil = maintenant - jours * JOUR;
        const groupes = new Map();
        let dernierScan = null;
        for (const f of favoris || []) {
            const id = f.source || 'mangadex';
            if (!groupes.has(id)) groupes.set(id, { source: id, series: [], examinees: 0, succes: null, ajout: null });
            const g = groupes.get(id);
            g.series.push(f);
            if (!examinee(f)) continue;
            g.examinees++;
            const c = temps(f.checkedAt);
            if (c != null) {
                if (g.succes == null || c > g.succes) g.succes = c;
                if (dernierScan == null || c > dernierScan) dernierScan = c;
            }
            const a = temps(f.addedAt);
            if (a != null && (g.ajout == null || a < g.ajout)) g.ajout = a;
        }
        const scansVivants = dernierScan != null && dernierScan >= maintenant - PREUVE_JOURS * JOUR;
        const santeDe = new Map((sante || []).map(h => [h.id, h]));
        const installees = connues && connues.length ? new Set(connues) : null;

        const out = [];
        for (const g of groupes.values()) {
            const resume = { source: g.source, series: g.series };
            // Désinstallée : plus rien ne peut la lire, quel que soit le délai.
            if (installees && !installees.has(g.source)) { out.push({ ...resume, raison: 'absente' }); continue; }
            if (!g.examinees) continue;
            const h = santeDe.get(g.source);
            if (h && h.okAt && h.okAt >= seuil) continue;
            // Jamais vérifiée avec succès : on compte depuis l'ajout le plus ancien.
            const repere = g.succes ?? g.ajout;
            if (repere == null || repere >= seuil) continue;
            const echoueMaintenant = !!h && ((h.streak || 0) >= 3 || (h.pauseMs || 0) > 0);
            if (!scansVivants && !echoueMaintenant) continue;
            out.push({ ...resume, raison: 'muette', jours: Math.floor((maintenant - repere) / JOUR) });
        }
        return out.sort((a, b) => b.series.length - a.series.length);
    }

    // « Plus tard » : la proposition revient au bout d'une semaine, pas avant.
    function lirePlusTard() {
        try { return JSON.parse(localStorage.getItem(CLE) || '{}') || {}; } catch (e) { return {}; }
    }
    function remettre(source, maintenant = Date.now()) {
        const m = lirePlusTard();
        m[source] = maintenant + DELAI_JOURS * JOUR;
        try { localStorage.setItem(CLE, JSON.stringify(m)); } catch (e) { /* stockage plein ou refusé : on reproposera */ }
    }
    const repoussee = (source, maintenant = Date.now()) => (lirePlusTard()[source] || 0) > maintenant;

    function phrase(m, nom) {
        const n = m.series.length;
        const series = `${n} série${n > 1 ? 's' : ''}`;
        return m.raison === 'absente'
            ? `La source « ${nom} » n’est plus installée : ${series} en dépend${n > 1 ? 'ent' : ''}.`
            : `${nom} ne donne plus de chapitres pour tes séries depuis ${m.jours} jours : ${series} en dépend${n > 1 ? 'ent' : ''}.`;
    }

    /**
     * Pose un bandeau par source muette en tête de `hote` (au plus trois).
     * `favs` est la liste déjà chargée par la page.
     */
    async function signaler(hote, favs, { API = window.API, MH = window.MH } = {}) {
        if (!hote || !favs?.length) return [];
        // La santé liste TOUTES les sources installées (même jamais appelées),
        // avec leur nom : un seul appel dit qui existe et qui répond.
        let sante = [];
        try { sante = await API.sources.health(); } catch (e) { sante = []; }
        if (!Array.isArray(sante)) sante = [];
        const connues = sante.length ? sante.map(h => h.id) : null;
        const noms = new Map(sante.map(h => [h.id, h.name || h.id]));
        const liste = sourcesMortes(favs, { connues, sante })
            .filter(m => !repoussee(m.source)).slice(0, 3);
        hote.querySelectorAll('.lib2-source-morte').forEach(b => b.remove());
        for (const m of liste.slice().reverse()) {
            const nom = noms.get(m.source) || MH?.sourceName?.(m.source) || m.source;
            const b = document.createElement('div');
            b.className = 'lib2-source-morte';
            b.setAttribute('role', 'status');
            b.innerHTML = `<span></span>
                <button type="button" class="btn btn-secondary btn-sm" data-act="migrate">Changer ces séries de source</button>
                ${m.raison === 'muette' ? '<a class="btn btn-ghost btn-sm" href="sources.html">Voir la source</a>' : ''}
                <button type="button" class="btn btn-ghost btn-sm" data-act="later">Plus tard</button>`;
            b.querySelector('span').textContent = phrase(m, nom);
            b.querySelector('[data-act="migrate"]').addEventListener('click', async () => {
                try { await MH.charger('assets/js/migration.js'); } catch (e) { MH.toastErreur(e); return; }
                MH.migrerEnMasse(m.series.map(f => ({ source: f.source || 'mangadex', mangaId: f.mangaId, titre: f.title || '' })));
            });
            b.querySelector('[data-act="later"]').addEventListener('click', () => { remettre(m.source); b.remove(); });
            hote.prepend(b);
        }
        return liste;
    }

    window.MH = window.MH || {};
    window.MH.sourcesMortes = { sourcesMortes, signaler, phrase, remettre, repoussee, DELAI_JOURS, PREUVE_JOURS };
})();
