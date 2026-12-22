// profil.js — Page profil dynamique (backend)
(function () {
    'use strict';

    let cacheMangas = new Map(); // id → manga details

    document.addEventListener('DOMContentLoaded', async () => {
        document.querySelectorAll('.stat-mini-icon[data-ico]').forEach(e => { e.innerHTML = MH.icon(e.dataset.ico, 18); });
        document.querySelectorAll(':is(.sidebar-nav-icon, .btn > span)[data-ico]').forEach(e => { e.innerHTML = MH.icon(e.dataset.ico, 16); });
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
        initPrefBtns();
        bindDangerActions();
        wireExtraButtons();
        // Lance tout en parallèle, chaque section gère ses propres erreurs.
        await Promise.allSettled([
            renderHeroAndStats(),
            renderFavs(),
            renderHistoryMini(),
            renderHistoryTimeline(),
            renderHeatmap(),
            renderListsPanel(),
            renderHistorySummary(),
            renderMyReviews(),
            renderBadges(),
            renderGenres(),
            renderLastReview(),
            renderConnections(),
            renderMiniCards(),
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

    // ── Cartes de bas de profil : valeurs réelles ──
    async function renderMiniCards() {
        // Audit QUAL-04 : `dl` était utilisé sans jamais être déclaré — la
        // fonction levait donc une ReferenceError dès sa première ligne, et la
        // carte « Téléchargements » du profil restait sur son tiret. Même
        // classe de bug que le `reads7`/`reads7ev` déjà relevé : invisible en
        // lecture, avalée à l'exécution. C'est exactement ce que la règle
        // no-undef, réactivée, attrape.
        const dl = document.getElementById('miniDownloads');
        if (dl) {
            try {
                if (window.Downloads) {
                    const groups = await window.Downloads.byManga();
                    const st = await window.Downloads.storage();
                    const n = groups.reduce((a, g) => a + g.chapters.length, 0);
                    dl.textContent = n ? `${n} chap. · ${(st.usage / 1048576).toFixed(0)} Mo` : 'Aucun';
                } else { dl.textContent = 'Indisponible'; }
            } catch (e) { dl.textContent = 'Aucun'; }
        }
    }

    function redirectGuest() {
        document.querySelectorAll('.tab-content').forEach(t => t.style.display = 'none');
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
        const items = document.querySelectorAll('.sidebar-nav-item[data-tab]');
        const tabs  = document.querySelectorAll('.tab-content');
        function activate(id) {
            tabs.forEach(t => t.classList.remove('active'));
            items.forEach(i => i.classList.remove('active'));
            document.getElementById('tab-' + id)?.classList.add('active');
            document.querySelector(`.sidebar-nav-item[data-tab="${id}"]`)?.classList.add('active');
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
        if (handleEl) handleEl.textContent = '@' + u.username.toLowerCase().replace(/\s+/g, '_') + (u.id && !u.local ? '#' + u.id : '');
        if (sinceEl)  sinceEl.textContent  = u.createdAt
            ? 'Membre depuis ' + MH.date(u.createdAt, 'moisCourt')
            : '';
    }

    async function renderHeroAndStats() {
        renderHeroIdentity();
        try {
            const stats = await fetchStats();
            const t = stats.totals || {};
            const heat = stats.heatmap || {};
            const statsEls = document.querySelectorAll('.profil-stat .profil-stat-num');
            MH.chiffre(statsEls[0], t.chapters_read || 0, MH.fmt(t.chapters_read || 0));
            MH.chiffre(statsEls[1], t.series_read || 0, MH.fmt(t.series_read || 0));
            MH.chiffre(statsEls[2], t.favorites || 0, MH.fmt(t.favorites || 0));

            // Niveau : progression douce basée sur les chapitres réellement lus
            const lvl = 1 + Math.floor(Math.sqrt(t.chapters_read || 0));
            const lvlEl = document.getElementById('profilLevel');
            if (lvlEl) lvlEl.textContent = 'NIVEAU ' + lvl;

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
            if (statCards[2]) MH.chiffre(statCards[2].querySelector('.stat-mini-num'), t.favorites || 0);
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
                    badge.style.display = '';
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
        im.src = (API.base || '/api') + u.photo;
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
        const ov = document.createElement('div');
        ov.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:200;background:rgba(0,0,0,.6);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center';
        ov.innerHTML = `
            <div style="background:var(--bg2);border:1px solid var(--border2);border-radius:var(--radius);padding:24px;width:min(380px,calc(100% - 40px))">
                <div style="font-weight:700;font-size:var(--t-m);margin-bottom:16px">Éditer le profil</div>
                <label style="font-size:var(--t-xs);color:var(--text2)">Nom d'utilisateur</label>
                <input id="epName" class="list-modal-input" style="width:100%;margin:6px 0 14px" value="${MH.esc(u.username || '')}" maxlength="50">
                <div class="ep-photo">
                    <span class="ep-photo-titre">Photo</span>
                    <label class="btn btn-secondary btn-sm"><span>${u.photo ? 'Changer la photo…' : 'Importer une photo…'}</span><input type="file" id="epPhoto" accept="image/jpeg,image/png,image/webp" class="sr-only"></label>
                    ${u.photo ? '<button type="button" class="btn btn-ghost btn-sm" id="epPhotoRetirer">Retirer la photo</button>' : ''}
                </div>
                <label style="font-size:var(--t-xs);color:var(--text2)">Avatar (lettre ou emoji${u.photo ? ', montré si la photo est retirée' : ''})</label>
                <input id="epAvatar" class="list-modal-input" style="width:100%;margin:6px 0 10px" value="${MH.esc(u.avatar || (u.username || '?')[0].toUpperCase())}" maxlength="8">
                <div id="epEmojis" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:18px">
                    ${['📚','🦊','🐉','🌸','⚔️','👹','🔥','🌙','⭐','🎴','🐈','🍥','💀','👑','🎧'].map(e => `<button type="button" class="ep-emoji" data-e="${e}" style="font-size:var(--t-l);width:34px;height:34px;border-radius:9px;border:1px solid var(--border2);background:var(--bg3);cursor:pointer">${e}</button>`).join('')}
                </div>
                <div style="display:flex;gap:8px;justify-content:flex-end">
                    <button class="btn btn-ghost btn-sm" id="epCancel">Annuler</button>
                    <button class="btn btn-primary btn-sm" id="epSave">Enregistrer</button>
                </div>
            </div>`;
        document.body.appendChild(ov);
        ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
        ov.querySelectorAll('.ep-emoji').forEach(b => b.addEventListener('click', () => { ov.querySelector('#epAvatar').value = b.dataset.e; }));
        ov.querySelector('#epCancel').addEventListener('click', () => ov.remove());
        // CPT-14 : importer, recadrer, envoyer ; ou revenir à la lettre.
        ov.querySelector('#epPhoto')?.addEventListener('change', async (e) => {
            const f = e.target.files && e.target.files[0];
            e.target.value = '';
            if (!f) return;
            try {
                if (!window.MHRecadrage) await MH.charger('assets/js/photo-recadrage.js');
                if (!MH.feuille) await MH.charger('assets/js/feuille.js');
            } catch (err) { MH.toast('Recadrage indisponible'); return; }
            ov.style.visibility = 'hidden';
            const image = await window.MHRecadrage.ouvrir(f);
            ov.style.visibility = '';
            if (!image) return;
            try {
                await API.auth.definirPhoto(image);
                renderHeroIdentity(); majEntete();
                MH.toast('Photo de profil enregistrée');
                ov.remove();
            } catch (err) { MH.toastErreur(err); }
        });
        ov.querySelector('#epPhotoRetirer')?.addEventListener('click', async () => {
            try {
                await API.auth.retirerPhoto();
                renderHeroIdentity(); majEntete();
                MH.toast('Photo retirée');
                ov.remove();
            } catch (err) { MH.toastErreur(err); }
        });
        ov.querySelector('#epSave').addEventListener('click', async () => {
            const username = ov.querySelector('#epName').value.trim();
            const avatar   = ov.querySelector('#epAvatar').value.trim();
            if (username.length < 2) { MH.toast('Nom trop court (2 caractères min)'); return; }
            try {
                await API.auth.updateProfile({ username, avatar });
                renderHeroIdentity();
                MH.toast('Profil mis à jour ✓');
                ov.remove();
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
                    <span class="notes-barre${i + 1 === d.mode ? ' mode' : ''}" style="height:${max ? Math.round((c / max) * 100) : 0}%"></span>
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
                <div style="display:flex;gap:12px;padding:12px 0;border-bottom:1px solid var(--border)">
                    <a href="serie.html?id=${encodeURIComponent(r.mangaId)}" style="flex-shrink:0">
                        <img src="${MH.cover(m?.coverThumb, m?.cover)}" alt="" loading="lazy"
                             style="width:44px;height:62px;object-fit:cover;border-radius:6px;background:var(--bg4)">
                    </a>
                    <div style="min-width:0">
                        <a href="serie.html?id=${encodeURIComponent(r.mangaId)}" style="font-weight:600;font-size:var(--t-s);color:var(--text);text-decoration:none">${MH.esc(m?.title || r.mangaId)}</a>
                        <div style="color:var(--amber-text);font-size:var(--t-s);margin:2px 0">${stars}</div>
                        ${r.review ? `<div style="font-size:var(--t-s);color:var(--text2);font-style:italic">« ${MH.esc(r.review)} »</div>` : ''}
                        <div style="font-size:var(--t-xs);color:var(--text3);margin-top:3px">${r.updatedAt ? MH.date(r.updatedAt) : ''}</div>
                    </div>
                </div>`;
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
            const mangas = [...byId.values()];
            const counts = {};
            mangas.filter(Boolean).forEach(m => (m.tags || []).slice(0, 6).forEach(t => {
                counts[t] = (counts[t] || 0) + 1;
            }));
            const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 4);
            if (!top.length) return;
            const colors = ['var(--orange)', 'var(--graph-6)', 'var(--graph-3)', 'var(--graph-2)'];
            const max = top[0][1];
            el.innerHTML = top.map(([name, n], i) => {
                const pct = Math.round((n / max) * 100);
                return `
                <div class="genre-bar-item">
                    <div class="genre-bar-label"><span>${MH.esc(name)}</span><span>${pct}%</span></div>
                    <div class="genre-bar-track"><div class="genre-bar-fill" style="width:${pct}%;background:${colors[i]}"></div></div>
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
                <div style="color:var(--amber-text);font-size:var(--t-s);margin:4px 0">${etoilesSurDix(r.rating)}</div>
                ${r.review ? `<div class="review-preview-text">«&nbsp;${MH.esc(r.review)}&nbsp;»</div>` : ''}`;
        } catch (e) { panne(renderLastReview, e, el); }
    }

    // ── Comptes connectés (composant unifié, actions réelles) ──
    async function renderConnections() {
        const el = document.getElementById('profilConnections');
        if (el && MH.renderConnections) await MH.renderConnections(el);
    }

    // ── Badges (succès calculés sur les vraies stats) ──
    async function renderBadges() {
        const el = document.getElementById('badgesGrid');
        if (!el) return;
        try {
            const stats = await fetchStats();
            const t = stats.totals || {};
            const heat = stats.heatmap || {};
            const activeDays = Object.keys(heat).length;
            const chapters = t.chapters_read || 0;
            const streak = stats.streak?.current || 0;
            const BADGES = [
                { ico: 'book', name: 'Premier pas',      desc: 'Lire son premier chapitre',     ok: chapters >= 1 },
                { ico: 'flame', name: 'Lancé',            desc: '10 chapitres lus',              ok: chapters >= 10 },
                { ico: 'target', name: 'Centurion',        desc: '100 chapitres lus',             ok: chapters >= 100 },
                { ico: 'trophy', name: 'Dévoreur',         desc: '1 000 chapitres lus',           ok: chapters >= 1000 },
                { ico: 'heart', name: 'Coup de cœur',     desc: 'Ajouter un favori',             ok: (t.favorites || 0) >= 1 },
                { ico: 'layers', name: 'Collectionneur',   desc: '10 séries dans la bibliothèque', ok: (t.library || 0) >= 10 },
                { ico: 'star', name: 'Critique',         desc: 'Donner un avis',                ok: (t.ratings || 0) >= 1 },
                { ico: 'calendar', name: 'Régulier',         desc: '7 jours de lecture actifs',     ok: activeDays >= 7 },
                { ico: 'zap', name: 'En feu',           desc: '3 jours d\'affilée',            ok: streak >= 3 },
                { ico: 'moon', name: 'Marathonien',      desc: '30 jours de lecture actifs',    ok: activeDays >= 30 },
            ];
            el.innerHTML = BADGES.map(b => `
                <div class="card" style="padding:14px;text-align:center;${b.ok ? '' : 'opacity:.38;filter:grayscale(.7)'}">
                    <div style="margin-bottom:6px;color:${b.ok ? 'var(--accent)' : 'var(--text3)'}">${MH.icon(b.ico, 28)}</div>
                    <div style="font-weight:700;font-size:var(--t-s)">${b.name}</div>
                    <div style="font-size:var(--t-xs);color:var(--text3);margin-top:3px">${b.desc}</div>
                    <div style="font-size:var(--t-xs);font-weight:700;margin-top:8px;color:${b.ok ? 'var(--green)' : 'var(--text3)'}">${b.ok ? 'DÉBLOQUÉ' : 'VERROUILLÉ'}</div>
                </div>`).join('');

            // Mini-aperçu (vue d'ensemble) : les 4 derniers badges débloqués
            const mini = document.getElementById('badgesMini');
            if (mini) {
                const unlocked = BADGES.filter(b => b.ok);
                mini.innerHTML = unlocked.length
                    ? unlocked.slice(-4).map(b => `<div class="badge-item" title="${b.name} — ${b.desc}" style="color:var(--accent-text, var(--accent))">${MH.icon(b.ico, 24)}</div>`).join('')
                    : '<div style="color:var(--text3);font-size:var(--t-s);padding:6px 0">Lis ton premier chapitre pour débloquer un badge !</div>';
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
            const colors = ['var(--hm0)', 'var(--hm1)', 'var(--hm2)', 'var(--hm3)', 'var(--hm4)'];
            const today = new Date();
            let html = '';
            for (let i = 52 * 7 - 1; i >= 0; i--) {
                const d = new Date(today); d.setDate(d.getDate() - i);
                const key = d.toISOString().slice(0, 10);
                const c = buckets[key] || 0;
                const lvl = c === 0 ? 0 : Math.min(4, Math.ceil(c / 2));
                html += `<div class="heatmap-cell" style="background:${colors[lvl]}" title="${key} · ${c} chap."></div>`;
            }
            el.innerHTML = html;
            const total = Object.values(buckets).reduce((s, v) => s + v, 0);
            const countEl = document.querySelector('.activity-count');
            if (countEl) countEl.textContent = `${total} chapitres récents`;
        } catch (e) { panne(renderHeatmap, e, el); }

        // History mini heatmap
        const historyEl = document.getElementById('historyHeatmap');
        if (historyEl) {
            try {
                const stats = await fetchStats();
                const buckets = stats.heatmap || {};
                const colors = ['var(--hm0)', 'var(--hm1)', 'var(--hm2)', 'var(--hm3)', 'var(--hm4)'];
                const today = new Date();
                let html = '';
                for (let i = 27; i >= 0; i--) {
                    const d = new Date(today); d.setDate(d.getDate() - i);
                    const key = d.toISOString().slice(0, 10);
                    const c = buckets[key] || 0;
                    const lvl = c === 0 ? 0 : Math.min(4, Math.ceil(c / 2));
                    html += `<div class="history-mini-cell" style="background:${colors[lvl]}" title="${key} · ${c} chap."></div>`;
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
                    <img src="${MH.cover(f.cover, MH.placeholderCover(f.mangaId))}" alt="${MH.esc(f.title || '')}" loading="lazy" data-repli="${MH.placeholderCover(f.mangaId)}">
                    <div class="fav-item-title">${MH.esc(f.title || f.mangaId)}</div>
                </a>
            `).join('')
                // Un `onclick=` en attribut est bloqué par la CSP de l’application
                // installée (DESK-01) : ce « + » ne faisait rien là où ça compte.
                + `<a class="fav-add" href="catalogue.html" aria-label="Ajouter une œuvre">+</a>`;
        } catch (e) { panne(renderFavs, e, el); }
    }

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
                    <div class="history-entry-cover"><img src="${MH.cover(m.coverThumb, m.cover)}" alt="" loading="lazy" decoding="async"></div>
                    <div class="history-entry-info">
                        <div class="history-entry-title">${MH.esc(m.title)}</div>
                        <div class="history-entry-chap">Chapitre ${MH.chapNum(p.chapter)}</div>
                        <div class="history-entry-time">${relativeTime(p.updatedAt)}</div>
                    </div>
                    <a href="${MH.readerHref(m.id, p.chapterId, p.source)}" class="history-entry-status link-orange" style="text-decoration:none" aria-label="Reprendre ${MH.esc(m.title)} au chapitre ${MH.chapNum(p.chapter)}">${MH.icon('play', 16)}</a>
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
                lastCard.querySelector('.last-read-cover img').src = MH.cover(m.coverThumb, m.cover);
                lastCard.querySelector('.last-read-title').textContent = m.title;
                lastCard.querySelector('.last-read-chap').textContent = `Chapitre ${MH.chapNum(items[0].chapter)}`;
                // pct=null : nombre de pages inconnu (ancienne progression) —
                // on affiche la page atteinte plutôt qu'un faux % (audit HIST2)
                lastCard.querySelector('.last-read-fill').style.width = (pct ?? 0) + '%';
                lastCard.querySelector('.last-read-progress span').textContent =
                    pct != null ? pct + '%' : `Page ${items[0].page || 1}`;
                const a = lastCard.querySelector('a.btn-primary');
                if (a) a.href = MH.readerHref(m.id, items[0].chapterId, items[0].source);
                if (body) body.style.display = '';
                if (empty) empty.style.display = 'none';
            } else {
                if (body) body.style.display = 'none';
                if (empty) empty.style.display = '';
            }
        } catch (e) {
            panne(renderHistoryMini, e, el);
            // « Aucune lecture pour l'instant » serait faux : on n'en sait rien.
            document.getElementById('lastReadEmpty')?.style.setProperty('display', 'none');
        } finally { document.getElementById('lastReadAttente')?.remove(); }
    }

    // (renderLibraryGrid/initLibFilters supprimés — audit N4/F.7 : l'onglet
    //  « Ma bibliothèque » du profil est remplacé par la page bibliotheque.html)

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
            const s = sourceDe(e.mangaId, e.source);
            if (s) compte.set(s, (compte.get(s) || 0) + 1);
        }
        return [...compte.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'))
            .map(([id, n]) => [id, `${MH.sourceName?.(id) || id} · ${n}`]);
    }

    /** Les genres réellement présents dans l'historique, et eux seuls. */
    function genresDisponibles() {
        const compte = new Map();
        for (const m of cacheMangas.values()) {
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
                API.me.progress().then(p => { _posProgression = p; }).catch(() => {}),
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
            await loadMangas(idsCandidats);

            if (histType !== 'tous') {
                candidats = candidats.filter(e => {
                    const novel = MH.isNovelSource?.(sourceDe(e.mangaId, e.source));
                    return histType === 'novel' ? !!novel : !novel;
                });
            }
            if (histGenre) {
                candidats = candidats.filter(e =>
                    (cacheMangas.get(e.mangaId)?.tags || []).includes(histGenre));
            }
            // La source ne se lit pas sur l'événement seul : `sourceDe` la
            // cherche dans la progression, les favoris, puis l'œuvre.
            if (histSource) {
                candidats = candidats.filter(e => sourceDe(e.mangaId, e.source) === histSource);
            }
            if (histTexte) {
                const q = plierHisto(histTexte);
                candidats = candidats.filter(e => {
                    const m = cacheMangas.get(e.mangaId);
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
            const mangas = await loadMangas(allMangaIds);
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
                        <div class="timeline-dot green"></div>
                        <div class="timeline-time">${new Date(item.at).toLocaleTimeString((typeof MH !== 'undefined' && MH.locale ? MH.locale() : 'fr-FR'), { hour:'2-digit', minute:'2-digit' })}</div>
                        <div class="timeline-cover"><img src="${MH.cover(m.coverThumb, m.cover)}" alt="" loading="lazy"></div>
                        <div class="timeline-info">
                            <div class="timeline-manga-name">${MH.esc(m.title)}</div>
                            <div class="timeline-chap">Chapitre ${item.metadata?.chapter || '?'}</div>
                        </div>
                        <a href="${MH.readerHref(m.id, item.chapterId, sourceDe(m.id, item.source), posDe(m.id, item.chapterId))}" class="timeline-status lu" style="text-decoration:none">Reprendre</a>
                        <button type="button" class="timeline-del" title="Retirer de l'historique"
                            aria-label="Retirer « ${MH.esc(m.title || m.id)} » de l'historique"
                            data-del-manga="${MH.esc(m.id)}" data-del-titre="${MH.esc(m.title)}"
                            data-del-chap="${MH.esc(item.chapterId || '')}">×</button>
                    </div>`;
                }).join('');
                return `<div class="timeline-group-label">${label}</div>${itemsHTML}`;
            }).join('') || `<div style="color:var(--text3);font-size:var(--t-s);padding:20px;text-align:center">Aucune activité récente.</div>`;

            // Audit AMEL-112 : delegation, le contenu etant re-rendu a chaque
            // filtre ou pagination — rattacher N ecouteurs a chaque rendu les
            // accumulerait.
            el.onclick = async (ev) => {
                const b = ev.target.closest('[data-del-manga]');
                if (!b) return;
                ev.preventDefault();
                const ok = await supprimerHistorique(b.dataset.delManga, b.dataset.delTitre, b.dataset.delChap || null);
                if (ok) { _statsPromise = null; renderHistoryTimeline(); renderHistoryMini(); }
            };

            // « Charger plus » tant qu'il reste des événements de lecture
            if (candidats.length > histShown && histShown < 500) {
                el.innerHTML += `<div style="text-align:center;padding:14px">
                    <button class="btn btn-secondary btn-sm" id="histMore">Charger plus</button></div>`;
                el.querySelector('#histMore')?.addEventListener('click', () => {
                    histShown += 30;
                    renderHistoryTimeline();
                });
            }
        } catch (e) { panne(renderHistoryTimeline, e, el); }
    }

    // ── Lists ──
    // Résumé de l'onglet Historique : vraies stats (audit B6/B9 — fini les 42, +18%, One Piece…)
    async function renderHistorySummary() {
        if (!document.getElementById('hsChapters7')) return;
        const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
        try {
            const [stats, events] = await Promise.all([
                fetchStats(),      // sans elles, des zéros se liraient comme un fait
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
                    const byId = await loadMangasMap(top.map(([id]) => id));
                    cont.innerHTML = top.map(([id, n]) => {
                        const m = byId.get(id) || {};
                        return `<div class="top-series-item">
                            <img src="${MH.cover(m.coverThumb, m.cover)}" alt="" loading="lazy" decoding="async" style="min-width:36px;min-height:50px;border-radius:4px;object-fit:cover;background:var(--bg4)" data-repli="cacher">
                            <div>
                                <div class="top-series-name">${MH.esc(m.title || id)}</div>
                                <div class="top-series-count">${n} chapitre${n > 1 ? 's' : ''} cette semaine</div>
                            </div>
                        </div>`;
                    }).join('');
                }
            }
        } catch (e) { panne(renderHistorySummary, e); }
    }

    let _lists = [];              // listes personnalisées (cache)
    let _activeList = 'favoris';  // 'favoris' ou id numérique

    async function renderListsPanel() {
        const panel = document.querySelector('.lists-panel');
        if (!panel) return;
        try {
            _lists = await API.me.lists();
            const customLabel = panel.querySelectorAll('.lists-section-label')[1];
            if (customLabel) {
                // Retire les anciennes entrées personnalisées puis réinjecte
                let next = customLabel.nextElementSibling;
                while (next) {
                    const el = next; next = next.nextElementSibling;
                    if (el.classList.contains('list-nav-item') || el.dataset.emptyLists) el.remove();
                }
                const html = _lists.length ? _lists.map(l => `
                    <div class="list-nav-item" data-list="${l.id}">
                        <span class="list-nav-icon"></span>
                        <div>
                            <div class="list-nav-name">${MH.esc(l.name)}</div>
                            <div class="list-nav-count">${l.mangaIds.length} titre${l.mangaIds.length > 1 ? 's' : ''}</div>
                        </div>
                    </div>`).join('') : `<div data-empty-lists="1" style="color:var(--text3);font-size:var(--t-xs);padding:8px 4px">Aucune liste. Clique sur « + » pour en créer une.</div>`;
                customLabel.insertAdjacentHTML('afterend', html);
            }

            // Compteur Favoris (système) réel
            const favCount = (await API.me.favorites()).length;
            const favItem = panel.querySelector('.list-nav-item[data-list="favoris"] .list-nav-count');
            if (favItem) favItem.textContent = `${favCount} titre${favCount > 1 ? 's' : ''}`;

            // Bouton créer
            const addBtn = panel.querySelector('.lists-panel-header button');
            if (addBtn && !addBtn.dataset.bound) {
                addBtn.dataset.bound = '1';
                addBtn.addEventListener('click', async () => {
                    const name = await MH.prompt('Nouvelle liste', { placeholder: 'Nom de la liste', okText: 'Créer' });
                    if (name && name.trim()) {
                        try {
                            const l = await API.me.createList({ name: name.trim() });
                            MH.toast(`Liste « ${name.trim()} » créée`);
                            await renderListsPanel();
                            selectList(l.id);
                        } catch(e) { MH.toastErreur(e); }
                    }
                });
            }

            // Sélection d'une liste (délégation : re-bind à chaque rendu)
            panel.querySelectorAll('.list-nav-item').forEach(item => {
                item.addEventListener('click', () => selectList(item.dataset.list));
            });

            // Bouton supprimer (une seule fois)
            const delBtn = document.getElementById('listDeleteBtn');
            if (delBtn && !delBtn.dataset.bound) {
                delBtn.dataset.bound = '1';
                delBtn.addEventListener('click', async () => {
                    if (_activeList === 'favoris') return;
                    const l = _lists.find(x => String(x.id) === String(_activeList));
                    if (!l) return;
                    if (!await MH.confirm(`Supprimer la liste « ${l.name} » ?`, { danger: true, okText: 'Supprimer' })) return;
                    try {
                        await API.me.deleteList(_activeList);
                        MH.toast('Liste supprimée');
                        await renderListsPanel();
                        selectList('favoris');
                    } catch(e) { MH.toastErreur(e); }
                });
            }
        } catch (e) { panne(renderListsPanel, e); }

        // Restaure la sélection courante (ou favoris par défaut)
        selectList(_activeList);
    }

    const rejouerListe = () => selectList(_activeList);
    function selectList(which) {
        _activeList = which || 'favoris';
        const panel = document.querySelector('.lists-panel');
        panel?.querySelectorAll('.list-nav-item').forEach(el =>
            el.classList.toggle('active', String(el.dataset.list) === String(_activeList)));
        const isFav = _activeList === 'favoris';
        const list = isFav ? null : _lists.find(l => String(l.id) === String(_activeList));
        const nameEl = document.getElementById('listDetailName');
        const countEl = document.getElementById('listDetailCount');
        const delBtn = document.getElementById('listDeleteBtn');
        if (nameEl)  nameEl.textContent = isFav ? 'Favoris' : (list?.name || 'Liste');
        if (delBtn)  delBtn.style.display = isFav ? 'none' : '';
        renderListDetail(isFav ? null : list, countEl);
    }

    async function renderListDetail(list, countEl) {
        const grid = document.getElementById('listMangaGrid');
        if (!grid) return;
        grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:24px;color:var(--text3)"><span class="spinner-inline"></span></div>`;
        try {
            // Favoris → toute la bibliothèque ; liste → ses mangaIds
            const ids = list
                ? (list.mangaIds || [])
                : (await API.me.favorites()).map(f => f.mangaId);
            if (countEl) countEl.textContent = `${ids.length} titre${ids.length > 1 ? 's' : ''}`;
            if (!ids.length) {
                    MH.poserEtatVide(grid, {
                        titre: list ? 'Cette liste est vide' : 'Aucun favori',
                        densite: 'compact', grille: true,
                        texte: list ? 'Ajoute des œuvres depuis leur fiche (« + Liste »).'
                            : 'Mets une œuvre en favori depuis sa fiche.',
                    });
                return;
            }
            const mangas = await loadMangas(ids.slice(0, 60));
            const progress = await API.me.progress();
            grid.innerHTML = mangas.map(m => {
                const p = progress[m.id];
                const chapRead = p?.chapter || 0;
                return `
                <div class="list-manga-item">
                    <a href="serie.html?id=${encodeURIComponent(m.id)}">
                        <div class="list-manga-cover"><img src="${MH.cover(m.cover, m.coverThumb)}" alt="${MH.esc(m.title)}" loading="lazy"></div>
                        <div class="list-manga-name">${MH.esc(m.title)}</div>
                        <div class="list-manga-meta">${chapRead ? 'Ch. ' + MH.chapNum(chapRead) : '—'}</div>
                    </a>
                </div>`;
            }).join('');
        } catch (e) { panne(rejouerListe, e, grid); }
    }

    // ── Toggles + prefs ──
    // Les toggles avec data-privacy sont persistés dans settings.privacy
    // (audit B10) ; les autres restent purement visuels.
    async function initToggles() {
        const touches = new Set();
        document.querySelectorAll('.toggle').forEach(t => {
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
                        MH.toast(isOn ? 'Activé ✓' : 'Désactivé');
                    } catch (e) { MH.toastErreur(e); t.classList.toggle('on'); }
                } else {
                    MH.toast(isOn ? 'Activé ✓' : 'Désactivé');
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
    function initPrefBtns() {
        // Mappe chaque groupe de préférences vers une vraie clé de réglage
        const prefMap = [
            { label: 'Sens de lecture', key: 'readingDir', vals: { 'Droite → Gauche': 'rtl', 'Gauche → Droite': 'ltr' } },
            { label: 'Thème du lecteur', key: 'theme',      vals: { 'Sombre': 'dark', 'Clair': 'light' } },
            { label: 'Mode de défilement', key: 'readMode', vals: { 'Vertical': 'scroll', 'Horizontal': 'page' } },
        ];
        document.querySelectorAll('.pref-item').forEach(item => {
            const label = item.querySelector('.pref-label')?.textContent?.trim();
            const cfg = prefMap.find(p => label && label.includes(p.label.split(' ')[0]));
            item.querySelectorAll('.pref-btn').forEach(btn => {
                btn.addEventListener('click', async () => {
                    item.querySelectorAll('.pref-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    if (cfg) {
                        const val = cfg.vals[btn.textContent.trim()];
                        if (val) {
                            window.Storage?.setPref(cfg.key, val);
                            if (cfg.key === 'theme') window.Theme?.apply(val);
                            if (API.isLoggedIn()) { try { await API.me.saveSettings({ [cfg.key]: val }); } catch (e) { window.MH?.err?.('profil.js', e); } }
                            MH.toast('Préférence enregistrée ✓', 1200);
                        }
                    }
                });
            });
        });
    }

    // ── Wire tous les boutons restants (edit/share/social/connect) ──
    function wireExtraButtons() {
        // Hero : Partager. (Audit B5 : le bouton « Éditer » est câblé UNIQUEMENT
        // par renderHeroAndStats → openEditProfile — un second handler ici
        // ouvrait un MH.prompt concurrent par-dessus la modale au même clic.)
        const actions = document.querySelectorAll('.profil-actions .btn-ghost');
        actions.forEach(btn => {
            const txt = btn.textContent;
            if (/Partager/.test(txt)) {
                btn.addEventListener('click', async () => {
                    const url = location.origin + '/profil.html';
                    try { await navigator.clipboard.writeText(url); MH.toast('Lien du profil copié ✓'); }
                    catch(e) { MH.toast(url); }
                });
            }
        });

        // Boutons sociaux : enregistrer une URL
        document.querySelectorAll('.profil-social-btn').forEach(a => {
            a.addEventListener('click', async (e) => {
                e.preventDefault();
                const key = 'social_' + (a.title || 'link');
                const cur = window.Storage?.getPref(key) || '';
                const url = await MH.prompt(`Lien ${a.title || ''}`, { value: cur, placeholder: 'https://…', okText: 'Enregistrer' });
                if (url === null) return;
                if (url) { window.Storage?.setPref(key, url); window.open(url, '_blank'); }
            });
        });

        // (Audit P5) Bloc « comptes connectés Discord/Crunchyroll » supprimé :
        // ce pattern UI (.connected-item) n'existe plus — les comptes connectés
        // passent uniquement par MH.renderConnections() (AniList).

        // "Ouvrir le lecteur" dans les préférences → lecteur de chapitre démo déjà un lien
        // Boutons "Voir tout", "Gérer", etc. avec data-goto déjà gérés par initTabs.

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
                sortBtn.textContent = histAsc ? '↕ Plus ancien en premier' : '↕ Plus récent en premier';
                renderHistoryTimeline();
            });
        }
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
        const telecharger = (format) => {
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
                MH.toast(`${r.deleted?.readChapters || 0} chapitre(s) retiré(s) de l'historique`);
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
