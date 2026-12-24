// bibliotheque.js — Bibliothèque (favoris) + Mises à jour (façon Mihon)
(function () {
    'use strict';

    let favs = [];
    let readByManga = {};
    let progressByManga = {};
    let updatesByManga = {};   // mangaId -> { unreadCount, latest, hasNew } (depuis /me/updates)
    let filter = { type: 'all', value: null };
    let kindFilter = 'all';    // 'all' | 'manga' | 'novel' (sépare romans et mangas)
    let unreadOnly = false;    // n'afficher que les séries avec des chapitres non lus
    // « Ce que je peux finir ce week-end » : un budget de temps, en minutes.
    // Le temps restant d'une série = ses chapitres non lus × le temps qu'on
    // met RÉELLEMENT à lire un chapitre (temps mesuré ÷ chapitres lus), pas
    // une constante. Tant que rien n'est mesuré, 6 min par chapitre.
    let budget = null;
    let minutesParChapitre = 6, tempsMesure = false;
    const BUDGETS = [
        { min: 60,  libelle: 'Une soirée', detail: '≤ 1 h' },
        { min: 300, libelle: 'Un week-end', detail: '≤ 5 h' },
        { min: 900, libelle: 'Une semaine', detail: '≤ 15 h' },
    ];
    /** Minutes pour finir, ou null si la série n'a rien à lire. */
    function minutesPourFinir(nonLus, mpc) {
        return nonLus > 0 ? Math.round(nonLus * mpc) : null;
    }
    function tientDans(nonLus, mpc, budgetMin) {
        const m = minutesPourFinir(nonLus, mpc);
        return m !== null && m <= budgetMin;
    }
    let sourceFilter = null;   // filtrer par source d'origine

    // ── Les filtres survivent à la page ─────────────────────
    //
    // L'onglet de catégorie était mémorisé ; les quatre filtres ci-dessus ne
    // l'étaient pas. Restreindre à « non lus », ouvrir une série, revenir —
    // et tout était relâché. Sur 495 titres, c'est le filtrage entier à
    // refaire à chaque aller-retour, pour un réglage qu'on vient justement
    // de poser.
    //
    // La RECHERCHE, elle, reste volontairement éphémère : retrouver un champ
    // encore rempli d'un mot tapé la veille se lit comme une bibliothèque
    // vide, et l'on cherche le défaut ailleurs. Un filtre structurel se
    // retient, une requête de passage s'oublie.
    const CLE_FILTRES = 'libFiltres';
    function restaurerFiltres() {
        try {
            const s = JSON.parse(window.Storage?.getPref?.(CLE_FILTRES) || '{}');
            if (s.kind === 'manga' || s.kind === 'novel') kindFilter = s.kind;
            if (s.filtre && s.filtre.type === 'status' && s.filtre.value) filter = s.filtre;
            if (typeof s.source === 'string' && s.source) sourceFilter = s.source;
            if (s.nonLus === true) unreadOnly = true;
            if (BUDGETS.some(b => b.min === s.budget)) budget = s.budget;
            if (typeof s.tri === 'string' && s.tri) tri = s.tri;
            if (typeof s.groupe === 'string' && window.MHGroupes?.MODES[s.groupe]) groupe = s.groupe;
        } catch (e) { /* stockage indisponible ou illisible : on part à neuf */ }
    }
    function sauverFiltres() {
        try {
            window.Storage?.setPref?.(CLE_FILTRES, JSON.stringify({
                kind: kindFilter, filtre: filter, source: sourceFilter, nonLus: unreadOnly,
                budget, tri, groupe,
            }));
        } catch (e) { /* stockage refusé : les filtres restent valables pour la session */ }
    }

    // ── Le tri ──────────────────────────────────────────────
    // Il vivait UNIQUEMENT dans le `<select>`, lu à chaque rendu et jamais
    // retenu. Choisir « À rattraper », ouvrir une série, revenir : retour aux
    // « récemment ajoutés ». C'est le même défaut que les quatre filtres
    // ci-dessus, et il avait été manqué parce que le tri n'est pas une
    // variable de ce module mais une valeur de formulaire.
    let tri = 'recent';
    // BIB-14 : regroupement en sections repliables ('' = aucun).
    let groupe = '';
    // La valeur restaurée n'est posée dans le `<select>` qu'UNE fois : sans ce
    // drapeau, chaque rendu réécraserait le choix que l'utilisateur vient de
    // faire avec la valeur d'avant.
    let triPose = false;

    // ── Et l'état entier passe dans l'URL ───────────────────
    //
    // Deux raisons :
    //
    //   · une vue qu'on refait souvent — « mes mangas non lus, par titre » —
    //     devient une adresse qu'on met en favori ;
    //   · le bouton Précédent du navigateur retrouve la vue d'avant, au lieu
    //     de ramener à une bibliothèque dont les réglages ont changé sous les
    //     yeux.
    //
    // Effet de bord constaté sur `memoriserDefilement` (global.js), à savoir
    // pour qui touchera à l'un des deux : il mémorise la position par URL
    // complète, et fixe sa clé UNE fois, au chargement. Arriver par une
    // adresse filtrée mise en favori donne donc sa propre position mémorisée
    // — observé en session : la clé enregistrée portait bien les filtres.
    // Changer un filtre en cours de visite ne redéplace pas la clé, et c'est
    // tant mieux : le retour par le lien de navigation, qui vise
    // `bibliotheque.html` sans paramètres, retrouve la position comme avant.
    //
    // L'URL l'emporte sur le stockage quand elle porte quelque chose : un lien
    // mis en favori doit montrer ce qu'il promet, pas les derniers réglages en
    // date. Sans elle, le stockage reprend la main.
    function lireURL() {
        const q = new URLSearchParams(location.search);
        if (!q.toString()) return;
        // Dès que l'adresse dit quelque chose, elle dit TOUT : ce qu'elle ne
        // porte pas revient au défaut, au lieu de laisser remonter les
        // réglages mémorisés.
        //
        // Sans cette remise à zéro, un lien `?tri=titre` partagé ou mis en
        // favori rouvrirait avec le « non lus seulement » de la dernière
        // visite collé dessus — une vue que personne n'a demandée, et qui ne
        // ressemble ni au lien ni à ce qu'on avait laissé.
        filter = { type: 'all', value: null };
        kindFilter = 'all';
        unreadOnly = false;
        budget = null;
        sourceFilter = null;
        tri = 'recent';
        const genre = q.get('genre');
        if (genre === 'manga' || genre === 'novel') kindFilter = genre;
        const statut = q.get('statut');
        if (statut) filter = { type: 'status', value: statut };
        if (q.get('source')) sourceFilter = q.get('source');
        if (q.has('nonlus')) unreadOnly = q.get('nonlus') === '1';
        if (BUDGETS.some(b => String(b.min) === q.get('finir'))) budget = +q.get('finir');
        if (q.get('tri')) tri = q.get('tri');
    }

    // Écrite depuis `render()`, le seul point par lequel TOUT changement de
    // filtre passe — s'accrocher aux dix-sept endroits qui les modifient
    // reviendrait à en oublier un au prochain ajout.
    //
    // `replaceState` et non `pushState` : changer un filtre n'est pas une
    // navigation, et empiler dix-sept entrées d'historique ferait du bouton
    // Précédent une machine à défaire les réglages un par un.
    //
    // La recherche N'Y EST PAS, pour la même raison qu'elle n'est pas
    // mémorisée : une requête de passage s'oublie, et une adresse partagée ne
    // doit pas transporter ce qu'on tapait.
    function ecrireURL() {
        const q = new URLSearchParams();
        // Seulement ce qui s'ÉCARTE du défaut, et seulement ce que `lireURL`
        // sait relire. `genre=all` est la vue par défaut : l'écrire salirait
        // l'adresse de tout le monde pour ne rien dire, et écrire une valeur
        // qu'on refuse ensuite de relire serait pire — une adresse qui ment
        // sur ce qu'elle rouvrira.
        if (kindFilter === 'manga' || kindFilter === 'novel') q.set('genre', kindFilter);
        if (filter.type === 'status' && filter.value) q.set('statut', filter.value);
        if (sourceFilter) q.set('source', sourceFilter);
        if (unreadOnly) q.set('nonlus', '1');
        if (budget) q.set('finir', String(budget));
        if (tri && tri !== 'recent') q.set('tri', tri);
        const cible = location.pathname + (q.toString() ? '?' + q : '');
        // Ne réécrire que si l'adresse change VRAIMENT : `render()` est appelé
        // à tout bout de champ, et remplacer l'entrée courante par elle-même
        // ferait repartir la mémoire de défilement à chaque fois.
        if (cible === location.pathname + location.search) return;
        try { history.replaceState(history.state, '', cible); } catch (e) { /* adresse refusée : sans effet */ }
    }

    restaurerFiltres();
    lireURL();
    // Onglet de catégorie courant : '__all' (tout), '__none' (sans catégorie)
    // ou le nom d'une catégorie. Mémorisé : on revient là où on rangeait.
    let catTab = '__all';
    try { catTab = window.Storage?.getPref?.('libCatTab') || '__all'; } catch (e) { /* stockage indisponible */ }
    // Ordre des catégories + catégories vides (une catégorie qu'on vient de
    // créer n'a encore aucune série : elle doit exister quand même).
    let categoriesPerso = [];
    let viewMode = 'grid';     // 'grid' | 'list' (audit §10.3) | 'table' | 'dos' (BIB-19)
    let triInverse = false;    // tableau : second clic sur la même colonne
    let selectMode = false;    // mode sélection multiple (audit §10.3)
    const selected = new Set(); // mangaIds sélectionnés

    // ADA-TITRE-VIDE : un titre fait d'espaces (source mal renseignée)
    // donnait une carte muette. `||` ne le rattrapait pas : " " est vrai.
    const titreLisible = (f) => String(f.title || '').trim() || f.mangaId || 'Sans titre';

    // Le nom d'un statut et le point de couleur posé devant.
    const STATUS = {
        reading:   ['En cours',  'var(--green)'],
        completed: ['Terminé',   'var(--blue)'],
        planned:   ['À lire',    'var(--graph-4)'],
        paused:    ['En pause',  'var(--amber)'],
        dropped:   ['Abandonné', 'var(--red)'],
    };

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('bibliotheque');

        await (window.API?.ready || Promise.resolve());   // session locale auto
        if (!API.isLoggedIn()) {
            showLoggedOutLibrary();
            return;
        }

        initTabs();
        try { const v = window.Storage?.getPref?.('libView'); viewMode = window.MHTableau.VUES.includes(v) ? v : 'grid'; } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
        // ── Brancher D'ABORD, charger ENSUITE (audit UPD-01) ──
        // Les écouteurs ne dépendent que du HTML. Branchés après le chargement,
        // ils manquaient tant que le réseau n'avait pas répondu : « Mettre à
        // jour » restait sans effet de 7 à 20 s après l'ouverture de la page
        // (quatre essais mesurés), et tous les autres boutons avec lui.
        bindUpdates();
        wireNotifyButton();
        wireLibRefresh();
        wireLibRandom();
        wireArchives();
        wireLibExtras();
        wireViewToggle();
        wireSelect();
        wireGridDelegation();
        wirePopovers();
        document.getElementById('btnLibCats')?.addEventListener('click', ouvrirGestionCategories);
        chargement = loadLibrary();
        await chargement;
        maybeAutoCheck();
    });

    // ── Les couvertures mortes se réparent (audit COV-01/02) ──
    // Le navigateur signale celles qu'il n'a pas pu afficher ; on les envoie au
    // serveur par petits paquets, une fois chacune, et l'on repeint avec ce
    // qu'il a trouvé et enregistré.
    const aReparer = new Set(), dejaSignalees = new Set();
    let reparationPrevue = null;
    document.addEventListener('mh:couverture-absente', (e) => {
        const id = String(e.detail?.mangaId || '');
        if (!id || dejaSignalees.has(id)) return;
        dejaSignalees.add(id); aReparer.add(id);
        if (!reparationPrevue) reparationPrevue = setTimeout(reparerSignalees, 1500);
    });
    async function reparerSignalees() {
        reparationPrevue = null;
        await chargement;
        const lot = [...aReparer].slice(0, 20);
        lot.forEach(id => aReparer.delete(id));
        if (!lot.length || !API.me.reparerCouvertures) return;
        try {
            const r = await API.me.reparerCouvertures(lot);
            const neuves = r?.couvertures || {};
            let n = 0;
            favs.forEach(f => { if (neuves[f.mangaId]) { f.cover = proxyCouverture(neuves[f.mangaId]); n++; } });
            if (n) { window.Storage?.cacheLibrary?.(favs); render(); }
        } catch (e) { window.MH?.err?.('bibliotheque.js', e); return; }   // hub ancien ou limite atteinte : on s'arrête
        if (aReparer.size && !reparationPrevue) reparationPrevue = setTimeout(reparerSignalees, 4000);
    }
    const proxyCouverture = (u) => (API.img ? API.img(u) : u);

    // Promesse du premier chargement : « Aléatoire » l'attend au lieu de
    // conclure à une bibliothèque vide.
    let chargement = Promise.resolve();
    let seriesConnues = false;   // avant cela, « aucune série » voudrait seulement dire « pas encore »

    // Déconnecté : on affiche le miroir local de la bibliothèque (lecture seule)
    // pour que les séries ne « disparaissent » jamais. La synchro revient au login.
    function showLoggedOutLibrary() {
        // Onglets MAJ (nécessite le compte) masqués hors connexion ; Téléchargements reste local.
        document.querySelector('.lib2-tab[data-tab="updates"]')?.style.setProperty('display', 'none');
        document.getElementById('btnLibRefresh')?.style.setProperty('display', 'none');
        initTabs();
        if (afficherMiroirLocal()) return;
        // Audit N1 : message honnête (non connecté ≠ serveur en panne)
        document.getElementById('tabLibrary').innerHTML = `<div class="lib2-empty">${MH.guestNotice()}</div>`;
    }

    // ── Le miroir local, et les DEUX cas qui en ont besoin ───
    //
    // Mesuré le 9 novembre, serveur arrêté, service worker en place : la
    // coquille de la page revenait du cache — en-tête, onglets, pied — et
    // la grille affichait « 🌐 La source ne répond pas / Changer de
    // source ». Deux erreurs dans une seule phrase. Ce n'est pas la
    // SOURCE qui manque, c'est le hub, et changer de source n'y peut
    // rien. Pendant ce temps le miroir local des 495 favoris dormait dans
    // `Storage`, prêt à être affiché.
    //
    // Le mécanisme existait : `showLoggedOutLibrary` le faisait déjà,
    // avec la bonne bannière. Il n'était simplement pas appelé dans ce
    // cas-là — le même défaut que l'étape 2, pour la sixième fois cette
    // semaine. On le sort donc du cas « déconnecté », qui n'en était
    // qu'un usage.
    //
    // @returns {boolean} vrai si le miroir a été affiché.
    function afficherMiroirLocal() {
        const cache = window.Storage?.getCachedLibrary?.();
        if (!cache || !cache.favs.length) return false;

        const banner = document.createElement('div');
        banner.className = 'lib2-miroir';
        const when = MH.date(cache.at, 'jourHeure');
        banner.innerHTML = `<span>Aperçu local de ta bibliothèque${when ? ` (sauvegardé le ${when})` : ''}. Le serveur est injoignable : aperçu hors-ligne.</span>
            <button type="button" class="btn btn-primary btn-sm" id="libMiroirReessayer">Réessayer</button>`;
        const hote = document.getElementById('tabLibrary');
        hote.querySelector('.lib2-miroir')?.remove();
        hote.prepend(banner);
        banner.querySelector('#libMiroirReessayer').addEventListener('click', () => location.reload());

        favs = cache.favs.slice();
        seriesConnues = true;
        renderSummary();
        renderFilters();
        render();
        wireLibExtras();
        return true;
    }

    // Vérification automatique des nouveaux chapitres (au plus une fois / 6 h)
    async function maybeAutoCheck() {
        if (!favs.length) return;
        const KEY = 'inko_lib_lastcheck';
        let last = 0; try { last = +localStorage.getItem(KEY) || 0; } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
        if (Date.now() - last < 6 * 3600 * 1000) return;
        // En silence (audit UPD-09) : personne n'a rien demandé, aucun texte ne
        // doit surgir ni se disputer la barre avec une vérification lancée au clic.
        try {
            const data = await fetchUpdates();
            render();
            try { localStorage.setItem(KEY, String(Date.now())); } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
            const nouveaux = (data.updates || []).filter(u => u.hasNew).length;
            if (nouveaux) MH.toast?.(`${nouveaux} série(s) avec de nouveaux chapitres`);
        } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
    }

    // ── Mise à jour des chapitres depuis l'onglet Bibliothèque (§15) ──
    // scope 'active' (défaut) ignore Terminé/Abandonné ; 'all' revérifie tout.
    // Avancement visible : « Vérification… 142 / 491 » + barre fine.
    function afficherAvancement(el, { faits, total }) {
        if (!el) return;
        const pct = total ? Math.round(faits / total * 100) : 0;
        el.innerHTML = `<span class="spinner-inline petit"></span>
            Vérification… ${total ? `<strong>${faits}</strong> / ${total}` : ''}
            <span class="lib-scan-bar" aria-hidden="true"><span style="--part:${pct}%"></span></span>
            <button type="button" class="lib-scan-stop" data-scan-stop>Arrêter</button>`;
    }
    // UPD-07 : « Arrêter » — le serveur laisse les séries pas encore
    // commencées ; le résultat partiel s'affiche comme un scan normal.
    document.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-scan-stop]');
        if (!b) return;
        b.disabled = true; b.textContent = 'Arrêt…';
        try { await API.me.annulerScan(); MH.toast?.('Vérification arrêtée — les séries déjà vues sont à jour'); }
        catch (err) { MH.toastErreur ? MH.toastErreur(err) : MH.toast?.(err.message); b.disabled = false; b.textContent = 'Arrêter'; }
    });

    async function fetchUpdates(scope, { force = false, statusEl = null, onProgress = null } = {}) {
        const data = await API.me.scanUpdates({
            lang: window.Storage?.getPref('readingLang') || 'fr,en',
            scope: scope || (includeFinished() ? 'all' : 'active'),
            force,
        }, onProgress || ((p) => afficherAvancement(statusEl, p)));
        (data.updates || []).forEach(u => {
            updatesByManga[u.mangaId] = { unreadCount: u.unreadCount, latest: u.latest, hasNew: u.hasNew };
            const f = favs.find(x => x.mangaId === u.mangaId);
            if (f && u.latest) f.lastChapter = u.latest.chapter;
        });
        // Badge de navigation : nombre de séries avec des chapitres non lus
        const newCount = (data.updates || []).filter(u => u.unreadCount > 0).length;
        try { localStorage.setItem('inko_lib_newcount', String(newCount)); } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
        window.MH?.updateLibBadge?.();
        maybeNotify(data.updates || []);
        return data;
    }

    // ── Notifications navigateur pour nouveaux chapitres ──
    function notifyEnabled() {
        try { return window.Storage?.getPref?.('notifyNewChapters') === true; } catch (e) { return false; }
    }
    function maybeNotify(updates) {
        if (!notifyEnabled() || !('Notification' in window) || Notification.permission !== 'granted') return;
        let notified = {};
        try { notified = JSON.parse(localStorage.getItem('inko_notified') || '{}'); } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
        // CPT-10 : une série cachée ne s'annonce pas, même montrée.
        const cachee = (u) => MH.cachees?.discrete(favs.find(f => f.mangaId === u.mangaId));
        const fresh = updates.filter(u => u.hasNew && u.latest && notified[u.mangaId] !== u.latest.id && !cachee(u)).slice(0, 5);
        fresh.forEach(u => {
            try {
                const n = new Notification('Inko — nouveau chapitre', {
                    body: `${u.title} · Ch. ${u.latest.chapter}`,
                    icon: u.cover || '/assets/img/icon.svg', tag: 'inko-' + u.mangaId,
                });
                n.onclick = () => { window.focus(); window.location.href = MH.readerHref(u.mangaId, u.latest.id, u.source); };
            } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
            notified[u.mangaId] = u.latest.id;
        });
        try { localStorage.setItem('inko_notified', JSON.stringify(notified)); } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
    }
    function wireNotifyButton() {
        const btn = document.getElementById('btnNotify');
        if (!btn) return;
        const supported = 'Notification' in window;
        const bell = MH.icon('bell', 14);
        const paint = () => {
            btn.classList.add('ic-btn');
            if (!supported) { btn.innerHTML = bell + 'Indisponible'; btn.disabled = true; return; }
            const on = notifyEnabled() && Notification.permission === 'granted';
            btn.innerHTML = bell + (on ? 'Notifications activées' : 'Activer les notifications');
            btn.classList.toggle('btn-primary', on);
            btn.classList.toggle('btn-secondary', !on);
        };
        paint();
        btn.addEventListener('click', async () => {
            if (!supported) return;
            if (notifyEnabled() && Notification.permission === 'granted') {
                window.Storage?.setPref?.('notifyNewChapters', false);
                MH.toast?.('Notifications désactivées');
                paint(); return;
            }
            let perm = Notification.permission;
            if (perm !== 'granted') { try { perm = await Notification.requestPermission(); } catch (e) { window.MH?.err?.('bibliotheque.js', e); } }
            if (perm === 'granted') {
                window.Storage?.setPref?.('notifyNewChapters', true);
                MH.toast?.('Notifications activées — tu seras prévenu des nouveaux chapitres');
            } else {
                MH.toast?.('Autorisation refusée par le navigateur');
            }
            paint();
        });
    }
    // Résumé en-tête : nombre de séries + chapitres non lus
    function renderSummary() {
        const el = document.getElementById('libSummary');
        if (!el) return;
        const totalUnread = favs.reduce((n, f) => n + unreadCount(f), 0);
        const n = favs.length;
        const aVerifier = favs.filter(nonVerifiee).length;
        el.textContent = `${n} série${n > 1 ? 's' : ''}`
            + (totalUnread > 0 ? ` · ${totalUnread.toLocaleString((typeof MH !== 'undefined' && MH.locale ? MH.locale() : 'fr-FR'))} chapitre${totalUnread > 1 ? 's' : ''} non lu${totalUnread > 1 ? 's' : ''}` : '')
            + (aVerifier ? ` · ${aVerifier} jamais vérifiée${aVerifier > 1 ? 's' : ''}` : (totalUnread ? '' : ' · à jour'));
    }

    // Densité d'affichage (compact/confort) + Export de la bibliothèque
    function wireLibExtras() {
        // appelé à l'ouverture ET par le miroir local : une seule fois, sinon
        // chaque bouton agirait en double
        if (wireLibExtras.fait) return;
        wireLibExtras.fait = true;
        const grid = document.getElementById('libGrid');
        const dBtn = document.getElementById('btnLibDensity');
        const gridIcon = MH.icon('grid', 15);
        const apply = (compact) => {
            grid?.classList.toggle('lib2-grid--compact', compact);
            if (dBtn) { dBtn.classList.add('ic-btn'); dBtn.innerHTML = gridIcon + (compact ? 'Confort' : 'Compact'); }
        };
        let compact = false;
        try { compact = window.Storage?.getPref?.('libDensity') === 'compact'; } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
        apply(compact);
        dBtn?.addEventListener('click', () => {
            compact = !compact;
            window.Storage?.setPref?.('libDensity', compact ? 'compact' : 'comfort');
            apply(compact);
        });

        // Import : restaure une sauvegarde JSON
        const iBtn = document.getElementById('btnLibImport');
        const iFile = document.getElementById('libImportFile');
        iBtn?.addEventListener('click', () => {
            if (!API.isLoggedIn()) { MH.toast?.('Connecte-toi pour importer'); return; }
            iFile?.click();
        });
        iFile?.addEventListener('change', async () => {
            const f = iFile.files?.[0];
            if (!f) return;
            try {
                const texte = await f.text();
                // Audit AMEL-34 : l'export CSV existait, l'import correspondant
                // non — on pouvait sortir sa bibliothèque mais pas la remettre.
                // Le même bouton accepte désormais les deux formats, reconnus
                // au CONTENU et non à l'extension : un fichier renommé reste
                // lisible, et un JSON déguisé en .csv ne casse pas.
                let delaiRecharge = 700;
                if (/^\s*[[{]/.test(texte)) {
                    const data = JSON.parse(texte);
                    if (!await MH.confirm('Restaurer cette sauvegarde ? Tes favoris, progression et listes seront fusionnés avec les données importées.', { okText: 'Restaurer' })) { iFile.value = ''; return; }
                    const r = await API.me.importData(data);
                    const ecartees = MH.resumeIgnores ? MH.resumeIgnores(r && r.imported) : '';
                    MH.toast?.('Sauvegarde restaurée' + (ecartees ? ' — ' + ecartees : ''), ecartees ? 8000 : undefined);
                    if (ecartees) delaiRecharge = 7000;   // le temps de lire ce qui a été écarté
                } else {
                    await importerCsv(texte);
                }
                setTimeout(() => window.location.reload(), delaiRecharge);
            } catch (e) {
                // DAT-08 : un import refusé l'est entièrement ; le message le dit.
                if (e?.data?.code === 'IMPORT_REFUSE') MH.toast?.(e.message, 5200);
                else MH.toastErreur(e, { quoi: e instanceof SyntaxError ? 'Ce fichier n’est pas une sauvegarde d’Inko.' : 'Import impossible.' });
            } finally { iFile.value = ''; }
        });

        const xBtn = document.getElementById('btnLibExport');
        xBtn?.addEventListener('click', async () => {
            xBtn.disabled = true; const lbl = xBtn.textContent; xBtn.textContent = '…';
            try {
                const data = await API.me.exportData();
                const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `inko-bibliotheque-${new Date().toISOString().slice(0, 10)}.json`;
                document.body.appendChild(a); a.click(); a.remove();
                URL.revokeObjectURL(url);
                MH.toast?.('Sauvegarde téléchargée');
            } catch (e) { MH.toastErreur(e, { quoi: 'Sauvegarde impossible.' }); }
            finally { xBtn.disabled = false; xBtn.textContent = lbl; }
        });

        // Export CSV (audit N36) : format lisible ailleurs (tableur, migration)
        // en plus de la sauvegarde JSON complète. BOM + « ; » pour Excel FR.
        document.getElementById('btnLibExportCsv')?.addEventListener('click', () => {
            if (!favs.length) { MH.toast?.('Ta bibliothèque est vide'); return; }
            // SEC-26 : un titre qui commence par = + - @ est lu comme une
            // FORMULE par le tableur. Les titres viennent des sources et des
            // fichiers importés : une apostrophe en tête les neutralise, et
            // l'import ci-dessous la retire.
            const esc = v => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
            // Audit AMEL-34 : deux colonnes étaient MORTES. `f.rating` n'existe
            // plus (la note vit dans la table `ratings` depuis la migration 5)
            // et `f.last_chapter` n'a jamais été le bon nom — l'API renvoie
            // `lastChapter`. Les deux sortaient donc vides pour tout le monde.
            // On exporte ce qui existe réellement, catégorie comprise : c'est
            // ce que l'import saura relire.
            const rows = [
                ['titre', 'source', 'statut', 'categorie', 'dernier_chapitre', 'id'],
                ...favs.map(f => [f.title || f.mangaId, f.source || '', f.status || '',
                    f.category || '', f.lastChapter ?? '', f.mangaId]),
            ];
            const csv = '﻿' + rows.map(r => r.map(esc).join(';')).join('\r\n');
            const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
            const a = document.createElement('a');
            a.href = url;
            a.download = `inko-bibliotheque-${new Date().toISOString().slice(0, 10)}.csv`;
            document.body.appendChild(a); a.click(); a.remove();
            URL.revokeObjectURL(url);
            MH.toast?.('CSV téléchargé');
        });
    }

    // ── Import CSV (audit AMEL-34) ───────────────────────────
    // Symétrique de l'export : mêmes colonnes, même séparateur. Il sert aussi à
    // faire entrer une liste venue d'ailleurs (tableur, autre lecteur), d'où
    // la tolérance sur l'ordre des colonnes et sur le séparateur (csv.js).
    async function importerCsv(texte) {
        await MH.charger('assets/js/csv.js');
        const lignes = MH.lireCsv(texte);
        if (lignes.length < 2) throw new Error('CSV vide ou sans données');
        const entete = lignes[0].map(h => h.trim().toLowerCase());
        const col = (...noms) => {
            for (const n of noms) { const i = entete.indexOf(n); if (i >= 0) return i; }
            return -1;
        };
        const iId = col('id', 'manga_id', 'mangaid');
        const iTitre = col('titre', 'title', 'nom');
        if (iId < 0 && iTitre < 0) {
            throw new Error('colonnes attendues : au moins « id » ou « titre »');
        }
        const iSrc = col('source'), iStatut = col('statut', 'status'), iCat = col('categorie', 'category');

        const entrees = lignes.slice(1).map(l => ({
            mangaId: iId >= 0 ? (l[iId] || '').trim() : '',
            title:   iTitre >= 0 ? (l[iTitre] || '').trim() : '',
            source:  iSrc >= 0 ? (l[iSrc] || '').trim() : '',
            status:  iStatut >= 0 ? (l[iStatut] || '').trim() : '',
            category: iCat >= 0 ? (l[iCat] || '').trim() : '',
        // Sans identifiant, on ne peut RIEN rattacher de façon fiable : deux
        // œuvres peuvent porter le même titre sur deux sources. On ignore la
        // ligne plutôt que de deviner et de créer un doublon.
        })).filter(e => e.mangaId);

        if (!entrees.length) throw new Error('aucune ligne exploitable (colonne « id » requise)');
        const dejaLa = new Set(favs.map(f => String(f.mangaId)));
        const nouvelles = entrees.filter(e => !dejaLa.has(String(e.mangaId)));

        if (!await MH.confirm(
            `${entrees.length} ligne(s) lue(s) : ${nouvelles.length} à ajouter, `
            + `${entrees.length - nouvelles.length} déjà dans ta bibliothèque (statut et catégorie mis à jour).`,
            { okText: 'Importer' })) return;

        let ok = 0, ko = 0;
        for (const e of entrees) {
            try {
                // `addFavorite(mangaId, meta)` — deux arguments, pas un objet.
                // Lui passer un objet en premier a produit un favori dont
                // l'identifiant valait littéralement « [object Object] »,
                // découvert en testant l'aller-retour CSV.
                await API.me.addFavorite(e.mangaId, {
                    source: e.source || undefined,
                    title:  e.title  || undefined,
                });
                if (e.status) await API.me.setLibrary(e.mangaId, e.status);
                if (e.category) await API.me.setCategory(e.mangaId, e.category);
                ok++;
            } catch (err) { ko++; }
        }
        MH.toast?.(ko ? `${ok} importée(s), ${ko} en échec` : `${ok} série(s) importée(s)`);
    }

    /** Vue affichée après filtres (BIB-12), ou null avant le premier rendu. */
    let vueCourante = null;
    /** Le libellé du menu dit si le tirage porte sur un filtre, et sur combien. */
    function libelleHasard(liste) {
        const txt = document.getElementById('libRandomTxt');
        if (!txt) return;
        const filtre = liste.length !== favsOfKind().length;
        txt.textContent = filtre
            ? `Au hasard dans ce filtre (${liste.length})`
            : 'Ouvrir une série au hasard';
    }

    function wireArchives() {
        document.getElementById('btnLibArchives')?.addEventListener('click', async () => {
            await chargement;
            voirArchives = !voirArchives;
            render();
        });
    }

    function wireLibRandom() {
        const btn = document.getElementById('btnLibRandom');
        if (!btn) return;
        btn.addEventListener('click', async () => {
            await chargement;   // cliqué pendant le chargement : on attend les séries
            // BIB-12 : le tirage se fait dans la vue affichée (type, statut,
            // catégorie, source, recherche, non lus…), pas dans toute la
            // bibliothèque. Sans rendu encore, on retombe sur le type courant.
            const tout = favsOfKind();
            const pool = vueCourante || tout;
            if (!tout.length) { MH.toast?.('Ta bibliothèque est vide'); return; }
            if (!pool.length) { MH.toast?.('Aucune série dans ce filtre'); return; }
            const f = pool[Math.floor(Math.random() * pool.length)];
            const prog = progressByManga[f.mangaId];
            const href = prog?.chapterId
                ? MH.readerHref(f.mangaId, prog.chapterId, f.source || prog.source)
                : `serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}`;
            MH.toast?.(`Au hasard : ${titreLisible(f)}`);
            setTimeout(() => { window.location.href = href; }, 400);
        });
    }
    // ── « Vérifier les chapitres » (audit UPD-03 à UPD-06) ──
    // Le retour est immédiat et vit DANS le bouton : plus rien ne surgit dans
    // la barre pour pousser la page (208 px de décalage mesurés). Le résultat
    // dit aussi ce qui n'a PAS pu être vérifié, au lieu d'annoncer « à jour »
    // quand un quart des sources ne répond pas.
    function wireLibRefresh() {
        const btn = document.getElementById('btnLibRefresh');
        const status = document.getElementById('libRefreshStatus');
        if (!btn) return;
        const texte = btn.querySelector('.lib-maj-texte');
        const repos = texte ? texte.textContent : '';
        const dire = (t) => { if (texte) texte.textContent = t; };
        btn.addEventListener('click', async () => {
            if (btn.classList.contains('en-cours')) return;
            btn.classList.add('en-cours');
            btn.setAttribute('aria-busy', 'true');
            btn.disabled = true;
            dire('Vérification…');
            if (status) status.textContent = '';
            try {
                const data = await fetchUpdates(undefined, {
                    force: true,
                    onProgress: ({ faits, total }) => { if (total) dire(`${faits} / ${total}`); },
                });
                const ups = data.updates || [];
                const totalNew = ups.reduce((n, u) => n + (u.hasNew ? 1 : 0), 0);
                const totalUnread = ups.reduce((n, u) => n + (u.unreadCount || 0), 0);
                const echecs = (data.failures || []).length;
                render();
                const heure = new Date().toLocaleTimeString((typeof MH !== 'undefined' && MH.locale ? MH.locale() : 'fr-FR'), { hour: '2-digit', minute: '2-digit' });
                if (status) status.textContent = echecs ? `Vérifié à ${heure} · ${echecs} injoignable(s)` : `Vérifié à ${heure}`;
                const bilan = totalNew ? `${totalNew} série(s) avec de nouveaux chapitres`
                    : (totalUnread ? `${totalUnread} chapitre(s) non lu(s)` : (echecs ? 'Aucun nouveau chapitre trouvé' : 'Bibliothèque à jour'));
                MH.toast(echecs ? `${bilan} — ${echecs} série(s) injoignable(s)` : bilan);
            } catch (e) {
                MH.toastErreur(e);
            } finally {
                btn.classList.remove('en-cours');
                btn.removeAttribute('aria-busy');
                btn.disabled = false;
                dire(repos);
            }
        });
    }

    function initTabs() {
        const panels = { library: 'tabLibrary', updates: 'tabUpdates', bookmarks: 'tabBookmarks', downloads: 'tabDownloads' };
        document.querySelectorAll('.lib2-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                // Audit A11Y-03 : aria-selected suit la classe active (l'etat n'existait
                // que visuellement - invisible pour les lecteurs d'ecran).
                document.querySelectorAll('.lib2-tab').forEach(t => {
                    t.classList.remove('active');
                    t.setAttribute('aria-selected', 'false');
                });
                tab.classList.add('active');
                tab.setAttribute('aria-selected', 'true');
                const t = tab.dataset.tab;
                Object.entries(panels).forEach(([k, id]) => {
                    const el = document.getElementById(id); if (el) el.hidden = !(k === t);
                });
                if (t === 'updates') renderAVenir();     // FEA-18
                if (t === 'updates') renderChronologie();
                if (t === 'updates') window.MHNouveautes.categories(favsVisibles());   // MAJ-04
                if (t === 'downloads') renderDownloads();
                if (t === 'bookmarks') renderBookmarks();
                // L'onglet est dans l'adresse : recharger ou revenir le retrouve.
                const adresse = location.pathname + location.search + (t === 'library' ? '' : '#' + t);
                if (adresse !== location.pathname + location.search + location.hash) history.replaceState(history.state, '', adresse);
            });
        });
        // Un lien vers un onglet (bibliotheque.html#updates) l'ouvre.
        if (panels[location.hash.slice(1)]) document.querySelector(`.lib2-tab[data-tab="${location.hash.slice(1)}"]`)?.click();
    }

    // ── SIGNETS (UserData) ──
    async function renderBookmarks() {
        const el = document.getElementById('bmList');
        if (!el) return;
        await window.UserData?.ready?.();
        const items = window.UserData?.getBookmarks?.() || [];
        if (!items.length) {
            MH.poserEtatVide(el, {
                signe: ['栞', 18], titre: 'Aucun signet',
                texte: 'Sur une fiche série, clique sur l’icône signet d’un chapitre pour le retrouver ici.',
            });
            return;
        }
        el.innerHTML = items.map(b => {
            // La page marquée, pas la progression : c'est elle qu'on a voulu retenir.
            const href = MH.readerHref(b.mangaId, b.chapterId, b.source, b.page);
            return `
            <div class="upd-row">
                <a class="upd-cover" href="${href}">
                    <img src="${MH.cover(b.cover, MH.placeholderCover(b.mangaId))}" alt="" loading="lazy" decoding="async">
                </a>
                <div class="upd-info">
                    <a class="upd-name upd-lien" href="${href}">${MH.esc(b.title || b.mangaId)}</a>
                    <div class="upd-meta">${MH.unitLabel(b.source, { short: true })} ${MH.esc(String(b.chapterNum || '?'))}${b.label ? ' · ' + MH.esc(b.label) : ''}${b.source ? ' · ' + MH.esc(b.source) : ''}</div>
                    ${b.note ? `<q class="bm-note">${MH.esc(b.note)}</q>` : ''}
                </div>
                <div class="upd-actions">
                    <a class="btn btn-primary btn-sm" href="${href}">Lire</a>
                    <button class="btn btn-sm upd-danger" data-bmdel="${MH.esc(b.mangaId)}" data-bmchap="${MH.esc(b.chapterId)}">Retirer</button>
                </div>
            </div>`;
        }).join('');
        el.querySelectorAll('[data-bmdel]').forEach(btn => btn.addEventListener('click', () => {
            // UX-01 : un signet retiré se remet d'un geste.
            const avant = items.find(b => String(b.mangaId) === btn.dataset.bmdel && String(b.chapterId) === btn.dataset.bmchap);
            window.UserData.removeBookmark(btn.dataset.bmdel, btn.dataset.bmchap);
            renderBookmarks();
            if (avant && MH.annuler) {
                MH.annuler('Signet retiré', { surAnnulation: () => { window.UserData.addBookmark({ ...avant }); renderBookmarks(); } });
            }
        }));
    }

    async function renderDownloads() {
        const listEl = document.getElementById('dlList');
        const storEl = document.getElementById('dlStorage');
        if (!window.Downloads) { listEl.innerHTML = '<div class="lib2-empty">Téléchargement hors-ligne non disponible sur ce navigateur.</div>'; return; }
        const groups = await window.Downloads.byManga();
        const st = await window.Downloads.storage();
        const fmtMB = b => (b / 1048576).toFixed(1) + ' Mo';
        storEl.textContent = groups.length
            ? `${groups.reduce((n, g) => n + g.chapters.length, 0)} chapitre(s) téléchargé(s) · ${fmtMB(st.usage)} utilisés`
            : '';
        if (!groups.length) {
            MH.poserEtatVide(listEl, {
                signe: ['蔵', 205], titre: 'Aucun chapitre téléchargé',
                texte: 'Ouvre un chapitre et appuie sur l’icône de téléchargement pour le lire hors-ligne.',
            });
            return;
        }
        listEl.innerHTML = groups.map(g => {
            // Lien direct vers le 1er chapitre téléchargé (lecture hors-ligne possible)
            const firstChap = [...g.chapters].sort((a, b) => (a.chapterNum || 0) - (b.chapterNum || 0))[0];
            const readHref = firstChap ? MH.readerHref(g.mangaId, firstChap.chapterId, g.source) : '#';
            return `
            <div class="upd-row">
                <a class="upd-cover" href="${readHref}">
                    <img src="${MH.cover(g.cover, MH.placeholderCover(g.mangaId))}" alt="" loading="lazy" decoding="async">
                </a>
                <div class="upd-info">
                    <a class="upd-name upd-lien" href="${readHref}">${MH.esc(g.title || g.mangaId)}</a>
                    <div class="upd-meta">${g.chapters.length} chapitre(s) · ${g.chapters.slice(0, 5).map(c => 'Ch.' + c.chapterNum).join(', ')}${g.chapters.length > 5 ? '…' : ''}</div>
                </div>
                <button class="btn btn-sm upd-danger" data-dlmanga="${MH.esc(g.mangaId)}">Supprimer</button>
            </div>`;
        }).join('');
        listEl.querySelectorAll('[data-dlmanga]').forEach(b => b.addEventListener('click', async () => {
            await window.Downloads.removeManga(b.dataset.dlmanga);
            renderDownloads();
        }));
    }

    // ── BIBLIOTHÈQUE ──
    async function loadLibrary() {
        const grid = document.getElementById('libGrid');
        // P1.6 : trois appels réseau se succèdent avant le premier rendu, et la
        // grille restait VIDE pendant tout ce temps — indistinguable d'une
        // bibliothèque sans rien dedans. Le squelette dit « ça arrive », et
        // occupe déjà la place que le contenu prendra.
        MH.squelette?.(grid, { n: 12 });
        await MH.loadSourceTypes();   // pour séparer mangas/romans
        await window.UserData?.ready?.();   // épingles + données perso
        try {
            const [favoris, allRead, allProg, reglages] = await Promise.all([
                API.me.favorites(),
                API.me.readChapters(),
                API.me.progress(),
                API.me.settings().catch(() => ({})),
            ]);
            favs = favoris;
            seriesConnues = true;
            readByManga = allRead;
            progressByManga = allProg;
            const lc = reglages?.libCategories ?? reglages?.data?.libCategories;
            window.MHCategories?.recevoir(reglages?.libCatReglages ?? reglages?.data?.libCatReglages);
            MH.cachees?.recevoir(reglages?.libCatMasquees ?? reglages?.data?.libCatMasquees);
            categoriesPerso = Array.isArray(lc) ? lc.filter(c => typeof c === 'string' && c.trim()) : [];
        } catch (e) {
            // Le hub ne repond pas. Avant d'annoncer une panne, on regarde
            // si on a de quoi montrer : une bibliotheque qui disparait
            // parce que le serveur est eteint, c'est la panne qu'on croit
            // avoir a la place de celle qu'on a.
            if (afficherMiroirLocal()) return;
            MH.poserEtatErreur(grid, e, { onRetry: () => { chargement = loadLibrary(); } });
            if (grid.firstChild) grid.firstChild.style.gridColumn = '1/-1';
            return;
        }
        // L'onglet « Mises à jour » a pu s'ouvrir avant l'arrivée des séries.
        if (document.querySelector('.lib2-tab[data-tab="updates"].active')) { renderAVenir(); renderChronologie(); window.MHNouveautes.categories(favsVisibles()); }

        // Rien à chercher, à trier ni à filtrer : la barre d'outils attend la première série.
        document.getElementById('tabLibrary').classList.toggle('sans-serie', !favs.length);
        for (const id of ['btnLibRefresh', 'libSummary']) document.getElementById(id).hidden = !favs.length;
        document.getElementById('btnLibRetraits').hidden = !!favs.length;   // le menu « ⋯ » est caché avec la barre
        if (!favs.length) {
            // Dans son propre bloc : la grille qui remonterait compterait comme un sursaut.
            MH.poserEtatVide(document.getElementById('libVide'), {
                signe: ['書', 65], titre: 'Ta bibliothèque est vide',
                texte: 'Ajoute une série depuis le catalogue : elle t’attendra ici, avec ses nouveaux chapitres.',
                actions: [{ libelle: 'Parcourir le catalogue', href: 'catalogue.html' }, { libelle: 'Reprendre une liste d’ailleurs', href: 'parametres.html#btnImportListe' }],
            });
            return;
        }

        // FEA-08 : une source qui ne donne plus rien depuis une semaine le dit
        // ici, avec la migration de ses séries à portée de clic. Sans attendre :
        // la grille n'a pas besoin de cette réponse pour s'afficher.
        MH.auRepos(() => MH.charger('assets/js/sources-mortes.js')
            .then(() => MH.sourcesMortes.signaler(document.getElementById('tabLibrary'), favs))
            .catch(e => window.MH?.err?.('bibliotheque.js', e)));

        // Pour les favoris sans titre/cover stockés (anciens), on complète via
        // l'API en interrogeant LA SOURCE DU FAVORI (audit N49 : l'ancien code
        // passait par la source courante de l'app — mauvais catalogue dès que le
        // favori venait d'ailleurs, échec silencieux à chaque visite).
        // On affiche TOUT DE SUITE, puis on complète en arrière-plan : avant,
        // la grille attendait que chaque fiche incomplète ait été redemandée à
        // sa source — plusieurs secondes de page vide.
        window.Storage?.cacheLibrary?.(favs);
        renderSummary();
        renderCatTabs();
        renderFilters();
        render();
        // Le contenu utile de cette page, c'est la grille des favoris.
        MH.contenuPret?.('bibliotheque');
        mesurerRythme();
        // La même œuvre suivie sur deux sources : signalée, fusion proposée.
        window.MH?.doublons?.signaler(document.getElementById('libDoublons'), favs, progressByManga);

        // Sans `await` : la page est prête, la suite se fait derrière.
        completerFiches(favs.filter(f => !f.title || !f.cover));
    }

    // ── Compléter les fiches sans titre ni couverture ───────
    //
    // Quatre à la fois, quarante au plus, et surtout : ce qu'on trouve est
    // ENREGISTRÉ (audit UPD-02 / COV-02). Avant, la même recherche repartait à
    // chaque ouverture de la bibliothèque, et la page l'attendait.
    async function completerFiches(manquantes) {
        const file = manquantes.slice(0, 40);
        if (!file.length) return;
        let trouvees = 0;
        const travailler = async () => {
            while (file.length) {
                const f = file.shift();
                try {
                    // BUG-01 : le repli « best-effort » interrogeait la source
                    // COURANTE. Il ne complétait donc pas la fiche, il y
                    // recopiait le titre et la couverture d'une AUTRE œuvre,
                    // sans que rien ne le signale. Un favori sans source reste
                    // affiché tel quel — incomplet et visiblement incomplet.
                    if (!f.source) continue;
                    const m = await API.mangas.getFrom(f.source, f.mangaId);
                    const ajout = {};
                    if (!f.title && m.title) { f.title = m.title; ajout.title = m.title; }
                    const image = m.cover || m.coverThumb;
                    if (!f.cover && image) { f.cover = image; ajout.cover = image; }
                    if (ajout.title || ajout.cover) {
                        trouvees++;
                        await API.me.completerFavori(f.mangaId, ajout).catch(e => window.MH?.err?.('bibliotheque.js', e));
                    }
                } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
            }
        };
        await Promise.all([travailler(), travailler(), travailler(), travailler()]);
        if (trouvees) {
            window.Storage?.cacheLibrary?.(favs);
            render();
        }
        // La source n'avait pas d'image : le serveur cherchera ailleurs (COV-01).
        manquantes.slice(0, 40).filter(f => !f.cover && f.title).forEach(f =>
            document.dispatchEvent(new CustomEvent('mh:couverture-absente', { detail: { mangaId: f.mangaId } })));
    }

    // Non-lus EXACTS uniquement : ceux du scan en cours, sinon ceux que le
    // serveur a gardés du dernier scan (migration 22). L'ancienne estimation
    // « dernier chapitre − chapitres lus » affichait 65 740 non-lus sur une
    // bibliothèque de 490 séries. Une série jamais vérifiée compte 0 et
    // n'affiche pas de pastille, plutôt qu'un chiffre inventé.
    function unreadCount(f) {
        const srv = updatesByManga[f.mangaId];
        if (srv && typeof srv.unreadCount === 'number') return srv.unreadCount;
        return typeof f.unreadCount === 'number' ? f.unreadCount : 0;
    }
    const nonVerifiee = (f) => !updatesByManga[f.mangaId] && typeof f.unreadCount !== 'number';

    // ── Ce qui filtre, et comment tout relâcher ─────────────
    //
    // La bibliothèque peut porter CINQ filtres en même temps — type
    // (manga/roman), statut ou catégorie, source, « non lus », et la recherche.
    // Rien ne disait lesquels étaient actifs, et rien ne permettait de tout
    // relâcher d'un geste : il fallait retrouver chaque puce allumée dans une
    // barre qui en compte parfois vingt.
    //
    // Le catalogue résout exactement ce problème depuis l'audit — un bloc
    // « Filtres actifs » avec des puces qu'on retire une à une. On reprend le
    // même geste ici : deux pages qui filtrent doivent se filtrer de la même
    // façon, sinon on réapprend à chaque écran.
    // ── Vue chronologique : ce qui est sorti, tous titres confondus ──
    // L'onglet « Mises à jour » rangeait par retard de lecture, et restait vide
    // tant qu'on n'avait pas lancé de vérification. Or la date de la dernière
    // sortie est déjà gardée sur chaque favori (migration 22) : on peut dire
    // tout de suite ce qui est sorti aujourd'hui, hier, cette semaine.
    const TRANCHES = [
        { libelle: 'Aujourd’hui', jusqua: 0 },
        { libelle: 'Hier', jusqua: 1 },
        { libelle: 'Cette semaine', jusqua: 7 },
        { libelle: 'Ce mois-ci', jusqua: 30 },
    ];
    /** Favoris sortis depuis 30 jours, par tranche, du plus récent au plus ancien. */
    function grouperParSortie(liste, maintenant = new Date()) {
        const minuit = new Date(maintenant); minuit.setHours(0, 0, 0, 0);
        const joursDepuis = (d) => Math.max(0, Math.ceil((minuit - new Date(d)) / 86400000));
        const datees = liste
            .filter(f => f.latestAt && !Number.isNaN(new Date(f.latestAt).getTime()))
            .filter(f => new Date(f.latestAt) <= maintenant)
            .sort((a, b) => new Date(b.latestAt) - new Date(a.latestAt));
        const groupes = TRANCHES.map(t => ({ libelle: t.libelle, items: [] }));
        for (const f of datees) {
            const j = joursDepuis(f.latestAt);
            const i = TRANCHES.findIndex(t => j <= t.jusqua);
            if (i >= 0) groupes[i].items.push(f);
        }
        return groupes.filter(g => g.items.length);
    }
    function renderChronologie() {
        const el = document.getElementById('updChrono');
        if (!el) return;
        const groupes = grouperParSortie(favsOfKind());
        if (!groupes.length) { el.hidden = true; el.innerHTML = ''; el.removeAttribute('aria-labelledby'); return; }
        el.hidden = false;
        el.setAttribute('aria-labelledby', 'updChronoTitre');
        el.innerHTML = `<h2 class="upd-chrono-titre" id="updChronoTitre">Sorti récemment</h2>`
            + groupes.map((g, i) => `<div class="upd-chrono-groupe">
                <div class="upd-chrono-tete"><h3 class="upd-chrono-tranche">${MH.esc(g.libelle)} <span class="cnt">${g.items.length}</span></h3>
                    ${g.items.some(f => unreadCount(f) !== 0) && API.isLoggedIn() ? `<button class="btn btn-ghost btn-sm" data-nouv="dl" data-groupe="${i}">Tout télécharger</button>
                    <button class="btn btn-ghost btn-sm" data-nouv="lu" data-groupe="${i}">Tout marquer lu</button>` : ''}</div>
                ${g.items.map(f => {
                    const u = unreadCount(f);
                    const unit = MH.unitLabel(f.source, { short: true });
                    return `<a class="upd-chrono-ligne" href="serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}">
                        <img src="${MH.cover(f.cover, MH.placeholderCover(f.mangaId))}" alt="" loading="lazy" decoding="async">
                        <span class="upd-chrono-nom">${MH.esc(titreLisible(f))}</span>
                        <span class="upd-chrono-meta">${f.lastChapter != null ? `${MH.esc(unit)} ${MH.esc(String(f.lastChapter))}` : ''}${u > 0 ? ` · <strong>${u} non lu${u > 1 ? 's' : ''}</strong>` : ''} · ${MH.esc(MH.relTime(f.latestAt))}</span>
                    </a>`;
                }).join('')}
            </div>`).join('');
        // MAJ-01 : agir sur tout un groupe.
        window.MHNouveautes.brancher(el, groupes.map(g => ({ items: g.items.map(f => ({ mangaId: f.mangaId, source: f.source, title: titreLisible(f), cover: f.cover, nonLus: unreadCount(f) })) })), (ids, lus) => {
            ids.forEach(id => {
                const avant = updatesByManga[id], f = favs.find(x => x.mangaId === id);
                if (lus) { avantLecture.set(id, { avant, nonLus: f?.unreadCount }); updatesByManga[id] = { unreadCount: 0, latest: avant?.latest, hasNew: false }; if (f) f.unreadCount = 0; return; }
                const a = avantLecture.get(id);
                if (a?.avant) updatesByManga[id] = a.avant; else delete updatesByManga[id];
                if (f) f.unreadCount = a?.nonLus;
            });
            render(); renderChronologie();
        });
    }
    const avantLecture = new Map();   // pour « Annuler » : le compte de non-lus d'avant

    // ── FEA-18 : à venir — la prochaine sortie, estimée ──────────
    // Le rythme de parution est déjà mesuré sur chaque favori (migration 27 :
    // écart médian entre les dix dernières sorties, « hebdo » ou « mensuel »
    // quand il est régulier). Dernière sortie + écart = la prochaine, à un
    // jour ou deux près. On ne l'affiche QUE pour un rythme régulier : pour
    // une série irrégulière ou à l'arrêt, une date serait une invention.
    //
    // Une sortie attendue et pas encore vue passe « En retard », mais pas
    // indéfiniment : au-delà d'un écart entier de retard, la série est
    // probablement en pause, et la garder ici serait du bruit.
    const TRANCHES_AVENIR = [
        { libelle: 'En retard', jusqua: -1 },
        { libelle: 'Aujourd’hui', jusqua: 0 },
        { libelle: 'Demain', jusqua: 1 },
        { libelle: 'Cette semaine', jusqua: 7 },
        { libelle: 'Dans deux semaines', jusqua: 14 },
    ];
    const RYTHMES_DATABLES = new Set(['hebdo', 'mensuel']);
    /** Sorties attendues dans les 14 jours, par tranche, la plus proche d'abord. */
    function grouperAVenir(liste, maintenant = new Date()) {
        const JOUR = 86400000;
        const minuit = new Date(maintenant); minuit.setHours(0, 0, 0, 0);
        const groupes = TRANCHES_AVENIR.map(t => ({ libelle: t.libelle, items: [] }));
        const datees = [];
        for (const f of liste || []) {
            if (!RYTHMES_DATABLES.has(f.rythme) || !(f.rythmeJours > 0)) continue;
            if (f.status === 'completed' || f.status === 'dropped') continue;
            const derniere = new Date(f.latestAt).getTime();
            if (!Number.isFinite(derniere)) continue;
            const attendu = new Date(derniere + f.rythmeJours * JOUR);
            const jourAttendu = new Date(attendu); jourAttendu.setHours(0, 0, 0, 0);
            const dans = Math.round((jourAttendu - minuit) / JOUR);
            if (dans < 0 && -dans > f.rythmeJours) continue;   // probablement en pause
            datees.push({ f, attendu, dans });
        }
        datees.sort((a, b) => a.attendu - b.attendu);
        for (const d of datees) {
            const i = TRANCHES_AVENIR.findIndex(t => (t.jusqua < 0 ? d.dans < 0 : d.dans <= t.jusqua));
            if (i >= 0) groupes[i].items.push({ ...d.f, attendu: d.attendu.toISOString(), dans: d.dans });
        }
        return groupes.filter(g => g.items.length);
    }
    function renderAVenir() {
        const el = document.getElementById('updAVenir');
        if (!el) return;
        const groupes = grouperAVenir(favsOfKind());
        if (!groupes.length) { el.hidden = true; el.innerHTML = ''; el.removeAttribute('aria-labelledby'); return; }
        el.hidden = false;
        el.setAttribute('aria-labelledby', 'updAVenirTitre');
        el.innerHTML = `<div class="upd-chrono-tete"><h2 class="upd-chrono-titre" id="updAVenirTitre">À venir</h2><a class="btn btn-ghost btn-sm" href="calendrier.html">Voir le calendrier</a></div>
            <p class="upd-avenir-note">Estimé d’après le rythme des dernières sorties, à un jour ou deux près.</p>`
            + groupes.map(g => `<div class="upd-chrono-groupe">
                <h3 class="upd-chrono-tranche">${MH.esc(g.libelle)} <span class="cnt">${g.items.length}</span></h3>
                ${g.items.map(f => {
                    const unit = MH.unitLabel(f.source, { short: true });
                    const suivant = f.lastChapter != null && Number.isFinite(Number(f.lastChapter)) ? `${unit} ${Math.floor(Number(f.lastChapter)) + 1} · ` : '';
                    const quand = f.dans < 0 ? `attendu le ${MH.date(f.attendu)}` : `vers le ${MH.date(f.attendu)}`;
                    return `<a class="upd-chrono-ligne" href="serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}">
                        <img src="${MH.cover(f.cover, MH.placeholderCover(f.mangaId))}" alt="" loading="lazy" decoding="async">
                        <span class="upd-chrono-nom">${MH.esc(titreLisible(f))}</span>
                        <span class="upd-chrono-meta">${MH.esc(suivant)}<span>${MH.esc(quand)}</span> · <span>${MH.esc(libelleRythme(f))}</span></span>
                    </a>`;
                }).join('')}
            </div>`).join('');
    }

    const RYTHMES = { hebdo: [0, 'Chaque semaine'], mensuel: [1, 'Chaque mois'], irregulier: [2, 'Irrégulier'], arret: [3, 'À l’arrêt'] };
    function ordreRythme(f) { return RYTHMES[f.rythme]?.[0] ?? 4; }
    /** « Chaque semaine (tous les 7 j) » — pour l'infobulle et la vue liste. */
    function libelleRythme(f) {
        const r = RYTHMES[f.rythme];
        if (!r) return '';
        if (f.rythme === 'hebdo' && f.rythmeJours && f.rythmeJours < 5) return `Plusieurs fois par semaine (tous les ${f.rythmeJours} j)`;
        return f.rythmeJours && f.rythme !== 'arret' ? `${r[1]} (tous les ${f.rythmeJours} j)` : r[1];
    }

    // Le rythme RÉEL : temps de lecture mesuré ÷ chapitres lus. En dessous de
    // dix chapitres, la moyenne ne veut rien dire : on garde l'estimation.
    async function mesurerRythme() {
        try {
            const t = await API.me.tempsLecture(1);
            const lus = Object.values(readByManga || {}).reduce((n, l) => n + (Array.isArray(l) ? l.length : 0), 0);
            if (!t?.mesure || lus < 10) return;
            minutesParChapitre = Math.min(60, Math.max(1, Math.round(t.totalSecondes / 60 / lus)));
            tempsMesure = true;
            renderFilters();
            if (budget) render();
        } catch (e) { /* hors ligne ou ancien serveur : l'estimation reste */ }
    }

    function filtresActifs() {
        const out = [];
        if (kindFilter && kindFilter !== 'all') {
            out.push({ l: kindFilter === 'novel' ? 'Romans' : 'Mangas', off: () => { kindFilter = 'all'; } });
        }
        if (filter.type === 'status') {
            out.push({ l: (STATUS[filter.value] || [filter.value])[0], off: () => { filter = { type: 'all', value: null }; } });
        }
        if (sourceFilter) out.push({ l: sourceFilter, off: () => { sourceFilter = null; } });
        if (unreadOnly) out.push({ l: 'Non lus', off: () => { unreadOnly = false; } });
        if (budget) out.push({ l: `À finir : ${BUDGETS.find(b => b.min === budget)?.libelle.toLowerCase()}`, off: () => { budget = null; } });
        if (voirArchives) out.push({ l: 'Archivées', off: () => { voirArchives = false; } });
        const q = (document.getElementById('libSearch')?.value || '').trim();
        if (q) {
            out.push({ l: `« ${q} »`, off: () => {
                const champ = document.getElementById('libSearch');
                if (champ) champ.value = '';
            } });
        }
        return out;
    }

    /** Relâche tout, d'un seul geste. */
    function effacerFiltres() {
        filtresActifs().forEach((f) => f.off());
        render();
    }

    function renderResumeFiltres() {
        const zone = document.getElementById('libFilterSummary');
        if (!zone) return;
        const actifs = filtresActifs();
        if (!actifs.length) { zone.hidden = true; zone.innerHTML = ''; return; }
        zone.hidden = false;
        zone.innerHTML = `<span class="lib2-resume-label">Filtres actifs</span>`
            + actifs.map((f, i) => `
                <button type="button" class="lib2-resume-chip" data-off="${i}"
                        aria-label="Retirer le filtre ${MH.esc(f.l)}">
                    ${MH.esc(f.l)}${MH.icon('fermer', 14)}
                </button>`).join('')
            + `<button type="button" class="lib2-resume-tout" id="libFiltersClear">Tout effacer</button>`;

        zone.querySelectorAll('[data-off]').forEach((b) => {
            b.addEventListener('click', () => {
                // On relit la liste au clic : l'index vaut pour l'état AFFICHÉ,
                // et cet état a pu changer entre le rendu et le clic.
                const liste = filtresActifs();
                liste[Number(b.dataset.off)]?.off();
                render();
            });
        });
        zone.querySelector('#libFiltersClear')?.addEventListener('click', effacerFiltres);
    }

    function renderFilters() {
        renderResumeFiltres();
        const el = document.getElementById('libFilters');
        if (!el) return;
        const sc = {}, cc = {};
        const vis = favsVisibles();
        vis.forEach(f => { if (f.status) sc[f.status] = (sc[f.status] || 0) + 1; });
        vis.forEach(f => { if (f.category) cc[f.category] = (cc[f.category] || 0) + 1; });

        const chip = (type, val, label, count, on) =>
            `<button class="lib2-chip ${on ? 'on' : ''}" aria-pressed="${!!on}" data-ftype="${type}" data-fval="${MH.esc(val == null ? '' : val)}">${MH.esc(label)}${count != null ? `<span class="cnt">${count}</span>` : ''}</button>`;

        // Segment Mangas / Romans (n'apparaît que si la biblio contient des deux)
        const nManga = vis.filter(f => !MH.isNovelSource(f.source)).length;
        const nNovel = vis.filter(f => MH.isNovelSource(f.source)).length;
        let kindHtml = '';
        if (nManga && nNovel) {
            const k = (val, label, count) =>
                `<button class="lib2-kind ${kindFilter === val ? 'on' : ''}" aria-pressed="${kindFilter === val}" data-kind="${val}">${label}<span class="cnt">${count}</span></button>`;
            kindHtml = `<div class="lib2-kinds">${k('all', 'Tout', vis.length)}${k('manga', 'Mangas', nManga)}${k('novel', 'Romans', nNovel)}</div>`;
        }

        let html = '<div class="lib-filter-group"><div class="lib-filter-label">Statut</div><div class="lib-filter-chips">'
            + chip('all', '', 'Tous', favsOfKind().length, filter.type === 'all');
        Object.keys(STATUS).forEach(s => { if (sc[s]) html += chip('status', s, STATUS[s][0], sc[s], filter.type === 'status' && filter.value === s); });
        html += '</div></div>';
        void cc;

        // Filtre par source (n'apparaît que si la biblio compte plusieurs sources)
        const srcCount = {};
        favsOfKind().forEach(f => { const s = f.source || 'mangadex'; srcCount[s] = (srcCount[s] || 0) + 1; });
        let srcHtml = '';
        const sources = Object.keys(srcCount);
        if (sources.length > 1) {
            srcHtml = '<div class="lib-filter-group"><div class="lib-filter-label">Source</div><div class="lib-filter-chips">' +
                `<button class="lib2-chip ${!sourceFilter ? 'on' : ''}" aria-pressed="${!sourceFilter}" data-src="">Toutes</button>` +
                sources.sort().map(s => `<button class="lib2-chip ${sourceFilter === s ? 'on' : ''}" aria-pressed="${sourceFilter === s}" data-src="${MH.esc(s)}">${MH.esc(nomSource(s))}<span class="cnt">${srcCount[s]}</span></button>`).join('')
                + '</div></div>';
        }
        // Bascule « Non lus uniquement »
        const unreadHtml = `<div class="lib-filter-group"><div class="lib-filter-label">Lecture</div><div class="lib-filter-chips">
            <button class="lib2-chip ${unreadOnly ? 'on' : ''}" aria-pressed="${!!unreadOnly}" id="chipUnread" title="N'afficher que les séries avec des chapitres non lus">Avec des non-lus</button></div></div>`;
        const budgetHtml = `<div class="lib-filter-group"><div class="lib-filter-label">À finir en</div><div class="lib-filter-chips">
            ${BUDGETS.map(b => `<button class="lib2-chip ${budget === b.min ? 'on' : ''}" aria-pressed="${budget === b.min}" data-budget="${b.min}"
                title="${tempsMesure ? `D'après ton rythme mesuré : ${minutesParChapitre} min par chapitre` : 'Estimé à 6 min par chapitre, le temps que ton rythme soit mesuré'}">${b.libelle}<span class="cnt">${b.detail}</span></button>`).join('')}
            </div></div>`;
        const kindGroup = kindHtml ? `<div class="lib-filter-group"><div class="lib-filter-label">Type</div>${kindHtml}</div>` : '';
        el.innerHTML = kindGroup + html + srcHtml + unreadHtml + budgetHtml
            + (filtresActifs().length ? '<button type="button" class="lib-filter-reset" id="libFilterReset">Tout effacer</button>' : '');
        el.querySelector('#libFilterReset')?.addEventListener('click', () => { effacerFiltres(); renderFilters(); });
        const nb = filtresActifs().filter(f => !f.l.startsWith('«')).length;
        const badge = document.getElementById('libFilterCount');
        if (badge) { badge.hidden = !nb; badge.textContent = String(nb); }
        document.getElementById('btnLibFilters')?.classList.toggle('is-active', nb > 0);

        el.querySelectorAll('[data-src]').forEach(ch => ch.addEventListener('click', () => {
            sourceFilter = ch.dataset.src || null;
            renderFilters(); render();
        }));

        el.querySelectorAll('.lib2-kind').forEach(ch => ch.addEventListener('click', () => {
            kindFilter = ch.dataset.kind;
            renderFilters(); render();
        }));
        el.querySelector('#chipUnread')?.addEventListener('click', () => {
            unreadOnly = !unreadOnly; renderFilters(); render();
        });
        el.querySelectorAll('[data-budget]').forEach(ch => ch.addEventListener('click', () => {
            budget = budget === +ch.dataset.budget ? null : +ch.dataset.budget;
            renderFilters(); render();
        }));
        el.querySelectorAll('.lib2-chip:not(#chipUnread):not([data-budget])').forEach(ch => ch.addEventListener('click', () => {
            filter = { type: ch.dataset.ftype, value: ch.dataset.fval || null };
            renderFilters(); render();
        }));
    }

    // ── Rangée « Reprendre où j'en étais » (audit §10.3) ──
    // Les séries en cours de lecture, triées par lecture la plus récente. Remonte
    // l'info la plus utile là où l'œil regarde, au lieu de la cacher dans un onglet.
    function renderResume() {
        const box = document.getElementById('libResume');
        if (!box) return;
        // En mode sélection ou avec un filtre actif, on masque la rangée pour ne pas gêner.
        const active = selectMode || filter.type !== 'all' || unreadOnly || budget || sourceFilter || catTab !== '__all';
        const inProgress = favsOfKind()
            .filter(f => progressByManga[f.mangaId]?.chapterId)
            .sort((a, b) => new Date(progressByManga[b.mangaId]?.updatedAt || 0) - new Date(progressByManga[a.mangaId]?.updatedAt || 0))
            .slice(0, 8);
        if (active || inProgress.length < 2) { box.hidden = true; box.innerHTML = ''; return; }
        box.hidden = false;
        box.innerHTML = `
            <div class="lib2-section-head"><h2>Reprendre où j'en étais</h2></div>
            <ul class="rep-suite rep-suite--rail">${inProgress.map(f => {
                const prog = progressByManga[f.mangaId];
                const u = unreadCount(f);
                const href = MH.readerHref(f.mangaId, prog.chapterId, f.source || prog.source);
                const unit = MH.unitLabel(f.source, { short: true });
                // Un roman range son pourcentage dans `page` ; un manga, sa page sur le total.
                const pct = MH.isNovelSource(f.source) ? prog.page : prog.totalPages > 0 ? Math.round((prog.page / prog.totalPages) * 100) : 0;
                return `
                <li class="rep-ligne"><a class="rep-lien" href="${href}">
                    <span class="rep-couv"><img src="${MH.cover(f.cover, MH.placeholderCover(f.mangaId))}" alt="" loading="lazy" decoding="async" data-repli="cacher"></span>
                    <span class="rep-texte"><span class="rep-titre">${MH.esc(titreLisible(f))}</span>
                        <span class="rep-ou">${unit} ${MH.esc(MH.chapNum(prog.chapter))}${u > 0 ? ` · <b class="lib2-nonlus">${u} à lire</b>` : ''}</span>
                        ${pct > 0 ? `<span class="rep-jauge" aria-hidden="true"><span style="--part:${Math.min(100, pct)}%"></span></span>` : ''}</span>
                </a></li>`;
            }).join('')}</ul>`;
    }

    // Favoris filtrés par type (manga/roman)
    /** CPT-10 : sans les catégories cachées, tant qu'on ne les a pas montrées. */
    // BIB-20 : les séries archivées sortent des vues ; « Séries archivées »
    // les montre seules, le temps de les retrouver ou de les rendre.
    let voirArchives = false;
    const favsVisibles = () => {
        const base = MH.cachees ? favs.filter(MH.cachees.visible) : favs;
        return base.filter(f => (voirArchives ? !!f.archivedAt : !f.archivedAt));
    };
    function peindreArchives() {
        const n = favs.filter(f => f.archivedAt).length;
        const txt = document.getElementById('libArchivesTxt');
        const btn = document.getElementById('btnLibArchives');
        if (btn) btn.hidden = !n && !voirArchives;
        if (txt) txt.textContent = voirArchives ? 'Revenir à la bibliothèque' : `Séries archivées (${n})`;
    }
    async function archiverSerie(id, archive) {
        const f = favs.find(x => String(x.mangaId) === String(id));
        if (!f || !API.me.archiverFavori) return;
        try {
            const r = await API.me.archiverFavori(f.mangaId, archive);
            f.archivedAt = archive ? (r && r.archivedAt) || new Date().toISOString() : null;
        } catch (e) { MH.toastErreur?.(e); return; }
        render();
        MH.bandeau(archive
            ? `« ${titreLisible(f)} » archivée : hors des vues et des vérifications, progression gardée`
            : `« ${titreLisible(f)} » revient dans la bibliothèque`, {
            action: 'Annuler', duree: 6000,
            onAction: () => archiverSerie(f.mangaId, !archive),
        });
    }
    // Le menu des cartes (cartes-gestes.js) propose l'entrée quand la page
    // sait archiver.
    /** BIB-15 : la saga d'une série, depuis le menu de sa carte. */
    async function rangerSaga(id) {
        try {
            await MH.charger('assets/js/sagas.js');
            await MH.sagas.ouvrir({ favs, nom: favs.find(x => String(x.mangaId) === String(id))?.saga, depart: [id],
                surChangement: () => { window.Storage?.cacheLibrary?.(favs); render(); } });
        } catch (e) { MH.toastErreur?.(e); }
    }
    MH.archivage = {
        saga: rangerSaga,
        estArchivee: (id) => !!favs.find(x => String(x.mangaId) === String(id))?.archivedAt,
        basculer: (id) => archiverSerie(id, !favs.find(x => String(x.mangaId) === String(id))?.archivedAt),
    };
    function favsOfKind() {
        const base = favsVisibles();
        if (kindFilter === 'manga') return base.filter(f => !MH.isNovelSource(f.source));
        if (kindFilter === 'novel') return base.filter(f => MH.isNovelSource(f.source));
        return base;
    }

    function render() {
        const grid = document.getElementById('libGrid');
        // un clic pendant le chargement laisse le squelette en place
        if (!seriesConnues && !favs.length) return;
        // Le résumé des filtres se rafraîchit ICI, et non dans `renderFilters`
        // seul : celui-ci n'est appelé que par les puces, alors que la
        // RECHERCHE — qui est aussi un filtre — n'appelle que `render()`. Taper
        // un mot rétrécissait donc la liste sans que le résumé le dise.
        renderResumeFiltres();
        for (const [vue, classe] of [['grid', 'lib2-grid'], ['list', 'lib2-list'], ['table', 'lib2-table'], ['dos', 'lib2-etagere']]) grid.classList.toggle(classe, viewMode === vue);
        if (viewMode === 'table') grid.style.setProperty('--lt-colonnes', window.MHTableau.gabarit());
        // Même raison que le résumé ci-dessus : `render()` est le seul point
        // par lequel TOUT changement de filtre passe. S'accrocher aux dix-sept
        // endroits qui les modifient reviendrait à en oublier un au prochain
        // ajout — c'est exactement ce qui était arrivé au résumé.
        const select = document.getElementById('libSort');
        // Le `<select>` reste la commande vivante ; `tri` la suit pour que le
        // stockage et l'URL aient quelque chose à retenir. Au premier rendu
        // c'est l'inverse : la valeur restaurée est posée DANS le select.
        if (select) {
            if (!triPose) { triPose = true; if (select.value !== tri) select.value = tri; const g = document.getElementById('libGroup'); if (g) g.value = groupe; }
            tri = select.value;
        }
        const selGroupe = document.getElementById('libGroup');
        if (selGroupe && window.MHGroupes) groupe = window.MHGroupes.MODES[selGroupe.value] ? selGroupe.value : '';
        sauverFiltres();
        ecrireURL();
        window.MHVues.peindre();
        renderResume();
        const q = (document.getElementById('libSearch').value || '').toLowerCase();
        const sort = tri;
        // Set des mangas ayant au moins un signet (audit §10.3 : icône signet sur la carte)
        const bmSet = new Set((window.UserData?.getBookmarks?.() || []).map(b => b.mangaId));

        // FEA-21 : « #prêté » dans la recherche filtre sur l'étiquette.
        const tagQ = q.startsWith('#') ? q.slice(1).trim() : null;
        let list = favsOfKind().filter(f => !q || (tagQ !== null
            ? (!tagQ || (f.etiquettes || []).includes(tagQ))
            : (f.title || '').toLowerCase().includes(q)));
        if (filter.type === 'status')   list = list.filter(f => f.status === filter.value);
        if (catTab === '__none') list = list.filter(f => !f.category);
        else if (catTab !== '__all') list = list.filter(f => f.category === catTab);
        if (sourceFilter)               list = list.filter(f => (f.source || 'mangadex') === sourceFilter);
        if (unreadOnly)                 list = list.filter(f => unreadCount(f) > 0);
        if (budget)                     list = list.filter(f => tientDans(unreadCount(f), minutesParChapitre, budget));

        if (sort === 'title')    list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
        if (sort === 'unread')   list.sort((a, b) => unreadCount(b) - unreadCount(a));
        if (sort === 'progress') list.sort((a, b) => (progressByManga[b.mangaId]?.chapter || 0) - (progressByManga[a.mangaId]?.chapter || 0));
        if (sort === 'recent-read') list.sort((a, b) =>
            new Date(progressByManga[b.mangaId]?.updatedAt || 0) - new Date(progressByManga[a.mangaId]?.updatedAt || 0));
        // Audit AMEL-32 : « a rattraper ». Le tri « unread » existait deja mais
        // gardait les series a jour dans la liste ; ici on ECARTE celles sans
        // retard — une vue « a rattraper » qui montre ce qui est deja lu ne
        // sert a rien.
        if (sort === 'backlog') {
            list = list.filter(f => unreadCount(f) > 0)
                .sort((a, b) => unreadCount(b) - unreadCount(a));
        }
        // Audit AMEL-35 : derniere parution connue de la source, pour voir
        // quelles series bougent encore. Celles dont on ne sait rien passent
        // derriere plutot que devant : une absence d'information n'est pas une
        // activite recente.
        if (sort === 'activity') {
            const quand = (f) => {
                const u = updatesByManga[f.mangaId];
                const d = u?.latest?.publishedAt || f.latestAt;
                return d ? new Date(d).getTime() || 0 : 0;
            };
            list.sort((a, b) => quand(b) - quand(a));
        }
        // 'recent' = ordre par défaut (added_at desc)

        // Rythme de parution : ce qui sort chaque semaine d'abord, puis chaque
        // mois, l'irrégulier, l'arrêté ; ce qu'on ne sait pas encore derrière.
        // À rythme égal, la cadence la plus serrée devant.
        if (sort === 'rythme') list.sort((a, b) => ordreRythme(a) - ordreRythme(b)
            || (a.rythmeJours ?? 999) - (b.rythmeJours ?? 999));

        if (sort === 'status') list.sort((a, b) => Object.keys(STATUS).indexOf(a.status) - Object.keys(STATUS).indexOf(b.status));
        if (sort === 'source') list.sort((a, b) => (MH.sourceName?.(a.source) || '').localeCompare(MH.sourceName?.(b.source) || ''));
        if (viewMode === 'table' && triInverse) list.reverse();

        // Épingles toujours en tête (stable vis-à-vis du tri choisi)
        const pinned = (f) => window.UserData?.isPinned?.(f.mangaId, f.source) ? 0 : 1;
        list.sort((a, b) => pinned(a) - pinned(b));

        vueCourante = list;
        libelleHasard(list);
        peindreArchives();
        if (!list.length) {
            // La branche vide sortait AVANT l'annonce : le cas qui merite le
            // plus d'etre dit — « il n'y a plus rien » — etait le seul a ne
            // rien dire. Vu en cherchant « zzzqqq » : la grille se vidait et
            // la region live gardait « 496 series ».
            annoncerResultats(0, q);
            fenetre?.quitter();
            derniereSuite = '';
            window.MHVues.index({ liste: [], actif: false });
            // Une bibliothèque vide et un filtre trop étroit ne se soignent
            // pas pareil : le premier s'emplit depuis le catalogue, le second
            // en relâchant le filtre. Les confondre laisse sans issue.
            //
            // TROIS vides, et non deux. « Aucune série ici — ajoute une série
            // depuis le catalogue » s'affichait AUSSI quand la bibliothèque
            // était pleine et le filtre trop étroit : le message envoyait
            // chercher au catalogue une série qu'on possède déjà. C'est la
            // confusion SRC-02 appliquée aux filtres.
            const actifs = filtresActifs();
            MH.poserEtatVide(grid, unreadOnly && actifs.length === 1
                ? { signe: ['済', 150], titre: 'Tout est à jour',
                    texte: 'Aucune série suivie n\'a de chapitre non lu.',
                    actions: [{ libelle: 'Voir toute la bibliothèque', onClick: () => {
                        unreadOnly = false; render();
                    } }] }
                : actifs.length
                    ? { signe: ['探', 252], titre: 'Aucune série ne correspond',
                        texte: `Ta bibliothèque n'est pas vide : ${actifs.length} filtre(s) la réduisent à rien — ${actifs.map(f => f.l).join(', ')}.`,
                        actions: [{ libelle: 'Effacer les filtres', onClick: effacerFiltres }] }
                    : { signe: ['書', 65], titre: 'Aucune série ici',
                        texte: 'Ajoute une série depuis le catalogue pour la retrouver dans ta bibliothèque.',
                        actions: [{ libelle: 'Découvrir le catalogue', href: 'catalogue.html' }] });
            if (grid.firstChild) grid.firstChild.style.gridColumn = '1/-1';
            return;
        }

        // Même liste, même ordre : c'est un rafraîchissement (pastilles, scan), pas
        // un nouveau filtre. Repartir de la première tranche faisait perdre sa
        // place à qui avait défilé loin.
        // BIB-14 : les en-têtes de section sont des lignes de plus à peindre.
        const aPeindre = groupe && window.MHGroupes
            ? window.MHGroupes.aplatir(list, groupe, { replies: window.MHGroupes.replies(groupe), nomSource: (id) => MH.sourceName?.(id), estRoman: (id) => MH.isNovelSource(id) })
            : list;
        const suite = aPeindre.map(f => (f.__groupe ? '#' + f.cle + (f.replie ? '-' : '+') : f.mangaId)).join('\n');
        const garder = suite === derniereSuite ? { n: renderedCount, ou: window.MHVues.ancre() } : null;
        derniereSuite = suite;
        const ancienne = renderList;
        renderList = aPeindre;
        renderBmSet = bmSet;
        renderedCount = 0;
        window.MHVues.index({ liste: list, actif: sort === 'title' && !groupe, estEpingle: (f) => !pinned(f), aller: allerA });
        annoncerResultats(list.length, q);
        // Des tranches du rendu précédent peuvent encore attendre un temps mort :
        // le jeton les neutralise, sans quoi un tri rapidement suivi d'un autre
        // mélangerait les deux listes.
        const token = ++renderToken;
        const entete = viewMode === 'table' ? window.MHTableau.entete(tri, triInverse) : '';
        // BIB-01 : au-delà, la grille ne pose que les rangées proches de l'écran.
        if (aPeindre.length > SEUIL && window.MH.grilleFenetre) { poserFenetre(grid, aPeindre, { entete, garder, ancienne }); return; }
        fenetre?.quitter();
        grid.innerHTML = entete;
        appendChunk(token);
        while (garder && renderedCount < garder.n && renderedCount < renderList.length) appendChunk(token);
        if (garder) window.MHVues.reprendre(garder.ou);
    }

    /** Une bibliothèque longue : le module arrive à la première, puis tout passe par lui. */
    function poserFenetre(grid, liste, { entete, garder, ancienne }) {
        const ou = garder ? garder.ou : window.MHVues.ancre();
        fenetre = fenetre || window.MH.grilleFenetre(grid, { rendre: elementHTML, pleine: (f) => !!f.__groupe,
            largeur: (f) => window.MHTableau.epaisseur(totalDe(f)) });
        renderedCount = liste.length;
        fenetre.poser(liste, { entete, memes: !!garder, inegales: viewMode === 'dos' });
        // On revient d'une série : la même série au même endroit. Un nombre de
        // pixels ne suffit pas, les rangées jamais vues ont une hauteur estimée.
        if (!placeRendue) {
            placeRendue = true;
            const p = lirePlace(), k = p ? liste.findIndex((f) => f.mangaId === p.id) : -1;
            if (k >= 0) { window.MH.placeTenue = true; fenetre.allerA(k, p.haut); return; }
        }
        if (garder) { window.MHVues.reprendre(ou); return; }
        // Une série de moins (ou de plus) : on reste où on était. Une autre liste : on repart du début.
        const i = ou.id && voisines(ancienne, liste) ? liste.findIndex((f) => f.mangaId === ou.id) : -1;
        if (i >= 0) fenetre.allerA(i, ou.haut);
        else if (ou.id) window.scrollTo({ top: Math.max(0, grid.getBoundingClientRect().top + window.scrollY - window.innerHeight / 4), behavior: 'instant' });
    }
    let placeRendue = false;
    const CLE_PLACE = 'inko_biblio_place';
    function lirePlace() {
        try { const p = JSON.parse(sessionStorage.getItem(CLE_PLACE) || 'null'); return p?.ou === location.search ? p : null; } catch (e) { return null; }
    }
    window.addEventListener('pagehide', () => {
        const a = fenetre?.vivante ? window.MHVues.ancre() : {};
        try {
            if (a.id) sessionStorage.setItem(CLE_PLACE, JSON.stringify({ ou: location.search, id: a.id, haut: Math.round(a.haut) }));
            else sessionStorage.removeItem(CLE_PLACE);
        } catch (e) { /* stockage refusé : on repartira du haut */ }
    });
    /** Les deux listes sont-elles les mêmes à une série près ? */
    function voisines(a, b) {
        const [courte, longue] = a.length < b.length ? [a, b] : [b, a];
        if (longue.length - courte.length > 1) return false;
        let saut = 0;
        return courte.every((f, i) => f.mangaId === longue[i + saut].mangaId || (!saut && f.mangaId === longue[i + ++saut]?.mangaId));
    }

    // ── Dire combien il reste (audit : annoncer les changements de liste) ──
    //
    // Filtrer ne disait RIEN a un lecteur d'ecran : la grille se vidait ou se
    // remplissait en silence, et le seul retour — « 37 series » quelque part
    // dans l'en-tete — n'est pas annonce puisque rien ne signale qu'il a
    // change. Le catalogue et la recherche le font deja ; la bibliotheque,
    // qui est la plus grande liste de l'application, ne le faisait pas.
    //
    // Deux precautions, et chacune evite un defaut precis :
    //
    //   · on ne repete pas une annonce identique. `render()` est appele a
    //     tout bout de champ — chaque epingle, chaque retrait, chaque tranche
    //     de rendu — et reannoncer « 495 series » sans cesse rendrait la page
    //     inutilisable a la voix ;
    //   · on attend une demi-seconde. La recherche filtre a chaque touche :
    //     annoncer lettre par lettre noierait le resultat sous le bruit de la
    //     frappe. On annonce ce qu'on a trouve, une fois la frappe posee.
    let derniereAnnonce = '';
    let annonceTimer = null;
    function annoncerResultats(n, q) {
        const texte = n === 0
            ? (q ? `Aucune série pour « ${q} »` : 'Aucune série')
            : `${n} série${n > 1 ? 's' : ''}` + (q ? ` pour « ${q} »` : '');
        if (texte === derniereAnnonce) return;
        derniereAnnonce = texte;
        clearTimeout(annonceTimer);
        annonceTimer = setTimeout(() => window.MH?.announce?.(texte), 500);
    }

    // ── Rendu progressif (audit PERF-05) ─────────────────────
    // 373 séries produisaient 4 913 nœuds en un seul `innerHTML`, et chaque
    // changement de tri reconstruisait le tout (27 ms bloquants mesurés).
    //
    // Une pagination classique aurait été une régression d'usage : on parcourt
    // une bibliothèque en faisant défiler, pas en cliquant « page 4 ». Un
    // défilement infini pur, lui, fait dépendre l'accès au contenu d'un
    // déclencheur : si l'observateur ne se déclenche pas (conteneur défilant
    // inattendu, onglet en arrière-plan, recherche Ctrl+F du navigateur), la
    // bibliothèque paraît s'arrêter à 60 séries. Un défaut de performance
    // deviendrait un défaut de contenu — bien pire.
    //
    // On peint donc une première tranche tout de suite, et les suivantes se
    // posent d'elles-mêmes pendant les temps morts du navigateur. Tout finit
    // rendu, mais réparti au lieu d'être bloquant.
    //
    // BIB-01 : au-delà de SEUIL cartes, tout poser coûterait trop (26 000
    // éléments pour 2 000 séries, 16 s mesurées) : grille-fenetre.js prend la
    // suite et ne garde que ce qui est près de l'écran. S'il ne peut pas être
    // chargé, on revient aux tranches : lent, mais complet.
    // Au téléphone, six cartes tiennent à l'écran : des tranches de 60 gelaient
    // l'affichage 200 ms chacune sur Android 8 (PER-12).
    const PETIT = window.matchMedia('(max-width: 640px)').matches;
    const CHUNK = PETIT ? 18 : 60;
    const SEUIL = PETIT ? 90 : 300;
    const idle = window.requestIdleCallback
        ? (fn) => window.requestIdleCallback(fn, { timeout: 500 })
        : (fn) => setTimeout(fn, 32);
    let renderList = [];
    let renderBmSet = new Set();
    let renderedCount = 0;
    let derniereSuite = '';       // identités affichées, dans l'ordre
    let renderToken = 0;          // invalide les tranches d'un rendu abandonné
    let fenetre = null;           // la grille des grandes bibliothèques, une fois chargée
    let sansFenetre = false;      // son script n'a pas pu être chargé

    const elementHTML = (f) => (f.__groupe ? window.MHGroupes.entete(f)
        : viewMode === 'table' ? window.MHTableau.rangee(donneesDe(f))
            : viewMode === 'dos' ? window.MHTableau.dos(donneesDe(f)) : cardHTML(f, renderBmSet));

    function appendChunk(token) {
        if (token !== renderToken) return;         // un nouveau tri a eu lieu
        const grid = document.getElementById('libGrid');
        if (!grid) return;
        const slice = renderList.slice(renderedCount, renderedCount + CHUNK);
        if (!slice.length) return;
        grid.insertAdjacentHTML('beforeend', slice.map(elementHTML).join(''));
        renderedCount += slice.length;
        if (renderedCount >= renderList.length) return;
        if (renderList.length <= SEUIL || sansFenetre) { idle(() => appendChunk(token)); return; }
        MH.charger('assets/js/grille-fenetre.js').then(() => { if (token === renderToken) render(); }, (e) => {
            sansFenetre = true;
            MH.err?.('bibliotheque.js', e);
            appendChunk(token);
        });
    }

    // Le rendu est par tranches : la carte visée n'existe peut-être pas encore.
    function allerA(i) {
        if (!fenetre?.vivante) while (renderedCount <= i && renderedCount < renderList.length) appendChunk(renderToken);
        const carte = /** @type {HTMLElement|null} */ (fenetre?.vivante ? fenetre.allerA(i) : document.querySelectorAll('#libGrid .lib2-card')[i]);
        if (!carte) return;
        window.MHVues.viserCarte(carte.dataset.mangaId);
        carte.focus({ preventScroll: true });
    }

    function cardHTML(f, bmSet) {
            const prog = progressByManga[f.mangaId];
            const u = unreadCount(f);
            const isPin = window.UserData?.isPinned?.(f.mangaId, f.source);
            // Une ligne, pas deux : « À lire · 9 à lire · Pas commencé » disait
            // trois fois la même chose. Sous une couverture, le statut ne se
            // montre que s'il apprend quelque chose (en pause, terminé, abandonné) ;
            // la vue Liste, qui a la place, le montre toujours.
            const parle = ['paused', 'completed', 'dropped'].includes(f.status);
            const st = f.status && STATUS[f.status]
                ? `<span class="lib2-statut${parle ? '' : ' lib2-statut--tu'}" style="--statut:${STATUS[f.status][1]}">${STATUS[f.status][0]}</span>` : '';
            // Progression de lecture : chapitres lus / total connu
            const readN = (readByManga[f.mangaId] || []).length;
            const total = Math.max(readN + u, readN, Math.round(f.lastChapter || 0));
            const pct = total > 0 ? Math.min(100, Math.round((readN / total) * 100)) : 0;
            const progBar = readN > 0
                ? `<div class="lib2-progress" title="${readN}/${total} lus (${pct}%)"><div class="lib2-progress-fill" style="--part:${pct}%"></div></div>` : '';
            const href = prog?.chapterId
                ? MH.readerHref(f.mangaId, prog.chapterId, f.source || prog.source)
                : `serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}`;
            const hasBm = bmSet.has(f.mangaId);
            const isSel = selected.has(f.mangaId);
            const unit = MH.unitLabel(f.source, { short: true });
            // Épingler et retirer étaient deux boutons arrondis et floutés posés
            // SUR la couverture : 992 surfaces sur cette seule page, deux par
            // œuvre. Ils vivent dans la ligne du titre, à plat, révélés au survol.
            // (Le commentaire reste ici : dans le gabarit, il partait 500 fois
            // dans le DOM.)
            return `
            <a class="lib2-card ${selectMode ? 'selectable' : ''} ${isSel ? 'selected' : ''}${window.MHDetail?.ouverte() === f.mangaId ? ' lib2-card--ouverte' : ''}" href="${MH.esc(href)}" data-manga-id="${MH.esc(f.mangaId)}" data-src="${MH.esc(f.source || '')}">
                <div class="lib2-cover">
                    <img src="${MH.cover(f.cover, MH.placeholderCover(f.mangaId))}" alt="${MH.esc(f.title || '')}" loading="lazy" decoding="async">
                    ${selectMode ? `<div class="lib2-check${isSel ? ' on' : ''}"></div>` : ''}
                    ${hasBm ? `<div class="dog-ear ${MH.isNovelSource(f.source) ? 'novel' : ''}" title="Contient un signet"></div>` : ''}
                    ${progBar}
                </div>
                <div class="lib2-info">
                    <div class="lib2-ligne">
                        <div class="lib2-title">${MH.esc(titreLisible(f))}</div>
                        <button class="lib2-pin ${isPin ? 'on' : ''}" data-pin="${MH.esc(f.mangaId)}" data-src="${MH.esc(f.source || '')}"
                        title="${isPin ? 'Désépingler' : 'Épingler en haut'}" aria-label="Épingler">${MH.icon('pin', 15)}</button>
                        <button class="lib2-del" data-del="${MH.esc(f.mangaId)}" data-title="${MH.esc(f.title || '')}"
                        title="Retirer de ma bibliothèque" aria-label="Retirer">${MH.icon('fermer', 14)}</button>
                        <button type="button" class="lib2-plus" aria-haspopup="menu" aria-label="Actions">${MH.icon('points', 18)}</button>
                    </div>
                    <div class="lib2-sub">${[
                        u > 0 ? `<b class="lib2-nonlus">${u} à lire</b>` : '',
                        st,
                        prog ? `<span>${unit} ${MH.esc(MH.chapNum(prog.chapter))}</span>` : `<span${parle ? ' class="lib2-statut--tu"' : ''}>Pas commencé</span>`,
                        MH.isNovelSource(f.source) ? '<span>roman</span>' : '',
                    ].join('')}</div>
                    ${f.category ? `<div class="lib2-cat">${MH.esc(f.category)}</div>` : ''}
                    ${(f.etiquettes || []).length ? `<div class="lib2-tags">${f.etiquettes.map(t => `<button type="button" class="lib2-tag" data-tag="${MH.esc(t)}" title="Voir les séries étiquetées #${MH.esc(t)}">#${MH.esc(t)}</button>`).join('')}</div>` : ''}
                    ${tri === 'rythme' ? `<div class="lib2-cat lib2-rythme">${MH.esc(libelleRythme(f) || 'Rythme pas encore connu')}</div>` : ''}
                </div>
            </a>`;
    }

    /** BIB-19 : une série telle que le tableau et l'étagère la montrent. */
    function donneesDe(f) {
        const prog = progressByManga[f.mangaId], d = detailDe(f), sel = selected.has(f.mangaId);
        return {
            id: f.mangaId, src: f.source || '', titre: d.titre, cover: MH.cover(f.cover, MH.placeholderCover(f.mangaId)),
            href: d.lire || d.fiche, lus: d.lus, total: d.total, pct: d.total ? Math.min(100, Math.round((d.lus / d.total) * 100)) : 0,
            nonLus: unreadCount(f), statut: STATUS[f.status]?.[0], teinteStatut: STATUS[f.status]?.[1],
            lecture: prog?.updatedAt, ajout: f.addedAt, source: d.nomSource, categorie: f.category, rythme: libelleRythme(f),
            epingle: !!window.UserData?.isPinned?.(f.mangaId, f.source), choix: selectMode ? !!sel : null,
            classes: `${selectMode ? ' selectable' : ''}${sel ? ' selected' : ''}${window.MHDetail?.ouverte() === f.mangaId ? ' lib2-card--ouverte' : ''}`,
        };
    }

    /** Chapitres connus d'une série : lus et à lire, ou le dernier numéro annoncé. */
    const totalDe = (f) => Math.max((readByManga[f.mangaId] || []).length + unreadCount(f), Math.round(f.lastChapter || 0));

    /** UXD-22 : ce que le panneau de détail montre avant même d'interroger la source. */
    function detailDe(f) {
        const prog = progressByManga[f.mangaId];
        const lus = (readByManga[f.mangaId] || []).length;
        const fiche = `serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || prog?.source || '')}`;
        return {
            id: f.mangaId, source: f.source || prog?.source || '', titre: titreLisible(f), cover: f.cover,
            statut: STATUS[f.status]?.[0], nomSource: MH.sourceName?.(f.source),
            lus, total: totalDe(f), fiche,
            lire: prog?.chapterId ? MH.readerHref(f.mangaId, prog.chapterId, f.source || prog.source) : '',
            libelle: prog?.chapterId ? `Reprendre ${MH.unitLabel(f.source, { short: true })} ${MH.chapNum(prog.chapter)}` : '',
        };
    }

    // ── Écouteurs délégués (audit PERF-05) ───────────────────
    // Chaque carte recevait jusqu'à trois écouteurs (épingle, retrait, et le
    // clic de sélection) : ~1 100 écouteurs pour 373 séries, recréés à chaque
    // tri ou changement de filtre. Avec un rendu par tranches, il aurait fallu
    // en plus les recâbler après chaque ajout. Un seul écouteur sur la grille
    // règle les deux problèmes, et vaut pour les cartes pas encore peintes.
    function wireGridDelegation() {
        const grid = document.getElementById('libGrid');
        if (!grid) return;

        grid.addEventListener('click', async (e) => {
            const colonne = e.target.closest('.lt-tri');
            if (colonne) {
                const select = document.getElementById('libSort'), v = colonne.dataset.tri;
                triInverse = select.value === v ? !triInverse : false;
                select.value = v; tri = v;
                render(); retenirCategorie();
                document.querySelector(`#libGrid .lt-tri[data-tri="${v}"]`)?.focus({ preventScroll: true });
                return;
            }
            if (e.target.closest('.lt-colonnes')) { window.MHTableau.choisirColonnes(render); return; }
            const tag = !selectMode && e.target.closest('.lib2-tag');
            if (tag) {
                e.preventDefault(); e.stopPropagation();
                const champ = document.getElementById('libSearch');
                if (champ) { champ.value = '#' + tag.dataset.tag; render(); champ.focus(); }
                return;
            }
            // Au doigt, un seul bouton par carte : le même menu que l'appui long.
            const plus = e.target.closest('.lib2-plus');
            if (plus) {
                e.preventDefault(); e.stopPropagation();
                const g = window.MH.cartesGestes;
                if (g) g.menu(g.contexte(plus.closest('.lib2-card')));
                return;
            }
            const pin = e.target.closest('.lib2-pin');
            if (pin) {
                e.preventDefault(); e.stopPropagation();
                const nowPinned = window.UserData?.togglePin?.(pin.dataset.pin, pin.dataset.src);
                MH.toast?.(nowPinned ? 'Épinglé en haut de la bibliothèque' : 'Désépinglé');
                render();
                return;
            }

            const del = e.target.closest('.lib2-del');
            if (del) {
                e.preventDefault(); e.stopPropagation();
                if (!API.isLoggedIn()) { MH.toast?.('Connecte-toi pour modifier ta bibliothèque'); return; }
                const id = del.dataset.del;
                if (!await MH.confirm(`Retirer « ${del.dataset.title || id} » de ta bibliothèque ?`, { danger: true, okText: 'Retirer' })) return;
                try {
                    const r = await API.me.removeFavorite(id);
                    favs = favs.filter(f => f.mangaId !== id);
                    try { const set = await MH.getFavSet?.(); set?.delete(String(id)); } catch (er) { window.MH?.err?.('bibliotheque.js', er); }
                    window.Storage?.cacheLibrary?.(favs);
                    renderSummary(); renderFilters(); render();
                    // UX-09 : le retrait à l'unité s'annule comme le retrait en lot.
                    MH.annulerRetrait(r && r.lot, 'Retiré de ta bibliothèque', async () => {
                        await loadLibrary();
                        renderSummary(); renderFilters(); render();
                    });
                } catch (err) { MH.toastErreur(err, { quoi: 'La série n’a pas été retirée.' }); }
                return;
            }

            // En mode sélection : le clic sur une carte (dé)sélectionne au lieu de naviguer.
            const card = selectMode && e.target.closest('.lib2-card');
            if (card) {
                e.preventDefault();
                const id = card.dataset.mangaId;
                if (selected.has(id)) selected.delete(id); else selected.add(id);
                card.classList.toggle('selected', selected.has(id));
                const chk = card.querySelector('.lib2-check');
                chk?.classList.toggle('on', selected.has(id));
                renderBulkBar();
                return;
            }

            // UXD-22 : clic simple, grand écran → le panneau. Tout autre clic
            // (nouvel onglet, nouvelle fenêtre) reste celui d'un lien.
            const choisie = e.target.closest('.lib2-card');
            if (!choisie || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !window.MHDetail?.actif()) return;
            const f = favs.find(x => String(x.mangaId) === choisie.dataset.mangaId);
            if (!f) return;
            e.preventDefault();
            window.MHDetail.ouvrir(detailDe(f), choisie, { clavier: e.detail === 0 });
        });
        grid.addEventListener('dblclick', (e) => {
            const carte = !selectMode && !e.target.closest('button') && e.target.closest('.lib2-card');
            if (carte && window.MHDetail?.actif()) location.href = carte.href;
        });
    }

    // re-render on search (debounce, audit §2 — évite un render complet à chaque frappe) / sort
    let searchTimer = null;
    document.addEventListener('input', e => {
        if (e.target.id !== 'libSearch') return;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(render, 200);
    });
    document.addEventListener('change', e => { if (e.target.id === 'libSort') { triInverse = false; render(); retenirCategorie(); } });
    document.addEventListener('change', e => { if (e.target.id === 'libGroup') render(); });
    // Replier ou déplier une section ; le focus reste sur son en-tête.
    document.addEventListener('click', e => {
        const b = e.target.closest('.lib-groupe-tete');
        if (!b || !groupe) return;
        const cle = b.dataset.groupe;
        window.MHGroupes.basculer(groupe, cle);
        render();
        [...document.querySelectorAll('#libGrid .lib-groupe-tete')].find(x => x.dataset.groupe === cle)?.focus({ preventScroll: true });
    });

    // BIB-10 : un tri et un affichage propres à chaque catégorie, si on le veut.
    const retenirCategorie = () => window.MHCategories?.retenir(catTab, { tri, vue: viewMode });
    function suivreCategorie() {
        const r = window.MHCategories?.pour(catTab), select = document.getElementById('libSort');
        if (!r) return;
        // Un tri disparu depuis ne doit pas vider la liste déroulante.
        if (select && [...select.options].some(o => o.value === r.tri)) { select.value = r.tri; tri = r.tri; }
        viewMode = r.vue;
        peindreVue();
    }
    function peindreVue() {
        document.querySelectorAll('#libViewToggle button').forEach(b => b.classList.toggle('on', b.dataset.view === viewMode));
    }

    // ROB-04 : changé sur un autre appareil → la bibliothèque se relit
    // elle-même, sans demander de recharger la page (global.js).
    window.addEventListener('inko:changements-ailleurs', async (e) => {
        e.preventDefault();
        try {
            await loadLibrary();
            renderSummary(); renderFilters(); render();
            MH.toast?.('Bibliothèque actualisée : changements faits sur un autre appareil');
        } catch (err) { window.MH?.err?.('bibliotheque.js', err); }
    });

    // ── Vue Grille / Liste (audit §10.3) ──
    function wireViewToggle() {
        const box = document.getElementById('libViewToggle');
        if (!box) return;
        peindreVue();
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
            viewMode = b.dataset.view;
            try { window.Storage?.setPref?.('libView', viewMode); } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
            peindreVue(); render(); retenirCategorie();
        }));
    }

    // ── Sélection multiple + actions groupées (audit §10.3) ──
    // `barre` : dans la barre ; « large » : seulement quand elle a la place.
    // Tout ce qui n'y est pas visible se retrouve derrière « Plus ».
    const ACTIONS_LOT = [
        { id: 'lu', ico: 'coches', libelle: 'Marquer lu', barre: true, act: () => bulkLu() },                          // BIB-06
        { id: 'telecharger', ico: 'download', libelle: 'Télécharger', barre: true, act: () => bulkTelecharger() },
        { id: 'liste', ico: 'bookmark', libelle: 'Ajouter à une liste', mot: 'Liste', barre: true, act: () => ajouterAUneListe(seriesChoisies()) },   // UXD-76
        { id: 'categorie', ico: 'folder', libelle: 'Ranger dans une catégorie', mot: 'Catégorie', barre: 'large', act: () => bulkCategory() },      // AMEL-33
        { id: 'statut', ico: 'book', libelle: 'Changer le statut', act: (el) => bulkStatus(el) },
        { id: 'etiquettes', ico: 'pin', libelle: 'Étiquettes', act: () => bulkEtiquettes() },                          // FEA-21
        { id: 'exporter', ico: 'upload', libelle: 'Exporter en tableau', act: () => bulkExporter() },
        // Une source qui meurt emporte des dizaines de séries.
        { id: 'migrer', ico: 'refresh', libelle: 'Changer de source', act: () => bulkMigrer() },
        { id: 'retirer', ico: 'corbeille', libelle: 'Retirer', danger: true, barre: true, act: () => bulkDelete() },
    ];
    async function agirSurLot(id, el) {
        if (!selected.size) { MH.toast('Choisis d’abord des séries'); return; }
        if (id !== 'plus') return ACTIONS_LOT.find((a) => a.id === id)?.act(el);
        const cachees = ACTIONS_LOT.filter((a) => !document.querySelector(`#bulkActions [data-lot="${a.id}"]`)?.offsetParent);
        menuPres(el, `${selected.size} série${selected.size > 1 ? 's' : ''}`, cachees.map((a) => ({ ico: a.ico, libelle: a.libelle, danger: a.danger, act: () => a.act(el) })));
    }
    /** Un menu posé au-dessus ou au-dessous de son bouton. */
    async function menuPres(el, titre, entrees) {
        try { if (!MH.menuContexte) await MH.charger('assets/js/menu-contexte.js'); } catch (e) { MH.toastErreur(e); return; }
        const r = el.getBoundingClientRect();
        MH.menuContexte({ x: r.left, y: r.bottom + 6, declencheur: el, titre, entrees });
    }
    async function bulkMigrer() {
        try { await MH.charger('assets/js/migration.js'); } catch (e) { MH.toastErreur(e); return; }
        MH.migrerEnMasse(seriesChoisies().map(f => ({ source: f.source, mangaId: f.mangaId, titre: f.title || '' })));
    }
    function wireSelect() {
        const btn = document.getElementById('btnLibSelect');
        const quitter = document.getElementById('bulkCancel');
        if (!quitter) return;
        quitter.innerHTML = MH.icon('fermer', 20);
        quitter.addEventListener('click', () => setSelectMode(false));
        const barre = document.getElementById('bulkActions');
        barre.innerHTML = [...ACTIONS_LOT.filter((a) => a.barre), { id: 'plus', ico: 'points', mot: 'Plus' }].map((a) => MH.html`<button type="button" class="bulk-act${a.barre === 'large' ? ' bulk-large' : ''}${a.danger ? ' bulk-danger' : ''}" data-lot="${a.id}"${a.id === 'plus' ? MH.brut(' aria-haspopup="menu"') : ''}>${MH.brut(MH.icon(a.ico, 20))}<span>${a.mot || a.libelle}</span></button>`.toString()).join('');
        barre.addEventListener('click', (e) => { const b = e.target.closest('[data-lot]'); if (b) agirSurLot(b.dataset.lot, b); });
        document.getElementById('bulkAll')?.addEventListener('click', () => {
            // Tout ce qui est affiché (filtres + onglet), pas toute la bibliothèque.
            const tous = affichees();
            const dejaTout = tous.length && tous.every(id => selected.has(id));
            if (dejaTout) tous.forEach(id => selected.delete(id)); else tous.forEach(id => selected.add(id));
            render(); renderBulkBar();
        });
        btn?.addEventListener('click', () => setSelectMode(!selectMode));
    }
    /** Les séries affichées, dans l'ordre, sans les titres de section. */
    const affichees = () => renderList.filter((f) => !f.__groupe).map((f) => f.mangaId);
    function setSelectMode(on) {
        selectMode = on;
        if (!on) selected.clear();
        const btn = document.getElementById('btnLibSelect');
        if (btn) btn.classList.toggle('btn-primary', on);
        render();
        renderBulkBar();
    }
    // UXD-23 : ce que la souris et le menu du clic droit savent de la sélection.
    // Entrer en sélection masque la rangée du haut : la série touchée doit
    // rester sous la souris, on rattrape donc le décalage.
    function changerSelection(changer, carte) {
        const id = carte?.dataset.mangaId, avant = carte?.getBoundingClientRect().top;
        changer();
        if (!selected.size) setSelectMode(false);
        else if (!selectMode) setSelectMode(true);
        else { render(); renderBulkBar(); }
        const apres = id && document.querySelector(`#libGrid [data-manga-id="${CSS.escape(id)}"]`)?.getBoundingClientRect().top;
        if (apres != null && apres !== '') window.scrollBy({ top: apres - avant, behavior: 'instant' });
    }
    window.MHSelection = {
        actif: () => selectMode,
        choisis: () => [...selected],
        basculer: (id, carte) => changerSelection(() => { if (!selected.delete(id)) selected.add(id); }, carte),
        choisir: (ids, carte) => changerSelection(() => ids.forEach((id) => selected.add(id)), carte),
        tous: () => changerSelection(() => affichees().forEach((id) => selected.add(id))),
        affichees: () => affichees(),
        quitter: () => setSelectMode(false),
        faire: (id, el) => agirSurLot(id, el),
        lister: (ids) => ajouterAUneListe(ids.map((id) => favs.find((f) => f.mangaId === id)).filter(Boolean)),
    };
    // ING-05 : à la souris seulement, et le panneau de détail sur grand écran seulement.
    const signalerManque = (e) => MH.err?.('bibliotheque.js', e);
    if (window.matchMedia('(any-pointer: fine)').matches) MH.auRepos(() => MH.charger('assets/js/selection-souris.js').catch(signalerManque));
    const grandEcran = window.matchMedia('(min-width: 1400px)');
    const amenerDetail = () => { if (grandEcran.matches) MH.auRepos(() => MH.charger('assets/js/bibliotheque-detail.js').catch(signalerManque)); };
    grandEcran.addEventListener('change', amenerDetail);
    amenerDetail();
    function renderBulkBar() {
        const bar = document.getElementById('libBulkBar');
        if (!bar) return;
        bar.classList.toggle('hidden', !selectMode);
        // La barre du bas s'efface derrière elle, et la page garde de quoi défiler.
        document.body.classList.toggle('choix-en-cours', selectMode);
        const n = selected.size, c = document.getElementById('bulkCount');
        if (c) c.textContent = n ? `${n} série${n > 1 ? 's' : ''}` : 'Choisis des séries';
        document.querySelectorAll('#bulkActions [data-lot]').forEach((b) => b.setAttribute('aria-disabled', String(!n)));
        const all = document.getElementById('bulkAll');
        if (all) { const ids = affichees(); all.textContent = ids.length && ids.every(id => selected.has(id)) ? 'Aucune' : `Tout (${ids.length})`; }
    }
    // Progression des actions groupées (audit N50) — réutilise le compteur de la barre
    function bulkProgress(done, total) {
        const c = document.getElementById('bulkCount');
        if (c) c.textContent = `${done} / ${total}…`;
    }
    // Retrait en lot (audit DAT-03, incident du 9 novembre) : un seul appel,
    // tout ou rien, et un « Annuler ». La question dit quand TOUTE la
    // bibliothèque est visée — « retirer 497 série(s) » ne le disait pas.
    async function bulkDelete() {
        if (!selected.size) { MH.toast?.('Rien de sélectionné'); return; }
        const ids = [...selected];
        const tout = ids.length > 1 && ids.length >= favs.length;
        const ok = await MH.confirm(
            tout ? `Retirer TOUTE ta bibliothèque (${ids.length} séries sur ${favs.length}) ?`
                : `Retirer ${ids.length} série(s) de ta bibliothèque ?`,
            { title: 'Retirer de la bibliothèque', danger: true, okText: tout ? `Retirer les ${ids.length}` : 'Retirer' });
        if (!ok) return;
        const compte = document.getElementById('bulkCount');
        if (compte) compte.textContent = `Retrait de ${ids.length}…`;
        let lot = null;
        let retires = ids;
        try {
            const r = await API.me.removeFavorites(ids);
            lot = r && r.lot;
        } catch (e) {
            if (e.status !== 404) { MH.toastErreur(e); renderSummary(); return; }
            // un PC pas encore mis à jour n'a pas le retrait en lot : un par un,
            // en ne comptant que ce qui a réellement été retiré
            retires = [];
            let done = 0;
            for (const id of ids) {
                bulkProgress(++done, ids.length);
                try { await API.me.removeFavorite(id); retires.push(id); }
                catch (x) { window.MH?.err?.('bibliotheque.js', x); }
            }
        }
        const partis = new Set(retires.map(String));
        favs = favs.filter(f => !partis.has(String(f.mangaId)));
        try { const set = await MH.getFavSet?.(); partis.forEach(id => set?.delete(id)); } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
        window.Storage?.cacheLibrary?.(favs);
        if (!favs.length) window.Storage?.clearLibraryCache?.();   // vidée à la demande : le miroir suit
        setSelectMode(false);
        renderSummary(); renderFilters(); render();
        const message = `${partis.size} série(s) retirée(s)` + (partis.size < ids.length ? ` — ${ids.length - partis.size} en échec` : '');
        if (lot && MH.annuler) {
            MH.annuler(message, {
                surAnnulation: async () => {
                    const r = await API.me.restaurerCorbeille({ lot });
                    await loadLibrary();
                    renderSummary(); renderFilters(); render();
                    MH.toast?.(`${r.restaures} série(s) remise(s) dans ta bibliothèque`);
                },
            });
        } else MH.toast?.(message);
    }
    function bulkStatus(el) {
        menuPres(el, `Statut de ${selected.size} série${selected.size > 1 ? 's' : ''}`, Object.keys(STATUS).map((s) => ({ ico: ICONES_STATUT[s], libelle: STATUS[s][0], act: () => poserStatut(s) })));
    }
    const ICONES_STATUT = { reading: 'book', completed: 'check', planned: 'bookmark', paused: 'pause', dropped: 'interdit' };
    // Audit N50 : un retour arrière, plutôt qu'une question à chaque fois.
    async function poserStatut(statut) {
        const avant = seriesChoisies().filter((f) => f.status !== statut).map((f) => [f, f.status || 'planned']);
        const poser = async (paires) => {
            let faits = 0;
            for (const [f, s] of paires) {
                bulkProgress(++faits, paires.length);   // retour visuel (audit N50)
                try { await API.me.setLibrary(f.mangaId, s); f.status = s; } catch (e) { /* on continue */ }
            }
            renderCatTabs(); renderFilters(); render();
        };
        await poser(avant.map(([f]) => [f, statut]));
        setSelectMode(false);
        const changees = avant.filter(([f]) => f.status === statut);
        if (!avant.length) { MH.toast('Ces séries ont déjà ce statut'); return; }
        MH.annuler(changees.length < avant.length ? `${changees.length} séries sur ${avant.length} ont changé de statut` : `${changees.length} série${changees.length > 1 ? 's' : ''} : ${STATUS[statut][0]}`,
            { surAnnulation: () => poser(changees) });
    }

    // ── Marquer lu, télécharger, exporter (BIB-06) ─────────────
    // Le travail vit dans `bibliotheque-lot.js` ; ici, la sélection et le
    // retour à l'écran.
    function seriesChoisies() {
        return [...selected].map(id => favs.find(f => f.mangaId === id)).filter(Boolean);
    }
    async function ajouterAUneListe(series) {
        if (!series.length) { MH.toast?.('Rien de sélectionné'); return; }
        try { await MH.charger('assets/js/ajout-liste.js'); } catch (e) { MH.toast('Listes indisponibles hors ligne'); return; }
        MH.ajouterSeriesAListe(series.map((f) => ({ id: f.mangaId, source: f.source, title: f.title, cover: f.cover })));
    }
    async function bulkLu() {
        const series = seriesChoisies();
        if (!series.length) { MH.toast?.('Rien de sélectionné'); return; }
        if (!await MH.confirm(`Marquer lus tous les chapitres de ${series.length} série(s) ?`, { okText: 'Marquer lu' })) return;
        let bilan;
        try { await MH.charger('assets/js/bibliotheque-lot.js'); bilan = await window.MHLot.marquerLus(series, { surProgres: bulkProgress }); }
        catch (e) { MH.toastErreur(e); renderBulkBar(); return; }
        try { readByManga = await API.me.readChapters(); } catch (e) { /* l'affichage se rattrapera au prochain chargement */ }
        setSelectMode(false);
        render();
        const message = bilan.chapitres
            ? `${bilan.chapitres} chapitre(s) marqué(s) lu(s) dans ${bilan.series} série(s)` + (bilan.echecs ? ` — ${bilan.echecs} en échec` : '')
            : (bilan.echecs ? `Aucun chapitre marqué — ${bilan.echecs} série(s) en échec` : 'Ces séries étaient déjà entièrement lues');
        if (!bilan.chapitres) { MH.toast?.(message); return; }
        MH.bandeau(message, {
            action: 'Annuler', duree: 8000,
            onAction: async () => {
                try {
                    await window.MHLot.annulerMarquage(bilan.annulation);
                    readByManga = await API.me.readChapters();
                    render();
                    MH.toast?.('Marquage annulé');
                } catch (e) { MH.toastErreur(e); }
            },
        });
    }
    async function bulkTelecharger() {
        const series = seriesChoisies();
        if (!series.length) { MH.toast?.('Rien de sélectionné'); return; }
        try { await MH.charger('assets/js/bibliotheque-lot.js'); } catch (e) { MH.toastErreur(e); return; }
        const n = await window.MHLot.choisirQuantite(series.length);
        if (n === null || n === undefined) return;
        let bilan;
        try { bilan = await window.MHLot.telecharger(series, n, { surProgres: bulkProgress }); }
        catch (e) { MH.toastErreur(e); renderBulkBar(); return; }
        setSelectMode(false);
        const morceaux = [bilan.ajoutes ? `${bilan.ajoutes} chapitre(s) en file d'attente` : 'Aucun nouveau chapitre à télécharger'];
        if (bilan.romans) morceaux.push(`${bilan.romans} roman(s) à télécharger depuis leur lecteur`);
        if (bilan.echecs) morceaux.push(`${bilan.echecs} série(s) en échec`);
        MH.bandeau(morceaux.join(' — '), bilan.ajoutes ? { action: 'Voir la file', onAction: () => { location.href = 'downloads.html'; } } : {});
    }
    async function bulkExporter() {
        const series = seriesChoisies();
        if (!series.length) { MH.toast?.('Rien de sélectionné'); return; }
        try { await MH.charger('assets/js/bibliotheque-lot.js'); } catch (e) { MH.toastErreur(e); return; }
        const statuts = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, v[0]]));
        const n = window.MHLot.exporter(series, { statuts, lus: readByManga || {} });
        MH.toast?.(`${n} série(s) exportée(s) en tableau`);
    }

    // ── Catégorie en masse (audit AMEL-33) ───────────────────
    // `favorites.category` alimente déjà les puces de filtrage et s'affiche sur
    // les cartes, mais ne pouvait être posée QUE série par série depuis la
    // fiche. Ranger 358 séries à la main n'est pas une option ; c'est
    // exactement ce à quoi sert la sélection multiple.
    // ── Étiquettes en masse (audit FEA-21) ───────────────────
    // « à-relire, prêté » ajoute ; « -prêté » retire. Le serveur rend les
    // étiquettes sous leur forme unique (minuscules, sans #) : c'est celle-là
    // qu'on applique localement, pour que l'affichage et la base concordent.
    async function bulkEtiquettes() {
        if (!selected.size) { MH.toast?.('Rien de sélectionné'); return; }
        const saisie = await MH.prompt(`Étiquettes pour ${selected.size} série(s), séparées par des virgules. Un moins devant en retire une (ex. à-relire, -prêté).`,
            { title: 'Étiquettes', placeholder: 'à-relire, prêté', okText: 'Appliquer' });
        if (saisie === null || !String(saisie).trim()) return;
        const morceaux = String(saisie).split(/[,;]/).map(x => x.trim()).filter(Boolean);
        const ajouter = morceaux.filter(x => !x.startsWith('-'));
        const retirer = morceaux.filter(x => x.startsWith('-')).map(x => x.slice(1));
        const ids = [...selected];
        try {
            const r = await API.me.etiquettes(ids, ajouter, retirer);
            ids.forEach(id => {
                const f = favs.find(x => x.mangaId === id);
                if (!f) return;
                const apres = (f.etiquettes || []).filter(t => !(r.retirer || []).includes(t));
                for (const a of (r.ajouter || [])) if (!apres.includes(a)) apres.push(a);
                f.etiquettes = apres.slice(0, 12);
            });
            window.Storage?.cacheLibrary?.(favs);
            MH.toast?.(`Étiquettes mises à jour sur ${r.count} série(s)`);
        } catch (e) { MH.toastErreur?.(e); return; }
        setSelectMode(false);
        render();
    }

    async function bulkCategory() {
        if (!selected.size) { MH.toast?.('Rien de sélectionné'); return; }
        // On CHOISIT parmi les catégories existantes (retaper un nom à
        // l'identique créait des doublons à une faute près), ou on en crée une.
        const cat = await choisirCategorie(selected.size);
        if (cat === undefined) return;   // annulé (≠ null, qui retire)
        const valeur = String(cat || '').trim();

        const ids = [...selected];
        let ko = 0;
        try {
            // Une seule requête pour toute la sélection (avant : une par série).
            await API.me.setCategoryBulk(ids, valeur || null);
            ids.forEach(id => { const f = favs.find(x => x.mangaId === id); if (f) f.category = valeur || null; });
            if (valeur && !categoriesPerso.includes(valeur)) { categoriesPerso.push(valeur); sauverCategories(); }
        } catch (e) { ko = ids.length; MH.toastErreur?.(e); }
        window.Storage?.cacheLibrary?.(favs);
        MH.toast?.(ko ? `${ids.length - ko} rangée(s), ${ko} en échec`
            : valeur ? `${ids.length} série(s) rangée(s) dans « ${valeur} »`
                : `Catégorie retirée de ${ids.length} série(s)`);
        setSelectMode(false);
        renderFilters(); render();
    }

    // ── Catégories ─────────────────────────────────────────
    /** Rend le nom choisi, null pour « sans catégorie », undefined si annulé. */
    function choisirCategorie(nb) {
        return new Promise((resoudre) => {
            let rendu = undefined, f = null;
            const corps = document.createElement('div');
            corps.className = 'lib-catpick';
            const cats = categoriesVisibles();
            corps.innerHTML = `
                <p class="lib-catpick-sub">Ranger ${nb} série${nb > 1 ? 's' : ''} dans :</p>
                <div class="lib-catpick-list">
                    ${cats.map(c => `<button type="button" class="lib-catpick-opt" data-v="${MH.esc(c)}">${MH.esc(c)}</button>`).join('')}
                    <button type="button" class="lib-catpick-opt lib-catpick-none" data-none="1">Sans catégorie</button>
                </div>
                <form class="lib-catmgr-add" id="catPickNew">
                    <input type="text" maxlength="60" placeholder="…ou une nouvelle catégorie" aria-label="Nouvelle catégorie">
                    <button type="submit" class="btn btn-primary btn-sm">Créer et ranger</button>
                </form>`;
            const finir = (v) => { rendu = v; f?.fermer?.(); };
            corps.querySelectorAll('.lib-catpick-opt').forEach(b => b.addEventListener('click', () => finir(b.dataset.none ? null : b.dataset.v)));
            corps.querySelector('#catPickNew').addEventListener('submit', (e) => {
                e.preventDefault();
                const champ = e.target.querySelector('input');
                const v = champ.value.trim().replace(/\s+/g, ' ').slice(0, 60);
                if (!v) { MH.champErreur?.(champ, 'Donne un nom à la catégorie'); return; }
                MH.champValide?.(champ);
                finir(v);
            });
            f = MH.feuille({ titre: 'Catégorie', hauteur: 'filtres', contenu: corps, onFermeture: () => resoudre(rendu) });
        });
    }

    const nomSource = (id) => window.MH?.sourceName?.(id) || id;

    /** Toutes les catégories, dans l'ordre choisi par l'utilisateur. */
    function listeCategories() {
        const utilisees = [...new Set(favs.map(f => f.category).filter(Boolean))];
        const ordre = categoriesPerso.filter(c => c);
        const reste = utilisees.filter(c => !ordre.includes(c)).sort((a, b) => a.localeCompare(b, 'fr'));
        return [...ordre, ...reste];
    }

    /** CPT-10 : celles qu'on voit en ce moment. */
    const categoriesVisibles = () => listeCategories().filter(c => MH.cachees?.voit(c) ?? true);
    /** Un ordre de catégories visibles, les cachées remises au bout. */
    const avecCachees = (vis) => [...vis, ...listeCategories().filter(c => !vis.includes(c))];

    function sauverCategories() {
        API.me.saveSettings({ libCategories: categoriesPerso }).catch(e => window.MH?.err?.('bibliotheque.js', e));
    }

    function renderCatTabs() {
        const el = document.getElementById('libCats');
        if (!el) return;
        const cats = categoriesVisibles();
        if (catTab !== '__all' && catTab !== '__none' && !cats.includes(catTab)) catTab = '__all';
        const base = favsOfKind();
        const n = (pred) => base.filter(pred).length;
        const sansCat = n(f => !f.category);
        // Pas de catégorie du tout : les onglets n'ont rien à ranger.
        if (!cats.length) {
            el.textContent = '';   // « Gérer les catégories… » est dans le menu « Actions »
            return;
        }
        const cachee = (val) => MH.cachees?.estCachee(val) ? `<span class="lib-cat-cachee" title="Catégorie cachée" aria-label="(cachée)">${MH.icon?.('lock', 12) || ''}</span>` : '';
        const tab = (val, label, count) => `<button type="button" role="tab" class="lib-cat${catTab === val ? ' on' : ''}" aria-selected="${catTab === val}" data-cat="${MH.esc(val)}">${cachee(val)}${MH.esc(label)}<span class="cnt">${count}</span></button>`;
        // A11Y : une liste d'onglets ne contient que des onglets. Le bouton
        // « Gérer » vit à côté, hors du tablist (display: contents garde la
        // mise en page d'origine).
        el.innerHTML = '<div class="lib-cats-onglets" role="tablist" aria-label="Catégories">'
            + tab('__all', 'Tout', base.length)
            + cats.map(c => tab(c, c, n(f => f.category === c))).join('')
            + (sansCat && sansCat !== base.length ? tab('__none', 'Sans catégorie', sansCat) : '')
            + '</div>'
            + `<button type="button" class="lib-cat-edit" id="libCatEdit" title="Gérer les catégories" aria-label="Gérer les catégories">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>`;
        el.querySelectorAll('[data-cat]').forEach(b => b.addEventListener('click', () => {
            catTab = b.dataset.cat;
            try { window.Storage?.setPref?.('libCatTab', catTab); } catch (e) { /* stockage indisponible */ }
            suivreCategorie();
            renderCatTabs(); render();
        }));
        el.querySelector('#libCatEdit')?.addEventListener('click', ouvrirGestionCategories);
        el.querySelector('.lib-cat.on')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }

    // Créer, renommer, réordonner, supprimer — au même endroit.
    function ouvrirGestionCategories() {
        const corps = document.createElement('div');
        corps.className = 'lib-catmgr';
        let besoinCode = false;   // CPT-10 : on a voulu cacher sans code sur l'appareil
        const peindre = () => {
            const cats = categoriesVisibles();
            const nbCachees = listeCategories().length - cats.length;
            const montrees = MH.cachees?.montrees() && MH.cachees.liste().some(c => listeCategories().includes(c));
            corps.innerHTML = `
                <form class="lib-catmgr-add" id="catAddForm">
                    <input type="text" id="catAddInput" maxlength="60" placeholder="Nouvelle catégorie (ex. Shōnen en cours, Favoris…)" aria-label="Nom de la nouvelle catégorie">
                    <button type="submit" class="btn btn-primary btn-sm">Créer</button>
                </form>
                ${cats.length ? `<ul class="lib-catmgr-list">${cats.map((c, i) => {
                    const nb = favs.filter(f => f.category === c).length;
                    return `<li data-i="${i}">
                        <span class="lib-catmgr-poignee" aria-hidden="true" title="Glisser pour ranger">⠿</span>
                        <span class="lib-catmgr-name">${MH.esc(c)}</span>
                        <span class="lib-catmgr-count">${nb} série${nb > 1 ? 's' : ''}</span>
                        <button type="button" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Monter">${MH.icon('haut', 16)}</button>
                        <button type="button" data-act="down" ${i === cats.length - 1 ? 'disabled' : ''} aria-label="Descendre">${MH.icon('chevron', 16)}</button>
                        <button type="button" data-act="rename">Renommer</button>
                        <button type="button" data-act="cacher" aria-pressed="${!!MH.cachees?.estCachee(c)}">${MH.cachees?.estCachee(c) ? 'Ne plus cacher' : 'Cacher'}</button>
                        <button type="button" data-act="delete" class="danger">Supprimer</button>
                    </li>`;
                }).join('')}</ul>
                <label class="lib-catmgr-propre"><input type="checkbox" id="catPropre" ${window.MHCategories?.actif() ? 'checked' : ''}><span>Retenir le tri et l’affichage de chaque catégorie</span></label>` : nbCachees ? '' : '<p class="lib-catmgr-empty">Aucune catégorie pour l’instant. Crée-en une, puis range tes séries avec « Sélectionner ».</p>'}
                ${nbCachees ? `<p class="lib-catmgr-cachees">${MH.esc(String(nbCachees))} catégorie${nbCachees > 1 ? 's' : ''} cachée${nbCachees > 1 ? 's' : ''}. <button type="button" class="btn btn-secondary btn-sm" id="catMontrer">Afficher avec le code</button></p>`
                    : besoinCode ? '<p class="lib-catmgr-cachees" role="status">Pour cacher une catégorie, choisis d’abord un code pour cet appareil. <a class="btn btn-secondary btn-sm" href="parametres.html#cardVerrou">Choisir un code</a></p>'
                    : montrees ? '<p class="lib-catmgr-cachees">Les catégories cachées sont affichées jusqu’au prochain verrouillage. <button type="button" class="btn btn-secondary btn-sm" id="catRecacher">Cacher à nouveau</button></p>' : ''}`;
            // BIB-22 : proposer un rangement d'après les genres, à valider.
            if (favs.some(f => !f.category)) {
                const p = document.createElement('p');
                p.className = 'lib-catmgr-proposer';
                p.innerHTML = '<button type="button" class="btn btn-secondary btn-sm" id="catProposer">Proposer un rangement…</button> <span>d’après les genres de tes séries, à valider</span>';
                corps.append(p);
                p.querySelector('#catProposer').addEventListener('click', async () => {
                    feuilleCat?.fermer?.();
                    if (!window.MHRangement) await MH.charger('assets/js/rangement-propose.js');
                    window.MHRangement.ouvrir({
                        favs, categories: listeCategories(),
                        appliquer: async (cat, ids) => {
                            await API.me.setCategoryBulk(ids, cat);
                            ids.forEach(id => { const f = favs.find(x => x.mangaId === id); if (f) f.category = cat; });
                            if (!categoriesPerso.includes(cat)) { categoriesPerso.push(cat); sauverCategories(); }
                        },
                        termine: () => { window.Storage?.cacheLibrary?.(favs); renderCatTabs(); renderFilters(); render(); },
                    });
                });
            }
            corps.querySelector('#catAddForm').addEventListener('submit', (e) => {
                e.preventDefault();
                const champCat = corps.querySelector('#catAddInput');
                const v = champCat.value.trim().replace(/\s+/g, ' ').slice(0, 60);
                // Avant : un nom vide ne produisait RIEN. On appuyait sur
                // Entrée, la feuille restait là, et rien n’expliquait pourquoi.
                if (!v) { MH.champErreur?.(champCat, 'Donne un nom à la catégorie'); return; }
                if (listeCategories().includes(v)) { MH.champErreur?.(champCat, 'Cette catégorie existe déjà'); return; }
                MH.champValide?.(champCat);
                categoriesPerso = [...listeCategories(), v];
                sauverCategories();
                peindre(); renderCatTabs();
                corps.querySelector('#catAddInput')?.focus();
            });
            const liste = corps.querySelector('.lib-catmgr-list');
            corps.querySelector('#catMontrer')?.addEventListener('click', async () => {
                if (!(await MH.cachees.montrer())) return;
                peindre(); renderCatTabs(); renderFilters(); render();
            });
            corps.querySelector('#catRecacher')?.addEventListener('click', () => {
                MH.cachees.recacher();
                peindre(); renderCatTabs(); renderFilters(); render();
            });
            if (liste) window.MHCategories?.glisser(liste, (ordre) => {
                const l = categoriesVisibles();
                categoriesPerso = avecCachees(ordre.map(i => l[i])); sauverCategories();
                peindre(); renderCatTabs();
            });
            corps.querySelector('#catPropre')?.addEventListener('change', (e) => window.MHCategories?.activer(e.target.checked, catTab, { tri, vue: viewMode }));
            corps.querySelectorAll('li [data-act]').forEach(b => b.addEventListener('click', async () => {
                const cats2 = categoriesVisibles();
                const i = +b.closest('li').dataset.i;
                const c = cats2[i];
                const act = b.dataset.act;
                if (act === 'up' || act === 'down') {
                    const j = act === 'up' ? i - 1 : i + 1;
                    [cats2[i], cats2[j]] = [cats2[j], cats2[i]];
                    categoriesPerso = avecCachees(cats2); sauverCategories();
                } else if (act === 'cacher') {
                    // Cacher la catégorie qu'on regarde la fait disparaître tout
                    // de suite : on le dit, sinon elle semble supprimée.
                    const cacher = !MH.cachees?.estCachee(c);
                    if (cacher && !MH.cachees?.avecCode()) { besoinCode = true; peindre(); return; }
                    try { await MH.cachees.basculer(c, cacher); } catch (e) { MH.toastErreur?.(e); return; }
                    if (cacher && !MH.cachees.montrees()) MH.toast?.(`« ${c} » est cachée. « Afficher avec le code » la montre.`);
                } else if (act === 'rename') {
                    const nv = await MH.prompt('Renommer la catégorie', { value: c, okText: 'Renommer' });
                    const v = (nv || '').trim().replace(/\s+/g, ' ').slice(0, 60);
                    if (!v || v === c) return;
                    try {
                        await API.me.renameCategory(c, v);
                        favs.forEach(f => { if (f.category === c) f.category = v; });
                        categoriesPerso = avecCachees(cats2.map(x => x === c ? v : x).filter((x, k, a) => a.indexOf(x) === k));
                        sauverCategories();
                        window.MHCategories?.renommer(c, v);
                        MH.cachees?.renommer(c, v);
                        if (catTab === c) catTab = v;
                    } catch (e) { MH.toastErreur?.(e); return; }
                } else if (act === 'delete') {
                    const nb = favs.filter(f => f.category === c).length;
                    const ok = await MH.confirm(nb
                        ? `Supprimer « ${MH.esc(c)} » ? Rien ne quitte ta bibliothèque : ${nb} série(s) simplement sans catégorie.`
                        : `Supprimer la catégorie vide « ${MH.esc(c)} » ?`, { okText: 'Supprimer', title: 'Supprimer la catégorie' });
                    if (!ok) return;
                    try {
                        if (nb) await API.me.deleteCategory(c);
                        favs.forEach(f => { if (f.category === c) f.category = null; });
                        categoriesPerso = avecCachees(cats2.filter(x => x !== c)).filter(x => x !== c);
                        sauverCategories();
                        window.MHCategories?.renommer(c, null);
                        MH.cachees?.renommer(c, null);
                        if (catTab === c) catTab = '__all';
                    } catch (e) { MH.toastErreur?.(e); return; }
                }
                window.Storage?.cacheLibrary?.(favs);
                peindre(); renderCatTabs(); renderFilters(); render();
            }));
        };
        let feuilleCat = null;
        peindre();
        if (MH.feuille) {
            feuilleCat = MH.feuille({ titre: 'Catégories', hauteur: 'filtres', contenu: corps,
                actions: [{ libelle: 'Terminé', principal: true, onClick: (f) => f?.fermer?.() }] });
        }
        setTimeout(() => corps.querySelector('#catAddInput')?.focus(), 60);
    }

    // Panneau « Filtres » et menu « ⋯ » : un seul ouvert à la fois, fermés
    // par un clic ailleurs ou Échap.
    function wirePopovers() {
        const paires = [['btnLibFilters', 'libFilterPanel'], ['btnLibMore', 'libMoreMenu']];
        const fermerReel = () => paires.forEach(([b, p]) => {
            const pop = document.getElementById(p); if (!pop || pop.closest('.mh-feuille')) return;
            pop.hidden = true;
            document.getElementById(b)?.setAttribute('aria-expanded', 'false');
        });
        // Un seul des deux est ouvert a la fois, donc une seule entree
        // d'historique a la fois : le bouton retour d'Android referme le
        // panneau au lieu de quitter la bibliotheque.
        let rendre = () => {};
        const fermer = () => { rendre(); fermerReel(); };
        paires.forEach(([b, p]) => {
            const btn = document.getElementById(b), pop = document.getElementById(p);
            if (!btn || !pop) return;
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const ouvrir = pop.hidden;
                fermer();
                if (ouvrir && !window.MHBiblioMobile?.ouvrir(pop, btn)) {
                    pop.hidden = false;
                    btn.setAttribute('aria-expanded', 'true');
                    rendre = window.MH?.surcouche ? MH.surcouche(fermerReel) : fermerReel;
                }
            });
            pop.addEventListener('click', (e) => e.stopPropagation());
        });
        window.MHVues.brancher();
        for (const id of ['btnLibRattrapage', 'btnLibRetraits']) document.getElementById(id)?.addEventListener('click', () => MH.charger('assets/js/rattrapage.js').then(() => MH.rattrapage.ouvrir(favs)).catch((e) => MH.toastErreur(e)));
        // Une action du menu « ⋯ » le referme.
        document.getElementById('libMoreMenu')?.addEventListener('click', (e) => { if (e.target.closest('.lib-menu-item')) fermer(); });
        document.addEventListener('click', fermer);
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fermer(); });
    }

    // Case « Inclure terminé/abandonné » (§15.4-1) — persistée
    function includeFinished() {
        try { return localStorage.getItem('inko_upd_all') === '1'; } catch (e) { return false; }
    }

    // ── MISES À JOUR ──
    function bindUpdates() {
        const btn = document.getElementById('btnCheckUpdates');
        const status = document.getElementById('updStatus');
        const listEl = document.getElementById('updList');

        // Injecte la case à cocher à côté du bouton (évite de toucher au HTML)
        if (btn && !document.getElementById('updScopeAll')) {
            const label = document.createElement('label');
            label.className = 'upd-tout';
            label.innerHTML = `<input type="checkbox" id="updScopeAll" ${includeFinished() ? 'checked' : ''}> Inclure terminé/abandonné`;
            btn.after(label);
            label.querySelector('input').addEventListener('change', (e) => {
                try { localStorage.setItem('inko_upd_all', e.target.checked ? '1' : '0'); } catch (er) { window.MH?.err?.('bibliotheque.js', er); }
            });
        }

        btn.addEventListener('click', async () => {
            btn.disabled = true;
            status.innerHTML = '<span class="spinner-inline petit"></span> Vérification en cours…';
            listEl.innerHTML = '';
            try {
                const data = await fetchUpdates(undefined, { force: true, statusEl: status });
                const ups = data.updates || [];
                const fails = data.failures || [];
                status.textContent = `${data.scanned ?? ups.length} vérifiée(s)`
                    + (data.skipped ? ` · ${data.skipped} ignorée(s) (terminé/abandonné)` : '')
                    // Le dire : « 412 vérifiées » après une interruption, sans
                    // expliquer pourquoi c'est allé si vite, ressemble à un scan
                    // bâclé.
                    + (data.repris ? ` · ${data.repris} reprise(s) du scan interrompu` : '')
                    + ` · ${ups.filter(u => u.unreadCount > 0).length} avec du non-lu`
                    + (fails.length ? ` · ${fails.length} échec(s)` : '');
                render(); // rafraîchit aussi les badges de l'onglet Bibliothèque
                // Les sorties découvertes par la vérification entrent dans la chronologie.
                ups.forEach(u => {
                    const f = favs.find(x => x.mangaId === u.mangaId);
                    if (f && u.latest?.publishedAt) { f.latestAt = u.latest.publishedAt; f.lastChapter = u.latest.chapter; }
                });
                renderAVenir();
                renderChronologie();

                if (!ups.length && !fails.length) {
                    MH.poserEtatVide(listEl, {
                        signe: ['待', 45],
                        titre: 'Aucune série suivie',
                        texte: 'Les mises à jour se calculent à partir de tes favoris — ajoutes-en un pour voir apparaître ses nouveaux chapitres ici.',
                        actions: [{ libelle: 'Découvrir le catalogue', href: 'catalogue.html' }],
                    });
                    return;
                }
                // §15.4-2 : les échecs de vérification sont visibles, plus jamais muets
                const failsHtml = fails.map(f => `
                    <div class="upd-row upd-row--hanko">
                        <a class="upd-cover" href="serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}">
                            <img src="${MH.cover(f.cover, MH.placeholderCover(f.mangaId))}" alt="" loading="lazy" decoding="async">
                        </a>
                        <div class="upd-info">
                            <div class="upd-name upd-lien">${MH.esc(f.title)} <span class="upd-echec">Échec</span></div>
                            <div class="upd-meta upd-meta--echec">${MH.esc(f.error || 'Vérification impossible')}</div>
                        </div>
                    </div>`).join('');
                listEl.innerHTML = failsHtml + ups.map(u => {
                    const src = encodeURIComponent(u.source || '');
                    return `
                    <div class="upd-row">
                        <a class="upd-cover" href="serie.html?id=${encodeURIComponent(u.mangaId)}&source=${src}">
                            <img src="${MH.cover(u.cover, MH.placeholderCover(u.mangaId))}" alt="" loading="lazy" decoding="async">
                        </a>
                        <div class="upd-info">
                            <div class="upd-name upd-lien">${MH.esc(u.title)} ${u.hasNew ? '<span class="upd-new">Nouveau</span>' : ''}${u.retour ? ` <span class="upd-retour">De retour après ${Math.max(2, Math.round(u.retour.jours / 30))} mois</span>` : ''}</div>
                            <div class="upd-meta">
                                ${u.latest ? `Dernier : Ch. ${u.latest.chapter}` : ''}
                                ${u.unreadCount > 0 ? ` · <strong class="upd-nonlus">${u.unreadCount} non lu(s)</strong>` : ' · à jour'}
                            </div>
                        </div>
                        <div class="upd-actions">
                            ${u.unreadCount > 0 ? `<button class="btn btn-secondary btn-sm" data-markread="${encodeURIComponent(u.mangaId)}" data-src="${MH.esc(src)}" title="Marquer toute la série comme lue">Tout lu</button>` : ''}
                            ${u.latest ? `<a class="btn btn-primary btn-sm" href="${MH.readerHref(u.mangaId, u.latest.id, u.source || decodeURIComponent(src))}">Lire</a>` : ''}
                        </div>
                    </div>`;
                }).join('');
                listEl.querySelectorAll('[data-markread]').forEach(b => b.addEventListener('click', async () => {
                    const mangaId = decodeURIComponent(b.dataset.markread);
                    const source = decodeURIComponent(b.dataset.src || '');
                    b.disabled = true; b.textContent = '…';
                    try {
                        const r = await window.MHNouveautes.marquer([{ mangaId, source }]);
                        if (r.echecs.length) throw new Error('La source ne répond pas.');
                        const avant = updatesByManga[mangaId];
                        updatesByManga[mangaId] = { unreadCount: 0, latest: avant?.latest, hasNew: false };
                        if (r.total) {
                            MH.annuler(`${r.total} chapitre(s) marqué(s) comme lus.`, {
                                surAnnulation: async () => {
                                    await r.annuler();
                                    updatesByManga[mangaId] = avant;
                                    MH.toast?.(`${r.total} chapitre(s) remis en non-lus`);
                                    render();
                                },
                            });
                        } else {
                            MH.toast('Série marquée comme lue');
                        }
                        render(); // rafraîchit les badges de l'onglet Bibliothèque
                        const row = b.closest('.upd-row');
                        if (row) {
                            const meta = row.querySelector('.upd-meta');
                            const lc = updatesByManga[mangaId]?.latest;
                            if (meta) meta.innerHTML = (lc ? `Dernier : Ch. ${lc.chapter}` : '') + ' · à jour';
                            row.querySelector('.upd-new')?.remove();
                            b.remove();
                        }
                    } catch (e) { MH.toastErreur(e); b.disabled = false; b.textContent = 'Tout lu'; }
                }));
            } catch (e) {
                status.textContent = '';
                MH.poserEtatErreur(listEl, e, { onRetry: () => btn.click() });
            } finally {
                btn.disabled = false;
            }
        });
    }
})();
