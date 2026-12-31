// serie-liste.js — les chapitres d'une fiche : tri, filtre, tomes, marques et téléchargements
window.MHSerie = window.MHSerie || {};
window.MHSerie.liste = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;

    // DS-07 : la source ne sert aucun chapitre. Le dire, et mener ailleurs :
    // la même série est souvent sur une autre source.
    function videChapitres() {
        const boite = document.createElement('div');
        if (L.enFichiers) {
            boite.append(MH.etatVide({ titre: 'Ce livre se télécharge', texte: 'Il ne se lit pas directement ici : ajoute-le à tes fichiers pour l’ouvrir dans Inko.', densite: 'compact', niveau: 3 }));
            return boite;
        }
        boite.append(MH.etatVide({
            titre: 'Aucun chapitre sur cette source',
            texte: L.chapitresAilleurs ? '' : 'Elle ne répond peut-être plus, ou ne publie pas cette série dans ta langue de lecture.',
            densite: 'compact', niveau: 3,
            actions: [
                { libelle: 'Chercher ce titre ailleurs', href: 'recherche.html?q=' + encodeURIComponent(L.manga?.title || '') },
                { libelle: 'Réessayer', onClick: () => L.loadChapters() },
            ],
        }));
        if (!L.chapitresAilleurs) L.secourir(boite, { id: L.manga.id, source: API.sources.current, titre: L.manga.title });
        return boite;
    }

    // ── Équipe de traduction (FIC-03) ──
    // Montré seulement quand la source nomme au moins deux équipes : avec une
    // seule, il n'y a rien à choisir.
    function blocEquipe() {
        const liste = window.MH.equipes.lister(L.chapitresBruts);
        if (liste.length < 2) return '';
        const pref = window.MH.equipes.lire(API.sources.current, L.manga.id) || { equipe: '', masquer: false };
        return MH.html`<select id="chapEquipeChoix" class="chap-sort-btn" title="Équipe de traduction préférée" aria-label="Équipe de traduction préférée">
                <option value="">Toutes les équipes</option>
                ${liste.map((e) => MH.html`<option value="${e.nom}" ${pref.equipe === e.nom && 'selected'}>${e.nom} · ${e.chapitres}</option>`)}
            </select>
            ${pref.equipe ? MH.html`<label class="chap-equipe-seule"><input type="checkbox" id="chapEquipeSeule" ${pref.masquer && 'checked'}> Masquer les autres</label>` : ''}`;
    }
    function brancherEquipe(el) {
        const choix = el.querySelector('#chapEquipeChoix');
        const seule = el.querySelector('#chapEquipeSeule');
        if (!choix) return;
        const changer = () => {
            window.MH.equipes.ecrire(API.sources.current, L.manga.id, { equipe: choix.value, masquer: !!choix.value && !!seule?.checked });
            L.chapters = L.appliquerEquipe();
            L.renderTab('chapitres');
            L.renderSidebar();
            L.updateTabsLabels();
        };
        // La liste est redessinée : le focus revient sur le contrôle touché.
        choix.addEventListener('change', () => { changer(); document.getElementById('chapEquipeChoix')?.focus(); });
        seule?.addEventListener('change', () => { changer(); document.getElementById('chapEquipeSeule')?.focus(); });
    }

    function renderChapterRow(c) {
        const isRead = L.readChapsSet.has(c.id);
        const isBm = window.UserData?.hasBookmark?.(L.manga.id, c.id);
        return `
        <a href="${MH.readerHref(L.manga.id, c.id, API.sources.current)}" data-chap="${MH.esc(c.id)}" class="chapter-row${isRead ? ' chapter-row--read' : ''}${c.id === L.chapSautId ? ' chapter-row--saut' : ''}">
            <div class="chapter-num">${MH.unitLabel(API.sources.current, { short: true })} ${c.chapter}</div>
            <div class="chapter-title-text">${MH.esc(L.titreUtile(c))}</div>
            <div class="chapter-meta">
                <span class="chapter-date" title="${c.publishedAt ? MH.fullDate(c.publishedAt) : ''}">${c.publishedAt ? MH.relTime(c.publishedAt) : ''}</span>
                <span class="chapter-time">${c.pages ? c.pages + ' p.' : ''}</span>
                <span class="chapter-time">${(c.lang || '').toUpperCase()}</span>
                ${c.source ? `<span class="chapter-time chapter-equipe" title="Lu sur une autre source de la série">${MH.esc(MH.sourceName(c.source))}</span>`
        : c.scanlator ? `<span class="chapter-time chapter-equipe" title="Équipe de traduction">${MH.esc(c.scanlator)}</span>` : ''}
                ${window.MH.equipes.versionsDe(c).length > 1 ? `<button type="button" class="chapter-versions" data-versions="${MH.esc(c.id)}" aria-haspopup="menu" aria-label="${window.MH.equipes.versionsDe(c).length} versions" title="Choisir une autre version de ce chapitre">${MH.icon('copy', 12)}${window.MH.equipes.versionsDe(c).length}</button>` : ''}
                <button class="chapter-bm${isBm ? ' on' : ''}" title="${isBm ? 'Retirer le signet' : 'Ajouter un signet'}"
                    data-bm="${MH.esc(c.id)}" data-bmnum="${MH.esc(c.chapter)}" data-bmtitle="${MH.esc(c.title || '')}">${MH.icon('bookmark', 14)}</button>
                <button class="chapter-read-dot ${isRead ? 'is-read' : ''}" title="${isRead ? 'Lu — clic pour marquer non lu' : 'Non lu — clic pour marquer lu'}"
                    data-read="${MH.esc(c.id)}" data-readnum="${MH.esc(c.chapter)}"></button>
            </div>
        </a>`;
    }

    // Handler délégué unique pour les signets de chapitre
    let _bmBound = false;
    function bindBookmarkHandler() {
        if (_bmBound) return; _bmBound = true;
        document.addEventListener('click', (e) => {
            const btn = e.target.closest('.chapter-bm');
            if (!btn) return;
            e.preventDefault(); e.stopPropagation();
            const chapterId = btn.dataset.bm;
            const exists = window.UserData?.hasBookmark?.(L.manga.id, chapterId);
            if (exists) {
                UserData.removeBookmark(L.manga.id, chapterId);
                btn.classList.remove('on'); btn.title = 'Ajouter un signet';
                MH.toast?.('Signet retiré');
            } else {
                UserData.addBookmark({
                    mangaId: L.manga.id, source: API.sources.current,
                    title: L.manga.title, cover: L.manga.cover || L.manga.coverThumb,
                    chapterId, chapterNum: btn.dataset.bmnum, label: btn.dataset.bmtitle,
                });
                btn.classList.add('on'); btn.title = 'Retirer le signet';
                MH.toast?.('Signet ajouté — retrouvé dans ta bibliothèque');
            }
        });
    }

    // FIC-04 : les autres exemplaires du chapitre, à un clic de la rangée.
    let _versionsBound = false;
    function bindVersions() {
        if (_versionsBound) return; _versionsBound = true;
        document.addEventListener('click', async (e) => {
            const b = e.target.closest('.chapter-versions'), c = b && !b.closest('.en-selection') && L.chapitreParId(b.dataset.versions);
            if (!c) return;
            e.preventDefault(); e.stopPropagation();
            const r = b.getBoundingClientRect();
            try { await MH.charger('assets/js/menu-contexte.js'); } catch (err) { MH.err('serie.js', err); return; }
            MH.menuContexte({
                titre: `Chapitre ${c.chapter}`, x: r.left, y: r.bottom + 4, declencheur: b,
                entrees: window.MH.equipes.versionsDe(c).map((v) => ({
                    ico: v.id === c.id ? 'check' : 'book',
                    libelle: [(v.lang || '').toUpperCase(), v.source && MH.sourceName(v.source), v.scanlator || (v.title && v.title !== c.title ? v.title : ''), v.publishedAt ? MH.relTime(v.publishedAt) : ''].filter(Boolean).join(' · ') || 'Autre version',
                    act: () => { window.location.href = MH.readerHref(L.manga.id, v.id, API.sources.current); },
                })),
            });
        });
    }

    // Handler délégué : marquer un chapitre lu / non lu en un clic
    let _readBound = false;
    function bindReadToggle() {
        if (_readBound) return; _readBound = true;
        document.addEventListener('click', async (e) => {
            const btn = e.target.closest('.chapter-read-dot[data-read]');
            if (!btn) return;
            e.preventDefault(); e.stopPropagation();
            if (!API.isLoggedIn()) { MH.toast?.('Connecte-toi pour suivre ta lecture'); return; }
            const chapterId = btn.dataset.read;
            const willRead = !L.readChapsSet.has(chapterId);
            // MAJ optimiste de l'UI
            const chap = L.chapitreParId(chapterId) || { id: chapterId };
            L.marquerLu(chap, willRead);
            btn.classList.toggle('is-read', willRead);
            btn.title = willRead ? 'Lu — clic pour marquer non lu' : 'Non lu — clic pour marquer lu';
            btn.closest('.chapter-row')?.classList.toggle('chapter-row--read', willRead);
            L.renderSidebar();
            try {
                if (!willRead && chap.versions) await API.me.unmarkChaptersBulk(L.manga.id, window.MH.equipes.idsDe(chap));
                else await API.me.markChapter({ mangaId: L.manga.id, chapterId, chapter: btn.dataset.readnum, read: willRead });
            } catch (err) {
                // rollback
                L.marquerLu(chap, !willRead);
                btn.classList.toggle('is-read', !willRead);
                L.renderSidebar();
                MH.toastErreur(err, { quoi: 'Lecture non enregistrée.' });
            }
        });
    }

    // ── CHAPITRES ──
    function renderChapitres(el) {
        bindBookmarkHandler();
        bindReadToggle();
        bindVersions();
        if (!L.chapters.length) {
            el.innerHTML = `
            <div class="chapters-block">
                <div class="chapters-block-header"><h2 class="chapters-block-title">Tous les chapitres</h2></div>
                <div class="chapters-list" id="chapsList">
                </div>
            </div>`;
            if (L.chapitresRecus) el.querySelector('#chapsList').replaceChildren(videChapitres());
            else MH.squelette('chapsList', { n: 8, type: 'rang' });
            return;
        }

        // Repris des preferences (audit AMEL-98). Une valeur inconnue —
        // preference ecrite par une version anterieure — retombe sur 'all'
        // plutot que de filtrer sur rien.
        const filtreEnregistre = window.Storage?.getPref(L.PREF_FILTRE);
        let readFilter = ['all', 'unread', 'read', 'signets', 'telecharges'].includes(filtreEnregistre) ? filtreEnregistre : 'all';
        el.innerHTML = `
        <div class="chapters-block">
            <div class="chapters-block-header">
                <h2 class="chapters-block-title">Chapitres · <span id="chapCount">${L.chapters.length}</span></h2>
                <div class="chapters-controls">
                    <input type="search" id="chapSearch" class="chap-search-input" placeholder="Chercher, ou n° + Entrée" enterkeyhint="go" aria-label="Chercher un chapitre ; un numéro suivi d’Entrée y mène" aria-describedby="chapSautInfo">
                    <button class="chap-sort-btn" id="chapSortBtn" title="Inverser l’ordre">${L.libelleTri()}</button>
                    <button class="chap-sort-btn ic-btn" id="chapSelect" aria-pressed="false" title="Choisir plusieurs chapitres (Maj pour une plage)">${MH.icon('coches', 14)}<span class="chap-mot">Sélectionner</span></button>
                    <!-- Ce qu'on fait de temps en temps : dans un menu, plus en
                         pastilles sur trois rangées. -->
                    <div class="chap-plus" data-pop-wrap>
                        <button class="chap-sort-btn chap-plus-btn" id="chapPlus" aria-haspopup="menu" aria-expanded="false" aria-label="Autres actions sur les chapitres">${MH.icon('points', 16)}</button>
                        <div class="serie-pop serie-pop--right" id="chapPlusMenu" role="menu" aria-label="Autres actions sur les chapitres" hidden>
                            <button class="serie-pop-item" role="menuitem" id="chapCheckNew">Vérifier les chapitres</button>
                            <button class="serie-pop-item" role="menuitem" id="chapMarkAll">Tout marquer comme lu</button>
                            <button class="serie-pop-item" role="menuitem" id="chapDlRange">Télécharger…</button>
                            <button class="serie-pop-item" role="menuitem" id="chapRandom">Un chapitre au hasard</button>
                            <button class="serie-pop-item" role="menuitemcheckbox" id="chapParTome" aria-checked="true" hidden>Ranger par tomes</button>
                        </div>
                    </div>
                </div>
            </div>
            <p class="chap-verif" id="chapVerif" aria-live="polite" hidden></p>
            <p class="chap-verif" id="chapSautInfo" aria-live="polite"></p>
            <div class="chap-filters" id="chapFilters">
                <button class="chap-filter ${readFilter === 'all' ? 'on' : ''}" data-rf="all">Tous</button>
                <button class="chap-filter ${readFilter === 'unread' ? 'on' : ''}" data-rf="unread">Non lus</button>
                <button class="chap-filter ${readFilter === 'read' ? 'on' : ''}" data-rf="read">Lus</button>
                <button class="chap-filter ${readFilter === 'signets' ? 'on' : ''}" data-rf="signets">Avec signet</button>
                <button class="chap-filter ${readFilter === 'telecharges' ? 'on' : ''}" data-rf="telecharges">Téléchargés</button>
                <select id="chapLang" class="chap-sort-btn" title="Langue des chapitres" aria-label="Langue des chapitres">
                    ${[['fr,en','Toutes les langues'],['fr','Français'],['en','Anglais'],['fr,en,ja','+ 日本語']].map(([v,l]) =>
                        `<option value="${v}" ${(window.Storage?.getPref('readingLang')||'fr,en')===v?'selected':''}>${l}</option>`).join('')}
                </select>
                ${MH.html`${blocEquipe()}`}
            </div>
            ${L.noteRelais()}
            <p class="chap-manquants" id="chapManquants" hidden></p>
            <div class="chapters-list" id="chapsList"></div>
            ${L.noteAilleurs()}
        </div>`;

        brancherEquipe(el);
        const menuPlus = el.querySelector('#chapPlusMenu'), menus = L.brancherMenus(el);
        el.querySelector('#chapPlus').addEventListener('click', (e) => { e.stopPropagation(); menus.ouvrir(e.currentTarget, menuPlus); });
        menuPlus.addEventListener('click', () => menus.fermerTout());
        const input   = el.querySelector('#chapSearch');
        const sortBtn = el.querySelector('#chapSortBtn');
        const markAll = el.querySelector('#chapMarkAll');
        const randBtn = el.querySelector('#chapRandom');

        // Langue des chapitres (issue #3) : choisir FR / EN / toutes sur les
        // sources multilingues. Persiste readingLang puis recharge la liste.
        el.querySelector('#chapLang')?.addEventListener('change', (e) => {
            window.Storage?.setPref('readingLang', e.target.value);
            if (API.isLoggedIn()) API.me.saveSettings?.({ readingLang: e.target.value }).catch(() => {});
            MH.toast('Langue : ' + e.target.options[e.target.selectedIndex].text.replace(/^[^\s]+\s/, ''));
            L.chapters = [];
            L.renderTab('chapitres');   // spinner
            L.loadChapters();           // recharge avec la nouvelle langue
        });

        // §15.4-4 : vérification de CETTE série seulement (pas de cooldown côté serveur)
        // FIC-07 : le résultat reste écrit sous l'en-tête, avec sa date, au
        // lieu de passer dans un toast qu'on n'a pas forcément vu.
        const cleVerif = 'inko_verif:' + (L.favSource || API.sources.current || '') + ':' + L.manga.id;
        const peindreVerif = () => {
            const p = el.querySelector('#chapVerif');
            if (!p) return;
            let local = null;
            try { local = JSON.parse(localStorage.getItem(cleVerif) || 'null'); } catch (e) { local = null; }
            const l = L.ligneVerif(L.favCheckedAt, local);
            p.hidden = !l;
            if (!l) return;
            p.textContent = l.texte;
            p.classList.toggle('ko', l.ko);
            p.title = MH.fullDate ? MH.fullDate(l.at) : '';
        };
        peindreVerif();
        el.querySelector('#chapCheckNew')?.addEventListener('click', async (e) => {
            if (!API.isLoggedIn()) { MH.toast('Connecte-toi pour vérifier tes séries'); return; }
            const b = e.currentTarget; b.disabled = true;
            // Le menu s'est refermé : l'attente se lit là où viendra le résultat.
            const p = el.querySelector('#chapVerif');
            p.hidden = false; p.classList.remove('ko'); p.textContent = 'Vérification…';
            let resultat = null;
            try {
                const d = await API.me.updates({ manga: L.manga.id, lang: window.Storage?.getPref('readingLang') || 'fr,en' });
                const u = (d.updates || [])[0];
                const f = (d.failures || [])[0];
                if (f) resultat = { ko: true, texte: 'échec : ' + (f.error || 'source en échec') };
                else if (u?.hasNew) resultat = { ko: false, texte: `nouveau chapitre, dernier : Ch. ${u.latest?.chapter}` };
                else if (u) resultat = { ko: false, texte: u.unreadCount > 0 ? `${u.unreadCount} chapitre(s) non lu(s)` : 'série à jour' };
                else MH.toast('Ajoute la série en favori pour la suivre');
            } catch (err) {
                resultat = { ko: true, texte: 'échec : ' + (err.network ? 'pas de réseau' : (err.data && err.data.error) || err.message) };
            }
            finally { b.disabled = false; }
            if (!resultat) { peindreVerif(); return; }
            const majuscule = resultat.texte.charAt(0).toUpperCase() + resultat.texte.slice(1);
            MH.toast(resultat.ko ? ['Vérification impossible.', resultat.texte.replace(/^échec : (.)/, (m, l) => l.toUpperCase())] : majuscule);
            if (!resultat.ko) L.favCheckedAt = new Date().toISOString();
            try { localStorage.setItem(cleVerif, JSON.stringify({ at: Date.now(), ...resultat })); } catch (er) { /* stockage plein */ }
            peindreVerif();
        });
        const list    = el.querySelector('#chapsList');
        const countEl = el.querySelector('#chapCount');

        el.querySelector('#chapDlRange')?.addEventListener('click', L.telechargerPlage);

        el.querySelectorAll('.chap-filter').forEach(b => b.addEventListener('click', () => {
            readFilter = b.dataset.rf;
            window.Storage?.setPref(L.PREF_FILTRE, readFilter);   // audit AMEL-98
            el.querySelectorAll('.chap-filter').forEach(x => x.classList.toggle('on', x === b));
            render();
        }));

        if (randBtn) randBtn.addEventListener('click', () => {
            if (!L.chapters.length) return;
            const c = L.chapters[Math.floor(Math.random() * L.chapters.length)];
            window.location.href = MH.readerHref(L.manga.id, c.id, API.sources.current);
        });

        if (markAll) markAll.addEventListener('click', () => marquerLot(L.chapters, true).catch(() => {}));

        const VIDES = { unread: 'Tout est lu', read: 'Aucun chapitre lu', signets: 'Aucun signet dans cette série', telecharges: 'Aucun chapitre téléchargé sur cet appareil' };
        // L'appareil répond après le premier affichage : la liste n'attend pas.
        let telecharges = new Set();
        window.Downloads?.list?.().then(l => {
            telecharges = new Set(l.filter(c => c.mangaId === L.manga.id).map(c => c.chapterId));
            if (readFilter === 'telecharges') render();
        }).catch(() => {});
        const trous = window.MHChapitres.decrireManquants(L.chapters), ligne = el.querySelector('#chapManquants');
        ligne.hidden = !trous;
        ligne.textContent = trous ? `Absents de cette source : ${trous}` : '';
        // DS-06 : au-delà de 150 chapitres, seules les rangées proches de
        // l'écran existent. Les choix de la sélection vivent dans les
        // données (`affiches`), pas dans les rangées posées.
        let affiches = [], rangees = [];
        const vl = MH.listeVirtuelle?.(list, {
            rendre: rendreRangee,
            hauteur: 43,
            apresRendu: () => { choix?.peindre(); garderFocusSaut(); },
        });
        // FIC-06 : la liste repose ses rangées pendant le défilement qui suit
        // un saut ; la rangée visée garde le focus pendant ce temps.
        let focusSaut = null;
        function garderFocusSaut() {
            if (!focusSaut || Date.now() > focusSaut.jusqua) { focusSaut = null; return; }
            const r = list.querySelector(`[data-chap="${CSS.escape(String(focusSaut.id))}"]`);
            if (r && document.activeElement !== r) r.focus({ preventScroll: true });
        }
        const choix = window.MHChapitres.selection(el, {
            chapitres: () => L.chapters,
            affiches: () => affiches.map(c => String(c.id)),
            telecharger: window.DlFile && !MH.isNovelSource(API.sources.current) ? L.mettreEnFile : null,
            marquer: marquerLot,
        });

        // Marquer lu ou non lu, d'un chapitre à toute la série (AMEL-40, UXD-28).
        async function marquerLot(lot, lu) {
            if (!API.isLoggedIn()) { MH.toast?.('Connecte-toi pour suivre ta lecture'); return; }
            // Seuls les chapitres qui changent vraiment : c'est eux qu'« Annuler » rendra.
            const change = lot.filter(c => L.readChapsSet.has(c.id) !== lu);
            if (!change.length) { MH.toast?.(lu ? 'Ces chapitres étaient déjà lus' : 'Ces chapitres étaient déjà non lus'); return; }
            const poser = async (oui) => {
                const peindre = (v) => {
                    change.forEach(c => L.marquerLu(c, v));
                    L.renderSidebar();
                    // Revenu sur l'onglet entre-temps : la liste d'ici n'est plus à l'écran.
                    if (L.activeTab === 'chapitres') { if (el.contains(list)) render(); else L.renderTab('chapitres'); }
                };
                peindre(oui);
                await L.ecrire(() => (oui
                    ? API.me.markChaptersBulk(L.manga.id, change.map(c => ({ chapterId: c.id, chapter: c.chapter })))
                    : API.me.unmarkChaptersBulk(L.manga.id, change.flatMap(c => window.MH.equipes.idsDe(c)))), () => { MH.fermerAnnulation(); peindre(!oui); });
            };
            const s = change.length > 1 ? 's' : '';
            MH.annuler(`${change.length} chapitre${s} marqué${s} ${lu ? `comme lu${s}` : `non lu${s}`}.`, { surAnnulation: () => poser(!lu) });
            MH.vibrer?.('succes');
            return poser(lu);
        }

        // BIB-16 : rangés par tomes quand la source les donne.
        const tomes = window.MHChapitres.tomesDe(L.chapters), replis = new Map();
        let papier = new Set();
        const parTomeActif = () => window.Storage?.getPref(L.PREF_TOMES) !== '0';
        function rendreRangee(x) {
            return x.entete ? window.MHChapitres.enteteTome(x, { papier, images: L.imagesTomes }) : renderChapterRow(x);
        }
        if (tomes.size) {
            const choixTome = el.querySelector('#chapParTome');
            choixTome.hidden = false;
            choixTome.setAttribute('aria-checked', String(parTomeActif()));
            choixTome.addEventListener('click', () => {
                window.Storage?.setPref(L.PREF_TOMES, parTomeActif() ? '0' : '1');
                choixTome.setAttribute('aria-checked', String(parTomeActif()));
                render();
            });
            list.addEventListener('click', (e) => {
                const b = e.target.closest('[data-tome]');
                if (!b) return;
                const g = rangees.find(x => x.entete && String(x.tome ?? '') === b.dataset.tome);
                if (choix.actif()) { choix.basculerLot(g.chapitres.map(c => String(c.id))); return; }
                replis.set(g.tome, !g.ouvert);
                render();
                list.querySelector(`[data-tome="${CSS.escape(b.dataset.tome)}"]`)?.focus({ preventScroll: true });
            });
            if (API.isLoggedIn()) API.me.tomesSerie(L.manga.id).then((s) => {
                papier = new Set(s.tomes.map(t => t.numero));
                if (papier.size && el.contains(list)) window.MHChapitres.surPlace(list, render);
            }).catch((e) => window.MH?.err?.('serie.js', e));
            // MangaDex a la couverture de chaque tome ; ailleurs, elles arrivent
            // quand on les a demandées dans l'aperçu (le titre part chez MangaDex).
            L.surImagesTomes = () => { if (el.contains(list) && parTomeActif()) window.MHChapitres.surPlace(list, render); };
            if (!L.imagesTomes.size && API.sources.current === 'mangadex') MH.charger('assets/js/serie-couvertures.js')
                .then(() => window.MHCouvertures.images({ manga: L.manga, source: 'mangadex' })).then(L.recevoirImages).catch(() => {});
        }

        function render() {
            const q = L.chapFilter.toLowerCase();
            let filtered = L.chapters.filter(c =>
                !q || String(c.chapter).includes(q) || (c.title || '').toLowerCase().includes(q)
            );
            if (readFilter === 'unread') filtered = filtered.filter(c => !L.readChapsSet.has(c.id));
            else if (readFilter === 'read') filtered = filtered.filter(c => L.readChapsSet.has(c.id));
            else if (readFilter === 'signets') filtered = filtered.filter(c => window.UserData?.hasBookmark?.(L.manga.id, c.id));
            else if (readFilter === 'telecharges') filtered = filtered.filter(c => window.MH.equipes.idsDe(c).some(x => telecharges.has(x)));
            if (L.chapSortAsc) filtered = [...filtered].reverse();
            if (countEl) countEl.textContent = filtered.length;
            // Une recherche rend une liste à plat : on veut le chapitre, pas son tome.
            const range = tomes.size && parTomeActif() && !q;
            const groupes = range ? window.MHChapitres.parTome(filtered, tomes) : [];
            if (range) filtered = groupes.flatMap(g => g.chapitres);
            affiches = filtered;
            const toutLu = groupes.every(g => g.chapitres.every(c => L.readChapsSet.has(c.id)));
            rangees = range ? groupes.flatMap(g => {
                const lus = g.chapitres.filter(c => L.readChapsSet.has(c.id)).length;
                // Un tome fini se replie de lui-même : la liste s'ouvre là où l'on en est.
                const ouvert = replis.get(g.tome) ?? (toutLu || lus < g.chapitres.length || readFilter !== 'all');
                return [{ ...g, entete: true, lus, ouvert }, ...(ouvert ? g.chapitres : [])];
            }) : filtered;
            if (vl) { if (!vl.poser(rangees)) poserVide(); }
            else if (filtered.length) list.innerHTML = rangees.map(rendreRangee).join('');
            else poserVide();
            choix?.peindre();
        }
        // DS-07 : une liste vide dit quoi faire. Sans aucun chapitre, chercher
        // la série ailleurs ; avec un filtre, le retirer.
        function poserVide() {
            if (!L.chapters.length) { list.replaceChildren(videChapitres()); return; }
            list.innerHTML = MH.html`<div class="chapters-empty">${VIDES[readFilter] || 'Aucun chapitre ne correspond à « ' + L.chapFilter + ' »'}
                <div><button type="button" class="btn btn-ghost btn-sm" data-chap-raz>Voir tous les chapitres</button></div></div>`;
            list.querySelector('[data-chap-raz]').addEventListener('click', () => {
                readFilter = 'all'; L.chapFilter = '';
                if (input) input.value = '';
                window.Storage?.setPref(L.PREF_FILTRE, 'all');
                el.querySelectorAll('.chap-filter').forEach(x => x.classList.toggle('on', x.dataset.rf === 'all'));
                render();
            });
        }

        if (input) {
            input.value = L.chapFilter;
            input.addEventListener('input', () => { L.chapFilter = input.value; render(); });
            // FIC-06 : un numéro suivi d'Entrée MÈNE au chapitre, dans la
            // liste entière, au lieu de la filtrer (« 12 » gardait 12, 112,
            // 120…). Le filtre est retiré, la rangée est mise en évidence.
            input.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter') return;
                const saisie = input.value;
                if (window.MHChapitres.indexNumero(L.chapters, saisie) < 0) return;
                e.preventDefault();
                L.chapFilter = ''; input.value = '';
                if (readFilter !== 'all') {
                    readFilter = 'all';
                    el.querySelectorAll('.chap-filter').forEach(x => x.classList.toggle('on', x.dataset.rf === 'all'));
                }
                // La marque vit dans les données : une liste virtualisée
                // repose ses rangées en défilant.
                const visees = L.chapSortAsc ? [...L.chapters].reverse() : L.chapters;
                const c = visees[window.MHChapitres.indexNumero(visees, saisie)];
                L.chapSautId = c ? c.id : null;
                if (c && tomes.size) replis.set(tomes.get(c.id) ?? null, true);
                render();
                const i = rangees.findIndex(x => x.id === L.chapSautId);
                // Deux visées : la première pose des rangées dont la hauteur
                // n'est connue qu'une fois mesurée, ce qui décale la cible ;
                // la seconde, une image plus tard, tombe juste et y met le focus.
                const viser = (focus) => {
                    if (vl && vl.virtuelle) return vl.allerA(i, focus ? { focus: 'premier' } : {});
                    const r = list.children[i];
                    r?.scrollIntoView({ block: 'center' });
                    if (focus) r?.focus?.({ preventScroll: true });
                    return r;
                };
                const visee = L.chapSautId;
                focusSaut = { id: visee, jusqua: Date.now() + 1500 };
                // Un geste de la personne reprend la main tout de suite.
                const lacher = () => { focusSaut = null; };
                setTimeout(() => ['pointerdown', 'keydown', 'wheel', 'touchmove'].forEach(g => window.addEventListener(g, lacher, { once: true, capture: true })), 0);
                viser(false);
                requestAnimationFrame(() => requestAnimationFrame(() => { viser(true); garderFocusSaut(); }));
                // Un défilement encore en route (la page remontée au champ, un
                // bloc qui arrive au-dessus) peut l'emporter : on revise.
                [150, 500, 1200].forEach((t) => setTimeout(() => {
                    if (!focusSaut || focusSaut.id !== visee) return;
                    const r = list.querySelector(`[data-chap="${CSS.escape(String(visee))}"]`)?.getBoundingClientRect();
                    if (!r || r.bottom <= 0 || r.top >= window.innerHeight) viser(true);
                }, t));
                const info = el.querySelector('#chapSautInfo');
                if (info && c) {
                    const exact = parseFloat(c.chapter) === parseFloat(saisie.replace(',', '.'));
                    info.textContent = exact ? `Chapitre ${c.chapter}` : `Pas de chapitre ${saisie.trim()} : le plus proche est le ${c.chapter}`;
                }
            });
        }
        if (sortBtn) {
            sortBtn.addEventListener('click', () => {
                L.chapSortAsc = !L.chapSortAsc;
                window.Storage?.setPref(L.PREF_TRI, L.chapSortAsc ? '1' : '0');
                sortBtn.innerHTML = L.libelleTri();
                render();
            });
        }
        render();
    }

    return { bindBookmarkHandler, bindReadToggle, renderChapitres, renderChapterRow, videChapitres };
};
