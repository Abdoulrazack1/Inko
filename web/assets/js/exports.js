// exports.js — donner à quelqu'un ses propres données, dans un fichier.
//
// STA-01 : les statistiques en CSV ou JSON. PAGE-16 : tous les réglages.
// Rien ne part sur le réseau : le fichier est fabriqué ici.
(function () {
    'use strict';

    function enregistrerFichier(nom, contenu, type) {
        const url = URL.createObjectURL(new Blob([contenu], { type }));
        const a = document.createElement('a');
        a.href = url; a.download = nom;
        document.body.appendChild(a); a.click(); a.remove();
        URL.revokeObjectURL(url);
    }
    const jour = () => new Date().toISOString().slice(0, 10);

    /** BOM et « ; » pour Excel français ; un texte qui ressemble à une formule est neutralisé (SEC-26). */
    function csv(lignes) {
        const c = (v) => { const s = String(v ?? ''); return `"${(typeof v !== 'number' && /^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
        return '﻿' + lignes.map((l) => l.map(c).join(';')).join('\r\n');
    }

    /** Une ligne par série lue : ce qu'un tableur sait trier et sommer. */
    function statsEnCsv(favoris, lus) {
        const connus = new Map((favoris || []).map((f) => [String(f.mangaId), f]));
        const lignes = Object.entries(lus || {}).map(([id, l]) => {
            const f = connus.get(id) || {}, dates = (l || []).map((c) => c.readAt || c.read_at).filter(Boolean).sort();
            return [f.title || id, f.source || '', f.status || '', (l || []).length, (dates[0] || '').slice(0, 10), (dates[dates.length - 1] || '').slice(0, 10)];
        }).sort((a, b) => b[3] - a[3]);
        return csv([['titre', 'source', 'statut', 'chapitres_lus', 'premiere_lecture', 'derniere_lecture'], ...lignes]);
    }
    function exporterStats(format, { stats, favoris, lus }) {
        if (format === 'csv') return enregistrerFichier(`inko-statistiques-${jour()}.csv`, statsEnCsv(favoris, lus), 'text/csv;charset=utf-8');
        enregistrerFichier(`inko-statistiques-${jour()}.json`,
            JSON.stringify({ format: 'inko-statistiques', version: 1, date: new Date().toISOString(), totaux: stats.totals || {}, serie: stats.streak || {}, parJour: stats.heatmap || {} }, null, 2),
            'application/json');
    }

    /** Sans PC : l'historique vient du téléphone, page par page, au format du hub (AMEL-113). */
    async function exporterHistorique(format) {
        const l = [];
        for (let suite = {}; suite; ) { const r = await window.API.me.historique(suite); l.push(...(r.lectures || [])); suite = r.lectures?.length ? r.suite : null; }
        const luLe = (x) => new Date(x.luLe).toISOString();
        if (format === 'csv') return enregistrerFichier('inko-historique.csv', csv([['Titre', 'Chapitre', 'Source', 'Lu le', 'Identifiant', 'Chapitre (id)'], ...l.map((x) => [x.titre || x.mangaId, x.chapitre, x.source, luLe(x), x.mangaId, x.chapterId])]), 'text/csv;charset=utf-8');
        enregistrerFichier('inko-historique.json', JSON.stringify({ exportedAt: new Date().toISOString(), count: l.length, entries: l.map((x) => ({ mangaId: x.mangaId, title: x.titre || x.mangaId, source: x.source || null, chapterId: x.chapterId, chapter: x.chapitre, readAt: luLe(x) })) }, null, 2), 'application/json');
    }

    // Liste fermée, comme pour l'apparence : un fichier échangé ne pose que des
    // réglages, jamais une session, un mode invité ou une valeur à rallonge.
    const REGLAGE = /^(animations|autoMarkRead|comment_portee|dl(Budget|AutoN|Wifi|Secteur|Plage|ApresLecture)|journal_(recit|vue)|lib(CatTab|Density|View)|noti(fications|fyNewChapters)|prechauffeN?|quality|readMode|readingDir|readingLang|serie_chap_(tri_asc|filtre)|tts_vitesse|weeklyGoal|zoom|(reader|novel)_[a-z]{2,20})$/i;
    const anodin = (v) => typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && /^[\w ,.#-]{0,40}$/.test(v));

    function reglages() {
        const apparence = window.Theme.champsApparence, tout = window.Storage.getPrefs(), out = {};
        for (const [k, v] of Object.entries(tout)) if ((apparence.includes(k) || REGLAGE.test(k)) && anodin(v)) out[k] = v;
        return { format: 'inko-reglages', version: 1, reglages: out };
    }
    /** @returns {{ appliques: Record<string, any>, refuses: string[], erreur?: string }} */
    function appliquerReglages(d) {
        const r = d && d.reglages;
        if (!d || d.format !== 'inko-reglages' || !r || typeof r !== 'object' || Array.isArray(r)) return { appliques: {}, refuses: [], erreur: 'Ce fichier ne contient pas des réglages Inko.' };
        if (d.version !== 1) return { appliques: {}, refuses: [], erreur: 'Ce fichier vient d’une version plus récente d’Inko.' };
        const apparence = {}, appliques = {}; const refuses = [];
        for (const [k, v] of Object.entries(r)) {
            if (window.Theme.champsApparence.includes(k)) apparence[k] = v;
            else if (REGLAGE.test(k) && anodin(v)) { window.Storage.setPref(k, v); appliques[k] = v; } else refuses.push(k);
        }
        const a = window.Theme.importerApparence({ format: 'inko-apparence', version: 1, reglages: apparence });
        a.appliques.forEach((k) => { appliques[k] = apparence[k]; });
        window.Theme.applyMouvement();
        return { appliques, refuses: refuses.concat(a.refuses) };
    }
    const exporterReglages = () => enregistrerFichier(`inko-reglages-${jour()}.json`, JSON.stringify(reglages(), null, 2), 'application/json');

    window.MHExports = { appliquerReglages, csv, enregistrerFichier, exporterHistorique, exporterReglages, exporterStats, reglages, statsEnCsv };
})();
