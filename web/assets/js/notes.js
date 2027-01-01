// notes.js — Journal de lecture : consultation de toutes les notes personnelles
(function () {
    'use strict';

    // Les humeurs, leur nom et leur couleur : celles du panneau de notes des lecteurs.
    const MOODS = window.NotesUI?.MOODS || [];
    const humeur = (m) => MOODS.find(([id]) => id === m) || [m, m, 'var(--text3)'];
    let allNotes = [];
    let searchTimer = null;
    // Vue du journal : « carnet » (jour par jour), « mois » (UXD-116), « series » ou « mots » (STA-10).
    const VUES = ['carnet', 'mois', 'series', 'mots'];
    let vue = new URLSearchParams(location.search).get('vue');
    try { if (!VUES.includes(vue)) vue = window.Storage?.getPref?.('journal_vue'); } catch (e) { /* défaut */ }
    if (!VUES.includes(vue)) vue = 'carnet';
    let joursCharges = 90;       // l'activité demandée au hub ; le mois en couvertures va jusqu'à un an
    let activiteJours = [];      // [{ jour, series: [...] }] — ce qu'on a lu, par jour
    let activitePrete = false;   // sans cette réponse, on ne sait pas encore si le journal est vide
    let filtreType = '';
    let filtreTag = '';
    // PAGE-09 : '' (toutes), 'j7', 'j30' ou un mois 'AAAA-MM'.
    let filtreDate = '';
    // Mode sélection : un Set d'identifiants, ou null hors de ce mode.
    let selection = null;
    const KINDS = { note: 'Note', citation: 'Citation', reflexion: 'Réflexion' };

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('notes');
        await (window.API?.ready || Promise.resolve());   // session locale auto
        if (!API.isLoggedIn()) { showLoggedOut(); return; }
        // Brancher d'abord, charger ensuite (audit UPD-01) : filtres, export et
        // « Récit » ne dépendent que du HTML ; ils répondaient après les chiffres.
        brancherJournal();
        document.getElementById('jrExportMd')?.addEventListener('click', () => exporterMarkdown());
        const papier = document.getElementById('jrImprimer');
        // Retirés, pas cachés : la barre remontre tous ses boutons dès qu'il y a des notes.
        if (window.Capacitor) papier.remove(); else papier.addEventListener('click', () => window.print());
        const ailleurs = document.getElementById('jrAilleurs');
        // Sans hub, personne n'est là pour envoyer.
        if (window.INKO_AUTONOME && !window.INKO_HUB) ailleurs.remove();
        ailleurs.addEventListener('click', async () => {
            try { await MH.charger('assets/js/journal-ailleurs.js'); MH.journalAilleurs(); } catch (e) { MH.toastErreur(e); }
        });
        brancherSelection();
        brancherFiltres();
        const btnRecit = document.getElementById('jrRecit');
        btnRecit.setAttribute('aria-pressed', String(modeRecit));
        btnRecit.addEventListener('click', () => {
            modeRecit = !modeRecit;
            window.Storage?.setPref('journal_recit', modeRecit ? '1' : '0');
            btnRecit.setAttribute('aria-pressed', String(modeRecit));
            render(requete());
        });
        habiller();
        document.querySelector('#jrOutils .actions-plus').innerHTML = MH.icon('points', 20);
        document.getElementById('jrSearch').addEventListener('input', (e) => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(() => render(e.target.value.trim().toLowerCase()), 200);
        });
        if (vue === 'mots') rendreMots('');
        else API.me.mots().then((r) => compterMots(r?.mots || [])).catch((e) => window.MH?.err?.('notes.js', e));
        await MH.loadSourceTypes?.();
        await loadStats();
        API.me.journalActivite(joursCharges).then(async r => {
            activiteJours = r.jours || [];
            activitePrete = true;
            if (vue === 'carnet' || vue === 'mois' || !allNotes.length) render(requete());
            // Séries lues mais absentes de la bibliothèque : titre et couverture
            // demandés à leur source, une fois (10 au plus).
            const manquantes = new Map();
            activiteJours.forEach(j => j.series.forEach(s => { if (!s.titre && s.source) manquantes.set(s.mangaId, s); }));
            const liste = [...manquantes.values()].slice(0, 10);
            if (!liste.length) return;
            const res = await Promise.allSettled(liste.map(s => API.mangas.getFrom(s.source, s.mangaId)));
            const infos = new Map();
            res.forEach((x, i) => { if (x.status === 'fulfilled' && x.value?.title) infos.set(liste[i].mangaId, x.value); });
            activiteJours.forEach(j => j.series.forEach(s => {
                const m = infos.get(s.mangaId);
                if (m) { s.titre = m.title; s.cover = s.cover || m.coverThumb || m.cover; }
            }));
            if (vue === 'carnet' || vue === 'mois') render(requete());
        }).catch(e => {
            window.MH?.err?.('notes.js', e);
            if (!activitePrete) { activitePrete = true; if (!allNotes.length) render(requete()); }
        });
        await loadNotes();
    });

    function showLoggedOut() {
        // Audit N1 : message honnête (non connecté ≠ serveur en panne)
        document.getElementById('jrBody').innerHTML = `<div class="jr-empty">${MH.guestNotice()}</div>`;
    }

    // La ligne sous le titre : ce que contient la vue ouverte.
    const bilan = { notes: '', mots: '' };
    const ecrireBilan = () => { document.getElementById('jrStats').textContent = vue === 'mots' ? bilan.mots : bilan.notes; };

    async function loadStats() {
        try {
            const s = await API.me.notesStats();
            // ROB-03 : une réponse vide affichait « undefined note ».
            if (!s || typeof s.total !== "number") return;
            const p = (n, mot) => `${MH.nombre(n)} ${mot}${n > 1 ? 's' : ''}`;
            const series = Number(s.series) || 0;
            bilan.notes = s.total ? p(s.total, 'note') + (series ? ' sur ' + p(series, 'série') : '') : '';
            ecrireBilan();
        } catch (e) { window.MH?.err?.('notes.js', e); }
    }

    // ── Humeurs dans le temps (audit AMEL-46) ────────────────
    // Le champ `mood` était collecté à chaque note et restitué sous la forme
    // d'UNE seule valeur : « humeur dominante ». Toute l'évolution — le moment
    // où une série devient pesante, celui où elle décolle — était perdue.
    //
    // Une frise par mois, construite à partir des notes déjà chargées : aucune
    // requête supplémentaire, et elle se met à jour avec la pagination.
    function renderMoodTimeline(notes) {
        const el = document.getElementById('jrMoods');
        if (!el) return;
        const avecHumeur = notes.filter(n => n.mood);
        if (avecHumeur.length < 3) { el.hidden = true; return; }

        const parMois = new Map();
        avecHumeur.forEach(n => {
            const d = new Date(n.createdAt || n.created_at || Date.now());
            const cle = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            if (!parMois.has(cle)) parMois.set(cle, {});
            const m = parMois.get(cle);
            m[n.mood] = (m[n.mood] || 0) + 1;
        });
        const mois = [...parMois.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-12);

        el.hidden = false;
        el.innerHTML = MH.html`<h2>Humeurs au fil du temps</h2>
            <div class="jr-moods-row">${mois.map(([cle, compte]) => {
        const tri = Object.entries(compte).sort((a, b) => b[1] - a[1]), total = tri.reduce((n, x) => n + x[1], 0);
        // Chaque humeur occupe sa part du mois. Les nombres sont dans le title :
        // la couleur ne porte pas seule l'information.
        const detail = tri.map(([m, n]) => `${humeur(m)[1]} : ${n}`).join(', ');
        return MH.html`<div class="jr-mood-col" title="${MH.date(cle + '-01', 'moisCourt') + ' — ' + detail}">
                        <div class="jr-mood-bar">${tri.map(([m, n]) => MH.html`<span style="${`--part:${(n / total * 100).toFixed(1)}%;--h:${humeur(m)[2]}`}"></span>`)}</div>
                        <div class="jr-mood-label">${MH.date(cle + '-01', 'moisSeul')}</div>
                    </div>`;
    })}</div>`.toString();
    }

    // ── Export Markdown (audit AMEL-43) ──────────────────────
    // `/me/export` couvre tout, en JSON — un format fait pour être réimporté,
    // pas pour être LU. Or une note de lecture n'a d'intérêt qu'ouverte, et
    // son usage naturel est un carnet (Obsidian, Logseq, un simple éditeur).
    function exporterMarkdown(choisies = allNotes) {
        if (!choisies.length) { MH.toast?.('Aucune note à exporter'); return; }
        // Groupé par série, chronologique à l'intérieur : c'est l'ordre dans
        // lequel on relit un carnet, pas l'ordre d'écriture toutes séries
        // mêlées.
        const parSerie = new Map();
        choisies.forEach(n => {
            const cle = n.mangaTitle || n.mangaId || 'Sans série';
            if (!parSerie.has(cle)) parSerie.set(cle, []);
            parSerie.get(cle).push(n);
        });

        const lignes = ['# Journal de lecture Inko', '',
            `Export du ${MH.date()} — ${choisies.length} note(s).`, ''];
        [...parSerie.entries()].sort((a, b) => a[0].localeCompare(b[0])).forEach(([serie, notes]) => {
            lignes.push(`## ${serie}`, '');
            notes.slice().sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)).forEach(n => {
                const d = MH.date(n.createdAt);
                const contexte = [n.chapterNum != null ? `Ch. ${n.chapterNum}` : null,
                    MH.notePosLabel?.(n.source, n.page, { short: true }) || null]
                    .filter(Boolean).join(' · ');
                lignes.push(`### ${d}${contexte ? ' — ' + contexte : ''}`);
                if (n.image) lignes.push('*Une image est jointe à cette note.*', '');
                if (n.mood) lignes.push(`*Humeur : ${humeur(n.mood)[1]}*`, '');
                // `>` : le corps est cité, ce qui le distingue des en-têtes
                // qu'on vient d'ajouter et rend le fichier lisible tel quel.
                lignes.push(String(n.body || '').split('\n').map(l => '> ' + l).join('\n'), '');
            });
        });

        const blob = new Blob([lignes.join('\n')], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `inko-journal-${new Date().toISOString().slice(0, 10)}.md`;
        document.body.appendChild(a); a.click(); a.remove();
        URL.revokeObjectURL(url);
        MH.toast?.(`${choisies.length} note(s) exportée(s) en Markdown`);
    }

    let notesTotal = 0;   // total serveur (pagination, audit J2)
    // Audit AMEL-45 : lecture « en recit » (chronologique) ou consultation
    // (recent d'abord). Persiste, comme tout reglage de lecture.
    let modeRecit = false;
    try { modeRecit = window.Storage?.getPref('journal_recit') === '1'; } catch (e) { modeRecit = false; }

    async function loadNotes() {
        try {
            const [r] = await Promise.all([API.me.notes(), MH.charger('assets/js/notes-image.js')]);
            allNotes = r.notes || [];
            notesTotal = r.total ?? allNotes.length;
        }
        catch (e) {
            // Taxonomie P1.6 : « Erreur : <message> » ne disait rien d'utile et
            // ne proposait rien. Le journal se recharge d'un bouton.
            MH.poserEtatErreur('jrBody', e, { onRetry: () => loadNotes() });
            return;
        }
        render('');
        viserNote();
    }

    /** `#note-45` : on arrive depuis Readwise sur la note elle-même (STA-07). */
    function viserNote() {
        const id = (/^#note-(\w+)$/.exec(location.hash) || [])[1];
        const note = id && /** @type {HTMLElement} */ (document.querySelector(`#jrBody [data-id="${CSS.escape(id)}"]`));
        if (!note) return;
        note.classList.add('is-visee');
        note.tabIndex = -1;
        note.focus({ preventScroll: true });
        note.scrollIntoView({ block: 'center' });
    }

    // Audit J2 : « charger plus » — les notes au-delà des 500 plus récentes
    // disparaissaient silencieusement du Journal (et de sa recherche, J3).
    async function loadMoreNotes() {
        try {
            const r = await API.me.notes({ offset: allNotes.length });
            allNotes = allNotes.concat(r.notes || []);
            notesTotal = r.total ?? notesTotal;
            render(requete());
        } catch (e) { MH.toastErreur(e, { quoi: 'La suite n’a pas pu être chargée.' }); }
    }

    // ── Filtrer le journal : humeur et série ────────────────
    //
    // Le journal savait chercher dans le TEXTE des notes. Deux questions
    // courantes n'avaient pourtant aucune réponse :
    //
    //   · « montre-moi ce qui m'a ému » — la frise affichait « 3 notes
    //     émouvantes en mars » sans qu'on puisse les ouvrir ;
    //   · « qu'est-ce que j'ai écrit sur cette série » — il fallait taper son
    //     titre, en espérant l'orthographier comme la source.
    //
    // Les deux listes sont construites à partir des notes RÉELLES. Proposer
    // une humeur que personne n'a jamais posée, ou une série absente du
    // journal, reviendrait à offrir un filtre qui ne rend jamais rien.
    let filtreHumeur = '';
    let filtreSerie = '';

    /** La recherche en cours, quel que soit l'endroit d'où l'on relance. */
    const requete = () => (document.getElementById('jrSearch')?.value || '').trim().toLowerCase();

    function construireFiltres() {
        const zone = document.getElementById('jrFiltres');
        const hZone = document.getElementById('jrFiltreHumeurs');
        const sel = document.getElementById('jrFiltreSerie');
        if (!zone || !hZone || !sel) return;

        // Sous trois notes, filtrer n'a pas de sens : la barre serait plus
        // grande que ce qu'elle trie.
        if (allNotes.length < 3 && !allNotes.some(n => tagsDe(n.body).length)) { zone.hidden = true; return; }
        zone.hidden = false;

        const compte = new Map();
        const series = new Map();
        for (const n of allNotes) {
            if (n.mood) compte.set(n.mood, (compte.get(n.mood) || 0) + 1);
            const cle = n.mangaId;
            if (cle && !series.has(cle)) series.set(cle, n.mangaTitle || cle);
        }
        /** Une rubrique de la table des matières : un titre, puis une ligne par valeur présente. */
        const rubrique = (cible, titre, attribut, choisi, lignes) => {
            cible.hidden = !lignes.length;
            cible.innerHTML = !lignes.length ? '' : MH.html`<h2>${titre}</h2>${lignes.map(([id, libelle, n, couleur]) => MH.html`
                <button type="button" class="jr-tri" ${MH.brut(`data-${attribut}="${MH.esc(id)}"`)} aria-pressed="${String(choisi === id)}">
                    ${couleur ? MH.html`<i class="jr-point" style="${'--h:' + couleur}"></i>` : ''}<span>${libelle}</span><small>${n}</small></button>`)}`.toString();
        };
        rubrique(hZone, 'Humeurs', 'humeur', filtreHumeur, MOODS.filter(([id]) => compte.has(id)).map(([id, l, c]) => [id, l, compte.get(id), c]));

        const triees = [...series.entries()].sort((a, b) => a[1].localeCompare(b[1], 'fr'));
        sel.innerHTML = `<option value="">Toutes les séries (${triees.length})</option>`
            + triees.map(([id, titre]) =>
                `<option value="${MH.esc(id)}"${filtreSerie === id ? ' selected' : ''}>${MH.esc(titre)}</option>`).join('');

        // Types présents, et #tags réellement écrits.
        const kinds = new Map(), tags = new Map();
        for (const n of allNotes) {
            const k = n.kind || 'note';
            kinds.set(k, (kinds.get(k) || 0) + 1);
            tagsDe(n.body).forEach(t => tags.set(t, (tags.get(t) || 0) + 1));
        }
        rubrique(document.getElementById('jrTypes'), 'Types', 'type', filtreType, kinds.size > 1 ? Object.entries(KINDS).filter(([k]) => kinds.has(k)).map(([k, l]) => [k, l, kinds.get(k)]) : []);
        rubrique(document.getElementById('jrTags'), 'Tags', 'tag', filtreTag, [...tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([t, c]) => [t, '#' + t, c]));

        const dSel = document.getElementById('jrFiltreDate');
        if (dSel) {
            const mois = new Map();
            allNotes.forEach(n => { const m = moisDe(n.createdAt); if (m) mois.set(m, (mois.get(m) || 0) + 1); });
            const options = [['', 'Toutes les dates'], ['j7', '7 derniers jours'], ['j30', '30 derniers jours'],
                ...[...mois.keys()].sort((a, b) => b.localeCompare(a)).map(m => {
                    const l = MH.date(m + '-01', 'moisCourt');
                    return [m, `${l} (${mois.get(m)})`];
                })];
            dSel.innerHTML = options.map(([v, l]) =>
                `<option value="${MH.esc(v)}"${filtreDate === v ? ' selected' : ''}>${MH.esc(l)}</option>`).join('');
        }
        const n = [filtreHumeur, filtreSerie, filtreType, filtreTag, filtreDate].filter(Boolean).length;
        document.getElementById('jrFiltrer').textContent = n ? `Filtres (${n})` : 'Filtres';
    }

    function brancherFiltres() {
        const hZone = document.getElementById('jrFiltreHumeurs');
        const sel = document.getElementById('jrFiltreSerie');

        // Délégation : la barre est reconstruite à chaque rendu, et rebrancher
        // chaque puce à chaque fois empilerait les écouteurs.
        hZone?.addEventListener('click', (e) => {
            const b = e.target.closest('[data-humeur]');
            if (!b) return;
            // Recliquer la même humeur la retire : sans ça, on ne peut plus
            // revenir à « tout » sans chercher un bouton dédié.
            filtreHumeur = filtreHumeur === b.dataset.humeur ? '' : b.dataset.humeur;
            render(requete());
        });
        sel?.addEventListener('change', () => { filtreSerie = sel.value; render(requete()); });
        const dSel = /** @type {HTMLSelectElement|null} */ (document.getElementById('jrFiltreDate'));
        dSel?.addEventListener('change', () => { filtreDate = dSel.value; render(requete()); });
        document.getElementById('jrTypes')?.addEventListener('click', (e) => {
            const b = e.target.closest('[data-type]'); if (!b) return;
            filtreType = filtreType === b.dataset.type ? '' : b.dataset.type; render(requete());
        });
        document.getElementById('jrTags')?.addEventListener('click', (e) => {
            const b = e.target.closest('[data-tag]'); if (!b) return;
            filtreTag = filtreTag === b.dataset.tag ? '' : b.dataset.tag; render(requete());
        });
    }
    /** « Tout afficher » vide aussi la recherche (DS-07). */
    function toutAfficher() {
        viderFiltres();
        /** @type {HTMLInputElement} */ (document.getElementById('jrSearch')).value = '';
        render('');
    }

    /** Applique les filtres de la barre, avant la recherche plein texte. */
    function filtreActifs() { return !!(filtreHumeur || filtreSerie || filtreType || filtreTag || filtreDate); }
    function viderFiltres() { filtreHumeur = ''; filtreSerie = ''; filtreType = ''; filtreTag = ''; filtreDate = ''; }

    /** Mois local 'AAAA-MM' d'une date, ou '' si elle est illisible. */
    function moisDe(d) {
        const x = new Date(d);
        if (Number.isNaN(x.getTime())) return '';
        return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
    }
    /** La date tombe-t-elle dans la période choisie ('j7', 'j30' ou 'AAAA-MM') ? */
    function dansPeriode(d, periode, maintenant = Date.now()) {
        if (!periode) return true;
        const t = new Date(d).getTime();
        if (Number.isNaN(t)) return false;
        const jours = /^j(\d+)$/.exec(periode);
        if (jours) return t >= maintenant - Number(jours[1]) * 864e5 && t <= maintenant + 864e5;
        return moisDe(t) === periode;
    }

    function filtrer(notes) {
        let out = notes;
        if (filtreType) out = out.filter((n) => (n.kind || 'note') === filtreType);
        if (filtreTag) out = out.filter((n) => tagsDe(n.body).includes(filtreTag));
        if (filtreHumeur) out = out.filter((n) => n.mood === filtreHumeur);
        if (filtreSerie) out = out.filter((n) => String(n.mangaId) === String(filtreSerie));
        if (filtreDate) out = out.filter((n) => dansPeriode(n.createdAt, filtreDate));
        return out;
    }

    // ── Les mots gardés (STA-10) : la vue est dans mots.js, chargé à la demande ──
    /** Le bouton du haut, la recherche et les outils suivent la vue. */
    function habiller() {
        const enMots = vue === 'mots';
        document.querySelector('.jr-wrap').setAttribute('data-vue', vue);
        document.getElementById('jrNew').innerHTML = MH.html`${MH.brut(MH.icon(enMots ? 'plus' : 'crayon', 16))}<span>${enMots ? 'Ajouter un mot' : 'Nouvelle entrée'}</span>`.toString();
        document.getElementById('jrSearch').setAttribute('aria-label', enMots ? 'Rechercher dans mes mots' : 'Rechercher dans mes notes');
        ecrireBilan();
    }
    function compterMots(mots) {
        const d = new Date(), n = mots.filter((m) => m.du <= jourLocal(d)).length, pastille = document.getElementById('jrMotsN');
        pastille.hidden = !n;
        pastille.textContent = String(n);
        bilan.mots = mots.length ? `${MH.nombre(mots.length)} mot${mots.length > 1 ? 's' : ''} gardé${mots.length > 1 ? 's' : ''}` : '';
        if (vue !== 'mots') return;
        ecrireBilan();
        // Une recherche pour six mots serait plus longue que la liste.
        document.getElementById('jrSearch').hidden = mots.length < 8;
        document.getElementById('jrNew').hidden = !mots.length;
    }
    async function rendreMots(q) {
        const body = document.getElementById('jrBody');
        for (const id of ['jrFiltres', 'jrResultat', 'jrMoods']) document.getElementById(id).hidden = true;
        try {
            if (!MH.mots) await MH.charger('assets/js/mots.js');
            if (vue === 'mots') await MH.mots.ouvrir(body, { recherche: q, change: compterMots });
        } catch (e) { if (vue === 'mots') MH.poserEtatErreur(body, e, { onRetry: () => rendreMots(q) }); }
    }

    // ── Le mois en couvertures (UXD-116) : la vue est dans journal-mois.js ──
    async function rendreMois() {
        const body = document.getElementById('jrBody');
        for (const id of ['jrFiltres', 'jrResultat', 'jrMoods']) document.getElementById(id).hidden = true;
        try {
            if (!window.MHJournalMois) await MH.charger('assets/js/journal-mois.js');
            if (vue !== 'mois') return;
            const versAvant = async () => {
                try { activiteJours = (await API.me.journalActivite(365)).jours || []; joursCharges = 365; } catch (e) { MH.toastErreur?.(e); }
                await rendreMois();
            };
            window.MHJournalMois.rendre(body, { activite: activiteJours, notes: allNotes, depuis: joursCharges >= 365 ? new Date(0) : new Date(Date.now() - (joursCharges - 1) * 864e5), versAvant, ouvrir: ouvrirJour });
        } catch (e) { if (vue === 'mois') MH.poserEtatErreur(body, e, { onRetry: () => rendreMois() }); }
    }
    /** Un jour du mois, touché : ce qu'on y a lu et écrit, comme dans le carnet. */
    function ouvrirJour(jour) {
        const d = new Date(jour + 'T12:00:00'), corps = document.createElement('div');
        corps.className = 'jr-jour-feuille';
        corps.innerHTML = lignesLues(activiteJours.find((a) => a.jour === jour)?.series || [], 40) + allNotes.filter((n) => jourLocal(n.createdAt) === jour).map(renderNote).join('');
        window.MHNotesImage?.peindre(corps);
        corps.querySelectorAll('[data-plus]').forEach((b) => b.remove());   // les gestes d'une note se font dans le carnet
        const nom = d.toLocaleDateString(MH.locale(), { weekday: 'long', day: 'numeric', month: 'long' });
        MH.feuille({ titre: nom[0].toUpperCase() + nom.slice(1), hauteur: 'filtres', contenu: corps });
    }

    function render(q) {
        if (vue === 'mots') { rendreMots(q); return; }
        const body = document.getElementById('jrBody');
        construireFiltres();
        let notes = filtrer(allNotes);
        if (q && q.startsWith('#') && q.length > 1) notes = notes.filter(n => tagsDe(n.body).some(t => t.startsWith(q.slice(1))));
        else if (q) notes = notes.filter(n => (n.body || '').toLowerCase().includes(q) || (n.mangaTitle || '').toLowerCase().includes(q));
        // Carnet sans note mais avec des lectures : c'est justement là qu'il sert
        // (« le carnet se remplit tout seul »). On ne montre le vide que s'il n'y
        // a VRAIMENT rien à raconter.
        const filtreActif = filtreActifs() || !!q;
        const vide = !allNotes.length && !activiteJours.length;
        // Les notes arrivent souvent avant les lectures : « Ton journal est vide »
        // s'affichait un instant, la barre d'outils disparaissait puis revenait.
        if (vide && !activitePrete) return;
        // Vide, il ne reste que les onglets : les mots ont leur propre vue.
        document.querySelectorAll('#jrNew, #jrOutils > :not(.jr-vues)').forEach((x) => { x.hidden = vide; });
        document.getElementById('jrFiltrer').hidden = document.getElementById('jrFiltres').hidden;
        if (vue === 'mois' && !vide) { rendreMois(); return; }
        const resultat = document.getElementById('jrResultat');
        resultat.hidden = !filtreActif || !notes.length;
        if (!resultat.hidden) {
            resultat.innerHTML = MH.html`<span>${`${notes.length} sur ${allNotes.length}`}</span><button type="button" id="jrFiltresRaz">Tout afficher</button>`.toString();
            resultat.querySelector('button').addEventListener('click', toutAfficher);
        }
        if (!notes.length && vue === 'carnet' && !filtreActif && activiteJours.length) {
            body.innerHTML = `<p class="jr-astuce">Voici ce que tu as lu. Ajoute une entrée pour garder une impression, une réplique, une théorie.</p>`
                + renderCarnet([]);
            return;
        }
        if (!notes.length) {
            // Trois vides différents : rien pour ce texte, rien pour ces filtres,
            // ou journal réellement vide. Les confondre envoie chercher au
            // mauvais endroit.
            const f = filtreActifs();
            MH.poserEtatVide(body, filtreActif ? {
                signe: ['探', 252], titre: q ? `Rien pour « ${q} »` : 'Aucune note avec ces filtres', texte: q && f ? 'Des filtres sont aussi actifs.' : '',
                actions: [{ libelle: 'Tout afficher', onClick: toutAfficher }],
            } : {
                signe: ['記', 298], titre: 'Ton journal est vide', texte: 'Garde une impression, une réplique, une théorie. Ici, ou pendant ta lecture avec le bouton Notes.',
                actions: [{ libelle: 'Écrire une entrée', onClick: () => ouvrirEditeur() }],
            });
            return;
        }
        // Regroupe par série, en conservant l'ordre chronologique (récent d'abord)
        const groups = new Map();
        notes.forEach(n => {
            if (!groups.has(n.mangaId)) groups.set(n.mangaId, { manga: n, notes: [] });
            groups.get(n.mangaId).notes.push(n);
        });
        // Audit AMEL-45 : en mode « recit », chaque serie se lit du debut a la
        // fin — c'est ainsi qu'on relit un carnet. Par defaut on garde le plus
        // recent en tete, qui est ce qu'on veut en consultation courante.
        if (modeRecit) {
            groups.forEach(g => g.notes.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)));
        }
        const epinglees = notes.filter(n => n.pinned);
        const blocEpingle = epinglees.length && !filtreSerie && vue === 'carnet'
            ? `<section class="jour jr-pinned"><h2 class="jour-titre">${MH.icon('pin', 20)}<span>Épinglées</span></h2><div>${epinglees.map(renderNote).join('')}</div></section>` : '';
        body.innerHTML = blocEpingle + (vue === 'carnet' ? renderCarnet(notes) : [...groups.values()].map(renderGroup).join(''));
        renderMoodTimeline(allNotes);   // audit AMEL-46

        // Pagination (audit J2) : indicateur honnête + « charger plus ».
        // En recherche (J3), rappelle que seules les notes chargées sont filtrées.
        if (allNotes.length < notesTotal) {
            body.insertAdjacentHTML('beforeend', MH.html`<div class="jr-suite"><p>${`${allNotes.length} notes chargées sur ${notesTotal}${q ? ' : la recherche ne porte que sur elles' : ''}`}</p>
                <button type="button" class="btn btn-secondary btn-sm" id="jrMore">Charger plus</button></div>`.toString());
            body.querySelector('#jrMore')?.addEventListener('click', loadMoreNotes);
        }

        window.MHNotesImage?.peindre(body);
        body.querySelectorAll('[data-plus]').forEach(b => b.addEventListener('click', () => menuNote(b)));
        body.querySelectorAll('.jr-note-body [data-tag]').forEach(a => a.addEventListener('click', (e) => {
            e.preventDefault(); filtreTag = a.dataset.tag; render(requete());
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }));
        notesVisibles = notes;
        peindreSelection();
    }

    /** La fiche de l'œuvre, ou le livre lui-même quand c'est un fichier importé (ROM-01). */
    const lienOeuvre = (n) => (n.source === 'fichier' ? MH.readerHref(n.mangaId, '', n.source)
        : `serie.html?id=${encodeURIComponent(n.mangaId)}&source=${encodeURIComponent(n.source || '')}`);

    function renderGroup(g) {
        const m = g.manga;
        const serieHref = lienOeuvre(m);
        return `
        <section class="jr-group">
            <a class="jr-group-cover" href="${serieHref}" tabindex="-1" aria-hidden="true">
                <img src="${MH.cover(m.cover, MH.placeholderCover(m.mangaId))}" alt="" loading="lazy" data-repli="${MH.placeholderCover(m.mangaId)}">
            </a>
            <div class="jr-group-tete">
                <h2 class="jr-group-title"><a href="${serieHref}">${MH.esc(m.mangaTitle || m.mangaId)}</a></h2>
                <p>${g.notes.length} note${g.notes.length > 1 ? 's' : ''}</p>
            </div>
            <div class="jr-group-notes">${g.notes.map(renderNote).join('')}</div>
        </section>`;
    }

    function renderNote(n) {
        const unit = MH.unitLabel ? MH.unitLabel(n.source, { short: true }) : 'Chap.';
        const pos = MH.notePosLabel ? MH.notePosLabel(n.source, n.page) : '';
        const loc = [n.chapterNum != null ? `${unit} ${n.chapterNum}` : null, pos || null].filter(Boolean).join(' · ');
        // La note porte sa page depuis toujours ; le lien l'oubliait, et
        // rouvrait le chapitre au début.
        const read = (n.chapterId)
            ? MH.readerHref(n.mangaId, n.chapterId, n.source, n.page) + (n.kind === 'citation' ? '&passage=' + encodeURIComponent(n.id) : '')
            : lienOeuvre(n);
        // Dans le carnet, le jour est déjà écrit à côté.
        const date = vue === 'carnet' && (!n.pinned || filtreSerie) ? '' : MH.date(n.createdAt, 'longue');
        const [, nomHumeur, couleur] = humeur(n.mood);
        return `
        <article class="jr-note${selection && selection.has(String(n.id)) ? ' is-choisie' : ''}" data-id="${n.id}">
            <div class="jr-note-head">
                ${selection ? `<input type="checkbox" class="jr-note-coche" data-coche="${n.id}" aria-label="Choisir cette note"${selection.has(String(n.id)) ? ' checked' : ''}>` : ''}
                ${vue === 'carnet' ? `<a class="jr-note-serie" href="${lienOeuvre(n)}">${MH.esc(n.mangaTitle || '')}</a>` : ''}
                ${loc ? `<a class="jr-note-loc" href="${read}">${MH.esc(loc)}</a>` : ''}
                ${n.pinned && vue === 'series' ? `<span class="jr-note-epingle">${MH.icon('pin', 14)}Épinglée</span>` : ''}
                ${n.kind && n.kind !== 'note' ? `<span>${KINDS[n.kind] || ''}</span>` : ''}
                ${n.mood ? `<span class="jr-note-mood"><i class="jr-point" style="--h:${couleur}"></i>${MH.esc(nomHumeur)}</span>` : ''}
                ${date ? `<span class="jr-note-date">${MH.esc(date)}</span>` : ''}
                <button type="button" class="df-plus" data-plus="${n.id}" aria-haspopup="menu" aria-label="Actions sur cette note">${MH.icon('points', 18)}</button>
            </div>
            ${window.MHNotesImage?.figure(n, read) || ''}
            <div class="jr-note-body${n.kind === 'citation' ? ' jr-citation' : ''}" data-body="${n.id}"${n.couleur ? ` data-couleur="${n.couleur}"` : ''}>${corpsAvecTags(n.body)}</div>
        </article>`;
    }

    async function menuNote(btn) {
        const id = btn.dataset.plus, n = allNotes.find(x => String(x.id) === String(id));
        if (!n) return;
        try { if (!MH.menuContexte) await MH.charger('assets/js/menu-contexte.js'); } catch (e) { MH.toastErreur?.(e); return; }
        const r = btn.getBoundingClientRect();
        MH.menuContexte({ x: r.right, y: r.bottom, declencheur: btn, entrees: [
            { ico: 'crayon', libelle: 'Modifier', act: () => editNote(id) },
            { ico: 'pin', libelle: n.pinned ? 'Désépingler' : 'Épingler en haut', act: () => basculerEpingle(id) },
            null,
            { ico: 'corbeille', libelle: 'Supprimer', danger: true, act: () => removeNote(id) },
        ] });
    }

    async function editNote(id) {
        const n = allNotes.find(x => String(x.id) === String(id));
        if (n) ouvrirEditeur(n);
    }

    // ── #tags ──────────────────────────────────────────────
    function tagsDe(texte) {
        const out = new Set();
        for (const m of String(texte || '').matchAll(/(^|[\s(])#([\p{L}\p{N}_-]{2,30})/gu)) out.add(m[2].toLowerCase());
        return [...out];
    }
    function corpsAvecTags(texte) {
        return MH.esc(texte).replace(/(^|[\s(])#([\p{L}\p{N}_-]{2,30})/gu,
            (_, avant, t) => `${avant}<a href="#" class="jr-tag" data-tag="${t.toLowerCase()}">#${t}</a>`);
    }

    async function basculerEpingle(id) {
        const n = allNotes.find(x => String(x.id) === String(id));
        if (!n) return;
        try {
            await API.me.updateNote(id, { pinned: !n.pinned });
            n.pinned = !n.pinned;
            render(requete());
            MH.toast?.(n.pinned ? 'Épinglée en haut du journal' : 'Désépinglée');
        } catch (e) { MH.toastErreur?.(e); }
    }

    // ── Carnet : un jour = ce qu'on a lu + ce qu'on a écrit ──
    const jourLocal = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
    /** Ce qu'on a lu ce jour-là : la couverture, le titre, les chapitres. */
    function lignesLues(lu, max) {
        const unite = (s) => MH.unitLabel ? MH.unitLabel(s.source, { short: true }) : 'Chap.';
        return lu.length ? `<div class="jr-lu">${lu.slice(0, max).map(s => `
                <a class="jr-lu-item" href="serie.html?id=${encodeURIComponent(s.mangaId)}&source=${encodeURIComponent(s.source || '')}">
                    <img src="${MH.cover(s.cover, MH.placeholderCover(s.mangaId))}" alt="" loading="lazy" data-repli="${MH.placeholderCover(s.mangaId)}">
                    <span><b>${MH.esc(s.titre || 'Série')}</b>${s.chapitres ? `<small>${unite(s)} ${s.de === s.a || s.a == null ? s.de : `${s.de} → ${s.a}`}</small>` : ''}</span>
                </a>`).join('')}${lu.length > max ? `<span class="jr-lu-plus">+${lu.length - max}</span>` : ''}</div>` : '';
    }
    function renderCarnet(notes) {
        const filtre = filtreActifs() || !!requete();
        const jours = new Map();
        notes.filter(n => !n.pinned || filtreSerie).forEach(n => {
            const j = jourLocal(n.createdAt);
            if (!jours.has(j)) jours.set(j, { notes: [], lu: [] });
            jours.get(j).notes.push(n);
        });
        // L'activité de lecture n'apparaît que sans filtre : filtrer « citations »
        // et voir « lu 5 chapitres » brouillerait la réponse.
        if (!filtre) activiteJours.forEach(a => {
            if (!jours.has(a.jour)) jours.set(a.jour, { notes: [], lu: [] });
            jours.get(a.jour).lu = a.series;
        });
        const ordre = [...jours.keys()].sort((a, b) => b.localeCompare(a));
        return ordre.map(j => {
            const { notes: ns, lu } = jours.get(j);
            return `<section class="jour">
                <h2 class="jour-titre">${MH.titreJour(new Date(j + 'T12:00:00'))}</h2>
                <div>${lignesLues(lu, 6)}${ns.map(renderNote).join('')}</div>
            </section>`;
        }).join('');
    }

    // ── Écrire une entrée (ou la modifier) ──────────────────
    let favorisCache = null;
    async function ouvrirEditeur(existante = null) {
        if (!favorisCache) {
            try {
                const [favs, prog] = await Promise.all([API.me.favorites(), API.me.progress().catch(() => ({}))]);
                favorisCache = favs.map(f => ({ ...f, lu: prog[f.mangaId]?.updatedAt || 0, ch: prog[f.mangaId]?.chapter ?? null }))
                    .sort((a, b) => new Date(b.lu || 0) - new Date(a.lu || 0));
            } catch (e) { favorisCache = []; }
        }
        const corps = document.createElement('form');
        corps.className = 'jr-editeur';
        const e = existante || {};
        corps.innerHTML = `
            ${existante ? `<div class="jr-ed-serie-fixe">${MH.esc(e.mangaTitle || '')}</div>` : `
            <div class="jr-ed-ou"><label class="jr-ed-l">Série
                <input list="jrSeries" id="jrEdSerie" placeholder="Titre de la série" autocomplete="off" required>
                <datalist id="jrSeries">${favorisCache.slice(0, 400).map(f => `<option value="${MH.esc(f.title || f.mangaId)}"></option>`).join('')}</datalist>
            </label>
            <label class="jr-ed-l">Chapitre <input id="jrEdChap" inputmode="decimal" placeholder="optionnel"></label></div>`}
            <label class="jr-ed-l">Texte
                <textarea id="jrEdTexte" rows="7" maxlength="5000" placeholder="Ce que tu as ressenti, une réplique qui t'a marqué, une théorie… Les #tags sont cliquables dans le journal.">${MH.esc(e.body || '')}</textarea>
            </label>
            <div class="jr-ed-l">Type
                <div class="jr-ed-seg" role="radiogroup">${Object.entries(KINDS).map(([k, l]) =>
                    `<label><input type="radio" name="kind" value="${k}" ${(e.kind || 'note') === k ? 'checked' : ''}> ${l}</label>`).join('')}</div>
            </div>
            <div class="jr-ed-l">Humeur
                <div class="jr-ed-moods">${MOODS.map(([id, l, c]) =>
                    `<label><input type="radio" name="mood" value="${id}" ${e.mood === id ? 'checked' : ''}><i class="jr-point" style="--h:${c}"></i>${l}</label>`).join('')}
                    <label><input type="radio" name="mood" value="" ${!e.mood ? 'checked' : ''}> Aucune</label></div>
            </div>`;
        await MH.charger('assets/js/notes-image.js');
        const image = window.MHNotesImage.champ();
        corps.append(image.el);
        image.ecouterColler(corps.querySelector('#jrEdTexte'));
        image.poser(existante);
        // Pré-remplit le chapitre en cours quand on choisit une série.
        corps.querySelector('#jrEdSerie')?.addEventListener('change', (ev) => {
            const f = favorisCache.find(x => (x.title || x.mangaId) === ev.target.value);
            const ch = corps.querySelector('#jrEdChap');
            if (f && ch && !ch.value && f.ch != null) ch.value = f.ch;
        });
        const enregistrer = async ({ fermer }) => {
            const texte = corps.querySelector('#jrEdTexte').value.trim();
            if (!texte && !image.present()) { MH.toast?.('Écris quelque chose'); return; }
            const kind = corps.querySelector('input[name="kind"]:checked')?.value || 'note';
            const mood = corps.querySelector('input[name="mood"]:checked')?.value || null;
            try {
                if (existante) {
                    const r = await API.me.updateNote(existante.id, { body: texte, mood, kind, image: image.valeur() });
                    Object.assign(existante, r.note || { body: texte, mood, kind });
                } else {
                    const nom = corps.querySelector('#jrEdSerie').value.trim();
                    const f = favorisCache.find(x => (x.title || x.mangaId) === nom);
                    if (!f) { MH.toast?.('Choisis une série de ta bibliothèque dans la liste'); return; }
                    const ch = corps.querySelector('#jrEdChap').value.trim().replace(',', '.');
                    const r = await API.me.addNote({ mangaId: f.mangaId, source: f.source, mangaTitle: f.title, cover: f.cover,
                        chapterNum: ch && !Number.isNaN(Number(ch)) ? Number(ch) : null, body: texte, mood, kind, image: image.valeur() });
                    if (r.note) allNotes.unshift(r.note);
                    notesTotal++;
                }
                fermer();
                await loadStats();
                render(requete());
                MH.toast?.(existante ? 'Entrée mise à jour' : 'Ajouté au journal');
            } catch (err) { MH.toastErreur?.(err); }
        };
        MH.feuille({ titre: existante ? 'Modifier l’entrée' : 'Nouvelle entrée', hauteur: 'edition', contenu: corps,
            actions: [{ libelle: existante ? 'Enregistrer' : 'Ajouter au journal', principal: true, onClick: enregistrer }] });
        setTimeout(() => (corps.querySelector('#jrEdSerie') || corps.querySelector('#jrEdTexte'))?.focus(), 80);
    }

    function brancherJournal() {
        document.getElementById('jrNew')?.addEventListener('click', () => (vue === 'mots' ? window.MH.mots?.ajouter() : ouvrirEditeur()));
        const vues = document.querySelectorAll('.jr-vue');
        const peindre = () => vues.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.vue === vue)));
        peindre();
        vues.forEach(b => b.addEventListener('click', () => {
            vue = b.dataset.vue;
            try { window.Storage?.setPref?.('journal_vue', vue); } catch (e) { /* stockage indisponible */ }
            if (vue !== 'mots') window.MH.mots?.fermer();
            document.getElementById('jrSearch').value = '';
            selection = null; peindreSelection();
            peindre(); habiller(); render('');
        }));
    }

    // ── Sélection multiple (PAGE-09) ─────────────────────────
    let notesVisibles = [];
    function peindreSelection() {
        const btn = document.getElementById('jrSelect');
        const barre = document.getElementById('jrSelBar');
        btn?.setAttribute('aria-pressed', String(!!selection));
        if (!barre) return;
        barre.hidden = !selection;
        if (!selection) return;
        const n = selection.size;
        const libelle = document.getElementById('jrSelN');
        if (libelle) libelle.textContent = n ? `${n} note${n > 1 ? 's' : ''} sélectionnée${n > 1 ? 's' : ''}` : 'Aucune note sélectionnée';
        for (const id of ['jrSelExport', 'jrSelSuppr']) {
            const b = /** @type {HTMLButtonElement|null} */ (document.getElementById(id));
            if (b) b.disabled = !n;
        }
        const tout = document.getElementById('jrSelTout');
        const toutes = notesVisibles.length > 0 && notesVisibles.every(x => selection.has(String(x.id)));
        if (tout) tout.textContent = toutes ? 'Tout désélectionner' : 'Tout sélectionner';
    }
    const choisies = () => allNotes.filter(n => selection && selection.has(String(n.id)));
    function brancherSelection() {
        document.getElementById('jrSelect')?.addEventListener('click', () => {
            selection = selection ? null : new Set();
            render(requete());
        });
        document.getElementById('jrSelFin')?.addEventListener('click', () => { selection = null; render(requete()); });
        document.getElementById('jrSelTout')?.addEventListener('click', () => {
            if (!selection) return;
            const toutes = notesVisibles.length > 0 && notesVisibles.every(x => selection.has(String(x.id)));
            notesVisibles.forEach(x => (toutes ? selection.delete(String(x.id)) : selection.add(String(x.id))));
            render(requete());
        });
        // Délégation : les cases sont recréées à chaque rendu.
        document.getElementById('jrBody')?.addEventListener('change', (e) => {
            const c = /** @type {HTMLInputElement} */ (e.target);
            if (!selection || !c.matches?.('[data-coche]')) return;
            const id = String(c.dataset.coche);
            if (c.checked) selection.add(id); else selection.delete(id);
            c.closest('.jr-note')?.classList.toggle('is-choisie', c.checked);
            peindreSelection();
        });
        document.getElementById('jrSelExport')?.addEventListener('click', () => exporterMarkdown(choisies()));
        document.getElementById('jrSelSuppr')?.addEventListener('click', supprimerSelection);
    }
    async function supprimerSelection() {
        const liste = choisies();
        if (!liste.length) return;
        const ok = await MH.confirm(`Supprimer ${liste.length} note${liste.length > 1 ? 's' : ''} ?`,
            { message: 'Elles disparaîtront de ton journal. Exporte-les d’abord si tu veux les garder.', okText: 'Supprimer', danger: true });
        if (!ok) return;
        let faites = 0, erreur = null;
        for (const n of liste) {
            try {
                await API.me.removeNote(n.id);
                allNotes = allNotes.filter(x => String(x.id) !== String(n.id));
                notesTotal = Math.max(0, notesTotal - 1);
                selection?.delete(String(n.id));
                faites++;
            } catch (e) { erreur = e; break; }
        }
        await loadStats();
        render(requete());
        if (erreur) MH.toastErreur?.(erreur);
        if (faites) MH.toast?.(`${faites} note${faites > 1 ? 's' : ''} supprimée${faites > 1 ? 's' : ''}`);
    }

    // Pour les tests : fonctions pures de la période.
    MH._journal = { dansPeriode, moisDe };

    // UX-01 : plus de question avant ; « Annuler » après (la note est recréée
    // à l'identique, date et épingle comprises).
    async function removeNote(id) {
        const avant = allNotes.find(x => String(x.id) === String(id));
        const rafraichir = async () => {
            await loadStats();
            render(requete());
        };
        try {
            const r = await API.me.removeNote(id);
            if (avant) avant.donneesImage = r?.image;
            allNotes = allNotes.filter(x => String(x.id) !== String(id));
            notesTotal = Math.max(0, notesTotal - 1);
            await rafraichir();
            if (!avant || !MH.annuler) { MH.toast?.('Note supprimée'); return; }
            MH.annuler('Note supprimée', {
                surAnnulation: async () => {
                    const n = await MH.recreerNote(avant);
                    if (n) { allNotes.push(n); allNotes.sort((a, b) => (b.pinned - a.pinned) || (new Date(b.createdAt) - new Date(a.createdAt))); notesTotal++; }
                    await rafraichir();
                },
            });
        } catch (e) { MH.toastErreur(e, { quoi: 'Suppression impossible.' }); }
    }
})();
