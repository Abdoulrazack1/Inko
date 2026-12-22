// nouveautes.js — MAJ-01, MAJ-04 : agir d'un coup sur ce qui vient de sortir,
// et choisir à quel rythme chaque catégorie est vérifiée.
(function () {
    'use strict';

    const PAR_SERIE = 10;   // « tout télécharger » ne doit pas lancer mille chapitres
    const langues = () => window.Storage?.getPref?.('readingLang') || 'fr,en';
    const FREQUENCES = [[4, 'comme le reste'], [24, 'une fois par jour'], [72, 'tous les 3 jours'], [168, 'une fois par semaine'], [0, 'jamais']];

    /**
     * Marque des séries entières comme lues. Ne retient que ce qui ne l'était
     * PAS : annuler ne doit pas rendre non lus des chapitres lus il y a des mois.
     * @param {{ mangaId: string, source: string }[]} series
     */
    async function marquer(series, avance = (_n) => {}) {
        const API = window.API, deja = (await API.me.readChapters()) || {}, faits = [], echecs = [];
        for (const [i, s] of series.entries()) {
            avance(i);
            try {
                const r = await API.mangas.chaptersFor(s.source, s.mangaId, { lang: langues() });
                const lus = new Set((deja[s.mangaId] || []).map((c) => c.chapterId));
                const chaps = (r.results || []).map((c) => ({ chapterId: c.id, chapter: c.chapter }));
                if (chaps.length) await API.me.markChaptersBulk(s.mangaId, chaps);
                faits.push({ mangaId: s.mangaId, ids: chaps.map((c) => c.chapterId).filter((id) => !lus.has(id)) });
            } catch (e) { echecs.push(s); window.MH?.err?.('nouveautes.js', e); }
        }
        return {
            faits, echecs, total: faits.reduce((n, f) => n + f.ids.length, 0),
            annuler: async () => { for (const f of faits) if (f.ids.length) await API.me.unmarkChaptersBulk(f.mangaId, f.ids); },
        };
    }

    /** Met en file les chapitres qui restent à lire, dans l'ordre, sans doublon de numéro. */
    async function telecharger(series, avance = (_n) => {}) {
        const API = window.API, [prog, lus, ici] = await Promise.all([API.me.progress(), API.me.readChapters(), window.Downloads.list()]);
        const dejaLa = new Set(ici.map((c) => c.chapterId));
        let ajoutes = 0;
        const echecs = [];
        for (const [i, s] of series.entries()) {
            avance(i);
            if (window.MH.isNovelSource?.(s.source)) continue;
            try {
                const r = await API.mangas.chaptersFor(s.source, s.mangaId, { lang: langues() });
                // Lu dans une langue, c'est lu : on écarte le numéro, pas l'identifiant.
                const numerosLus = new Set((lus?.[s.mangaId] || []).map((c) => Number(c.chapter)));
                const restants = (r.results || []).filter((c) => !numerosLus.has(Number(c.chapter)));
                const position = parseFloat(prog?.[s.mangaId]?.chapter);
                const lot = window.MH.prechauffe.chapitresAPrechauffer(restants, Number.isFinite(position) ? position : -1, dejaLa, PAR_SERIE, langues().split(',')[0]);
                ajoutes += window.DlFile.ajouter(lot.map((c) => ({ chapterId: c.id, mangaId: s.mangaId, chapterNum: c.chapter, mangaTitle: s.title || '', cover: s.cover || '', source: s.source })));
            } catch (e) { echecs.push(s); window.MH?.err?.('nouveautes.js', e); }
        }
        return { ajoutes, echecs };
    }

    /**
     * Les deux boutons d'un groupe de la chronologie.
     * @param {Element} zone @param {{ items: any[] }[]} groupes @param {(m: string[], lus: boolean) => void} change
     */
    function brancher(zone, groupes, change) {
        zone.querySelectorAll('[data-nouv]').forEach((b) => b.addEventListener('click', async () => {
            const MH = window.MH, series = groupes[+b.dataset.groupe].items.filter((f) => f.nonLus !== 0);
            const lire = b.dataset.nouv === 'lu', texte = b.textContent, n = series.length;
            if (!n) { MH.toast('Rien à lire dans ce groupe'); return; }
            if (!await MH.confirm(lire ? `Marquer ${n} série(s) comme entièrement lue(s) ?` : `Télécharger les chapitres à lire de ${n} série(s) ?`, {
                okText: lire ? 'Tout marquer lu' : 'Télécharger',
                message: lire ? 'Tu pourras annuler juste après.' : `${PAR_SERIE} chapitres au plus par série, à partir de ta position.` })) return;
            b.disabled = true;
            const avance = (i) => { b.textContent = `${i + 1} / ${n}`; };
            const suite = (e) => (e.length ? ` — ${e.length} série(s) injoignable(s)` : '');
            try {
                if (!lire) {
                    const r = await telecharger(series, avance);
                    MH.toast((r.ajoutes ? `${r.ajoutes} chapitre(s) mis en file` : 'Tout est déjà téléchargé') + suite(r.echecs));
                    return;
                }
                const r = await marquer(series, avance), ids = r.faits.map((f) => f.mangaId);
                change(ids, true);
                MH.annuler(`${r.total} chapitre(s) marqué(s) comme lu(s)${suite(r.echecs)}.`, { surAnnulation: async () => { await r.annuler(); change(ids, false); } });
            } catch (e) { MH.toastErreur(e); } finally { b.disabled = false; b.textContent = texte; }
        }));
    }

    /** MAJ-04 : à quel rythme vérifier chaque catégorie. @param {any[]} favoris */
    async function categories(favoris) {
        const boite = document.getElementById('updCategories'), MH = window.MH;
        if (!boite || boite.dataset.pret || !window.API?.isLoggedIn?.()) return;
        boite.dataset.pret = '1';
        let p;
        try { p = await window.API.notifications.prefs(); } catch (e) { delete boite.dataset.pret; return; }
        const noms = [...new Set(favoris.map((f) => f.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
        if (!p || p.local || !noms.length) return;
        const choix = { ...p.categories };
        boite.querySelector('div').innerHTML = MH.html`${noms.map((nom) => MH.html`<label class="upd-categorie"><span>${nom}</span>
            <select data-rythme="${nom}">${FREQUENCES.map(([h, l]) => MH.html`<option value="${h}">${l}</option>`)}</select></label>`)}`;
        boite.querySelectorAll('select').forEach((s) => {
            s.value = String(choix[s.dataset.rythme] ?? 4);
            s.addEventListener('change', async () => {
                const avant = choix[s.dataset.rythme];
                if (s.value === '4') delete choix[s.dataset.rythme]; else choix[s.dataset.rythme] = +s.value;
                try { await window.API.notifications.setPrefs({ categories: choix }); MH.toast('Enregistré ✓'); } catch (e) {
                    if (avant === undefined) delete choix[s.dataset.rythme]; else choix[s.dataset.rythme] = avant;
                    s.value = String(avant ?? 4);
                    MH.toastErreur(e);
                }
            });
        });
        boite.hidden = false;
    }

    window.MHNouveautes = { marquer, telecharger, brancher, categories };
})();
