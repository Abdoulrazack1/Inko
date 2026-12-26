// profil-historique.js — l’historique de lecture du profil : la liste, son résumé et ses filtres
window.MHProfil = window.MHProfil || {};
window.MHProfil.historique = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;

    // ── Historique mini ──
    async function renderHistoryMini() {
        const el = document.getElementById('historyMini');
        if (!el) return;
        try {
            const progress = await API.me.progress();
            const items = Object.entries(progress)
                .map(([id, p]) => ({ mangaId: id, ...p }))
                .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
                .slice(0, 4);
            if (!items.length) {
                MH.poserEtatVide(el, { titre: 'Aucune lecture en cours', densite: 'compact' });
                document.getElementById('lastReadEmpty')?.style.removeProperty('display');
                return;
            }
            await MH.loadSourceTypes();
            // Récupère chaque œuvre depuis SA source (manga ou roman)
            const settled = await Promise.allSettled(items.map(i => API.mangas.getFrom(i.source, i.mangaId)));
            const mangas = settled.map(r => r.status === 'fulfilled' ? r.value : null);
            // Audit HIST2 : % exact basé sur le nombre réel de pages du chapitre
            // (persisté par le lecteur). Sans donnée (ancienne progression),
            // on n'affiche pas un faux % basé sur « 20 pages » deviné.
            const pctOf = (p) => {
                if (MH.isNovelSource(p.source)) return Math.min(100, p.page || 0);
                if (p.totalPages > 0) return Math.min(100, Math.round((p.page / p.totalPages) * 100));
                return null;   // inconnu : l'appelant masque le pourcentage
            };
            el.innerHTML = items.map((p, i) => {
                const m = mangas[i];
                if (!m) return '';
                return `
                <div class="history-entry">
                    <div class="history-entry-cover"><img src="${MH.cover(m.coverThumb, m.cover, MH.placeholderCover(m.id))}" alt="" loading="lazy" decoding="async"></div>
                    <div class="history-entry-info">
                        <div class="history-entry-title">${MH.esc(m.title)}</div>
                        <div class="history-entry-chap">Chapitre ${MH.chapNum(p.chapter)}</div>
                        <div class="history-entry-time">${L.relativeTime(p.updatedAt)}</div>
                    </div>
                    <a href="${MH.readerHref(m.id, p.chapterId, p.source)}" class="history-entry-status link-orange" aria-label="Reprendre ${MH.esc(m.title)} au chapitre ${MH.chapNum(p.chapter)}">${MH.icon('play', 16)}</a>
                </div>`;
            }).join('');

            // Last read card — vraie progression ou état vide (jamais de démo)
            const lastCard = document.querySelector('.last-read-card');
            const body  = document.getElementById('lastReadBody');
            const empty = document.getElementById('lastReadEmpty');
            const m = items[0] ? mangas[0] : null;
            if (lastCard && m) {
                const pct = pctOf(items[0]);
                // Audit BUG-14 : `|| ''` reposait un src VIDE quand l'œuvre n'a
                // pas de couverture — le navigateur recharge alors la page
                // courante comme image. `MH.cover` retombe sur BLANK_IMG et
                // passe par le proxy comme partout ailleurs (PERF-08) ; c'était
                // le seul endroit du fichier à contourner le helper.
                lastCard.querySelector('.last-read-cover img').src = MH.cover(m.coverThumb, m.cover, MH.placeholderCover(m.id));
                L.poserDecor(m);
                lastCard.querySelector('.last-read-title').textContent = m.title;
                lastCard.querySelector('.last-read-chap').textContent = `Chapitre ${MH.chapNum(items[0].chapter)}`;
                // pct=null : nombre de pages inconnu (ancienne progression) —
                // on affiche la page atteinte plutôt qu'un faux % (audit HIST2)
                lastCard.querySelector('.last-read-fill').style.setProperty('--part', (pct ?? 0) + '%');
                lastCard.querySelector('.last-read-progress span').textContent =
                    pct != null ? pct + '%' : `Page ${items[0].page || 1}`;
                const a = lastCard.querySelector('a.btn-primary');
                if (a) a.href = MH.readerHref(m.id, items[0].chapterId, items[0].source);
                if (body) body.hidden = false;
                if (empty) empty.hidden = true;
            } else {
                if (body) body.hidden = true;
                if (empty) empty.hidden = false;
            }
        } catch (e) {
            L.panne(renderHistoryMini, e, el);
            // « Aucune lecture pour l'instant » serait faux : on n'en sait rien.
            document.getElementById('lastReadEmpty')?.style.setProperty('display', 'none');
        } finally { document.getElementById('lastReadAttente')?.remove(); }
    }

    // ── Timeline ──
    // Audit HIST3 : la frise était tronquée à 30 événements sans « charger
    // plus » — on affiche par tranches et on recharge une fenêtre plus large
    // à la demande (plafond serveur : 500 événements).
    let histShown = 30;
    // Audit P8 : le bouton « ↕ Plus récent en premier » ne triait rien
    // (toast « Fonctionnalité à venir ») — il inverse désormais la frise.
    let histAsc = false;
    // ── Les filtres de l'historique ─────────────────────────
    //
    // L'onglet Historique portait une barre de recherche, trois filtres de
    // période et trois pastilles de filtrage. Rien de tout cela ne filtrait
    // quoi que ce soit :
    //
    //   · les périodes (« Derniers 7 jours », « 30 jours », « Cette année »)
    //     ne faisaient que se passer une classe `active` — le bouton
    //     s'allumait, la liste ne bougeait pas. C'est pire qu'un bouton mort :
    //     il RÉPOND, donc on croit que la liste montre bien sept jours ;
    //   · le champ de recherche n'avait aucun écouteur ;
    //   · les trois pastilles ouvraient un toast « Fonctionnalité à venir ».
    //
    // L'audit des contrôles ne les voyait pas : ils vivent dans un onglet qui
    // n'est pas celui par défaut, donc invisibles au moment de la mesure.
    //
    // Les cinq filtres sont désormais réels. Les données étaient toutes là :
    // la date sur l'événement, le titre et les tags sur l'œuvre, le type via
    // la source, et le moment de la journée dans l'heure de l'événement.
    let histPeriode = 7;        // en jours ; 365 pour « cette année »
    let histTexte   = '';
    let histType    = 'tous';   // 'tous' | 'manga' | 'novel'
    let histGenre   = '';
    let histMoment  = '';       // '' | 'matin' | 'apresmidi' | 'soir' | 'nuit'
    let histSource  = '';       // identifiant de source, '' = toutes
    // Les lectures de la periode courante, gardees pour construire la liste
    // des sources : on ne propose que celles qui ont quelque chose a montrer.
    let _histLues = [];

    /** @type {[string, string, (h: number) => boolean][]} */
    const MOMENTS = [
        ['matin', 'Matin (5 h – 12 h)', (h) => h >= 5 && h < 12],
        ['apresmidi', 'Après-midi (12 h – 18 h)', (h) => h >= 12 && h < 18],
        ['soir', 'Soir (18 h – 23 h)', (h) => h >= 18 && h < 23],
        ['nuit', 'Nuit (23 h – 5 h)', (h) => h >= 23 || h < 5],
    ];
    function momentDe(d) {
        const h = d.getHours();
        return (MOMENTS.find(([, , test]) => test(h)) || [''])[0];
    }

    /** Compare sans casse ni accents, à longueur libre (on ne surligne pas ici). */
    function plierHisto(s) {
        return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    }

    /**
     * Un petit menu attaché à une pastille.
     *
     * Pas de composant générique dans ce projet : trois pastilles ne
     * justifiaient pas d'en inventer un, mais elles justifiaient encore moins
     * de rester décoratives. Fermé au clic dehors et à Échap — un menu qu'on ne
     * peut fermer qu'en re-cliquant sur son ouvreur est un piège au clavier.
     */
    function menuPastille(pastille, options, valeurActive, onChoix) {
        document.querySelectorAll('.histo-menu').forEach((m) => m.remove());
        const menu = document.createElement('div');
        menu.className = 'histo-menu';
        menu.setAttribute('role', 'menu');
        menu.innerHTML = options.map(([val, libelle]) => `
            <button type="button" role="menuitemradio" aria-checked="${val === valeurActive}"
                    class="histo-menu-item${val === valeurActive ? ' on' : ''}"
                    data-val="${MH.esc(val)}">${MH.esc(libelle)}</button>`).join('');
        document.body.appendChild(menu);

        const r = pastille.getBoundingClientRect();
        menu.style.top = `${Math.round(r.bottom + window.scrollY + 6)}px`;
        menu.style.left = `${Math.round(Math.min(r.left + window.scrollX, window.innerWidth - 240))}px`;

        const fermerReel = () => {
            menu.remove();
            document.removeEventListener('click', dehors, true);
            document.removeEventListener('keydown', echap, true);
        };
        // Le bouton retour d'Android ferme le menu au lieu de quitter la page.
        const fermer = window.MH?.surcouche ? MH.surcouche(fermerReel) : fermerReel;
        const dehors = (e) => { if (!menu.contains(e.target) && e.target !== pastille) fermer(); };
        const echap = (e) => { if (e.key === 'Escape') { e.preventDefault(); fermer(); pastille.focus(); } };
        setTimeout(() => {
            document.addEventListener('click', dehors, true);
            document.addEventListener('keydown', echap, true);
        }, 0);

        menu.querySelectorAll('.histo-menu-item').forEach((b) => {
            b.addEventListener('click', () => { fermer(); onChoix(b.dataset.val); });
        });
        // DS-05 : flèches, lettre, Échap et Tab — le clavier commun des menus.
        // Le focus part sur le choix actif, pas sur le premier.
        if (MH.menuClavier) MH.menuClavier(menu, pastille, fermer, { focus: false });
        (menu.querySelector('.histo-menu-item.on') || menu.querySelector('.histo-menu-item'))?.focus();
    }

    /** Les sources réellement présentes dans l'historique, avec leur compte.
     *  Une source sans lecture sur la période n'est pas proposée : un filtre
     *  qui ne peut que vider la liste n'apprend rien. */
    function sourcesDisponibles() {
        const compte = new Map();
        for (const e of _histLues) {
            const s = L.sourceDe(e.mangaId, e.source);
            if (s) compte.set(s, (compte.get(s) || 0) + 1);
        }
        return [...compte.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'))
            .map(([id, n]) => [id, `${MH.sourceName?.(id) || id} · ${n}`]);
    }

    /** Les genres réellement présents dans l'historique, et eux seuls. */
    function genresDisponibles() {
        const compte = new Map();
        for (const m of L.cacheMangas.values()) {
            for (const t of (m?.tags || [])) compte.set(t, (compte.get(t) || 0) + 1);
        }
        return [...compte.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'))
            .slice(0, 24)
            .map(([t]) => [t, t]);
    }

    /** Le libellé d'une pastille reflète son état : sinon on ne sait plus ce qui filtre. */
    function majPastilles() {
        const pills = document.querySelectorAll('.history-filter-pills .tag');
        const libelles = [
            histType === 'tous' ? 'Type de contenu' : (histType === 'novel' ? 'Romans' : 'Mangas'),
            histGenre ? `Genre : ${histGenre}` : 'Genres',
            histMoment ? (MOMENTS.find(([v]) => v === histMoment) || [, 'Moment'])[1] : 'Moment de lecture',
            histSource ? `Source : ${MH.sourceName?.(histSource) || histSource}` : 'Source',
        ];
        pills.forEach((p, i) => {
            if (libelles[i] === undefined) return;
            p.textContent = libelles[i];
            const actif = (i === 0 && histType !== 'tous')
                || (i === 1 && !!histGenre) || (i === 2 && !!histMoment)
                || (i === 3 && !!histSource);
            p.classList.toggle('on', actif);
            p.setAttribute('aria-pressed', String(actif));
        });
    }

    async function renderHistoryTimeline() {
        const el = document.getElementById('historyTimeline');
        if (!el) return;
        try {
            const fetchCount = Math.min(500, Math.max(50, histShown + 20));
            // Audit AMEL-114 : la progression donne la page exacte du chapitre
            // en cours. Chargee ici pour que « Reprendre » y renvoie
            // directement au lieu de rouvrir a la page 1.
            const [events] = await Promise.all([
                API.me.events(fetchCount),
                API.me.progress().then(p => { L._posProgression = p; }).catch(() => {}),
            ]);
            const readEvents = events.filter(e => e.type === 'read');
            if (!readEvents.length) {
                MH.poserEtatVide(el, {
                    titre: 'Aucune activité enregistrée', densite: 'compact',
                    texte: 'Lis un chapitre : il apparaîtra ici.',
                });
                return;
            }

            // ── Les cinq filtres ────────────────────────────
            // Période et moment d'abord : ils ne coûtent rien et réduisent le
            // nombre d'œuvres à charger pour les trois suivants.
            const depuis = Date.now() - histPeriode * 86400000;
            let candidats = readEvents.filter(e => new Date(e.at).getTime() >= depuis);
            _histLues = candidats;
            if (histMoment) candidats = candidats.filter(e => momentDe(new Date(e.at)) === histMoment);

            // Le titre, les tags et le type exigent l'œuvre. `loadMangas` passe
            // par `cacheMangas`, donc un second filtrage ne recharge rien.
            const idsCandidats = [...new Set(candidats.map(e => e.mangaId))].slice(0, 300);
            await L.loadMangas(idsCandidats);

            if (histType !== 'tous') {
                candidats = candidats.filter(e => {
                    const novel = MH.isNovelSource?.(L.sourceDe(e.mangaId, e.source));
                    return histType === 'novel' ? !!novel : !novel;
                });
            }
            if (histGenre) {
                candidats = candidats.filter(e =>
                    (L.cacheMangas.get(e.mangaId)?.tags || []).includes(histGenre));
            }
            // La source ne se lit pas sur l'événement seul : `sourceDe` la
            // cherche dans la progression, les favoris, puis l'œuvre.
            if (histSource) {
                candidats = candidats.filter(e => L.sourceDe(e.mangaId, e.source) === histSource);
            }
            if (histTexte) {
                const q = plierHisto(histTexte);
                candidats = candidats.filter(e => {
                    const m = L.cacheMangas.get(e.mangaId);
                    return plierHisto(`${m?.title || ''} ${e.metadata?.chapter ?? ''}`).includes(q);
                });
            }

            majPastilles();

            // « Rien pour ce filtre » et « rien du tout » sont deux messages
            // différents : le premier se corrige en élargissant, le second non.
            if (!candidats.length) {
                    MH.poserEtatVide(el, {
                        titre: 'Aucune lecture ne correspond à ces filtres',
                        densite: 'compact',
                        actions: [{ libelle: 'Tout afficher', onClick: () => {
                            histPeriode = 365; histTexte = ''; histType = 'tous';
                            histGenre = ''; histMoment = ''; histSource = '';
                            const champ = document.querySelector('.history-search-bar input');
                            if (champ) champ.value = '';
                            document.querySelectorAll('.hqf-btn').forEach((b, i) => b.classList.toggle('active', i === 2));
                            renderHistoryTimeline();
                        } }],
                    });
                return;
            }
            const now = new Date();
            const today = now.toDateString();
            const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
            const yStr = yesterday.toDateString();
            const weekAgo = Date.now() - 7 * 86400000;

            const shown = candidats.slice(0, histShown);
            const groups = { "Aujourd'hui": [], 'Hier': [], 'Cette semaine': [], 'Plus ancien': [] };
            shown.forEach(e => {
                const d = new Date(e.at);
                const ds = d.toDateString();
                if (ds === today) groups["Aujourd'hui"].push(e);
                else if (ds === yStr) groups['Hier'].push(e);
                else if (new Date(e.at).getTime() > weekAgo) groups['Cette semaine'].push(e);
                else groups['Plus ancien'].push(e);
            });

            const allMangaIds = [...new Set(shown.map(e => e.mangaId))];
            const mangas = await L.loadMangas(allMangaIds);
            const mangaMap = new Map(mangas.map(m => [m.id, m]));

            let groupEntries = Object.entries(groups);
            if (histAsc) {
                // « Plus ancien en premier » : groupes ET événements inversés
                groupEntries = groupEntries.reverse();
                groupEntries.forEach(([, items]) => items.reverse());
            }
            el.innerHTML = groupEntries.map(([label, items]) => {
                if (!items.length) return '';
                const itemsHTML = items.map(item => {
                    const m = mangaMap.get(item.mangaId);
                    if (!m) return '';
                    return `
                    <div class="timeline-item">
                        <div class="timeline-time">${new Date(item.at).toLocaleTimeString((typeof MH !== 'undefined' && MH.locale ? MH.locale() : 'fr-FR'), { hour:'2-digit', minute:'2-digit' })}</div>
                        <div class="timeline-cover"><img src="${MH.cover(m.coverThumb, m.cover, MH.placeholderCover(m.id))}" alt="" loading="lazy"></div>
                        <div class="timeline-info">
                            <div class="timeline-manga-name">${MH.esc(m.title)}</div>
                            <div class="timeline-chap">Chapitre ${item.metadata?.chapter || '?'}</div>
                        </div>
                        <a href="${MH.readerHref(m.id, item.chapterId, L.sourceDe(m.id, item.source), L.posDe(m.id, item.chapterId))}" class="timeline-status lu">Reprendre</a>
                        <button type="button" class="timeline-del" title="Retirer de l'historique"
                            aria-label="Retirer « ${MH.esc(m.title || m.id)} » de l'historique"
                            data-del-manga="${MH.esc(m.id)}" data-del-titre="${MH.esc(m.title)}"
                            data-del-chap="${MH.esc(item.chapterId || '')}">${MH.icon('fermer', 14)}</button>
                    </div>`;
                }).join('');
                return `<div class="timeline-group-label">${label}</div>${itemsHTML}`;
            }).join('') || `<div class="pf-rien">Aucune activité récente.</div>`;

            // Audit AMEL-112 : delegation, le contenu etant re-rendu a chaque
            // filtre ou pagination — rattacher N ecouteurs a chaque rendu les
            // accumulerait.
            el.onclick = async (ev) => {
                const b = ev.target.closest('[data-del-manga]');
                if (!b) return;
                ev.preventDefault();
                const ok = await L.supprimerHistorique(b.dataset.delManga, b.dataset.delTitre, b.dataset.delChap || null);
                if (ok) { L._statsPromise = null; renderHistoryTimeline(); renderHistoryMini(); }
            };

            // « Charger plus » tant qu'il reste des événements de lecture
            if (candidats.length > histShown && histShown < 500) {
                el.innerHTML += `<div class="timeline-footer">
                    <button class="btn btn-secondary btn-sm" id="histMore">Charger plus</button></div>`;
                el.querySelector('#histMore')?.addEventListener('click', () => {
                    histShown += 30;
                    renderHistoryTimeline();
                });
            }
        } catch (e) { L.panne(renderHistoryTimeline, e, el); }
    }

    // ── Lists ──
    // Résumé de l'onglet Historique : vraies stats (audit B6/B9 — fini les 42, +18%, One Piece…)
    async function renderHistorySummary() {
        if (!document.getElementById('hsChapters7')) return;
        const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
        try {
            const [stats, events] = await Promise.all([
                L.fetchStats(),      // sans elles, des zéros se liraient comme un fait
                API.me.events(500).catch(() => []),
            ]);
            const t = stats.totals || {};
            const heat = stats.heatmap || {};
            const now = Date.now(), DAY = 86400000;
            // Compte EXACT via la heatmap (DATE(read_at) sur read_chapters), pas les events
            // qui surcomptent (chaque reprise de progression émet un 'read').
            const dayKey = ms => new Date(ms).toISOString().slice(0, 10);
            let chap7 = 0, prev7chap = 0, active = 0;
            for (let i = 0; i < 7; i++)  { const c = heat[dayKey(now - i * DAY)] || 0; chap7 += c; if (c) active++; }
            for (let i = 7; i < 14; i++) { prev7chap += heat[dayKey(now - i * DAY)] || 0; }
            // Séries distinctes lues sur 7 j (via events, en relatif — ok pour un décompte de variété)
            const reads7ev = (events || []).filter(e => e.type === 'read' && now - new Date(e.at).getTime() <= 7 * DAY);

            set('hsChapters7', chap7);
            set('hsChaptersTotal', t.chapters_read ?? '—');
            set('hsSeries7', new Set(reads7ev.map(e => e.mangaId)).size);
            set('hsActiveDays', `${active}/7`);
            set('hsPerDay', (chap7 / 7).toFixed(1).replace('.', ','));
            set('hsChapters30', t.chapters_this_month ?? '—');
            set('hsStreak', (stats.streak?.current || 0) + ' j');

            // Tendance vs semaine précédente (réelle)
            const trendEl = document.getElementById('hsChaptersTrend');
            if (trendEl && (chap7 || prev7chap)) {
                const diff = chap7 - prev7chap;
                trendEl.textContent = diff === 0 ? '= semaine précédente' : `${diff > 0 ? '+' : ''}${diff} vs sem. préc.`;
                trendEl.className = 'hs-stat-trend ' + (diff >= 0 ? 'green' : '');
            }

            // Top séries les plus lues (7 j) — réelles
            const cont = document.getElementById('topSeries7');
            if (cont) {
                const counts = {};
                // Audit B4 : `reads7` n'existait pas (la variable s'appelle
                // reads7ev) — ReferenceError avalée par le catch silencieux,
                // le panneau « Top séries cette semaine » ne s'affichait jamais.
                reads7ev.forEach(e => { if (e.mangaId) counts[e.mangaId] = (counts[e.mangaId] || 0) + 1; });
                const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3);
                if (!top.length) {
                    MH.poserEtatVide(cont, { titre: 'Aucune lecture cette semaine', densite: 'compact' });
                } else {
                    // Audit PERF-01 : indexation par id, pas par position — le
                    // tableau était filtré des valeurs nulles, donc une œuvre
                    // introuvable décalait tous les suivants (mauvaise couverture
                    // en face du mauvais titre).
                    const byId = await L.loadMangasMap(top.map(([id]) => id));
                    cont.innerHTML = top.map(([id, n]) => {
                        const m = byId.get(id) || {};
                        return `<div class="top-series-item">
                            <img src="${MH.cover(m.coverThumb, m.cover)}" alt="" loading="lazy" decoding="async" data-repli="cacher">
                            <div>
                                <div class="top-series-name">${MH.esc(m.title || id)}</div>
                                <div class="top-series-count">${n} chapitre${n > 1 ? 's' : ''} cette semaine</div>
                            </div>
                        </div>`;
                    }).join('');
                }
            }
        } catch (e) { L.panne(renderHistorySummary, e); }
    }

    function initHistoryFilters() {
        // Les périodes FILTRENT, au lieu de se passer une classe.
        // L'ordre des boutons porte le sens : 7 jours, 30 jours, cette année.
        const JOURS = [7, 30, 365];
        document.querySelectorAll('.hqf-btn').forEach((btn, i) => {
            if (btn.dataset.wired) return;
            btn.dataset.wired = '1';
            btn.setAttribute('aria-pressed', String(btn.classList.contains('active')));
            btn.addEventListener('click', () => {
                document.querySelectorAll('.hqf-btn').forEach(b => {
                    b.classList.remove('active');
                    b.setAttribute('aria-pressed', 'false');
                });
                btn.classList.add('active');
                btn.setAttribute('aria-pressed', 'true');
                histPeriode = JOURS[i] ?? 7;
                histShown = 30;   // une nouvelle période repart du début
                renderHistoryTimeline();
            });
        });

        // La recherche : elle n'avait aucun écouteur.
        const champ = document.querySelector('.history-search-bar input');
        if (champ && !champ.dataset.wired) {
            champ.dataset.wired = '1';
            let minuteur = null;
            champ.addEventListener('input', () => {
                clearTimeout(minuteur);
                // Débounce : chaque frappe relance un rendu qui charge des
                // œuvres. 250 ms suffisent à ne pas hacher la saisie.
                minuteur = setTimeout(() => {
                    histTexte = champ.value.trim();
                    histShown = 30;
                    renderHistoryTimeline();
                }, 250);
            });
            champ.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && champ.value) {
                    e.preventDefault();
                    champ.value = '';
                    histTexte = '';
                    renderHistoryTimeline();
                }
            });
        }

        // Les trois pastilles : elles ouvraient un toast « à venir ».
        const pills = [...document.querySelectorAll('.history-filter-pills .tag')];
        const ouvreurs = [
            () => menuPastille(pills[0], [
                ['tous', 'Tout'], ['manga', 'Mangas'], ['novel', 'Romans'],
            ], histType, (v) => { histType = v; histShown = 30; renderHistoryTimeline(); }),
            () => {
                const g = genresDisponibles();
                if (!g.length) { MH.toast?.('Aucun genre connu sur les œuvres affichées'); return; }
                menuPastille(pills[1], [['', 'Tous les genres'], ...g], histGenre,
                    (v) => { histGenre = v; histShown = 30; renderHistoryTimeline(); });
            },
            () => menuPastille(pills[2], [['', 'À toute heure'], ...MOMENTS.map(([v, l]) => [v, l])],
                histMoment, (v) => { histMoment = v; histShown = 30; renderHistoryTimeline(); }),
            () => {
                const s = sourcesDisponibles();
                if (!s.length) { MH.toast?.('Aucune source connue sur cette période'); return; }
                menuPastille(pills[3], [['', 'Toutes les sources'], ...s], histSource,
                    (v) => { histSource = v; histShown = 30; renderHistoryTimeline(); });
            },
        ];
        pills.forEach((p, i) => {
            if (p.dataset.wired || !ouvreurs[i]) return;
            p.dataset.wired = '1';
            p.setAttribute('aria-haspopup', 'menu');
            p.addEventListener('click', ouvreurs[i]);
        });
        majPastilles();
        // Audit P8 : câble le tri de la ligne du temps (avant : toast générique)
        const sortBtn = document.querySelector('.history-timeline-header .sort-btn');
        if (sortBtn && !sortBtn.dataset.wired) {
            sortBtn.dataset.wired = '1';
            sortBtn.addEventListener('click', () => {
                histAsc = !histAsc;
                sortBtn.lastElementChild.textContent = histAsc ? 'Plus ancien en premier' : 'Plus récent en premier';
                renderHistoryTimeline();
            });
        }
    }

    return { initHistoryFilters, renderHistoryMini, renderHistorySummary, renderHistoryTimeline };
};
