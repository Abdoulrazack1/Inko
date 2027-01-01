// profil.js — Page profil dynamique (backend)
(function () {
    'use strict';
    /* ── Star renderer ───────────────────────────────────── */
    window.MH.stars = function (rating) {
        // Cinq étoiles d'un seul tenant : la feuille les dessine, remplies jusqu'à `--part`.
        const n = Math.max(0, Math.min(5, Number(rating) || 0));
        return `<span class="stars" style="--part:${n * 20}%" aria-hidden="true"></span>`;
    };


    let cacheMangas = new Map(); // id → manga details
    // Ce que les modules de cette page lisent ici : eux ne gardent rien de commun.
    const L = {
        get _posProgression() { return _posProgression; }, get _statsPromise() { return _statsPromise; }, get cacheMangas() { return cacheMangas; },
        get fetchStats() { return fetchStats; }, get loadMangas() { return loadMangas; }, get loadMangasMap() { return loadMangasMap; },
        get panne() { return panne; }, get posDe() { return posDe; }, get poserDecor() { return poserDecor; }, get relativeTime() { return relativeTime; },
        get sourceDe() { return sourceDe; }, get supprimerHistorique() { return supprimerHistorique; }, set _statsPromise(v) { _statsPromise = v; },
        set _posProgression(v) { _posProgression = v; },
    };
    const { initHistoryFilters, renderHistoryMini, renderHistorySummary, renderHistoryTimeline } = window.MHProfil.historique(L);

    document.addEventListener('DOMContentLoaded', async () => {
        document.querySelectorAll('.sidebar-nav-icon[data-ico], .btn > span[data-ico]').forEach(e => { e.innerHTML = MH.icon(e.dataset.ico, 16); });
        MH.initPage('profil');

        await (window.API?.ready || Promise.resolve());
        if (!API.isLoggedIn()) {
            redirectGuest();
            return;
        }

        initTabs();
        // Les filtres de l'historique ne dépendent que du balisage : ils
        // étaient câblés APRÈS l'attente ci-dessous, donc une seule des treize
        // sections qui traînait suffisait à les laisser morts. Observé en vrai :
        // un 504 sur un panneau, la frise affichée, et les quatre pastilles
        // inertes. Câblés d'abord.
        initHistoryFilters();
        // Tout le reste aussi : interrupteurs, déconnexion, exports et partage
        // restaient sans effet tant que la source la plus lente n'avait pas répondu.
        initToggles();
        bindDangerActions();
        wireExtraButtons();
        // Lance tout en parallèle, chaque section gère ses propres erreurs.
        await Promise.allSettled([
            renderHeroAndStats(),
            renderFavs(),
            renderHistoryMini(),
            renderHistoryTimeline(),
            renderHeatmap(),
            renderHistorySummary(),
            renderMyReviews(),
            renderBadges(),
            renderGenres(),
            renderLastReview(),
        ]);
    });

    // ── Une section qui n'a pas pu se charger (DS-01) ────────
    // Dix sections tombent ensemble quand le serveur tombe : un seul bandeau
    // porte la cause et le bouton, chaque section dit seulement qu'elle n'est
    // pas chargée. Avant, le profil affichait « Aucune lecture pour l'instant ».
    const enPanne = new Map();    // relance → [élément, contenu d'origine] | null
    function panne(relancer, e, el) {
        window.MH?.err?.('profil.js', e);
        if (!enPanne.has(relancer)) {
            enPanne.set(relancer, el ? [el, el.innerHTML] : null);
            if (el) el.innerHTML = '<p class="profil-pas-charge">Pas chargé</p>';
        }
        const main = document.querySelector('.profil-main');
        if (!main || document.getElementById('profilPanne')) return;
        const bandeau = document.createElement('div');
        bandeau.id = 'profilPanne';
        bandeau.className = 'card';
        main.prepend(bandeau);
        MH.poserEtatErreur(bandeau, e, { densite: 'compact', onRetry: async () => {
            bandeau.remove();
            const relances = [...enPanne];
            enPanne.clear();
            _favSeed = null; _favSources = null;
            for (const [, v] of relances) if (v) v[0].innerHTML = v[1];
            await Promise.allSettled(relances.map(([f]) => f()));
        } });
    }

    function redirectGuest() {
        document.querySelectorAll('.tab-content').forEach(t => t.hidden = true);
        const main = document.querySelector('.profil-main');
        // Audit N1/P4 : message honnête (non connecté ≠ serveur en panne)
        if (main) main.innerHTML = `<div class="card">${MH.guestNotice()}</div>`;
    }

    // ── Helpers ──
    const CACHE_MAX = 300;   // borne le cache (audit DF8 : Map non évincée)

    // Audit BUG-02 / PERF-01 : cette page déclenchait 201 appels
    // /api/sources/<src>/mangas/<id> par affichage — soit 201 SCRAPES du site
    // distant, ~80 s de temps réseau cumulé, et un risque de bannissement d'IP.
    // Or la donnée nécessaire (titre + couverture) est déjà renvoyée par
    // /api/me/favorites, EN UN SEUL APPEL, pour toute la bibliothèque. On amorce
    // donc le cache avec elle et on ne va sur le réseau que pour les œuvres
    // absentes des favoris (historique d'une série retirée, par ex.).
    let _favSeed = null;
    let _favSources = null;      // id → source, dérivée des favoris (voir favSourcesPretes)
    function favSeed() {
        if (!_favSeed) {
            _favSeed = Promise.resolve(API.me.favorites())
                .then(list => {
                    const map = new Map();
                    (list || []).forEach(f => {
                        const id = f.id || f.mangaId;
                        if (!id) return;
                        map.set(id, {
                            id,
                            title:      f.title || id,
                            cover:      f.cover || null,
                            coverThumb: f.cover || null,
                            source:     f.source || null,
                            fromSeed:   true,   // pas de tags : voir loadMangaFull()
                        });
                    });
                    return map;
                })
                .catch(() => { _favSeed = null; return new Map(); });
        }
        return _favSeed;
    }

    async function loadManga(id) {
        if (cacheMangas.has(id)) return cacheMangas.get(id);
        const seed = await favSeed();
        if (seed.has(id)) {
            const m = seed.get(id);
            cacheMangas.set(id, m);
            return m;
        }
        // BUG-01 : `API.mangas.get(id)` sans source interroge la source
        // COURANTE. Mesuré sur cette page après le reste du correctif : 12
        // requêtes sur 35 partaient encore vers `weebcentral` avec un UUID
        // MangaDex ou un slug SushiScan — et le serveur répondait 200 avec une
        // fiche vide, donc rien ne le signalait.
        //
        // On demande donc la fiche À SA SOURCE. Source inconnue = on renonce :
        // l'entrée ne s'affichera pas, ce que les appelants gèrent déjà
        // (`if (!m) return ''`). Afficher l'œuvre d'un autre catalogue sous ce
        // titre serait pire que ne rien afficher.
        return chargerDepuisSaSource(id);
    }

    // Récupère la fiche COMPLÈTE (avec tags) — nécessaire uniquement pour le
    // calcul des genres. Ignore l'amorce, qui n'a pas les tags.
    async function loadMangaFull(id) {
        const c = cacheMangas.get(id);
        if (c && !c.fromSeed) return c;
        return chargerDepuisSaSource(id);
    }

    async function chargerDepuisSaSource(id) {
        await favSourcesPretes();
        const src = sourceDe(id);
        if (!src) return null;
        try {
            const m = await API.mangas.getFrom(src, id);
            if (cacheMangas.size >= CACHE_MAX) cacheMangas.delete(cacheMangas.keys().next().value);
            cacheMangas.set(id, m);
            return m;
        } catch(e) { return null; }
    }

    // Concurrence bornée : l'ancien Promise.all lançait N requêtes d'un coup.
    async function mapLimit(items, limit, fn) {
        const out = new Array(items.length);
        let idx = 0;
        await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (idx < items.length) { const i = idx++; out[i] = await fn(items[i], i); }
        }));
        return out;
    }

    // Renvoie une Map id → œuvre (l'ancien tableau filtré désalignait les
    // index quand une œuvre manquait — les appelants indexaient par position).
    async function loadMangasMap(ids, { full = false } = {}) {
        const uniq = [...new Set(ids.filter(Boolean))];
        const fetcher = full ? loadMangaFull : loadManga;
        const list = await mapLimit(uniq, 4, fetcher);
        const map = new Map();
        uniq.forEach((id, i) => { if (list[i]) map.set(id, list[i]); });
        return map;
    }

    async function loadMangas(ids) {
        const map = await loadMangasMap(ids);
        return ids.map(id => map.get(id)).filter(Boolean);
    }

    // Audit P3 : un seul fetch de /me/stats partagé entre les 5 fonctions de
    // rendu qui tournent en parallèle au chargement (hero, badges, heatmap ×2,
    // résumé historique) — le serveur recalculait heatmap + streak 5 fois.
    let _statsPromise = null;
    function fetchStats() {
        if (!_statsPromise) {
            _statsPromise = API.me.stats();
            // Une erreur ne doit pas empoisonner le cache pour les appels suivants
            _statsPromise.catch(() => { _statsPromise = null; });
        }
        return _statsPromise;
    }

    // ── Tabs ──
    function initTabs() {
        if (window.INKO_AUTONOME && !window.INKO_HUB) document.querySelectorAll('[data-tab="confidentialite"], #tab-confidentialite').forEach((e) => e.remove());   // personne d'autre ne le voit
        const items = document.querySelectorAll('.sidebar-nav-item[data-tab]');
        const tabs  = document.querySelectorAll('.tab-content');
        function activate(id) {
            tabs.forEach(t => t.classList.remove('active'));
            document.getElementById('tab-' + id)?.classList.add('active');
            items.forEach(i => {
                const oui = i.dataset.tab === id;
                i.classList.toggle('active', oui);
                if (oui) i.setAttribute('aria-current', 'page'); else i.removeAttribute('aria-current');
                // Rangée plus large que l'écran : l'onglet ouvert reste en vue.
                if (oui && i.parentElement.scrollWidth > i.parentElement.clientWidth) i.parentElement.scrollTo({ left: i.offsetLeft - 16 });
            });
        }
        // UX-06 : les onglets portaient `href="#"`, un lien sans destination.
        // Ils mènent maintenant à leur panneau (`#tab-…`) : l'adresse se partage, se met en
        // favori, et un rechargement rouvre le même onglet. `replaceState`
        // plutôt qu'une navigation : pas de saut de défilement, pas d'entrée
        // d'historique par clic.
        const existe = (id) => !!document.getElementById('tab-' + id);
        const ouvrir = (id) => {
            activate(id);
            try { history.replaceState(history.state, '', '#tab-' + id); } catch (e) { /* adresse figée */ }
        };
        items.forEach(i => i.addEventListener('click', e => { e.preventDefault(); ouvrir(i.dataset.tab); }));
        document.addEventListener('click', e => {
            const el = e.target.closest('[data-goto]');
            // « Voir toute la collection » vise un onglet qui n'existe pas
            // ici : son vrai lien (la bibliothèque) s'applique.
            if (el && existe(el.dataset.goto)) { e.preventDefault(); ouvrir(el.dataset.goto); }
        });
        const demande = () => decodeURIComponent(location.hash.slice(1)).replace(/^tab-/, '');
        activate(existe(demande()) ? demande() : 'overview');
        // Une adresse collée, ou « précédent », change l'ancre sans recharger.
        window.addEventListener('hashchange', () => { if (existe(demande())) activate(demande()); });
    }

    /** UXD-84 : la dernière lecture fait le décor de l'affiche, et lui donne sa teinte. */
    function poserDecor(m) {
        const decor = document.getElementById('profilDecor');
        if (!decor || !m.cover) return;
        decor.innerHTML = MH.html`<img src="${MH.brut(MH.cover(m.coverThumb || m.cover, m.cover))}" alt="" data-repli="cacher">`.toString();
        window.MHCouleur?.teinter(decor.parentNode, decor.firstChild);
    }

    // ── Hero + Stats ──
    function renderHeroIdentity() {
        const u = API.user;
        if (!u) return;
        const avatarEl = document.querySelector('.profil-avatar');
        const nameEl   = document.querySelector('.profil-name');
        const handleEl = document.querySelector('.profil-handle');
        const sinceEl  = document.querySelector('.profil-since');
        if (avatarEl) poserAvatar(avatarEl, u);
        if (nameEl)   nameEl.textContent   = u.username;
        // Audit P7 : le handle dérivé du pseudo n'était pas unique (deux
        // « John Doe » affichaient le même @john_doe). Suffixe #id = unique.
        if (handleEl) handleEl.textContent = u.local ? 'Profil de cet appareil' : '@' + u.username.toLowerCase().replace(/\s+/g, '_') + (u.id ? '#' + u.id : '');
        document.querySelector('.profil-dot').hidden = !u.createdAt;
        if (sinceEl)  sinceEl.textContent  = u.createdAt ? 'Membre depuis ' + MH.date(u.createdAt, 'moisCourt') : '';
    }

    async function renderHeroAndStats() {
        renderHeroIdentity();
        try {
            const stats = await fetchStats();
            const t = stats.totals || {};
            const heat = stats.heatmap || {};
            const statsEls = document.querySelectorAll('.profil-stat .profil-stat-num');
            MH.chiffre(statsEls[0], t.chapters_read || 0, MH.nombre(t.chapters_read || 0));
            MH.chiffre(statsEls[1], t.series_read || 0, MH.nombre(t.series_read || 0));
            MH.chiffre(statsEls[2], t.favorites || 0, MH.nombre(t.favorites || 0));

            // Niveau : progression douce basée sur les chapitres réellement lus
            const lvl = 1 + Math.floor(Math.sqrt(t.chapters_read || 0));
            const lvlEl = document.getElementById('profilLevel');
            if (lvlEl) lvlEl.textContent = 'Niveau ' + lvl;

            const statCards = document.querySelectorAll('.stat-mini-card');
            if (statCards[0]) MH.chiffre(statCards[0].querySelector('.stat-mini-num'), t.chapters_this_month || 0);
            // ── Temps de lecture : le MESURE quand il existe ──
            //
            // Le lecteur compte le temps par tranches de 30 s, en ne creditant
            // que l'onglet visible. Cette mesure partait jusqu'ici dans le vide
            // — la route serveur n'existait pas — et cette carte affichait
            // `chapitres_lus x 8`.
            //
            // Le libelle disait bien « estime », ce qui etait honnete. Mais
            // montrer une estimation quand on dispose d'un fait ne l'est plus.
            // On bascule donc des qu'il y a quelque chose a montrer, et le
            // libelle suit : « Temps de lecture » sans qualificatif pour du
            // mesure, « estime » tant qu'il n'y a rien.
            if (statCards[1]) {
                const duree = (secondes) => {
                    const mins = Math.round(secondes / 60);
                    return mins < 60 ? mins + ' min'
                        : mins < 60 * 48 ? Math.round(mins / 60) + ' h'
                        : Math.round(mins / 60 / 24) + ' j';
                };
                const num = statCards[1].querySelector('.stat-mini-num');
                const lib = statCards[1].querySelector('.stat-mini-label');
                // L'estimation reste affichee tant que la mesure n'a rien :
                // une carte vide n'apprendrait rien de plus qu'un ordre de
                // grandeur annonce comme tel.
                MH.chiffre(num, null, duree((t.chapters_read || 0) * 8 * 60));
                if (lib) lib.textContent = 'Temps de lecture estimé';
                statCards[1].title = 'Estimation : 8 minutes par chapitre lu.';
                API.me.tempsLecture?.(365).then((r) => {
                    if (!r || !r.mesure || !r.totalSecondes) return;
                    MH.chiffre(num, null, duree(r.totalSecondes));
                    if (lib) lib.textContent = 'Temps de lecture';
                    statCards[1].title = 'Mesuré dans le lecteur, par tranches de 30 secondes,'
                        + ' et seulement quand l’onglet est visible.';
                }).catch(() => { /* mesure indisponible : l'estimation reste */ });
            }
            if (statCards[2]) MH.chiffre(statCards[2].querySelector('.stat-mini-num'), stats.streak?.current || 0);
            if (statCards[3]) MH.chiffre(statCards[3].querySelector('.stat-mini-num'), Object.keys(heat).length);

            // Tendance réelle : ce mois vs mois précédent (heatmap)
            const badge = document.getElementById('statTrendBadge');
            if (badge) {
                const now = new Date();
                const ym  = (d) => d.toISOString().slice(0, 7);
                const cur = ym(now);
                const prevD = new Date(now.getFullYear(), now.getMonth() - 1, 15);
                const prev = ym(prevD);
                let nCur = 0, nPrev = 0;
                Object.entries(heat).forEach(([day, n]) => {
                    if (day.startsWith(cur)) nCur += n;
                    else if (day.startsWith(prev)) nPrev += n;
                });
                if (nPrev > 0) {
                    const pct = Math.round(((nCur - nPrev) / nPrev) * 100);
                    badge.textContent = (pct >= 0 ? '+' : '') + pct + '%';
                    badge.className = 'stat-mini-badge ' + (pct >= 0 ? 'green' : 'blue');
                    badge.hidden = false;
                }
            }

            renderWeeklyGoal(heat);
        } catch (e) { panne(renderHeroAndStats, e); }

        // Bouton éditer profil
        const editBtn = document.querySelector('.profil-actions .btn-ghost');
        if (editBtn && !editBtn.dataset.bound) {
            editBtn.dataset.bound = '1';
            editBtn.addEventListener('click', openEditProfile);
        }
    }

    // ── Objectif hebdo (réel : heatmap des 7 derniers jours) ──
    function renderWeeklyGoal(heat) {
        const goal = Math.max(1, MH.objectifHebdo());
        const read = MH.lusSurSeptJours(heat);
        const ring = document.getElementById('goalRingFill');
        const num  = document.getElementById('goalNum');
        const lab  = document.getElementById('goalLabel');
        const sub  = document.getElementById('goalSub');
        const ratio = Math.min(1, read / goal);
        if (ring) ring.style.strokeDashoffset = String(201 * (1 - ratio));
        if (num)  num.textContent = `${read}/${goal}`;
        if (lab) {
            lab.textContent = ratio >= 1 ? 'Objectif atteint !' : ratio >= 0.6 ? 'Excellent rythme !' : ratio > 0 ? 'En bonne voie' : 'C\'est parti ?';
            // `--green` est une couleur de REMPLISSAGE (anneaux, pastilles) ;
            // posée en texte de 11,5 px elle tombe sous le seuil AA. La
            // variante `--green-text` existe pour cet usage (audit A11Y-02).
            // Le défaut ne se voyait qu'objectif ATTEINT, d'où sa découverte
            // tardive : le contrôle a11y ne l'avait jamais rencontré.
            lab.style.color = ratio >= 1 ? 'var(--green-text)' : 'var(--text2)';
        }
        if (sub) sub.textContent = ratio >= 1 ? 'Bien joué cette semaine' : `Plus que ${goal - read} chapitre(s)`;

        const edit = document.getElementById('goalEdit');
        if (edit) edit.innerHTML = MH.icon('crayon', 14);
        if (edit && !edit.dataset.bound) {
            edit.dataset.bound = '1';
            edit.addEventListener('click', async () => {
                const v = await MH.prompt('Objectif de lecture', { message: 'Combien de chapitres par semaine ?', value: String(goal), okText: 'Enregistrer' });
                if (v === null) return;
                const n = parseInt(v, 10);
                if (!n || n < 1) { MH.toast('Valeur invalide'); return; }
                MH.definirObjectifHebdo(n);
                renderWeeklyGoal(heat);
                MH.toast('Objectif mis à jour : ' + n + ' chapitres/semaine');
            });
        }
    }

    // CPT-14 : la photo importée si elle existe, la lettre ou l'emoji sinon
    // (et si la photo ne charge pas).
    function poserAvatar(el, u) {
        const lettre = avatarText(u.avatar, u.username);
        el.classList.toggle('a-photo', !!u.photo);
        if (!u.photo) { el.textContent = lettre; return; }
        const im = document.createElement('img');
        im.alt = '';
        im.src = API.auth.photoDe(u.photo);
        im.addEventListener('error', () => { el.classList.remove('a-photo'); el.textContent = lettre; }, { once: true });
        el.replaceChildren(im);
    }

    function majEntete() {
        const h = document.querySelector('.header-avatar');
        if (h && API.user) poserAvatar(h, API.user);
    }

    // Avatar : emoji préservé tel quel, sinon 2 lettres majuscules
    function avatarText(a, name) {
        a = (a || '').trim();
        if (!a) return ((name || '?')[0] || '?').toUpperCase();
        if (/[^\x00-\x7F]/.test(a)) return a;   // emoji / caractère non-ASCII
        return a.toUpperCase().slice(0, 2);
    }

    // ── Édition du profil (nom + avatar) ──
    function openEditProfile() {
        const u = API.user || {};
        const lettre = u.avatar || (u.username || '?')[0].toUpperCase();
        const f = MH.fenetre(`<form class="mh-modal ep" role="dialog">
                <h2 class="mh-modal-title">Éditer le profil</h2>
                <div class="ep-photo">
                    <span class="ep-avatar" id="epApercu" aria-hidden="true">${u.photo ? `<img src="${MH.esc(API.auth.photoDe(u.photo))}" alt="">` : MH.esc(avatarText(lettre, u.username))}</span>
                    <label class="btn btn-secondary btn-sm"><span>${u.photo ? 'Changer la photo…' : 'Importer une photo…'}</span><input type="file" id="epPhoto" accept="image/jpeg,image/png,image/webp" class="sr-only"></label>
                    ${u.photo ? '<button type="button" class="btn btn-ghost btn-sm" id="epPhotoRetirer">Retirer la photo</button>' : ''}
                </div>
                <label class="ep-ligne"><span>Nom d'utilisateur</span><input id="epName" class="champ" value="${MH.esc(u.username || '')}" maxlength="50" autocomplete="off"></label>
                <label class="ep-ligne"><span>${u.photo ? 'Lettre ou emoji, montré si la photo est retirée' : 'Lettre ou emoji'}</span><input id="epAvatar" class="champ" value="${MH.esc(lettre)}" maxlength="8" autocomplete="off"></label>
                <div class="ep-emojis" role="group" aria-label="Emojis proposés">
                    ${['📚','🦊','🐉','🌸','⚔️','👹','🔥','🌙','⭐','🎴','🐈','🍥','💀','👑','🎧'].map(e => `<button type="button" class="ep-emoji" data-e="${e}" aria-pressed="${e === lettre}">${e}</button>`).join('')}
                </div>
                <div class="mh-modal-actions">
                    <button type="button" class="btn btn-ghost" id="epCancel">Annuler</button>
                    <button class="btn btn-primary" id="epSave">Enregistrer</button>
                </div>
            </form>`);
        const ov = f.boite, champAvatar = ov.querySelector('#epAvatar');
        const montrer = () => {
            if (!API.user?.photo) ov.querySelector('#epApercu').textContent = avatarText(champAvatar.value, ov.querySelector('#epName').value);
            ov.querySelectorAll('.ep-emoji').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.e === champAvatar.value.trim())));
        };
        ov.addEventListener('input', montrer);
        ov.querySelectorAll('.ep-emoji').forEach(b => b.addEventListener('click', () => { champAvatar.value = b.dataset.e; montrer(); }));
        ov.querySelector('#epCancel').addEventListener('click', () => f.fermer());
        // CPT-14 : importer, recadrer, envoyer ; ou revenir à la lettre.
        ov.querySelector('#epPhoto')?.addEventListener('change', async (e) => {
            const fichier = e.target.files && e.target.files[0];
            e.target.value = '';
            if (!fichier) return;
            try {
                if (!window.MHRecadrage) await MH.charger('assets/js/photo-recadrage.js');
                if (!MH.feuille) await MH.charger('assets/js/feuille.js');
            } catch (err) { MH.toast('Recadrage indisponible'); return; }
            f.veil.style.visibility = 'hidden';
            const image = await window.MHRecadrage.ouvrir(fichier);
            f.veil.style.visibility = '';
            if (!image) return;
            try {
                await API.auth.definirPhoto(image);
                renderHeroIdentity(); majEntete();
                MH.toast('Photo de profil enregistrée');
                f.fermer();
            } catch (err) { MH.toastErreur(err); }
        });
        ov.querySelector('#epPhotoRetirer')?.addEventListener('click', async () => {
            try {
                await API.auth.retirerPhoto();
                renderHeroIdentity(); majEntete();
                MH.toast('Photo retirée');
                f.fermer();
            } catch (err) { MH.toastErreur(err); }
        });
        ov.addEventListener('submit', async (e) => {
            e.preventDefault();
            const username = ov.querySelector('#epName').value.trim();
            const avatar   = ov.querySelector('#epAvatar').value.trim();
            if (username.length < 2) { MH.toast('Nom trop court (2 caractères min)'); return; }
            try {
                await API.auth.updateProfile({ username, avatar });
                renderHeroIdentity();
                MH.toast('Profil mis à jour');
                f.fermer();
            } catch (e) { MH.toastErreur(e); }
        });
        ov.querySelector('#epName').focus();
    }

    // ── Mes avis ──
    // Les notes sont sur 10 depuis AMEL-47 (cinq étoiles avec demis). Le
    // profil, lui, était resté sur 5 : `'☆'.repeat(5 - 8)` lève une
    // RangeError, et l'onglet « Mes avis » ne s'affichait plus dès qu'une
    // série avait reçu plus de 5.
    function etoilesSurDix(n) {
        const v = Math.max(0, Math.min(10, Number(n) || 0));
        return `${MH.stars(v / 2)} <span class="note-sur-dix">${v}/10</span>`;
    }
    /** Répartition des notes 1 à 10, moyenne, médiane. */
    function distributionNotes(notes) {
        const valeurs = (notes || []).map(r => Math.round(Number(r.rating))).filter(v => v >= 1 && v <= 10);
        const comptes = Array(10).fill(0);
        valeurs.forEach(v => { comptes[v - 1]++; });
        const tries = [...valeurs].sort((a, b) => a - b);
        const n = tries.length;
        const mediane = !n ? null : (n % 2 ? tries[(n - 1) / 2] : (tries[n / 2 - 1] + tries[n / 2]) / 2);
        const moyenne = n ? Math.round((valeurs.reduce((a, b) => a + b, 0) / n) * 10) / 10 : null;
        const max = Math.max(0, ...comptes);
        return { comptes, total: n, moyenne, mediane, mode: n ? comptes.indexOf(max) + 1 : null };
    }
    function rendreDistribution(d) {
        if (d.total < 2) return '';
        const max = Math.max(...d.comptes);
        const fmt = (x) => String(x).replace('.', ',');
        return `<figure class="notes-distribution" aria-label="Répartition de tes ${d.total} notes : moyenne ${fmt(d.moyenne)} sur 10, médiane ${fmt(d.mediane)}">
            <div class="notes-barres" aria-hidden="true">${d.comptes.map((c, i) => `
                <div class="notes-col" title="${i + 1}/10 : ${c} série${c > 1 ? 's' : ''}">
                    <span class="notes-cnt">${c || ''}</span>
                    <span class="notes-barre${i + 1 === d.mode ? ' mode' : ''}" style="--part:${max ? Math.round((c / max) * 100) : 0}%"></span>
                    <span class="notes-val">${i + 1}</span>
                </div>`).join('')}
            </div>
            <figcaption>${d.total} notes · moyenne <strong>${fmt(d.moyenne)}</strong> · médiane ${fmt(d.mediane)} · la plus donnée : ${d.mode}/10</figcaption>
        </figure>`;
    }

    async function renderMyReviews() {
        const el = document.getElementById('myReviewsList');
        if (!el) return;
        try {
            const ratings = await API.me.myRatings();
            if (!ratings.length) {
                MH.poserEtatVide(el, {
                    titre: 'Aucun avis', densite: 'compact',
                    texte: 'Note une série depuis sa fiche pour la retrouver ici.',
                    actions: [{ libelle: 'Parcourir le catalogue', href: 'catalogue.html' }],
                });
                return;
            }
            const mangas = await loadMangas(ratings.slice(0, 30).map(r => r.mangaId));
            const byId = new Map(mangas.filter(Boolean).map(m => [m.id, m]));
            el.innerHTML = rendreDistribution(distributionNotes(ratings)) + ratings.slice(0, 30).map(r => {
                const m = byId.get(r.mangaId);
                const stars = etoilesSurDix(r.rating);
                return `
                <article class="mon-avis">
                    <a href="serie.html?id=${encodeURIComponent(r.mangaId)}" tabindex="-1" aria-hidden="true"><img src="${MH.cover(m?.coverThumb, m?.cover, MH.placeholderCover(r.mangaId))}" alt="" loading="lazy"></a>
                    <div>
                        <a class="mon-avis-titre" href="serie.html?id=${encodeURIComponent(r.mangaId)}">${MH.esc(m?.title || r.mangaId)}</a>
                        <div class="mon-avis-note">${stars}</div>
                        ${r.review ? `<blockquote>${MH.esc(r.review)}</blockquote>` : ''}
                        ${r.updatedAt ? `<small>${MH.date(r.updatedAt)}</small>` : ''}
                    </div>
                </article>`;
            }).join('');
        } catch (e) {
            // Taxonomie P1.6 : un avis qu'on n'arrive pas à charger n'est pas
            // un avis absent. On le dit, et on offre de rejouer.
            MH.poserEtatErreur(el, e, { onRetry: () => renderMyReviews() });
        }
    }

    // ── Genres préférés (calculés sur les tags des favoris) ──
    async function renderGenres() {
        const el = document.getElementById('genreBars');
        if (!el) return;
        try {
            const favs = await API.me.favorites();
            if (!favs.length) return; // garde le message par défaut
            // Audit P6 : échantillon RÉPARTI sur toute la bibliothèque (60 max,
            // pas les 20 premiers) — les genres reflètent l'ensemble des goûts
            // sans marteler les sources d'un appel par favori pour autant.
            // Audit PERF-01 : c'est le SEUL bloc qui a réellement besoin des tags,
            // donc des fiches complètes (l'amorce via /me/favorites ne les porte
            // pas). L'échantillon descend de 60 à 24 : au-delà, la répartition des
            // genres ne bouge plus, et chaque fiche est un appel sortant vers la
            // source. Concurrence bornée à 4 par loadMangasMap.
            const SAMPLE = 24;
            const step = Math.max(1, Math.ceil(favs.length / SAMPLE));
            const sample = favs.filter((_, i) => i % step === 0).slice(0, SAMPLE);
            const byId = await loadMangasMap(sample.map(f => f.id || f.mangaId), { full: true });
            const mangas = [...byId.values()], counts = {};
            // Les sources nomment les genres en anglais : même table que le catalogue.
            await MH.charger('assets/js/genres.js');
            mangas.filter(Boolean).forEach(m => new Set((m.tags || []).slice(0, 6).map(window.MHGenres.nom)).forEach(t => {
                counts[t] = (counts[t] || 0) + 1;
            }));
            const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 4);
            if (!top.length) return;
            const max = top[0][1];
            el.innerHTML = top.map(([name, n]) => {
                const pct = Math.round((n / max) * 100);
                return `
                <div class="genre-bar-item">
                    <div class="genre-bar-label"><span>${MH.esc(name)}</span><span>${pct}%</span></div>
                    <div class="genre-bar-track"><div class="genre-bar-fill" style="--part:${pct}%"></div></div>
                </div>`;
            }).join('');
        } catch (e) { panne(renderGenres, e, el); }
    }

    // ── Dernier avis (aperçu overview) ──
    async function renderLastReview() {
        const el = document.getElementById('lastReviewBox');
        if (!el) return;
        try {
            const ratings = await API.me.myRatings();
            if (!ratings.length) return; // message par défaut
            const r = ratings[0];
            const m = await loadManga(r.mangaId);
            el.innerHTML = `
                <div class="review-preview-manga">${MH.esc(m?.title || r.mangaId)}</div>
                <div class="mon-avis-note">${etoilesSurDix(r.rating)}</div>
                ${r.review ? `<div class="review-preview-text">«&nbsp;${MH.esc(r.review)}&nbsp;»</div>` : ''}`;
        } catch (e) { panne(renderLastReview, e, el); }
    }

    // ── Badges (succès calculés sur les vraies stats) ──
    async function renderBadges() {
        const el = document.getElementById('badgesGrid');
        if (!el) return;
        try {
            const stats = await fetchStats();
            const BADGES = window.MHSucces.liste(stats, await API.me.favorites().catch(() => []));
            el.innerHTML = String(MH.html`${BADGES.map(b => MH.html`<div class="succes${b.ok ? ' succes-eu' : ''}">
                    <span class="succes-ico" aria-hidden="true">${MH.brut(MH.icon(b.ico, 24))}</span>
                    <div><strong>${b.name}</strong><p>${b.desc}</p>
                        ${b.ok ? MH.html`<p class="succes-etat">Débloqué</p>` : MH.html`<div class="succes-barre" aria-hidden="true"><span style="--part:${Math.round((b.val / b.but) * 100)}%"></span></div><p>${MH.nombre(b.val)} / ${MH.nombre(b.but)}</p>`}</div>
                </div>`)}`);
            const compte = document.getElementById('badgesCompte');
            if (compte) compte.textContent = `${BADGES.filter(b => b.ok).length} sur ${BADGES.length} débloqués`;

            // Mini-aperçu (vue d'ensemble) : les 4 derniers badges débloqués
            const mini = document.getElementById('badgesMini');
            if (mini) {
                const unlocked = BADGES.filter(b => b.ok);
                mini.innerHTML = unlocked.length
                    ? unlocked.slice(-4).map(b => `<div class="badge-item succes-eu" title="${b.desc}"><span class="succes-ico" aria-hidden="true">${MH.icon(b.ico, 24)}</span>${b.name}</div>`).join('')
                    : '<div class="pf-rien">Lis ton premier chapitre pour débloquer un badge !</div>';
            }
        } catch (e) {
            panne(renderBadges, e, el);
            const mini = document.getElementById('badgesMini');
            if (mini) mini.innerHTML = '<p class="profil-pas-charge">Pas chargé</p>';   // réécrit en entier au succès
        }
    }

    // ── Heatmap ──
    async function renderHeatmap() {
        const el = document.getElementById('heatmap');
        if (!el) return;
        try {
            const stats = await fetchStats();
            const buckets = stats.heatmap || {};
            const today = new Date();
            let html = '';
            // 52 semaines entières ; la dernière s'arrête à aujourd'hui.
            const lundi = (today.getDay() + 6) % 7;
            for (let i = 51 * 7 + lundi; i >= 0; i--) {
                const d = new Date(today); d.setDate(d.getDate() - i);
                const key = d.toISOString().slice(0, 10);
                const c = buckets[key] || 0;
                const lvl = c === 0 ? 0 : Math.min(4, Math.ceil(c / 2));
                html += `<div class="heatmap-cell" data-niveau="${lvl}" title="${key} · ${c} chap."></div>`;
            }
            el.innerHTML = html;
        } catch (e) { panne(renderHeatmap, e, el); }

        // History mini heatmap
        const historyEl = document.getElementById('historyHeatmap');
        if (historyEl) {
            try {
                const stats = await fetchStats();
                const buckets = stats.heatmap || {};
                const today = new Date();
                let html = '';
                for (let i = 27; i >= 0; i--) {
                    const d = new Date(today); d.setDate(d.getDate() - i);
                    const key = d.toISOString().slice(0, 10);
                    const c = buckets[key] || 0;
                    const lvl = c === 0 ? 0 : Math.min(4, Math.ceil(c / 2));
                    html += `<div class="history-mini-cell" data-niveau="${lvl}" title="${key} · ${c} chap."></div>`;
                }
                historyEl.innerHTML = html;
            } catch (e) { window.MH?.err?.('profil.js', e); }
        }
    }

    // ── Favoris ──
    async function renderFavs() {
        const el = document.getElementById('favsGrid');
        if (!el) return;
        try {
            const favs = await API.me.favorites();
            el.classList.toggle('favs-grid--vide', !favs.length);
            if (!favs.length) {
                // L'ancien balisage portait un `onclick=` en attribut, que la CSP de
                // l'application installée bloque (DESK-01) : le bouton « + » ne faisait
                // rien là où ça compte. L'action passe par le composant.
                MH.poserEtatVide(el, {
                    titre: 'Aucun favori', densite: 'compact', grille: true,
                    texte: 'Mets une œuvre en favori depuis sa fiche pour la garder sous la main.',
                    actions: [{ libelle: 'Explorer le catalogue', href: 'catalogue.html' }],
                });
                return;
            }
            // Les favoris stockent titre/cover/source : on les affiche directement
            // (correct pour une bibliothèque multi-sources, et plus rapide)
            el.innerHTML = favs.slice(0, 6).map(f => `
                <a href="serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}" class="fav-item">
                    <div class="fav-couv"><img src="${MH.cover(f.cover, MH.placeholderCover(f.mangaId))}" alt="" loading="lazy" data-repli="${MH.placeholderCover(f.mangaId)}"></div>
                    <div class="fav-item-title">${MH.esc(f.title || f.mangaId)}</div>
                </a>
            `).join('')
                // Un `onclick=` en attribut est bloqué par la CSP de l’application
                // installée (DESK-01) : ce « + » ne faisait rien là où ça compte.
                + `<a class="fav-add" href="catalogue.html" aria-label="Ajouter une œuvre">+</a>`;
        } catch (e) { panne(renderFavs, e, el); }
    }

    // (renderLibraryGrid/initLibFilters supprimés — audit N4/F.7 : l'onglet
    //  « Ma bibliothèque » du profil est remplacé par la page bibliotheque.html)

    // ── Toggles + prefs ──
    // Les toggles avec data-privacy sont persistés dans settings.privacy
    // (audit B10).
    async function initToggles() {
        const touches = new Set();
        document.querySelectorAll('.toggle[data-privacy]').forEach(t => {
            t.addEventListener('click', async () => {
                touches.add(t);
                t.classList.toggle('on');
                const isOn = t.classList.contains('on');
                const key = t.dataset.privacy;
                if (key) {
                    try {
                        const cur = (await API.me.settings()) || {};
                        const p = { ...(cur.privacy || {}), [key]: isOn };
                        await API.me.saveSettings({ privacy: p });
                        MH.toast(isOn ? 'Activé' : 'Désactivé');
                    } catch (e) { MH.toastErreur(e); t.classList.toggle('on'); }
                }
            });
        });

        // Charge l'état réel des toggles de confidentialité
        let privacy = {};
        try { privacy = (await API.me.settings())?.privacy || {}; } catch (e) { window.MH?.err?.('profil.js', e); }
        document.querySelectorAll('.toggle[data-privacy]').forEach(t => {
            if (touches.has(t)) return;   // réglé pendant le chargement : c'est ce choix qui vaut
            const key = t.dataset.privacy;
            // Audit AMEL-61 : deux défauts différents. `privateProfile` et
            // `showLibrary` sont des ADDITIONS d'exposition — défaut NON, sans
            // quoi une mise à jour publierait rétroactivement des données que
            // personne n'a accepté de montrer. Les autres reprennent ce qui
            // était déjà public : défaut OUI.
            const defautNon = key === 'privateProfile' || key === 'showLibrary';
            const on = defautNon ? privacy[key] === true : privacy[key] !== false;
            t.classList.toggle('on', on);
        });

        // Audit AMEL-62 : l'aperçu passe par la vraie page publique avec le
        // vrai calcul serveur. Rediriger vers une maquette locale reviendrait
        // à vérifier son reflet dans un miroir qu'on a peint soi-même.
        const apercu = document.getElementById('btnApercuPublic');
        if (apercu) {
            const nom = API.user?.username;
            if (nom) apercu.href = `u.html?u=${encodeURIComponent(nom)}&preview=1`;
            else apercu.setAttribute('aria-disabled', 'true');   // l’apparence vient du système
        }
    }
    // ── Wire tous les boutons restants (edit/share/social/connect) ──
    function wireExtraButtons() {
        // Hero : Partager. (Audit B5 : le bouton « Éditer » est câblé UNIQUEMENT
        // par renderHeroAndStats → openEditProfile — un second handler ici
        // ouvrait un MH.prompt concurrent par-dessus la modale au même clic.)
        // Ce qu'on montre se partage sur le profil public (vitrine.js), qui demande un PC.
        const versPublic = /** @type {HTMLAnchorElement|null} */ (document.getElementById('lienProfilPublic'));
        if (versPublic) Object.assign(versPublic, { hidden: !!API.user?.local, href: `u.html?u=${encodeURIComponent(API.user?.username || '')}` });

        // Le fourre-tout « Fonctionnalité à venir » a été retiré.
        //
        // Il attrapait `.card-link`, `.sort-btn` et `.badges-grid .badge-item`.
        // Les deux premiers sont tous câblés depuis (data-goto pour les liens,
        // `initHistoryFilters` pour le tri) ; il ne restait donc que les
        // badges — qui sont des `<div>` décoratifs. Leur poser un gestionnaire
        // de clic les faisait PASSER POUR des contrôles, puis promettait une
        // fonction inexistante. Deux fautes pour un seul geste.
        //
        // Un badge devient ce qu'il aurait dû être : un raccourci vers l'onglet
        // qui les montre tous, et un élément que les lecteurs d'écran savent
        // nommer. Un `title` sur un `<div>` non focalisable n'est annoncé nulle
        // part.
        document.querySelectorAll('.badges-grid .badge-item').forEach(el => {
            if (el.dataset.wired) return;
            el.dataset.wired = '1';
            const nom = el.getAttribute('title') || 'Badge';
            el.setAttribute('role', 'button');
            el.setAttribute('tabindex', '0');
            el.setAttribute('aria-label', `${nom} — voir tous les badges`);
            const aller = () => document.querySelector('[data-goto="badges"]')?.click();
            el.addEventListener('click', aller);
            el.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aller(); }
            });
        });
    }
    // `initViewToggles` et `initListNav` ont été retirés.
    //
    // Tous deux ne faisaient que déplacer une classe `active`, sans jamais
    // rien relancer — la même forme que les filtres de période de
    // l'historique, qui, eux, mentaient vraiment. Ici la conséquence était
    // différente, et pire à lire :
    //
    //   · `.view-toggle` n'existe dans AUCUN balisage de `profil.html` — le
    //     gestionnaire parcourait une liste vide. Du code qui a l'air de
    //     câbler une bascule grille/liste inexistante ;
    //   · `.list-nav-item` est déjà câblé par `renderListsPanel`, qui appelle
    //     `selectList()` — lequel pose la classe `active` ET affiche la liste.
    //     Le second gestionnaire faisait la moitié du travail du premier, en
    //     double, et laissait croire que la sélection se réduisait à ça.
    //
    // Retirés plutôt que « complétés » : compléter un câblage vers un contrôle
    // qui n'existe pas revient à inventer une fonctionnalité, et dupliquer
    // `selectList` n'apporte rien.

    function bindDangerActions() {
        document.querySelector('.sidebar-nav-danger')?.addEventListener('click', async (e) => {
            e.preventDefault();
            await API.auth.logout();
            MH.toast('Déconnecté');
            setTimeout(() => { window.location.href = 'accueil.html'; }, 500);
        });

        // Audit AMEL-112/113 : ces quatre boutons existaient dans la page sans
        // aucun gestionnaire. On les cliquait, rien ne se passait — pas même
        // un message d'erreur. Un contrôle qui ne fait rien est pire qu'un
        // contrôle absent : il fait croire que l'action a eu lieu.
        const telecharger = async (format) => {
            if (window.INKO_AUTONOME && !window.INKO_HUB) {
                try { await MH.charger('assets/js/exports.js'); await window.MHExports.exporterHistorique(format); } catch (e) { MH.toastErreur(e); }
                return;
            }
            const a = document.createElement('a');
            a.href = API.me.historyExportUrl(format);
            a.download = 'inko-historique.' + format;
            document.body.appendChild(a); a.click(); a.remove();
            MH.toast('Export lancé');
        };
        document.getElementById('btnExportHistCsv')?.addEventListener('click', () => telecharger('csv'));
        document.getElementById('btnExportHistJson')?.addEventListener('click', () => telecharger('json'));

        document.getElementById('btnClearHist30')?.addEventListener('click', async () => {
            if (!await MH.confirm('Effacer les 30 derniers jours de ton historique ?', {
                danger: true, okText: 'Effacer',
                message: 'Ta position de lecture en cours est conservée. Les chapitres marqués lus sur cette période seront oubliés.',
            })) return;
            try {
                const r = await API.me.clearHistory(30);
                MH.toast(`${r.deleted?.readChapters || 0} chapitre(s) retiré(s) de l’historique`);
                renderHistoryTimeline(); renderHistoryMini();
            } catch (e) { MH.toastErreur(e); }
        });
        document.getElementById('btnClearHistAll')?.addEventListener('click', async () => {
            if (!await MH.confirm('Effacer TOUT ton historique de lecture ?', {
                danger: true, okText: 'Tout effacer',
                message: 'Progression, chapitres lus et activité seront perdus. Tes favoris et tes listes restent.',
            })) return;
            try {
                await API.me.clearHistory();
                MH.toast('Historique effacé');
                renderHistoryTimeline(); renderHistoryMini();
            } catch (e) { MH.toastErreur(e); }
        });
    }

    // Audit AMEL-114 : la position exacte n'est connue que pour le chapitre
    // ou l'on s'est arrete — c'est justement celui qu'on veut rouvrir. Pour les
    // autres lignes, aucune page n'est passee et le lecteur ouvre au debut,
    // ce qui est correct : on n'invente pas une position qu'on n'a pas.
    let _posProgression = null;
    function posDe(mangaId, chapterId) {
        const p = _posProgression && _posProgression[mangaId];
        return (p && p.chapterId === chapterId) ? p.page : null;
    }
    // La table `events` ne porte PAS de source : `item.source` etait donc
    // toujours indefini et readerHref retombait sur la source COURANTE. Un
    // roman Gutenberg consulte depuis une session ouverte sur weebcentral
    // ouvrait ainsi le lecteur d'IMAGES — page blanche garantie. La
    // progression et les favoris, eux, connaissent la vraie source.
    // Les favoris sont la source la plus fiable — c'est celle que
    // l'utilisateur a choisie en ajoutant la série. `favSeed()` est une
    // promesse ; on garde sa résolution ici pour pouvoir répondre de façon
    // synchrone, `loadMangasMap` l'ayant déjà attendue.
    // `sourceDe` doit rester SYNCHRONE : elle sert aussi au rendu des gabarits.
    // On remplit donc la table au premier passage par `favSourcesPretes()`,
    // que le chargement attend explicitement — un remplissage « en arrière-plan »
    // marcherait presque toujours, et échouerait sur un réseau lent, là où
    // personne ne le reproduirait.
    async function favSourcesPretes() {
        if (_favSources) return _favSources;
        try {
            const map = await favSeed();
            _favSources = new Map([...map].map(([id, f]) => [id, f.source]).filter(([, s]) => s));
        } catch (e) { _favSources = new Map(); }
        return _favSources;
    }

    function sourceDe(mangaId, secours) {
        return _posProgression?.[mangaId]?.source
            || _favSources?.get(mangaId)
            || cacheMangas.get(mangaId)?.source
            || secours || null;
    }

    // Audit AMEL-112 : retirer UNE série de l'historique. Sans elle, cacher une
    // seule lecture sur une machine partagée imposait de tout effacer.
    async function supprimerHistorique(mangaId, titre, chapterId) {
        const quoi = chapterId ? 'ce chapitre' : `toute la série « ${titre} »`;
        if (!await MH.confirm(`Retirer ${quoi} de ton historique ?`, {
            danger: true, okText: 'Retirer',
            message: 'La série reste dans tes favoris ; seule sa trace de lecture disparaît.',
        })) return false;
        try {
            await API.me.deleteHistoryEntry(mangaId, chapterId);
            MH.toast('Retiré de ton historique');
            return true;
        } catch (e) { MH.toastErreur(e); return false; }
    }

    function relativeTime(ts) {
        if (!ts) return '';
        const diff = (Date.now() - new Date(ts).getTime()) / 1000;
        if (diff < 60)     return "à l'instant";
        if (diff < 3600)   return `il y a ${Math.floor(diff / 60)} min`;
        if (diff < 86400)  return `il y a ${Math.floor(diff / 3600)}h`;
        if (diff < 604800) return `il y a ${Math.floor(diff / 86400)}j`;
        return MH.date(ts);
    }
})();
