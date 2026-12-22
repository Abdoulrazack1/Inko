// lecture.js — Lecteur de romans (light novels / web novels, sources type 'novel')
(function () {
    'use strict';

    let manga       = null;
    let chapters    = [];      // triés desc (comme le lecteur manga)
    let currentChap = null;
    let currentText = null;    // { title, content } du chapitre affiché

    // ── Réglages typo (persistés, préfixe novel_) ──
    // `mode` : 'scroll' (defilement continu, defaut) | 'pages' (audit AMEL-21)
    // ── Largeur de lecture : en CARACTÈRES, pas en pixels ──────
    // Mesuré avant : 720 px de colonne, texte à 17 px en Bitter, largeur de
    // caractère 9,01 px → **80 caractères par ligne**. Le confort de lecture
    // se situe entre 60 et 70 ; au-delà, l'œil perd le début de la ligne
    // suivante en revenant à la ligne.
    //
    // Mais le vrai défaut n'est pas le chiffre, c'est l'UNITÉ. Une largeur en
    // pixels ne suit pas la taille du texte : le même réglage de 720 px donne
    // 62 caractères à 22 px et 91 à 15 px. Le lecteur qui grossit son texte
    // pour mieux voir rétrécit sa ligne sans le vouloir, et celui qui le
    // réduit se retrouve avec des lignes interminables. Le curseur affichait
    // « 720px » dans les deux cas — un nombre qui ne dit rien de la lecture.
    //
    // En `ch`, la colonne suit la police. Mesuré sur le texte de Moby Dick,
    // nombre de caractères réellement rendus par ligne :
    //
    //     taille du texte     720 px (avant)     60 ch (après)
    //     15 px                    80                 65
    //     17 px                    71                 65
    //     22 px                    55                 65
    //     26 px                    46                 65
    //
    // L'ancien réglage donnait entre 46 et 80 caractères selon la taille
    // choisie — les deux extrêmes hors de la plage confortable, et dans des
    // sens opposés. Le nouveau en donne 65 à toutes les tailles.
    //
    // `ch` est la largeur du glyphe zéro, pas celle du caractère moyen. Sur
    // les trois polices proposées l'écart mesuré est de 0,93 (Bitter), 1,025
    // (Segoe UI) et 1,00 (mono) : le libellé « caractères » est donc juste à
    // 7 % près. Corriger par un facteur selon la police coûterait plus de
    // machinerie que l'écart n'en vaut, pour un réglage qu'on ajuste à l'œil.
    const ns = { size: 17, lh: 1.85, width: 60, font: 'serif', theme: 'dark', mode: 'scroll', para: 1, marge: null, justif: '0', cesure: '0', regle: '0', bionique: '0' };
    const FONTS = {
        serif: "'Bitter', Georgia, 'Times New Roman', serif",   // §13 : serif à faible contraste, pensée écran
        sans:  "'Segoe UI', system-ui, -apple-system, sans-serif",
        mono:  "'Cascadia Code', Consolas, monospace",
        // FEA-12 : une police pensée pour la lisibilité (dyslexie, basse
        // vision). Rien n'est téléchargé : Atkinson Hyperlegible ou
        // OpenDyslexic servent s'ils sont installés sur l'appareil, sinon
        // Verdana — grand œil, lettres bien distinctes. L'espacement accru
        // (classe novel-aere) fait l'autre moitié du travail.
        aere:  "'Atkinson Hyperlegible', 'Atkinson Hyperlegible Next', 'OpenDyslexic', Verdana, 'DejaVu Sans', 'Segoe UI', sans-serif",
        // ROM-05 : la police importée par le lecteur (polices-perso.js), avec
        // la police aérée en secours le temps qu'elle se charge.
        perso: "'InkoPolicePerso', 'Atkinson Hyperlegible', 'OpenDyslexic', Verdana, sans-serif",
    };
    let policePerso = null;   // nom de la police importée, s'il y en a une
    async function chargerPolicePerso() {
        try {
            await MH.charger('assets/js/polices-perso.js');
            policePerso = await window.MHPolices.charger();
        } catch (e) { policePerso = null; }
        // Police retirée sur un autre onglet, ou base effacée : on revient au serif sans toucher au choix enregistré.
        if (!policePerso && ns.font === 'perso') { ns.font = 'serif'; applySettings(); }
    }
    const THEMES = {
        dark:  { bg: '#0d0d0f', fg: '#d8d8de' },
        black: { bg: '#000000', fg: '#c9c9cf' },
        sepia: { bg: '#f1e7d0', fg: '#3b2f1d' },
        light: { bg: '#ffffff', fg: '#24242a' },
        // FEA-12 : contraste maximal, dans les deux sens. L'e-ink coupe en
        // plus toute animation : sur une liseuse, chaque transition est un
        // rafraîchissement d'écran raté.
        contraste: { bg: '#000000', fg: '#ffffff' },
        eink:      { bg: '#ffffff', fg: '#000000' },
    };
    function loadSettings() {
        ['size', 'lh', 'width', 'font', 'theme', 'mode', 'para', 'marge', 'justif', 'cesure', 'regle', 'bionique'].forEach(k => {
            const v = window.Storage?.getPref('novel_' + k);
            if (v !== undefined && v !== null && v !== '') ns[k] = v;
        });
        ns.size  = +ns.size  || 17;
        ns.lh    = +ns.lh    || 1.85;
        ns.width = +ns.width || 60;
        ns.para  = Number.isFinite(+ns.para) ? +ns.para : 1;
        ns.marge = +ns.marge || null;   // rien de choisi : la feuille de style décide selon l'écran
        // Reprise d'un reglage ecrit AVANT le passage en caracteres : il
        // valait entre 540 et 980 pixels. Sans cette conversion, 720
        // serait relu comme 720 caracteres — une colonne dix fois trop
        // large, et le curseur bute a 100 sans pouvoir revenir.
        if (ns.width > 140) {
            const parCaractere = ns.size * 0.53;   // Bitter : 9,01 px mesures a 17 px
            ns.width = Math.max(45, Math.min(100, Math.round(ns.width / parCaractere / 5) * 5));
            window.Storage?.setPref('novel_width', ns.width);
        }
    }
    function saveSetting(k, v) {
        ns[k] = v;
        window.Storage?.setPref('novel_' + k, v);
        applySettings();
    }
    function applySettings() {
        const w = document.getElementById('novelWrap');
        if (!w) return;
        const t = THEMES[ns.theme] || THEMES.dark;
        w.style.setProperty('--novel-bg', t.bg);
        w.style.setProperty('--novel-fg', t.fg);
        w.style.setProperty('--novel-size', ns.size + 'px');
        w.style.setProperty('--novel-lh', String(ns.lh));
        w.style.setProperty('--novel-width', ns.width + 'ch');
        w.style.setProperty('--novel-font', FONTS[ns.font] || FONTS.serif);
        // Audit AMEL-21 : le mode pages est porté par une classe, la mise en
        // colonnes étant entièrement CSS. Le JS ne s'occupe que de la mesure de
        // progression et du changement d'axe.
        w.classList.toggle('novel-paged', ns.mode === 'pages');
        w.classList.toggle('novel-aere', ns.font === 'aere');
        // ROM-04 : espace entre paragraphes, marges, justification, césure.
        w.style.setProperty('--novel-para', String(ns.para));
        if (ns.marge) w.style.setProperty('--novel-marge', ns.marge + 'px');
        w.classList.toggle('novel-justifie', ns.justif === '1');
        w.classList.toggle('novel-cesure', ns.cesure === '1');
        document.body.classList.toggle('lecture-eink', ns.theme === 'eink');
        appliquerRegle();
        dessinerBionique();
    }

    // ── ROM-14 : règle de lecture ────────────────────────────
    // Une bande claire de deux lignes suit le pointeur (souris, doigt, stylet)
    // et assombrit le reste : l'œil ne saute plus de ligne. Elle reste où on
    // l'a laissée quand on défile au clavier.
    let regleY = null;
    function appliquerRegle() {
        let r = document.getElementById('novelRegle');
        if (ns.regle !== '1') { r?.remove(); return; }
        if (!r) {
            r = document.createElement('div');
            r.id = 'novelRegle';
            r.className = 'novel-regle';
            r.setAttribute('aria-hidden', 'true');
            document.body.appendChild(r);
        }
        r.style.setProperty('--regle-h', Math.round(ns.size * ns.lh * 2) + 'px');
        if (regleY === null) regleY = Math.round(window.innerHeight * 0.4);
        r.style.top = regleY + 'px';
    }
    document.addEventListener('pointermove', (e) => {
        if (ns.regle !== '1' || e.target?.closest?.('.novel-settings-pop, .reader-nav, header')) return;
        regleY = e.clientY;
        const r = document.getElementById('novelRegle');
        if (r) r.style.top = regleY + 'px';
    }, { passive: true });

    // ── ROM-14 : lecture bionique ────────────────────────────
    // Le début de chaque mot reste plein, la fin s'estompe : l'œil s'accroche
    // au début et devine le reste. Par la Custom Highlight API, comme les
    // citations : le texte du chapitre n'est pas découpé, la recherche, la
    // lecture vocale et la sélection ne voient aucune différence.
    const MOT = /[\p{L}\p{N}][\p{L}\p{M}\p{N}'’-]*/gu;
    /** Les fins de mots à estomper : [début, fin[ dans `texte`. */
    function queuesBioniques(texte) {
        const out = [];
        for (const m of String(texte).matchAll(MOT)) {
            const n = [...m[0]].length;
            if (n < 2) continue;
            const garde = n <= 3 ? 1 : Math.ceil(n * 0.45);
            const debut = m.index + [...m[0]].slice(0, garde).join('').length;
            out.push([debut, m.index + m[0].length]);
        }
        return out;
    }
    function dessinerBionique() {
        if (!highlightDispo()) return;
        const zone = document.getElementById('novelContent');
        if (ns.bionique !== '1' || !zone) { CSS.highlights.delete('inko-bionique'); return; }
        const plages = [];
        const it = document.createTreeWalker(zone, NodeFilter.SHOW_TEXT, {
            acceptNode: (n) => (n.nodeValue && n.nodeValue.trim() && !n.parentElement?.closest('script, style') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
        });
        let n;
        while ((n = it.nextNode())) {
            for (const [a, b] of queuesBioniques(n.nodeValue)) {
                const r = document.createRange();
                r.setStart(n, a); r.setEnd(n, b);
                plages.push(r);
            }
        }
        if (plages.length) CSS.highlights.set('inko-bionique', new window.Highlight(...plages));
        else CSS.highlights.delete('inko-bionique');
    }
    MH._bionique = { queuesBioniques };

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('chapitre');
        document.body.dataset.content = 'novel';   // §13 : lecteur de romans → accent Ai
        loadSettings();
        applySettings();
        chargerPolicePerso();

        const params    = new URLSearchParams(location.search);
        const mangaId   = params.get('manga');
        const chapterId = params.get('chapter');
        const src       = params.get('source');
        if (src && API.sources.current !== src) API.sources.current = src;

        if (!mangaId || !chapterId) { showError('Lien invalide.'); return; }
        // ROM-08 : règles venues d'un autre appareil — sans retarder le texte plus d'une seconde.
        // ROM-11 : les remplacements suivent le même chemin.
        const reglesNettoyage = Promise.race([
            Promise.all([window.MH.nettoyage?.recevoir().catch(() => {}), window.MH.remplacements?.recevoir().catch(() => {})]),
            new Promise((r) => setTimeout(r, 1000)),
        ]);

        try {
            let m, chapsData, textData;
            try {
                [m, chapsData, textData] = await Promise.all([
                    API.mangas.get(mangaId),
                    API.mangas.chapters(mangaId, {}),
                    API.mangas.text(chapterId),
                ]);
            } catch (netErr) {
                // Repli hors-ligne : chapitre téléchargé ?
                const dl = window.Downloads ? await window.Downloads.get(chapterId) : null;
                if (!dl || dl.kind !== 'novel') throw netErr;
                m = { id: mangaId, title: dl.mangaTitle || 'Roman', cover: dl.cover, coverThumb: dl.cover, tags: [], description: '', status: null, langs: [] };
                chapsData = { results: [{ id: chapterId, chapter: dl.chapterNum, title: dl.chapterTitle }] };
                textData = { title: dl.chapterTitle, content: dl.text };
                MH.toast?.('Lecture hors-ligne');
            }
            manga    = m;
            chapters = chapsData.results || [];
            currentText = textData;
            currentChap = chapters.find(c => c.id === chapterId)
                || { id: chapterId, chapter: '?', title: textData.title || '' };

            document.getElementById('pageTitle').textContent =
                `${manga.title} — ${currentChap.title || 'Chapitre ' + currentChap.chapter}`;

            // Un chapitre VIDE n'est pas un chapitre chargé.
            //
            // Même piège que dans le lecteur d'images : la source rend un objet
            // bien formé dont le contenu est vide, aucune exception n'est
            // levée, et le lecteur affichait alors un titre suivi de rien —
            // sans dire si le chapitre est vide, si la source a échoué, ou s'il
            // faut attendre.
            if (!String(textData?.content || '').trim()) {
                renderToolbar();
                showError('Ce chapitre est vide');
                return;
            }

            renderToolbar();
            await reglesNettoyage;
            renderContent(textData);
            renderEnd();
            bindScrollProgress();
            bindKeyboard();
            await restoreScroll();
        } catch (e) {
            showError(e);
        }
    });

    /**
     * L'écran d'échec du lecteur de romans.
     *
     * Mesuré par l'audit des états, API coupée : vingt-trois caractères à
     * l'écran, en rouge, dont « Failed to fetch ». Une sortie unique —
     * « Retour » — donc rien pour la panne la plus courante : le réseau qui
     * cligne. « Réessayer » suffit neuf fois sur dix, et n'était pas là.
     *
     * `history.back()` passe en écouteur : un `href="javascript:"` ne s'ouvre
     * pas dans un onglet et va contre le retrait annoncé de
     * `script-src-attr 'unsafe-inline'`.
     */
    function showError(err) {
        const el = document.getElementById('novelContent');
        if (!el) return;
        const retour = { libelle: '↩ Retour', onClick: () => history.back() };
        if (err instanceof Error) {
            const src = new URLSearchParams(location.search).get('source') || undefined;
            const m = MH.messageErreur(err, { onRetry: () => location.reload(), source: src });
            // Cet état vide remplace TOUTE la surface de lecture : c'est
            // le contenu de la page, donc son titre est son h1.
            m.niveau = 1;
            m.actions = [...(m.actions || []), retour];
            MH.poserEtatVide(el, m);
            el.firstChild?.setAttribute('role', 'alert');
            return;
        }
        MH.poserEtatVide(el, {
            niveau: 1,
            icone: 'lien',
            titre: String(err || 'Chapitre indisponible'),
            texte: 'Le lien est peut-être incomplet.',
            actions: [retour, { libelle: 'Accueil', href: 'accueil.html' }],
        });
    }

    function neighborChapter(delta) {
        const asc = [...chapters].sort((a, b) => a.chapter - b.chapter);
        const idx = asc.findIndex(c => c.id === currentChap.id);
        const t = idx + delta;
        return (t >= 0 && t < asc.length) ? asc[t] : null;
    }
    function chapURL(id) {
        return `lecture.html?manga=${encodeURIComponent(manga.id)}&chapter=${encodeURIComponent(id)}&source=${encodeURIComponent(API.sources.current)}`;
    }
    function goChapter(delta) {
        const c = neighborChapter(delta);
        if (c) location.href = chapURL(c.id);
    }


    /**
     * Date courte d'un chapitre, pour le sélecteur.
     *
     * Vide si la source ne date pas ses chapitres : mieux vaut rien qu'une
     * date inventée, et toutes ne datent pas (Gutenberg rend un livre entier).
     */
    // Elle etait dupliquee MOT POUR MOT dans les deux lecteurs : six lignes
    // et un format de date qui pouvait deriver de l'un a l'autre sans que
    // rien ne le dise. Le format porte desormais un nom (`MH.date`).
    function dateCourte(c) {
        const s = window.MH.date(c && c.publishedAt, 'courte');
        return s ? ' · ' + s : '';
    }

    // ── Toolbar ──
    function renderToolbar() {
        const el = document.getElementById('novelToolbar');
        if (!el) return;
        const prev = neighborChapter(-1);
        const next = neighborChapter(1);
        const asc  = [...chapters].sort((a, b) => a.chapter - b.chapter);
        el.innerHTML = `
        <div class="toolbar-left">
            <a href="serie.html?id=${encodeURIComponent(manga.id)}&source=${encodeURIComponent(API.sources.current)}" class="toolbar-back"><span aria-hidden="true">←</span> <span class="toolbar-back-titre">${MH.esc(manga.title)}</span></a>
            <span class="toolbar-sep" aria-hidden="true">/</span>
            <span class="toolbar-chap">${MH.esc(currentChap.title || ('Chapitre ' + currentChap.chapter))}</span>
            <span class="toolbar-source" title="Source de ce chapitre">${MH.esc(MH.sourceName?.(API.sources.current) || API.sources.current || '')}</span>
        </div>
        <div class="toolbar-center">
            <button class="reader-icon-btn" id="btnPrevChap" ${!prev ? 'disabled' : ''} title="Chapitre précédent (←)" aria-label="Chapitre précédent">‹</button>
            <select class="reader-chap-select" id="chapSelect" aria-label="Aller à un chapitre">
                ${asc.slice().reverse().map(c =>
                    `<option value="${MH.esc(c.id)}" ${c.id === currentChap.id ? 'selected' : ''}>${MH.esc(c.title || ('Chapitre ' + c.chapter))}${dateCourte(c)}</option>`
                ).join('')}
            </select>
            <button class="reader-icon-btn" id="btnNextChap" ${!next ? 'disabled' : ''} title="Chapitre suivant (→)" aria-label="Chapitre suivant">›</button>
            <!-- ROM-09 : la table des chapitres, avec ce qui est lu,
                 téléchargé et annoté, sur le côté. -->
            <button class="reader-icon-btn" id="btnNovelChapitres" title="Table des chapitres (C)" aria-label="Table des chapitres" aria-expanded="false">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M9 7h7"/><path d="M9 11h5"/></svg>
            </button>
        </div>
        <div class="toolbar-right">
            <!-- Audit AMEL-23 : le lecteur d'images annonce le temps restant,
                 pas celui de texte — alors que c'est là que la question se
                 pose, sur des chapitres qui peuvent faire un livre entier. -->
            <span class="novel-timeleft" id="novelTimeLeft" aria-live="polite"></span>
            <button class="reader-icon-btn" id="btnNotes" title="Mes notes de lecture (J)" aria-label="Mes notes de lecture">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
            </button>
            <button class="reader-icon-btn" id="btnNovelTTS" title="Lecture audio (synthèse vocale)" aria-label="Lecture audio">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9 9 0 0 1 0 14"/></svg>
            </button>
            <button class="reader-icon-btn" id="btnNovelSettings" title="Réglages de lecture (S)" aria-label="Réglages de lecture">Aa</button>
            <!-- UXD-27 : les gestes rares sont rangés dans « ⋯ », comme au
                 lecteur d'images. Neuf icônes prenaient quatre rangées au
                 téléphone. -->
            <div class="reader-more">
                <button class="reader-icon-btn" id="btnNovelPlus" title="Plus d'actions" aria-label="Plus d'actions" aria-haspopup="menu" aria-expanded="false">${MH.icon('points', 16)}</button>
                <div class="reader-pop" id="novelPlusMenu" role="menu" hidden>
                    <!-- Chercher DANS le chapitre. Un chapitre de web novel fait
                 couramment dix mille mots : retrouver le nom qu'on a oublié,
                 ou l'endroit où on s'est arrêté, n'avait aucune réponse dans
                 l'application. Le Ctrl+F du navigateur ne voit d'ailleurs
                 rien en mode pages, le texte étant en colonnes hors écran. -->
                    <button class="reader-pop-item" id="btnNovelFind" role="menuitem"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg><span>Rechercher dans le chapitre</span><kbd>F</kbd></button>
                    <!-- Audit AMEL-20 : sommaire des sections détectées dans le texte -->
                    <button class="reader-pop-item" id="btnNovelToc" role="menuitem" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg><span>Sommaire du chapitre</span></button>
                    <button class="reader-pop-item" id="btnMarkRead" role="menuitem"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M20 6 9 17l-5-5"/></svg><span>Marquer lu jusqu'ici</span></button>
                    <button class="reader-pop-item" id="btnNovelDl" role="menuitem"></button>
                </div>
            </div>
        </div>`;
        el.querySelector('#chapSelect').addEventListener('change', e => { location.href = chapURL(e.target.value); });
        el.querySelector('#btnPrevChap')?.addEventListener('click', () => goChapter(-1));
        el.querySelector('#btnNextChap')?.addEventListener('click', () => goChapter(1));
        el.querySelector('#btnNovelSettings').addEventListener('click', toggleSettings);
        window.MHBarre.menu(el.querySelector('#btnNovelPlus'), el.querySelector('#novelPlusMenu'));
        el.querySelector('#btnMarkRead').addEventListener('click', markUpToHere);
        el.querySelector('#btnNovelTTS').addEventListener('click', TTS.toggle);
        el.querySelector('#btnNovelFind')?.addEventListener('click', basculerRecherche);
        el.querySelector('#btnNotes')?.addEventListener('click', openNotes);
        el.querySelector('#btnNovelChapitres')?.addEventListener('click', basculerTableChapitres);
        window.NotesUI?.updateBadge?.(notesContext());
        wireDownload();
        renderPied(prev, next);
    }

    // ── La barre du bas, au téléphone (UXD-27) ──────────────
    // Chapitre d'avant, chapitre d'après, et un curseur pour se déplacer dans
    // le texte : tout ce que le pouce atteint sans changer de prise.
    const chevron = (trace) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="20" height="20" aria-hidden="true"><path d="${trace}"/></svg>`;
    function renderPied(prev, next) {
        document.getElementById('lecteurPied')?.remove();
        const pied = document.createElement('div');
        pied.id = 'lecteurPied';
        pied.className = 'lecteur-pied';
        pied.innerHTML = MH.html`<button type="button" id="piedPrec" aria-label="Chapitre précédent" ${prev ? '' : 'disabled'}>${MH.brut(chevron('m15 18-6-6 6-6'))}</button>
            <input type="range" id="piedCurseur" min="0" max="100" value="0" aria-label="Avancement dans le chapitre">
            <span class="lecteur-pied-etat"><output id="piedPct" for="piedCurseur">0 %</output><small id="piedTemps"></small></span>
            <button type="button" id="piedSuiv" aria-label="Chapitre suivant" ${next ? '' : 'disabled'}>${MH.brut(chevron('m9 18 6-6-6-6'))}</button>`;
        pied.querySelector('#piedPrec').addEventListener('click', () => goChapter(-1));
        pied.querySelector('#piedSuiv').addEventListener('click', () => goChapter(1));
        pied.querySelector('#piedCurseur').addEventListener('input', (e) => positionner(+e.target.value));
        document.body.appendChild(pied);
    }
    function peindreAvancement(pct) {
        const fill = document.getElementById('novelProgressFill');
        if (fill) fill.style.width = pct + '%';
        const curseur = document.getElementById('piedCurseur');
        if (curseur && document.activeElement !== curseur) curseur.value = pct;
        const lu = document.getElementById('piedPct');
        if (lu) lu.textContent = pct + ' %';
    }

    // ── Chercher DANS le chapitre (F) ───────────────────────
    //
    // Un chapitre de web novel fait couramment dix mille mots, et l'application
    // n'offrait aucun moyen d'y retrouver quoi que ce soit : ni le nom d'un
    // personnage croisé trois pages plus tôt, ni l'endroit où on s'était
    // arrêté. Le `Ctrl+F` du navigateur ne comble pas ce trou — en mode pages,
    // le texte est disposé en colonnes dont la plupart sont hors de l'écran, et
    // le navigateur les « trouve » sans jamais pouvoir les amener sous les yeux.
    //
    // ── Comment le surlignage est posé ──────────────────────
    //
    // On parcourt les NŒUDS DE TEXTE et on enveloppe les correspondances, au
    // lieu de réécrire `innerHTML`. Réécrire le HTML détruirait la sélection en
    // cours, les ancres du sommaire et les repères de la synthèse vocale — trois
    // choses que ce lecteur pose sur le texte et qui n'ont aucune raison de
    // tomber parce qu'on cherche un mot.
    //
    // La comparaison ignore la casse ET les accents, sans quoi « evenement » ne
    // trouverait pas « événement » — ce qui est le cas le plus fréquent sur des
    // traductions de fans. Le pliage est fait CARACTÈRE PAR CARACTÈRE, à
    // longueur constante : une normalisation NFD décalerait les positions et
    // surlignerait à côté.
    const ACCENTS_PLIES = {
        'à': 'a', 'á': 'a', 'â': 'a', 'ä': 'a', 'ã': 'a', 'å': 'a',
        'è': 'e', 'é': 'e', 'ê': 'e', 'ë': 'e',
        'ì': 'i', 'í': 'i', 'î': 'i', 'ï': 'i',
        'ò': 'o', 'ó': 'o', 'ô': 'o', 'ö': 'o', 'õ': 'o',
        'ù': 'u', 'ú': 'u', 'û': 'u', 'ü': 'u',
        'ç': 'c', 'ñ': 'n', 'ý': 'y', 'ÿ': 'y',
        '’': "'", '‘': "'", '“': '"', '”': '"',
    };
    function plier(s) {
        let out = '';
        for (const c of String(s).toLowerCase()) out += ACCENTS_PLIES[c] || c;
        return out;
    }

    let rechercheOuverte = false;
    let rechercheHits = [];
    let rechercheIdx = -1;

    function retirerSurlignage() {
        const zone = document.getElementById('novelContent');
        if (!zone) return;
        zone.querySelectorAll('mark.nf-hit').forEach((m) => {
            const t = document.createTextNode(m.textContent);
            m.parentNode.replaceChild(t, m);
        });
        // `normalize()` recolle les nœuds de texte scindés par le surlignage.
        // Sans lui, chaque recherche fragmente un peu plus le chapitre, et la
        // suivante ne retrouve plus un terme à cheval sur deux morceaux.
        zone.normalize();
        rechercheHits = [];
        rechercheIdx = -1;
        dessinerCitations();   // FEA-14 : les nœuds ont changé
    }

    function surligner(terme) {
        retirerSurlignage();
        const zone = document.getElementById('novelContent');
        if (!zone || !terme || terme.length < 2) { majCompteurRecherche(); return; }
        const cible = plier(terme);

        // On collecte AVANT de modifier : remplacer un nœud pendant qu'on
        // parcourt l'arbre invaliderait le parcours.
        const noeuds = [];
        const it = document.createTreeWalker(zone, NodeFilter.SHOW_TEXT, {
            acceptNode(n) {
                if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
                const p = n.parentElement;
                if (!p || p.closest('script, style, mark.nf-hit')) return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            },
        });
        let n;
        while ((n = it.nextNode())) noeuds.push(n);

        for (const noeud of noeuds) {
            const brut = noeud.nodeValue;
            const plie = plier(brut);
            let depuis = 0;
            const morceaux = [];
            for (;;) {
                const i = plie.indexOf(cible, depuis);
                if (i < 0) break;
                morceaux.push([i, i + cible.length]);
                depuis = i + cible.length;
            }
            if (!morceaux.length) continue;

            const frag = document.createDocumentFragment();
            let curseur = 0;
            for (const [a, b] of morceaux) {
                if (a > curseur) frag.appendChild(document.createTextNode(brut.slice(curseur, a)));
                const mark = document.createElement('mark');
                mark.className = 'nf-hit';
                mark.textContent = brut.slice(a, b);
                frag.appendChild(mark);
                rechercheHits.push(mark);
                curseur = b;
            }
            if (curseur < brut.length) frag.appendChild(document.createTextNode(brut.slice(curseur)));
            noeud.parentNode.replaceChild(frag, noeud);
        }
        dessinerCitations();   // FEA-14 : les nœuds ont changé

        if (rechercheHits.length) allerAuHit(0);
        majCompteurRecherche();
    }

    function allerAuHit(i) {
        if (!rechercheHits.length) return;
        rechercheHits[rechercheIdx]?.classList.remove('on');
        rechercheIdx = (i + rechercheHits.length) % rechercheHits.length;
        const m = rechercheHits[rechercheIdx];
        m.classList.add('on');
        // `scrollIntoView` opère aussi sur l'axe horizontal : c'est ce qui rend
        // le mode pages navigable, là où le Ctrl+F du navigateur échoue.
        m.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        majCompteurRecherche();
    }

    function majCompteurRecherche() {
        const c = document.getElementById('nfCompteur');
        if (!c) return;
        const champ = document.getElementById('nfChamp');
        const terme = (champ?.value || '').trim();
        if (terme.length < 2) { c.textContent = ''; return; }
        c.textContent = rechercheHits.length
            ? `${rechercheIdx + 1} / ${rechercheHits.length}`
            : 'aucun résultat';
        // `aria-live` sur la barre : sans annonce, un lecteur d'écran ne saurait
        // pas si la frappe a produit quelque chose.
        c.setAttribute('aria-live', 'polite');
    }

    function ouvrirRecherche() {
        if (rechercheOuverte) { document.getElementById('nfChamp')?.focus(); return; }
        const hote = document.getElementById('novelWrap') || document.body;
        const barre = document.createElement('div');
        barre.className = 'novel-find';
        barre.id = 'novelFind';
        barre.setAttribute('role', 'search');
        barre.innerHTML = `
            <input type="search" id="nfChamp" class="nf-champ" placeholder="Chercher dans le chapitre…"
                   aria-label="Chercher dans le chapitre" autocomplete="off" spellcheck="false">
            <span class="nf-compteur" id="nfCompteur"></span>
            <button type="button" class="nf-btn" id="nfPrec" aria-label="Occurrence précédente" title="Précédent (Maj+Entrée)">‹</button>
            <button type="button" class="nf-btn" id="nfSuiv" aria-label="Occurrence suivante" title="Suivant (Entrée)">›</button>
            <button type="button" class="nf-btn" id="nfFermer" aria-label="Fermer la recherche" title="Fermer (Échap)">✕</button>`;
        hote.appendChild(barre);
        rechercheOuverte = true;
        // Elle n'existe que dans le DOM : sans entree d'historique, le bouton
        // retour d'Android quitterait le chapitre en la laissant ouverte.
        fermerBarre = window.MH?.surcouche ? MH.surcouche(fermerReel) : fermerReel;

        const champ = barre.querySelector('#nfChamp');
        let minuteur = null;
        champ.addEventListener('input', () => {
            // Débounce : surligner à chaque frappe sur un chapitre de dix mille
            // mots rendrait la saisie hachée.
            clearTimeout(minuteur);
            minuteur = setTimeout(() => surligner(champ.value.trim()), 220);
        });
        champ.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); allerAuHit(rechercheIdx + (e.shiftKey ? -1 : 1)); }
            else if (e.key === 'Escape') { e.preventDefault(); fermerRecherche(); }
        });
        barre.querySelector('#nfSuiv').addEventListener('click', () => allerAuHit(rechercheIdx + 1));
        barre.querySelector('#nfPrec').addEventListener('click', () => allerAuHit(rechercheIdx - 1));
        barre.querySelector('#nfFermer').addEventListener('click', fermerRecherche);
        champ.focus();
    }

    let fermerBarre = () => {};
    function fermerReel() {
        retirerSurlignage();
        document.getElementById('novelFind')?.remove();
        rechercheOuverte = false;
    }
    function fermerRecherche() { fermerBarre(); fermerReel(); }

    function basculerRecherche() {
        if (rechercheOuverte) fermerRecherche(); else ouvrirRecherche();
    }

    // ── Notes de lecture (journal) ──
    function notesContext() {
        return {
            mangaId: manga.id, source: API.sources.current,
            mangaTitle: manga.title, cover: manga.cover || manga.coverThumb,
            // `page: null` renvoyait chaque note en haut du chapitre. Ici la
            // « page » est le pourcentage de défilement, comme pour la
            // progression et pour « citer un passage » juste en dessous.
            chapterId: currentChap.id, chapterNum: currentChap.chapter, page: scrollPct(),
        };
    }
    function openNotes() { window.NotesUI?.open(notesContext()); }

    // ── Citer un passage (audit AMEL-44) ─────────────────────
    // Prendre une note sur un roman demandait de retaper le passage, ou de
    // décrire de mémoire ce qu'on venait de lire. Le champ `page` existait
    // pourtant déjà pour l'ancrage — il n'était simplement jamais rempli
    // depuis le texte.
    //
    // Un bouton flottant apparaît sur toute sélection d'une longueur
    // significative, à l'endroit de la sélection. Il disparaît dès qu'on
    // désélectionne : une action contextuelle qui reste à l'écran devient un
    // encombrement.
    const CITATION_MIN = 12;
    const CITATION_MAX = 600;

    // ROM-02 : la citation est devenue une barre d'actions sur la sélection —
    // surligner, annoter, citer, définir, traduire, partager, masquer.
    const MOT_MAX = 40;               // « Définir » : un mot ou une courte expression
    const langueTexte = () => (document.getElementById('novelContent')?.lang || 'fr').slice(0, 2).toLowerCase();

    function extraitDe(texte) {
        return texte.length > CITATION_MAX ? texte.slice(0, CITATION_MAX) + '…' : texte;
    }
    function referenceCitation() {
        const ch = currentChap.title || ('Chapitre ' + currentChap.chapter);
        return `${manga.title}, ${ch}`;
    }

    async function surlignerSelection(texte) {
        try {
            const r = await API.me.addNote(Object.assign(notesContext(), { page: scrollPct(), body: `« ${extraitDe(texte)} »`, kind: 'citation' }));
            MH.toast?.(r && r.enAttente ? 'Surlignage gardé : il partira au retour du réseau' : 'Passage surligné (dans ton journal)');
            window.dispatchEvent(new CustomEvent('notes:change'));
        } catch (e) { MH.toastErreur ? MH.toastErreur(e) : MH.toast?.(e.message); }
    }
    async function citerSelection(texte) {
        const t = `« ${extraitDe(texte)} »\n— ${referenceCitation()}`;
        try { await navigator.clipboard.writeText(t); MH.toast?.('Citation copiée'); }
        catch (e) { MH.toast?.('Copie refusée par le navigateur : Ctrl+C sur la sélection'); }
    }
    function ouvrirWiktionnaire(mot) {
        const l = ['fr', 'en', 'es', 'de', 'it', 'pt'].includes(langueTexte()) ? langueTexte() : 'fr';
        window.open(`https://${l}.wiktionary.org/wiki/${encodeURIComponent(mot.toLowerCase())}`, '_blank', 'noopener,noreferrer');
    }
    // ROM-03 : les dictionnaires de l'appareil d'abord, sans réseau ; le
    // Wiktionnaire en second. Sans dictionnaire, on y va tout de suite : un
    // passage par une attente ferait bloquer la fenêtre par le navigateur.
    async function definirSelection(texte) {
        const mot = texte.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
        if (!mot) return;
        if (!(+(localStorage.getItem('inko_dicos_n') || 0))) { ouvrirWiktionnaire(mot); return; }
        let articles = [];
        try {
            await MH.charger('assets/js/dictionnaires.js');
            articles = await window.MH.dictionnaires.chercher(mot, langueTexte());
        } catch (e) { window.MH?.err?.('lecture.js', e); }
        const corps = document.createElement('div');
        corps.className = 'dico-article';
        corps.innerHTML = articles.length
            ? MH.html`${articles.map(a => MH.html`<section><h3>${a.mot} <span>· ${a.dico}</span></h3><p>${a.texte}</p></section>`)}`
            : MH.html`<p class="dico-vide">« ${mot} » n’est dans aucun de tes dictionnaires.</p>`;
        MH.feuille({ titre: 'Définir', hauteur: 'rapide', contenu: corps, actions: [
            { libelle: 'Wiktionnaire', onClick: (f) => { f.fermer(); ouvrirWiktionnaire(mot); } },
            { libelle: 'Fermer', principal: true, onClick: (f) => f.fermer() },
        ] });
    }
    function ouvrirDictionnaires() {
        MH.charger('assets/js/dictionnaires.js')
            .then(() => window.MH.dictionnaires.ouvrir({ langue: langueTexte() }))
            .catch(e => MH.toastErreur ? MH.toastErreur(e) : MH.toast?.(e.message));
    }
    async function traduireSelection(texte) {
        const vers = (document.documentElement.lang || 'fr').slice(0, 2);
        const de = langueTexte();
        // Le navigateur sait parfois traduire lui-même, sans rien envoyer : on en profite.
        try {
            if (de && de !== vers && window.Translator?.create && (await window.Translator.availability({ sourceLanguage: de, targetLanguage: vers })) === 'available') {
                const tr = await window.Translator.create({ sourceLanguage: de, targetLanguage: vers });
                const sortie = await tr.translate(texte.slice(0, 2000));
                const corps = document.createElement('div');
                corps.className = 'novel-trad';
                corps.innerHTML = MH.html`<p class="novel-trad-src">${texte.slice(0, 2000)}</p><p class="novel-trad-sortie">${sortie}</p><p class="novel-trad-note">Traduit par le navigateur, sur cet appareil.</p>`;
                MH.feuille({ titre: 'Traduction', hauteur: 'rapide', contenu: corps, actions: [{ libelle: 'Fermer', principal: true, onClick: (x) => x.fermer() }] });
                return;
            }
        } catch (e) { /* on passe au site */ }
        window.open(`https://www.deepl.com/translator#${encodeURIComponent(de || 'auto')}/${encodeURIComponent(vers)}/${encodeURIComponent(texte.slice(0, 2000))}`, '_blank', 'noopener,noreferrer');
    }
    async function partagerSelection(texte) {
        const t = `« ${extraitDe(texte)} »\n— ${referenceCitation()}`;
        if (navigator.share) {
            try { await navigator.share({ text: t }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
        }
        citerSelection(texte);
    }

    function armerCitation() {
        const zone = document.getElementById('novelContent');
        if (!zone || zone.dataset.citeArme === '1') return;
        zone.dataset.citeArme = '1';

        const retirer = () => document.getElementById('novelSelBar')?.remove();

        const proposer = () => {
            const sel = window.getSelection();
            const texte = String(sel || '').replace(/\s+/g, ' ').trim();
            if (!texte || texte.length < 2 || !sel.rangeCount) { retirer(); return; }
            // La sélection doit être DANS le texte du chapitre : sélectionner le
            // titre de la page ou un bouton n'a rien d'une citation.
            if (!zone.contains(sel.anchorNode)) { retirer(); return; }

            retirer();
            const r = sel.getRangeAt(0).getBoundingClientRect();
            const long = texte.length >= CITATION_MIN;
            const actions = [
                long && ['surligner', 'Surligner', () => surlignerSelection(texte)],
                long && ['annoter', 'Annoter', () => window.NotesUI?.open(Object.assign(notesContext(), { page: scrollPct(), prefill: `« ${extraitDe(texte)} »\n\n` }))],
                long && ['citer', 'Citer', () => citerSelection(texte)],
                texte.length <= MOT_MAX && texte.split(' ').length <= 3 && ['definir', 'Définir', () => definirSelection(texte)],
                ['traduire', 'Traduire', () => traduireSelection(texte)],
                long && ['partager', 'Partager', () => partagerSelection(texte)],
                // ROM-11 : un nom de un à quatre mots se renomme depuis la sélection.
                window.MH.remplacements && texte.length <= 80 && texte.split(' ').length <= 4 && ['remplacer', 'Remplacer…', () => remplacerSelection(texte)],
                window.MH.nettoyage && texte.length >= 3 && texte.length <= 200 && ['masquer', 'Masquer ce passage', () => {
                    if (!window.MH.nettoyage.ajouter(API.sources.current, manga.id, texte, 'serie')) return;
                    window.getSelection()?.removeAllRanges();
                    renettoyer();
                    MH.toast?.('Passage masqué dans toute la série. Réglages de lecture › Nettoyage pour revenir en arrière.');
                }],
            ].filter(Boolean);
            const barre = document.createElement('div');
            barre.id = 'novelSelBar';
            barre.className = 'novel-sel-bar';
            barre.setAttribute('role', 'toolbar');
            barre.setAttribute('aria-label', 'Actions sur le passage sélectionné');
            barre.innerHTML = MH.html`${actions.map(([k, libelle]) => MH.html`<button type="button" data-sel="${k}">${libelle}</button>`)}`;
            document.body.appendChild(barre);
            const largeur = barre.offsetWidth || 320;
            barre.style.top = Math.max(8, r.top - 46) + 'px';
            barre.style.left = Math.min(window.innerWidth - largeur - 8, Math.max(8, r.left)) + 'px';
            // `mousedown` empêché : un clic sur la barre ne doit pas défaire la sélection avant l'action.
            barre.addEventListener('mousedown', (e) => e.preventDefault());
            barre.addEventListener('click', (e) => {
                const b = e.target.closest('[data-sel]');
                const a = b && actions.find(([k]) => k === b.dataset.sel);
                if (!a) return;
                retirer();
                a[2]();
            });
        };

        // `selectionchange` plutôt que `mouseup` : couvre aussi la sélection au
        // clavier (Maj+flèches) et au toucher, où `mouseup` n'existe pas.
        document.addEventListener('selectionchange', () => {
            clearTimeout(armerCitation._t);
            armerCitation._t = setTimeout(proposer, 180);
        });
        window.addEventListener('scroll', retirer, { passive: true });
    }

    // ── FEA-14 : les passages cités restent visibles ─────────
    // « Citer dans le journal » (AMEL-44) range un passage dans une note
    // (« « extrait » » en tête du texte). En rouvrant le chapitre, rien ne
    // disait plus où il était. On le retrouve dans le texte et on le surligne.
    //
    // Par la Custom Highlight API, pas en enveloppant le texte dans des
    // balises : le DOM du chapitre ne bouge pas, donc la recherche (F), la
    // synthèse vocale et les ancres du sommaire continuent de s'y repérer.
    // Un navigateur sans cette API (vieille WebView Android) n'affiche
    // rien de plus — et rien de moins non plus.
    //
    // La citation a été prise espaces écrasés (`\s+` → un espace) et au plus
    // CITATION_MAX caractères (puis « … ») ; on compare de la même façon, sans
    // casse ni accents (`plier`, à longueur constante). Un passage à cheval
    // sur plusieurs paragraphes est suivi d'un paragraphe au suivant.
    const ATTACHE_CITATION = 60;      // on cherche le début, pas tout le passage

    /** Les passages cités dans les notes de CE chapitre. */
    function citationsDe(notes, chapterId) {
        const out = [];
        for (const n of notes || []) {
            if (n.chapterId !== chapterId) continue;
            const m = /^«\s*([\s\S]+?)\s*»/.exec(String(n.body || '').trim());
            if (!m) continue;
            const t = m[1].replace(/…$/, '').replace(/\s+/g, ' ').trim();
            if (t.length >= CITATION_MIN) out.push(t);
        }
        return out;
    }

    /** Texte d'un bloc, espaces écrasés, et pour chaque caractère son nœud et sa position. */
    function texteAplati(bloc) {
        const carte = [];
        let texte = '';
        const it = document.createTreeWalker(bloc, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = it.nextNode())) {
            const v = n.nodeValue || '';
            for (let k = 0; k < v.length; k++) {
                const blanc = /\s/.test(v[k]);
                if (blanc && (!texte.length || texte[texte.length - 1] === ' ')) continue;
                texte += blanc ? ' ' : v[k];
                carte.push([n, k]);
            }
        }
        if (texte.endsWith(' ')) { texte = texte.slice(0, -1); carte.pop(); }   // retour à la ligne final
        return { texte: plier(texte), carte };
    }

    /** Les plages (Range) à surligner pour ces citations, dans `zone`. */
    function plagesCitees(zone, citations) {
        const blocs = [...zone.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre')]
            .filter(b => !b.querySelector('p, li'));
        const aplatis = blocs.map(texteAplati).filter(a => a.texte.length);
        // Les blocs mis bout à bout, séparés d'un espace — exactement comme la
        // sélection les avait aplatis. On cherche là-dedans, puis on découpe.
        const debuts = [];
        let tout = '';
        for (const a of aplatis) { if (tout) tout += ' '; debuts.push(tout.length); tout += a.texte; }
        const plages = [];
        for (const c of citations) {
            const cible = plier(c);
            const at = tout.indexOf(cible.slice(0, ATTACHE_CITATION));
            if (at < 0) continue;                  // le texte a changé à la source
            const fin = Math.min(tout.length, at + cible.length);
            aplatis.forEach((a, k) => {
                const i = Math.max(at, debuts[k]) - debuts[k];
                const j = Math.min(fin, debuts[k] + a.texte.length) - debuts[k];
                if (j <= i) return;
                const r = document.createRange();
                r.setStart(a.carte[i][0], a.carte[i][1]);
                r.setEnd(a.carte[j - 1][0], a.carte[j - 1][1] + 1);
                plages.push(r);
            });
        }
        return plages;
    }

    // Les citations du chapitre, gardées : la recherche (F) découpe et recolle
    // les nœuds de texte, ce qui vide les plages — on les redessine alors
    // sans redemander les notes au serveur.
    let citationsCourantes = [];
    const highlightDispo = () => !!(window.CSS && CSS.highlights && typeof window.Highlight === 'function');
    function dessinerCitations() {
        if (!highlightDispo()) return;
        dessinerBionique();   // ROM-14 : mêmes nœuds de texte, mêmes raisons de redessiner
        const zone = document.getElementById('novelContent');
        const plages = zone && citationsCourantes.length ? plagesCitees(zone, citationsCourantes) : [];
        if (plages.length) CSS.highlights.set('inko-cite', new window.Highlight(...plages));
        else CSS.highlights.delete('inko-cite');
    }
    async function surlignerCitations() {
        if (!highlightDispo()) return;
        if (!currentChap || !window.API?.isLoggedIn?.()) return;
        let notes = [];
        try { notes = (await API.me.notes({ manga: manga.id })).notes || []; } catch (e) { return; }
        citationsCourantes = citationsDe(notes, currentChap.id);
        dessinerCitations();
    }
    // Une note ajoutée, modifiée ou retirée depuis le panneau : on redessine.
    window.addEventListener('notes:change', () => { surlignerCitations(); });

    // ── Synthèse vocale (Text-to-Speech, Web Speech API) ──
    //
    // FEA-11 : ce qu'un livre audio fait et que la synthèse ne faisait pas.
    //  · la VITESSE (0,75× à 2×), retenue sur l'appareil ;
    //  · une MINUTERIE de sommeil (10 à 45 min) : on s'endort, la voix se tait ;
    //  · la REPRISE AU MOT PRÈS : `onboundary` donne la position dans le
    //    paragraphe ; à l'arrêt elle est gardée, et « Lecture audio » reprend
    //    au début du mot où l'on s'était arrêté — pas au début du paragraphe,
    //    qui peut faire une page.
    // Une petite barre reste à l'écran pendant la lecture : vitesse, minuterie,
    // arrêt. Sans elle, ces réglages vivraient dans un panneau qu'on n'ouvre
    // pas les yeux fermés.
    const VITESSES = [0.75, 1, 1.25, 1.5, 2];
    const MINUTERIES = [0, 10, 20, 30, 45];
    const CLE_REPRISE = 'inko_tts_reprise';
    /** Le début du mot qui contient la position `i` (ou le suit, sur un blanc). */
    function debutDuMot(texte, i) {
        let k = Math.max(0, Math.min(i, texte.length));
        while (k > 0 && !/\s/.test(texte[k - 1])) k--;
        return k;
    }
    const suivante = (liste, v) => liste[(liste.indexOf(v) + 1) % liste.length] ?? liste[0];
    function vitesseVoix() {
        const v = parseFloat(window.Storage?.getPref?.('tts_vitesse'));
        return VITESSES.includes(v) ? v : 1;
    }
    const libelleVitesse = (v) => String(v).replace('.', ',') + '×';
    /** Note (ou oublie, si `pos` est nul) l'endroit d'un chapitre ; garde les `max` plus récents. */
    function noterReprise(reprises, chapterId, pos, maintenant, max = 30) {
        const id = String(chapterId);
        const liste = Object.entries(reprises && typeof reprises === 'object' ? reprises : {}).filter(([c]) => c !== id);
        if (pos) liste.push([id, { idx: pos.idx, position: pos.position, t: maintenant }]);
        liste.sort((a, b) => (b[1].t || 0) - (a[1].t || 0));
        return Object.fromEntries(liste.slice(0, max));
    }

    // ROM-06 : la voix et sa hauteur, retenues PAR LANGUE — la voix française
    // ne doit pas lire un roman anglais, et l'inverse.
    const HAUTEURS = [[0.8, 'Grave'], [1, 'Normale'], [1.2, 'Aiguë']];
    const langueCourte = (l) => String(l || '').toLowerCase().split(/[-_]/)[0] || 'fr';
    /** La voix retenue pour cette langue si elle existe encore, sinon une de la langue, sinon du français. */
    function choisirVoix(voices, lang, preferee) {
        const l = langueCourte(lang);
        const de = (code) => (v) => v.lang && langueCourte(v.lang) === code;
        return (preferee && voices.find((v) => v.voiceURI === preferee && de(l)(v)))
            || voices.find((v) => de(l)(v) && v.default) || voices.find(de(l))
            || voices.find(de('fr')) || voices[0] || null;
    }
    /** Lit une préférence rangée par langue (objet { fr: …, en: … }). */
    function parLangue(pref, lang) {
        return pref && typeof pref === 'object' && !Array.isArray(pref) ? pref[langueCourte(lang)] : undefined;
    }
    function hauteurVoix(lang) {
        const h = Number(parLangue(window.Storage?.getPref?.('tts_hauteur'), lang));
        return HAUTEURS.some(([v]) => v === h) ? h : 1;
    }
    function retenirParLangue(cle, lang, valeur) {
        const avant = window.Storage?.getPref?.(cle);
        const o = avant && typeof avant === 'object' && !Array.isArray(avant) ? { ...avant } : {};
        if (valeur == null) delete o[langueCourte(lang)]; else o[langueCourte(lang)] = valeur;
        window.Storage?.setPref?.(cle, o);
    }

    const TTS = (function () {
        const synth = window.speechSynthesis;
        let paras = [];          // <p>/<h1> à lire
        let idx = -1;
        let base = 0;            // le paragraphe courant est dit à partir de ce caractère
        let position = 0;        // dernier caractère annoncé par onboundary (dans le paragraphe)
        let playing = false;
        let courante = null;     // l'énoncé en cours : un énoncé annulé ne fait plus avancer
        let keepAlive = null;
        let minuterie = 0, finMinuterie = 0, chrono = null, affichage = null;

        function collect() {
            const root = document.getElementById('novelContent');
            paras = root ? [...root.querySelectorAll('h1, p, li')].filter(p => p.textContent.trim().length > 1) : [];
        }
        const langue = () => langueCourte((manga && manga.langs && manga.langs[0]) || document.documentElement.lang || 'fr');
        function pickVoice() {
            return choisirVoix(synth.getVoices() || [], langue(), parLangue(window.Storage?.getPref?.('tts_voix'), langue()));
        }
        function highlight(el) {
            paras.forEach(p => p.classList.remove('tts-reading'));
            if (el) { el.classList.add('tts-reading'); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        }
        function speakFrom(i, depuis = 0) {
            if (i >= paras.length) { stop({ fin: true }); return; }
            idx = i;
            const el = paras[i];
            if (depuis === 0) highlight(el);
            const texte = el.textContent.replace(/\s+$/, '');
            base = debutDuMot(texte, depuis);
            position = base;
            const u = new SpeechSynthesisUtterance(texte.slice(base));
            const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; }
            u.rate = vitesseVoix(); u.pitch = hauteurVoix(langue());
            u.onboundary = (ev) => { if (Number.isFinite(ev.charIndex)) position = base + ev.charIndex; };
            u.onend = () => { if (playing && u === courante) speakFrom(idx + 1); };
            u.onerror = () => { if (playing && u === courante) speakFrom(idx + 1); };
            courante = u;
            synth.speak(u);
        }
        function setBtn(on) {
            const b = document.getElementById('btnNovelTTS');
            if (b) b.classList.toggle('active', on);
        }

        // ── La reprise : où l'on s'était arrêté, chapitre par chapitre ──
        function reprises() {
            try { return JSON.parse(localStorage.getItem(CLE_REPRISE) || '{}') || {}; } catch (e) { return {}; }
        }
        function retenir(pos) {
            if (!currentChap) return;
            try { localStorage.setItem(CLE_REPRISE, JSON.stringify(noterReprise(reprises(), currentChap.id, pos, Date.now()))); } catch (e) { /* stockage refusé */ }
        }
        function reprise() {
            try {
                const r = reprises()[currentChap?.id];
                if (!r || !paras[r.idx]) return null;
                // Seulement si ce paragraphe est encore sous les yeux : après
                // avoir défilé ailleurs, on lit là où l'on regarde.
                const haut = paras[r.idx].getBoundingClientRect().top;
                if (haut < -window.innerHeight || haut > 2 * window.innerHeight) return null;
                return r;
            } catch (e) { return null; }
        }

        // ── La barre : vitesse, minuterie, arrêt ──
        function majBarre() {
            const b = document.getElementById('ttsBar');
            if (!b) return;
            b.querySelector('[data-tts="vitesse"]').textContent = libelleVitesse(vitesseVoix());
            const reste = minuterie ? Math.max(0, Math.ceil((finMinuterie - Date.now()) / 60000)) : 0;
            const m = b.querySelector('[data-tts="minuterie"]');
            m.textContent = minuterie ? `Arrêt dans ${reste} min` : 'Minuterie';
            m.setAttribute('aria-pressed', minuterie ? 'true' : 'false');
        }
        function barre() {
            if (document.getElementById('ttsBar')) { majBarre(); return; }
            const b = document.createElement('div');
            b.id = 'ttsBar';
            b.className = 'tts-bar';
            b.setAttribute('role', 'group');
            b.setAttribute('aria-label', 'Lecture audio');
            b.innerHTML = `<button type="button" data-tts="voix" title="Choisir la voix et sa hauteur">Voix</button>
                <button type="button" data-tts="vitesse" title="Vitesse de la voix"></button>
                <button type="button" data-tts="minuterie" title="S’arrêter tout seul au bout de…" aria-pressed="false"></button>
                <button type="button" data-tts="stop" title="Arrêter la lecture audio" aria-label="Arrêter la lecture audio">■</button>`;
            b.querySelector('[data-tts="vitesse"]').addEventListener('click', () => {
                window.Storage?.setPref?.('tts_vitesse', String(suivante(VITESSES, vitesseVoix())));
                majBarre();
                // La nouvelle vitesse s'entend tout de suite, au mot près.
                if (playing) { const p = position; courante = null; synth.cancel(); speakFrom(idx, p); }
            });
            b.querySelector('[data-tts="minuterie"]').addEventListener('click', () => {
                minuterie = suivante(MINUTERIES, minuterie);
                clearTimeout(chrono);
                if (minuterie) {
                    finMinuterie = Date.now() + minuterie * 60000;
                    chrono = setTimeout(() => { stop(); MH.toast?.('Lecture audio arrêtée : minuterie écoulée'); }, minuterie * 60000);
                }
                majBarre();
            });
            b.querySelector('[data-tts="stop"]').addEventListener('click', () => stop());
            b.querySelector('[data-tts="voix"]').addEventListener('click', choisirLaVoix);
            document.body.appendChild(b);
            clearInterval(affichage);
            affichage = setInterval(majBarre, 30000);
            majBarre();
        }

        // ROM-06 : la feuille « Voix ». Le choix s'entend tout de suite.
        async function choisirLaVoix() {
            if (!MH.feuille) await MH.charger('assets/js/feuille.js');
            const l = langue();
            const voix = (synth.getVoices() || []).filter((v) => v.lang && langueCourte(v.lang) === l);
            const actuelle = pickVoice();
            const form = document.createElement('form');
            form.className = 'tts-voix';
            form.innerHTML = MH.html`${voix.length ? MH.html`<label>Voix (${l})<select name="voix" class="set-input">${voix.map((v) => MH.html`<option value="${v.voiceURI}" ${MH.brut(actuelle && v.voiceURI === actuelle.voiceURI ? 'selected' : '')}>${v.name}${v.localService === false ? ' (en ligne)' : ''}</option>`)}</select></label>`
                : MH.html`<p class="ns-note">Aucune voix « ${l} » sur cet appareil : la lecture prend la plus proche.</p>`}
                <fieldset class="tts-hauteur"><legend>Hauteur</legend>${HAUTEURS.map(([v, t]) => MH.html`<label><input type="radio" name="hauteur" value="${String(v)}" ${MH.brut(v === hauteurVoix(l) ? 'checked' : '')}> ${t}</label>`)}</fieldset>
                <p class="ns-note">Retenu pour les livres en « ${l} » seulement.</p>`;
            const appliquer = () => {
                const d = new FormData(form);
                if (d.get('voix')) retenirParLangue('tts_voix', l, d.get('voix'));
                retenirParLangue('tts_hauteur', l, Number(d.get('hauteur')) === 1 ? null : Number(d.get('hauteur')));
                if (playing) { const p = position; courante = null; synth.cancel(); speakFrom(idx, p); }
            };
            form.addEventListener('change', appliquer);
            MH.feuille({
                titre: 'Voix de lecture', hauteur: 'rapide', contenu: form,
                actions: [
                    { libelle: 'Essayer', onClick: () => {
                        appliquer();
                        if (playing) return;
                        const u = new SpeechSynthesisUtterance(l === 'fr' ? 'Voici la voix choisie.' : 'This is the chosen voice.');
                        const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; }
                        u.rate = vitesseVoix(); u.pitch = hauteurVoix(l);
                        synth.cancel(); synth.speak(u);
                    } },
                    { libelle: 'Fermer', principal: true, onClick: (f) => { appliquer(); f.fermer(); } },
                ],
            });
        }

        function start() {
            if (!('speechSynthesis' in window)) { MH.toast?.('Synthèse vocale non supportée'); return; }
            collect();
            if (!paras.length) { MH.toast?.('Rien à lire'); return; }
            playing = true; setBtn(true);
            const r = reprise();
            if (r) {
                speakFrom(r.idx, r.position);
                highlight(paras[r.idx]);
            } else {
                // Reprend au paragraphe le plus proche du centre de l'écran
                let startAt = 0;
                const mid = window.scrollY + window.innerHeight / 2;
                for (let i = 0; i < paras.length; i++) { if (paras[i].offsetTop <= mid) startAt = i; }
                speakFrom(startAt);
            }
            // Certains navigateurs suspendent la synthèse après ~15 s : keep-alive.
            clearInterval(keepAlive);
            keepAlive = setInterval(() => { if (playing && !synth.speaking) return; if (playing) { synth.pause(); synth.resume(); } }, 10000);
            barre();
            MH.toast?.(r ? 'Lecture audio ▶ — reprise où tu t’étais arrêté' : 'Lecture audio ▶');
        }
        function stop({ fin = false } = {}) {
            if (playing) {
                // Fin du chapitre : rien à reprendre. Sinon, on retient le mot.
                retenir(fin || idx < 0 ? null : { idx, position });
            }
            playing = false; setBtn(false);
            clearInterval(keepAlive); clearInterval(affichage); clearTimeout(chrono);
            minuterie = 0;
            courante = null;
            try { synth.cancel(); } catch (e) { window.MH?.err?.('lecture.js', e); }
            highlight(null);
            document.getElementById('ttsBar')?.remove();
        }
        function toggle() { playing ? stop() : start(); }

        // Chapitre suivant = nouvelle page : on retient le mot avant de partir.
        // `pagehide` en plus : sur mobile, `beforeunload` ne vient pas toujours.
        const enPartant = () => { if (playing && idx >= 0) retenir({ idx, position }); try { synth.cancel(); } catch (e) { window.MH?.err?.('lecture.js', e); } };
        window.addEventListener('beforeunload', enPartant);
        window.addEventListener('pagehide', enPartant);
        return { toggle, stop, choisirLaVoix };
    })();

    // ── Contenu ──
    let dernierNettoyage = [];
    let derniersRemplacements = 0;
    /** ROM-08 : redessine le chapitre après un changement de règles, à la même hauteur. */
    function renettoyer() {
        if (!currentText) return;
        const pct = scrollPct();
        renderContent(currentText);
        positionner(pct);
        majNettoyage();
    }
    function majNettoyage() {
        const n = document.getElementById('nsNetVal');
        if (n) n.textContent = dernierNettoyage.length ? `${dernierNettoyage.length} retiré${dernierNettoyage.length > 1 ? 's' : ''}` : 'rien de retiré';
        const r = document.getElementById('nsRemplacer');
        if (r) r.textContent = derniersRemplacements ? `Remplacements (${derniersRemplacements} dans ce chapitre)…` : 'Remplacements de noms…';
    }
    async function remplacerSelection(texte) {
        const vers = await MH.prompt(`Remplacer « ${texte} » par :`, {
            title: 'Remplacer dans toute la série', value: texte, okText: 'Remplacer',
        });
        if (vers === null || vers === undefined) return;
        if (!window.MH.remplacements.ajouter(API.sources.current, manga.id, texte, String(vers).trim())) {
            MH.toast?.('Remplacement impossible : le nouveau texte doit être différent et faire 80 signes au plus.');
            return;
        }
        window.getSelection()?.removeAllRanges();
        renettoyer();
        MH.toast?.(`« ${texte} » remplacé dans toute la série. Réglages de lecture › Remplacements pour revenir en arrière.`);
    }
    function ouvrirRemplacements() {
        window.MH.remplacements?.ouvrir({
            source: API.sources.current, sourceNom: MH.sourceName?.(API.sources.current), mangaId: manga.id,
            titre: manga.title, apres: renettoyer,
        });
    }
    function ouvrirNettoyage() {
        window.MH.nettoyage?.ouvrir({
            source: API.sources.current, sourceNom: MH.sourceName?.(API.sources.current), mangaId: manga.id,
            titre: manga.title, retires: dernierNettoyage, apres: renettoyer,
        });
    }

    function renderContent(textData) {
        const el = document.getElementById('novelContent');
        if (!el) return;
        const title = textData.title || currentChap.title || ('Chapitre ' + currentChap.chapter);
        el.innerHTML = `<h1 class="novel-chap-title">${MH.esc(title)}</h1>` + (textData.content || '');
        // La césure et la lecture vocale du système suivent la langue du TEXTE,
        // pas celle de l'interface.
        el.lang = currentChap.lang || manga.langs?.[0] || '';
        if (!el.lang) el.removeAttribute('lang');
        // Le contenu utile d'un lecteur de romans, c'est le texte.
        MH.contenuPret?.('lecture');
        // Sécurité : retire tout script résiduel (le serveur assainit déjà)
        el.querySelectorAll('script, iframe, object, embed, base, form').forEach(n => n.remove());
        // Audit S4 (défense en profondeur, en plus du serveur) : neutralise
        // les URLs javascript:/data:/vbscript: et les handlers on* résiduels —
        // une source scrapée compromise ne doit pas pouvoir exécuter du JS
        // via un lien cliqué dans le texte du chapitre.
        el.querySelectorAll('*').forEach(n => {
            for (const at of Array.from(n.attributes)) {
                const name = at.name.toLowerCase();
                if (name.startsWith('on')) { n.removeAttribute(at.name); continue; }
                if (['href', 'src', 'action', 'formaction', 'xlink:href'].includes(name)) {
                    const v = String(at.value).split('').filter(ch => ch.charCodeAt(0) > 32).join('');
                    if (/^(javascript|data|vbscript):/i.test(v)) n.removeAttribute(at.name);
                }
            }
        });
        // ROM-08 : publicités et notes de la source, retirées avant tout le reste
        // (sommaire, temps restant, recherche et voix ne les voient pas).
        dernierNettoyage = window.MH.nettoyage ? window.MH.nettoyage.appliquer(el, window.MH.nettoyage.reglesPour(API.sources.current, manga.id)).retires : [];
        // ROM-11 : les noms renommés, juste après — tout ce qui suit lit le texte remplacé.
        derniersRemplacements = window.MH.remplacements ? window.MH.remplacements.appliquer(el, window.MH.remplacements.pour(API.sources.current, manga.id)) : 0;
        indexerSections(el);
        window.MHNotesBulle?.armer(el);   // ROM-13 : les appels de note s'ouvrent en bulle
        majTempsRestant();
        armerCitation();   // audit AMEL-44
        surlignerCitations();   // FEA-14
        dessinerBionique();     // ROM-14
    }

    // ── Sommaire du texte (audit AMEL-20) ────────────────────
    // Gutenberg renvoie le LIVRE ENTIER comme un seul « chapitre » (Moby Dick :
    // 19 222 nœuds, id `2701:full`). Le sommaire existe pourtant dans le
    // contenu, sous forme de titres — il n'était simplement pas exploité, si
    // bien qu'un défilement de bout en bout était la seule navigation possible.
    //
    // On ne DÉCOUPE pas le document en chapitres séparés : cela casserait la
    // progression déjà enregistrée (un pourcentage de défilement sur le tout),
    // la recherche du navigateur et la synthèse vocale. On l'INDEXE, ce qui
    // donne la même navigation sans rien invalider.
    let sections = [];

    // Reconnaît un intitulé de chapitre : « CHAPTER 12. », « Chapitre IV — »,
    // « Chapitre 3 : ... ». Volontairement strict — un faux positif place une
    // entrée absurde dans le sommaire, ce qui décrédibilise l'ensemble.
    const RE_CHAPITRE = /^(chapter|chapitre|chap\.)\s+([0-9]{1,4}|[ivxlcdm]{1,7})\b/i;

    function indexerSections(root) {
        sections = [];
        const bouton = document.getElementById('btnNovelToc');
        const masquer = () => { if (bouton) bouton.hidden = true; };

        // 1) Vrais titres, quand la source en fournit (certaines le font).
        let candidats = [...root.querySelectorAll('h1, h2, h3')]
            .filter(h => !h.classList.contains('novel-chap-title'))
            .map(h => ({ el: h, texte: (h.textContent || '').replace(/\s+/g, ' ').trim(),
                niveau: +h.tagName.slice(1) }));

        // 2) Sinon — cas de Gutenberg, qui ne renvoie QUE des <p> et des <br> —
        //    on lit les intitulés dans le texte des paragraphes.
        if (candidats.length < 3) {
            const paras = [...root.querySelectorAll('p')];
            const correspond = (p) => RE_CHAPITRE.test((p.textContent || '').trim());
            // Le livre commence par sa TABLE DES MATIÈRES, qui liste les mêmes
            // intitulés : sans filtre, chaque chapitre apparaîtrait deux fois
            // et le premier lien mènerait au sommaire, pas au texte.
            //
            // Règle retenue : garder la DERNIÈRE occurrence de chaque intitulé.
            // Le sommaire précède toujours le corps du livre, donc la dernière
            // occurrence est le vrai début de chapitre. Une règle plus fine —
            // « un intitulé suivi d'un autre intitulé appartient au sommaire » —
            // a été essayée et laissait passer la DERNIÈRE ligne du sommaire,
            // qui est suivie de prose : le sommaire s'ouvrait alors sur
            // « CHAPTER 135 » en première position.
            // Sans table des matières, chaque intitulé n'apparaît qu'une fois
            // et la règle est sans effet.
            const derniere = new Map();
            paras.forEach(p => {
                if (!correspond(p)) return;
                derniere.set((p.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase(), p);
            });
            candidats = [...derniere.values()]
                .map(p => ({ el: p, texte: (p.textContent || '').replace(/\s+/g, ' ').trim(), niveau: 2 }));
        }

        // Sous 3 entrées, un sommaire n'apporte rien et encombre la barre.
        if (candidats.length < 3) { masquer(); return; }

        candidats.forEach((c, i) => {
            if (!c.texte || c.texte.length > 120) return;
            if (!c.el.id) c.el.id = 'sec-' + i;
            sections.push({ id: c.el.id, texte: c.texte, niveau: c.niveau });
        });
        if (sections.length < 3) { masquer(); return; }
        if (bouton) {
            bouton.hidden = false;
            bouton.title = `Sommaire — ${sections.length} sections`;
            if (bouton.dataset.arme !== '1') {
                bouton.dataset.arme = '1';
                bouton.addEventListener('click', basculerSommaire);
            }
        }
    }

    function basculerSommaire() {
        const ex = document.getElementById('novelToc');
        if (ex) { ex.remove(); return; }
        const pop = document.createElement('div');
        pop.id = 'novelToc';
        pop.className = 'novel-toc-pop';
        pop.innerHTML = `<div class="ns-head"><span>Sommaire · ${sections.length} sections</span>
            <button class="ns-close" id="tocClose" aria-label="Fermer le sommaire">✕</button></div>
            <div class="novel-toc-list">${sections.map(s =>
        `<button class="novel-toc-item lvl${s.niveau}" data-sec="${MH.esc(s.id)}">${MH.esc(s.texte)}</button>`).join('')}</div>`;
        document.body.appendChild(pop);
        pop.querySelector('#tocClose').addEventListener('click', () => pop.remove());
        pop.querySelectorAll('[data-sec]').forEach(b => b.addEventListener('click', () => {
            document.getElementById(b.dataset.sec)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            pop.remove();
        }));
    }

    // ── Table des chapitres avec avancement (ROM-09) ─────────
    //
    // Le sélecteur de chapitre disait les titres, pas où l'on en est. Le
    // panneau latéral montre, pour chaque chapitre, s'il est lu, téléchargé
    // sur cet appareil, annoté — les trois questions qu'on se pose avant de
    // sauter ailleurs dans un roman de plusieurs centaines de chapitres.
    /**
     * @param {{id:string, chapter:any, title?:string}[]} liste
     * @param {Set<string>} lus  @param {Set<string>} telecharges
     * @param {Map<string, number>} annotes  @param {string} courant
     */
    function etatsChapitres(liste, lus, telecharges, annotes, courant) {
        return [...liste].sort((a, b) => (parseFloat(a.chapter) || 0) - (parseFloat(b.chapter) || 0)).map(c => ({
            id: String(c.id),
            titre: c.title || ('Chapitre ' + c.chapter),
            lu: lus.has(String(c.id)),
            dl: telecharges.has(String(c.id)),
            notes: annotes.get(String(c.id)) || 0,
            courant: String(c.id) === String(courant),
        }));
    }
    function fermerTableChapitres() {
        document.getElementById('novelChapitres')?.remove();
        document.getElementById('btnNovelChapitres')?.setAttribute('aria-expanded', 'false');
    }
    async function basculerTableChapitres() {
        if (document.getElementById('novelChapitres')) { fermerTableChapitres(); return; }
        const panneau = document.createElement('aside');
        panneau.id = 'novelChapitres';
        panneau.className = 'novel-chap-panel';
        panneau.setAttribute('aria-label', 'Table des chapitres');
        panneau.innerHTML = MH.html`<div class="ns-head"><span id="ncTitre">Chapitres · ${chapters.length}</span>
            <button class="ns-close" id="ncFermer" aria-label="Fermer la table des chapitres">✕</button></div>
            <div class="novel-chap-list" id="ncListe"><div class="spinner-inline"></div></div>`;
        document.body.appendChild(panneau);
        document.getElementById('btnNovelChapitres')?.setAttribute('aria-expanded', 'true');
        panneau.querySelector('#ncFermer').addEventListener('click', fermerTableChapitres);

        // Les trois sources se lisent en parallèle, et une qui échoue (hors
        // ligne, non connecté) laisse simplement sa marque absente.
        const connecte = window.API?.isLoggedIn?.();
        const [lusR, dlR, notesR] = await Promise.allSettled([
            connecte ? API.me.readChapters() : Promise.resolve({}),
            window.Downloads ? window.Downloads.list() : Promise.resolve([]),
            connecte ? API.me.notes({ manga: manga.id }) : Promise.resolve({ notes: [] }),
        ]);
        if (!panneau.isConnected) return;
        const lus = new Set(((lusR.status === 'fulfilled' && lusR.value && lusR.value[manga.id]) || []).map(x => String(x.chapterId)));
        const telecharges = new Set((dlR.status === 'fulfilled' ? dlR.value : []).filter(d => String(d.mangaId) === String(manga.id)).map(d => String(d.chapterId)));
        const annotes = new Map();
        ((notesR.status === 'fulfilled' && notesR.value && notesR.value.notes) || []).forEach(n => {
            if (n.chapterId) annotes.set(String(n.chapterId), (annotes.get(String(n.chapterId)) || 0) + 1);
        });
        const etats = etatsChapitres(chapters, lus, telecharges, annotes, currentChap.id);
        const nLus = etats.filter(e => e.lu).length;
        panneau.querySelector('#ncTitre').textContent = `Chapitres · ${nLus} lu${nLus > 1 ? 's' : ''} sur ${etats.length}`;
        const liste = panneau.querySelector('#ncListe');
        liste.innerHTML = etats.map(e => MH.html`<a class="novel-chap-item${e.lu ? ' lu' : ''}${e.courant ? ' courant' : ''}"
                href="${chapURL(e.id)}" data-chap="${e.id}"${e.courant ? MH.brut(' aria-current="true"') : ''}>
                <span class="nc-titre">${e.titre}</span>
                <span class="nc-marques">${MH.brut([
                    e.lu ? '<span class="nc-marque" title="Lu" aria-label="lu">✓</span>' : '',
                    e.dl ? '<span class="nc-marque" title="Téléchargé sur cet appareil" aria-label="téléchargé">↓</span>' : '',
                    e.notes ? `<span class="nc-marque" title="${e.notes} note${e.notes > 1 ? 's' : ''}" aria-label="${e.notes} note${e.notes > 1 ? 's' : ''}">✎${e.notes > 1 ? e.notes : ''}</span>` : '',
                ].join(''))}</span></a>`).join('');
        liste.querySelector('.courant')?.scrollIntoView({ block: 'center' });
        (liste.querySelector('.courant') || liste.querySelector('a'))?.focus({ preventScroll: true });
    }

    // ── Temps de lecture restant (audit AMEL-23) ─────────────
    // Le lecteur d'images affiche « ~43 min » ; le lecteur de texte, rien —
    // alors que c'est justement là que la question se pose, sur des chapitres
    // qui peuvent faire un livre entier.
    //
    // 200 mots/minute : moyenne admise pour de la lecture de loisir en prose.
    // On compte les mots UNE fois (le texte ne change pas) et on applique le
    // pourcentage déjà calculé pour la barre de progression.
    const MOTS_PAR_MIN = 200;
    let motsTotal = 0;

    function compterMots(el) {
        const t = (el.textContent || '').trim();
        motsTotal = t ? t.split(/\s+/).length : 0;
    }

    function majTempsRestant() {
        const el = document.getElementById('novelContent');
        if (!el) return;
        if (!motsTotal) compterMots(el);
        const cible = document.getElementById('novelTimeLeft');
        if (!cible || !motsTotal) return;
        const restantPct = Math.max(0, 100 - scrollPct());
        const mins = Math.round((motsTotal * restantPct / 100) / MOTS_PAR_MIN);
        const court = document.getElementById('piedTemps');
        if (court) court.textContent = restantPct <= 2 || mins < 1 ? '' : mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')}`;
        cible.textContent = restantPct <= 2 ? 'terminé'
            : mins < 1 ? '< 1 min restante'
                : mins < 60 ? `~${mins} min restantes`
                    : `~${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} restantes`;
    }

    function renderEnd() {
        const el = document.getElementById('novelEnd');
        if (!el) return;
        const next = neighborChapter(1);
        el.innerHTML = `
        <div class="novel-next-card">
            <div class="novel-next-info">
                <div class="novel-next-label">${next ? 'À suivre' : 'Fin'}</div>
                <div class="novel-next-title">${next
                    ? MH.esc(next.title || ('Chapitre ' + next.chapter))
                    : 'Tu as atteint le dernier chapitre disponible.'}</div>
            </div>
            ${next
                ? `<a class="btn btn-primary" href="${chapURL(next.id)}">Chapitre suivant →</a>`
                : `<a class="btn btn-primary" href="serie.html?id=${encodeURIComponent(manga.id)}&source=${encodeURIComponent(API.sources.current)}">Retour à la fiche</a>`}
        </div>`;
    }

    // ── Progression : % de défilement ──
    let saveTimer = null;
    let readMarked = false;
    // ── Mode « pages » façon liseuse (audit AMEL-21) ─────────
    // Un défilement continu de 19 000 nœuds n'est pas une expérience de lecture
    // longue : on perd la ligne en cours, et la barre de progression est le
    // seul repère.
    //
    // Réalisé avec des COLONNES CSS dans un conteneur à hauteur d'écran, plutôt
    // qu'en redécoupant le texte en pages. C'est ce qui permet à tout le reste
    // de continuer à fonctionner sans y toucher : la recherche du navigateur,
    // la synthèse vocale et le saut depuis le sommaire utilisent
    // `scrollIntoView`, qui opère aussi bien sur l'axe horizontal.
    // Seule la mesure de progression doit changer d'axe — d'où cette fonction.
    function estPagine() {
        return ns.mode === 'pages';
    }
    function conteneurPagine() {
        return document.getElementById('novelContent');
    }
    function scrollPct() {
        if (estPagine()) {
            const c = conteneurPagine();
            if (!c) return 0;
            const max = c.scrollWidth - c.clientWidth;
            return max > 0 ? Math.min(100, Math.round((c.scrollLeft / max) * 100)) : 100;
        }
        const h = document.documentElement;
        const max = h.scrollHeight - h.clientHeight;
        return max > 0 ? Math.min(100, Math.round((h.scrollTop / max) * 100)) : 100;
    }

    // Tourne d'un écran. `scrollBy` sur la largeur visible fait exactement une
    // « page » puisque les colonnes font la largeur du conteneur.
    function tournerPage(sens) {
        const c = conteneurPagine();
        if (!c) return;
        // LEC-19 : sur une liseuse, la page saute d'un coup, avec l'éclair qui efface la précédente.
        const encre = !!window.MH?.encreActive?.();
        c.scrollBy({ left: sens * c.clientWidth, behavior: encre ? 'auto' : 'smooth' });
        if (encre) window.MH.eclairEncre();
    }
    /* ── Redimensionner ne doit pas perdre la page ───────────
     * Ici la position de lecture est un POURCENTAGE : `scrollPct()` le
     * calcule, `positionner()` le restitue, et c'est lui qu'on enregistre
     * dans la progression. Le navigateur, lui, garde un `scrollTop` en
     * PIXELS.
     *
     * Les deux ne survivent pas ensemble à une reflow. Élargir la
     * fenêtre, tourner le téléphone, ou changer la largeur de lecture
     * dans les réglages : le texte se recompose, `scrollHeight` change,
     * le pixel ne bouge pas — et il désigne un autre endroit du livre.
     *
     * Un exemple vaut la démonstration : à 50 % d'un texte de 20 000 px
     * on est à 10 000 px. La colonne se resserre, le texte fait
     * maintenant 30 000 px — on est toujours à 10 000 px, c'est-à-dire
     * à 33 %. On vient de reculer d'un sixième du livre sans rien
     * toucher.
     *
     * En mode pages c'est pire : le conteneur se repagine et le
     * `scrollLeft` en pixels tombe au milieu de nulle part.
     *
     * `chapitre.js` écoute `resize` et `orientationchange` depuis
     * longtemps (et pose même un `ResizeObserver`). Le lecteur de texte
     * n'écoutait rien — c'est l'asymétrie que ce correctif comble.
     *
     * Le principe : on retient le dernier pourcentage CONNU, et après la
     * reflow on le repose. Le drapeau évite la boucle, car repositionner
     * déclenche un `scroll` qui réécrirait le pourcentage qu'on vient
     * tout juste de restaurer.
     */
    let dernierPct = 0;
    let enRepositionnement = false;
    function retenirPct(pct) { if (!enRepositionnement) dernierPct = pct; }

    function surRedimensionnement() {
        // Rien à retenir tant qu'on n'a pas lu : au tout début, `positionner`
        // ramènerait en haut une page qui y est déjà.
        if (dernierPct <= 0) return;
        enRepositionnement = true;
        positionner(dernierPct);
        // Deux images : la reflow peut s'achever après le premier cadre,
        // et une seule tentative retombe alors sur l'ancienne hauteur.
        requestAnimationFrame(() => {
            positionner(dernierPct);
            setTimeout(() => { enRepositionnement = false; }, 120);
        });
    }

    let tempoResize = null;
    function brancherRedimensionnement() {
        const differer = () => {
            clearTimeout(tempoResize);
            // Un redimensionnement à la souris émet des dizaines
            // d'événements : on attend que ça se pose.
            tempoResize = setTimeout(surRedimensionnement, 150);
        };
        window.addEventListener('resize', differer);
        window.addEventListener('orientationchange', differer);
    }

    function bindScrollProgress() {
        brancherRedimensionnement();
        window.MHBarre.effacer({
            zone: document.getElementById('novelWrap'),
            occupe: () => !!document.querySelector('#novelSettings, #novelFind, #novelToc, #novelChapitres, .novel-sel-bar'),
            tourner: (sens) => { if (!estPagine()) return false; tournerPage(sens); return true; },
        });
        // En mode pages, c'est le CONTENEUR qui défile, pas la fenêtre : sans
        // cet écouteur la barre de progression resterait figée à 0 %.
        const c = conteneurPagine();
        if (c && c.dataset.progBound !== '1') {
            c.dataset.progBound = '1';
            c.addEventListener('scroll', () => {
                if (!estPagine()) return;
                const pct = scrollPct();
                retenirPct(pct);
                peindreAvancement(pct);
                majTempsRestant();
                if (pct >= 96 && !readMarked) { readMarked = true; markChapterRead(); }
                clearTimeout(saveTimer);
                saveTimer = setTimeout(() => saveProgress(pct), 600);
            }, { passive: true });
        }
        window.addEventListener('scroll', () => {
            if (estPagine()) return;   // la fenêtre ne défile plus dans ce mode
            const pct = scrollPct();
            retenirPct(pct);
            peindreAvancement(pct);
            majTempsRestant();   // audit AMEL-23
            if (pct >= 96 && !readMarked) { readMarked = true; markChapterRead(); }
            clearTimeout(saveTimer);
            saveTimer = setTimeout(() => saveProgress(pct), 600);
        }, { passive: true });
    }
    async function saveProgress(pct) {
        if (window.MH?.isIncognito?.(manga?.id)) return;   // lecture privée (globale ou série)
        if (!API.isLoggedIn() || !manga || !currentChap) return;
        try {
            await API.me.setProgress(manga.id, {
                chapterId: currentChap.id,
                chapter:   currentChap.chapter,
                page:      Math.max(1, pct),   // % de défilement (1–100)
            });
        } catch (e) { window.MH?.err?.('lecture.js', e); }
    }
    async function restoreScroll() {
        // Audit AMEL-114 : une position explicite dans l'URL prime sur la
        // progression enregistrée — c'est ce qui permet à une ligne
        // d'historique de rouvrir un chapitre ANCIEN là où on l'avait laissé.
        // Ici la « page » est un pourcentage de défilement, pas un numéro.
        const demandee = parseInt(new URLSearchParams(location.search).get('page') || '', 10);
        if (demandee > 2 && demandee < 96) { positionner(demandee); return; }
        if (!API.isLoggedIn()) return;
        try {
            const allProg = await API.me.progress();
            const prog = allProg[manga.id];
            if (prog && prog.chapterId === currentChap.id && prog.page > 2 && prog.page < 96) {
                positionner(prog.page);
            }
        } catch (e) { window.MH?.err?.('lecture.js', e); }
    }

    // Extrait de restoreScroll : les deux chemins (URL, progression) doivent
    // positionner de la MEME facon, sinon ils finiront par diverger.
    function positionner(pct) {
        // On retient AUSSI ici, pas seulement au defilement : une
        // lecture reprise a 60 % puis redimensionnee sans toucher a la
        // molette aurait sinon un dernier pourcentage de zero, et on
        // perdrait la place qu'on venait tout juste de restaurer.
        dernierPct = pct;
        if (estPagine()) {
            // Audit AMEL-21 : en mode pages la position vit sur l'axe
            // horizontal du conteneur. Sans ce cas, reprendre une
            // lecture ramenait au tout debut.
            const c = conteneurPagine();
            if (c) c.scrollLeft = (pct / 100) * (c.scrollWidth - c.clientWidth);
        } else {
            const h = document.documentElement;
            const max = h.scrollHeight - h.clientHeight;
            window.scrollTo({ top: (pct / 100) * max, behavior: 'instant' in window ? 'instant' : 'auto' });
        }
    }
    async function markChapterRead() {
        if (window.MH?.isIncognito?.(manga?.id)) return;   // lecture privée (globale ou série)
        if (!API.isLoggedIn()) return;
        try {
            await API.me.markChapter({
                mangaId: manga.id, chapterId: currentChap.id,
                chapter: currentChap.chapter, read: true,
            });
        } catch (e) { window.MH?.err?.('lecture.js', e); }
    }
    function markUpToHere() {
        // Audit BUG-22 : même défaut que le lecteur d'images — la progression
        // respectait le mode incognito, pas le marquage en masse.
        if (window.MH?.isIncognito?.(manga?.id)) {
            MH.toast?.('Mode incognito : rien n\'a été enregistré');
            return;
        }
        if (!API.isLoggedIn()) { MH.toast?.('Connecte-toi pour suivre ta lecture'); return; }
        const cur = parseFloat(currentChap.chapter);
        const items = chapters
            .filter(c => !isNaN(parseFloat(c.chapter)) && parseFloat(c.chapter) <= cur)
            .map(c => ({ chapterId: c.id, chapter: c.chapter }));
        if (!items.length) return;
        API.me.markChaptersBulk(manga.id, items)
            .then(() => MH.toast?.(`${items.length} chapitre(s) marqué(s) comme lus`))
            .catch(e => MH.toast?.('Erreur : ' + e.message));
    }

    // ── Téléchargement hors-ligne (texte) ──
    function dlIcon(done) {
        return done
            ? '<svg viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M21.8 10A10 10 0 1 1 17 3.3"/><path d="m9 11 3 3L22 4"/></svg>'
            : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>';
    }
    async function wireDownload() {
        const btn = document.getElementById('btnNovelDl');
        if (!btn) return;
        if (!window.Downloads) { btn.style.display = 'none'; return; }
        const has = await window.Downloads.has(currentChap.id);
        const peindre = (fait) => { btn.innerHTML = `${dlIcon(fait)}<span>${fait ? 'Supprimer le téléchargement' : 'Télécharger pour lire hors-ligne'}</span>`; };
        peindre(has);
        btn.onclick = async () => {
            if (await window.Downloads.has(currentChap.id)) {
                await window.Downloads.remove(currentChap.id);
                peindre(false);
                MH.toast?.('Téléchargement supprimé');
                return;
            }
            if (!currentText || !currentText.content) { MH.toast?.('Rien à télécharger'); return; }
            try {
                await window.Downloads.downloadText({
                    mangaId: manga.id, chapterId: currentChap.id,
                    chapterNum: currentChap.chapter, chapterTitle: currentChap.title,
                    mangaTitle: manga.title, cover: manga.cover || manga.coverThumb,
                    source: API.sources.current,
                }, currentText.content);
                peindre(true);
                MH.toast?.('Chapitre disponible hors-ligne');
            } catch (e) { MH.toast?.('Erreur : ' + e.message); }
        };
    }

    // ── Raccourcis clavier ──
    function bindKeyboard() {
        // Les touches du lecteur sont les siennes (voir global.js).
        window.MH?.reserverTouches?.(['n', 'N', 'p', 'P', 's', 'S', 'j', 'J', 'f', 'F', 'c', 'C']);
        window.MHTouches?.reserver('romans');
        document.addEventListener('keydown', e => {
            // Ctrl/Cmd+F reste à nous, et c'est voulu : la recherche du
            // navigateur ne voit pas les colonnes hors écran du mode pages.
            if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) { e.preventDefault(); basculerRecherche(); return; }
            if (MH.toucheIgnoree(e)) return;
            switch (window.MHTouches ? window.MHTouches.canonique(e.key, 'romans') : e.key) {   // UXD-24 : la touche choisie
                // Audit AMEL-21 : en mode pages, les flèches tournent la PAGE.
                // Les faire changer de chapitre y serait déroutant — c'est le
                // geste de lecture le plus courant, et il n'existait pas.
                // `n`/`p` gardent le changement de chapitre dans les deux modes.
                case 'ArrowRight': estPagine() ? tournerPage(1)  : goChapter(1);  break;
                case 'ArrowLeft':  estPagine() ? tournerPage(-1) : goChapter(-1); break;
                case 'PageDown': if (estPagine()) { e.preventDefault(); tournerPage(1); } break;
                case 'PageUp':   if (estPagine()) { e.preventDefault(); tournerPage(-1); } break;
                case 'n': case 'N': goChapter(1); break;
                case 'p': case 'P': goChapter(-1); break;
                case 's': case 'S': toggleSettings(); break;
                case 'j': case 'J': openNotes(); break;
                case 'f': case 'F': e.preventDefault(); basculerRecherche(); break;
                case 'c': case 'C': basculerTableChapitres(); break;
                case 'Escape': fermerReglages(); fermerRecherche(); fermerTableChapitres(); break;
            }
        });
        // LEC-18 : manette et télécommande. En mode pages la croix tourne la
        // page ; en défilement, elle fait défiler d'un écran.
        const pas = d => window.scrollBy({ top: d * window.innerHeight * 0.85, behavior: 'smooth' });
        window.MHManette?.brancher({
            pagePrec: () => (estPagine() ? tournerPage(-1) : pas(-1)),
            pageSuiv: () => (estPagine() ? tournerPage(1) : pas(1)),
            haut: () => (estPagine() ? tournerPage(-1) : pas(-0.5)),
            bas: () => (estPagine() ? tournerPage(1) : pas(0.5)),
            chapPrec: () => goChapter(-1),
            chapSuiv: () => goChapter(1),
            reglages: () => toggleSettings(),
            retour: () => { fermerReglages(); fermerRecherche(); fermerTableChapitres(); },
            defiler: px => { if (!estPagine()) window.scrollBy(0, px); },
        });
    }

    // ── Panneau de réglages typo ──
    let fermerReglages = () => {};
    function toggleSettings() {
        if (document.getElementById('novelSettings')) { fermerReglages(); return; }
        const panel = document.createElement('div');
        panel.id = 'novelSettings';
        panel.className = 'novel-settings-pop';
        const marge = ns.marge || (window.innerWidth <= 600 ? 16 : 20);
        const seg = (key, opts, cur) => `<div class="ns-seg" data-key="${key}">` +
            opts.map(o => `<button data-val="${o.v}" class="${cur == o.v ? 'on' : ''}">${o.l}</button>`).join('') + `</div>`;
        panel.innerHTML = `
            <div class="ns-head"><span>Réglages de lecture</span><button class="ns-close" id="nsClose" aria-label="Fermer les réglages de lecture">✕</button></div>
            <div class="ns-label"><span>Thème</span></div>
            ${seg('theme', [{v:'dark',l:'Sombre'},{v:'black',l:'Noir'},{v:'sepia',l:'Sépia'},{v:'light',l:'Clair'},{v:'contraste',l:'Contraste'},{v:'eink',l:'E-ink'}], ns.theme)}
            <div class="ns-label"><span>Taille du texte</span><span id="nsSizeVal">${ns.size}px</span></div>
            <input type="range" id="nsSize" class="ns-range" min="13" max="26" step="1" value="${ns.size}">
            <div class="ns-label"><span>Interligne</span><span id="nsLhVal">${ns.lh}</span></div>
            <input type="range" id="nsLh" class="ns-range" min="1.4" max="2.4" step="0.05" value="${ns.lh}">
            <div class="ns-label"><span>Largeur de colonne</span><span id="nsWidthVal">${ns.width} caractères</span></div>
            <input type="range" id="nsWidth" class="ns-range" min="45" max="100" step="5" value="${ns.width}">
            <div class="ns-label"><span>Police</span></div>
            ${seg('font', [{v:'serif',l:'Serif'},{v:'sans',l:'Sans'},{v:'mono',l:'Mono'},{v:'aere',l:'Aérée'}].concat(policePerso ? [{v:'perso',l:MH.esc(policePerso)}] : []), ns.font)}
            <div class="ns-polices">
                <button type="button" class="btn btn-secondary btn-sm" id="nsPoliceImporter">${policePerso ? 'Changer de police…' : 'Importer une police…'}</button>
                ${policePerso ? '<button type="button" class="btn btn-secondary btn-sm" id="nsPoliceRetirer">Retirer ma police</button>' : ''}
                <input type="file" id="nsPoliceFichier" accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2" hidden>
            </div>
            <div class="ns-label"><span>Mode de lecture</span></div>
            ${seg('mode', [{v:'scroll',l:'Défilement'},{v:'pages',l:'Pages'}], ns.mode)}
            <div class="ns-label"><span>Nettoyage du texte</span><span id="nsNetVal"></span></div>
            <button type="button" class="btn btn-secondary btn-sm ns-net" id="nsNettoyage">Publicités et notes de la source…</button>
            <button type="button" class="btn btn-secondary btn-sm ns-net" id="nsRemplacer">Remplacements de noms…</button>
            <button type="button" class="btn btn-secondary btn-sm ns-net" id="nsDictionnaires">Dictionnaires hors ligne…</button>`;
        panel.querySelector('[data-key="font"]').previousElementSibling.insertAdjacentHTML('beforebegin', MH.html`<div class="ns-label"><span>Espace entre paragraphes</span><span id="nsParaVal">${Math.round(ns.para * 100)} %</span></div>
            <input type="range" id="nsPara" class="ns-range" min="0" max="3" step="0.25" value="${ns.para}" aria-label="Espace entre paragraphes">
            <div class="ns-label"><span>Marges de l'écran</span><span id="nsMargeVal">${marge}px</span></div>
            <input type="range" id="nsMarge" class="ns-range" min="4" max="60" step="4" value="${marge}" aria-label="Marges de l'écran">
            <div class="ns-label"><span>Alignement</span></div>
            ${MH.brut(seg('justif', [{v:'0',l:'À gauche'},{v:'1',l:'Justifié'}], ns.justif))}
            <div class="ns-label"><span>Couper les mots longs</span></div>
            ${MH.brut(seg('cesure', [{v:'0',l:'Non'},{v:'1',l:'Oui'}], ns.cesure))}
            <div class="ns-label"><span>Règle de lecture</span></div>
            ${MH.brut(seg('regle', [{v:'0',l:'Non'},{v:'1',l:'Oui'}], ns.regle))}
            <div class="ns-label"><span>Lecture bionique</span></div>
            ${MH.brut(highlightDispo() ? seg('bionique', [{v:'0',l:'Non'},{v:'1',l:'Oui'}], ns.bionique) : '<p class="ns-note">Ce navigateur ne sait pas l’afficher.</p>')}`);
        // Chaque thème se montre : son fond, son encre.
        panel.querySelectorAll('[data-key="theme"] button').forEach((b) => {
            b.style.setProperty('--fond', THEMES[b.dataset.val].bg);
            b.style.setProperty('--encre', THEMES[b.dataset.val].fg);
        });
        document.body.appendChild(panel);
        const retirer = () => panel.remove();
        // Le retour d'Android referme la feuille, il ne quitte pas le chapitre.
        fermerReglages = MH.surcouche ? MH.surcouche(retirer) : retirer;

        panel.querySelector('#nsClose').addEventListener('click', () => fermerReglages());
        // ROM-05 : importer sa police (OpenDyslexic, par exemple), gardée sur cet appareil.
        const fichierPolice = panel.querySelector('#nsPoliceFichier');
        panel.querySelector('#nsPoliceImporter').addEventListener('click', () => fichierPolice.click());
        fichierPolice.addEventListener('change', async () => {
            const f = fichierPolice.files && fichierPolice.files[0];
            if (!f) return;
            try {
                await MH.charger('assets/js/polices-perso.js');
                policePerso = await window.MHPolices.importer(f);
                saveSetting('font', 'perso');
                fermerReglages(); toggleSettings();
                MH.toast?.(`Police « ${policePerso} » utilisée`);
            } catch (e) { MH.toast?.(e.message); }
        });
        panel.querySelector('#nsPoliceRetirer')?.addEventListener('click', async () => {
            await window.MHPolices.retirer();
            policePerso = null;
            if (ns.font === 'perso') saveSetting('font', 'serif');
            fermerReglages(); toggleSettings();
            MH.toast?.('Police retirée');
        });
        panel.querySelector('#nsNettoyage').addEventListener('click', () => { fermerReglages(); ouvrirNettoyage(); });
        panel.querySelector('#nsRemplacer').addEventListener('click', () => { fermerReglages(); ouvrirRemplacements(); });
        panel.querySelector('#nsDictionnaires').addEventListener('click', () => { fermerReglages(); ouvrirDictionnaires(); });
        majNettoyage();
        panel.querySelector('#nsSize').addEventListener('input', e => {
            document.getElementById('nsSizeVal').textContent = e.target.value + 'px';
            saveSetting('size', +e.target.value);
        });
        panel.querySelector('#nsLh').addEventListener('input', e => {
            document.getElementById('nsLhVal').textContent = e.target.value;
            saveSetting('lh', +e.target.value);
        });
        panel.querySelector('#nsWidth').addEventListener('input', e => {
            document.getElementById('nsWidthVal').textContent = e.target.value + ' caractères';
            saveSetting('width', +e.target.value);
        });
        panel.querySelector('#nsPara').addEventListener('input', e => {
            document.getElementById('nsParaVal').textContent = Math.round(e.target.value * 100) + ' %';
            saveSetting('para', +e.target.value);
        });
        panel.querySelector('#nsMarge').addEventListener('input', e => {
            document.getElementById('nsMargeVal').textContent = e.target.value + 'px';
            saveSetting('marge', +e.target.value);
        });
        panel.querySelectorAll('.ns-seg').forEach(sg => {
            const key = sg.dataset.key;
            sg.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
                sg.querySelectorAll('button').forEach(x => x.classList.remove('on'));
                b.classList.add('on');
                saveSetting(key, b.dataset.val);
            }));
        });
    }
})();
