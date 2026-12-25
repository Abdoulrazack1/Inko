// notifications.js — Page dédiée des notifications (audit §6.1 ; refonte Partie G)
(function () {
    'use strict';

    const FILTER_KEY = 'inko_notif_filter';   // filtre persisté (audit G.6)
    const PAGE_SIZE = 100;
    let items = [];
    let total = 0;                            // total serveur (pagination, audit N3)
    let loadError = false;                    // distinguer erreur réseau et vide (audit N9-notif / G.3)
    let loadedAt = null;
    let filter = 'all';
    let serie = '';                           // PAGE-10 : une seule série, le temps de la visite
    try { filter = localStorage.getItem(FILTER_KEY) || 'all'; } catch (e) { window.MH?.err?.('notifications.js', e); }

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('notifications');
        const list = document.getElementById('ntList');
        await (window.API?.ready || Promise.resolve());
        if (!API.isLoggedIn()) {
            // Audit N1 : message honnête (non connecté ≠ serveur en panne)
            list.innerHTML = `<div class="nt-empty">${MH.guestNotice()}</div>`;
            document.getElementById('ntMarkAll').hidden = true;
            document.getElementById('ntEffacer').hidden = true;
            return;
        }

        // Ré-applique le filtre persisté sur les pastilles
        // Audit A11Y-03 : l'etat n'existait que par une classe CSS - invisible
        // pour les lecteurs d'ecran. aria-pressed suit desormais la classe.
        document.querySelectorAll('.nt-pill').forEach(p => {
            p.setAttribute('aria-pressed', String(p.dataset.f === filter));
        });

        document.getElementById('ntFilters').addEventListener('click', (e) => {
            const b = e.target.closest('.nt-pill'); if (!b) return;
            filter = b.dataset.f;
            try { localStorage.setItem(FILTER_KEY, filter); } catch (e2) { window.MH?.err?.('notifications.js', e2); }
            document.querySelectorAll('.nt-pill').forEach(p => {
                p.setAttribute('aria-pressed', String(p === b));
            });
            if (filter === 'archives') chargerArchives(); else render();
        });
        // MAJ-07 : « Plus tard » et « Archiver » sur chaque ligne.
        list.addEventListener('click', (e) => {
            const b = e.target.closest('[data-geste]'); if (!b) return;
            e.preventDefault();
            const id = b.closest('[data-ligne]')?.dataset.ligne;
            faire(b.dataset.geste, id);
        });
        document.getElementById('ntMarkAll').addEventListener('click', async () => {
            try { await API.notifications.markAll(); items.forEach(n => { n.read = true; }); render(); MH.toast?.('Tout est lu'); }
            catch (e) { MH.toastErreur(e, { quoi: 'Notifications non modifiées.' }); }
        });
        document.getElementById('ntSerie').addEventListener('change', (e) => { serie = e.target.value; render(); });
        document.getElementById('ntEffacer').addEventListener('click', async () => {
            const lues = items.filter(n => n.read).length;
            if (!lues) { MH.toast?.('Aucune notification lue à effacer'); return; }
            if (!await MH.confirm('Les notifications déjà lues seront effacées. Les non lues restent.', { title: 'Effacer les lues', okText: 'Effacer' })) return;
            try { const r = await API.notifications.effacer('lues'); MH.toast?.(`${r.count} notification(s) effacée(s)`); await load(); } catch (e) { MH.toastErreur(e); }
        });
        // Bouton Actualiser (audit N8 / G.2) — état de chargement le temps de l'appel
        document.getElementById('ntRefresh')?.addEventListener('click', () => load());

        // Un push reçu pendant que la page est ouverte recharge la liste (audit G.4)
        try {
            navigator.serviceWorker?.addEventListener('message', (e) => {
                if (e.data && e.data.type === 'notif:new') load();
            });
        } catch (e) { window.MH?.err?.('notifications.js', e); }

        await chargerPreferences();
        await load();
        if (filter === 'archives') await chargerArchives();
    });

    // ── MAJ-07 : reporter, archiver ──────────────────────────
    // Reporter : la notification quitte la liste et revient, non lue, à
    // l'heure dite. Archiver : elle échappe à « Effacer les lues » et à la
    // purge des 30 jours, et se retrouve sous « Archivées ».
    let archives = [];
    const REPORTS = [[1, 'Dans 1 heure'], [3, 'Dans 3 heures'], [24, 'Demain à la même heure'], [168, 'Dans une semaine']];
    function libelleReport(h) {
        if (h === 1) return 'dans 1 heure';
        if (h < 24) return `dans ${h} heures`;
        return h === 24 ? 'demain' : 'dans une semaine';
    }
    async function chargerArchives() {
        try { const d = await API.notifications.archives(PAGE_SIZE); archives = d.items || []; }
        catch (e) { MH.toastErreur?.(e); archives = []; }
        render();
    }
    async function choisirReport(id) {
        try { await MH.charger('assets/js/feuille.js'); } catch (e) { MH.toastErreur?.(e); return; }
        const corps = document.createElement('div');
        corps.className = 'nt-reports';
        corps.innerHTML = MH.html`${REPORTS.map(([h, l]) => MH.html`<button type="button" class="btn nt-report" data-h="${h}">${l}</button>`)}`;
        const f = MH.feuille({ titre: 'Me le rappeler', hauteur: 'rapide', contenu: corps });
        corps.addEventListener('click', async (e) => {
            const b = e.target.closest('[data-h]'); if (!b) return;
            const h = Number(b.dataset.h);
            try { await API.notifications.reporter(id, h); } catch (err) { MH.toastErreur?.(err); return; }
            f.fermer();
            items = items.filter(n => String(n.id) !== String(id));
            total = Math.max(0, total - 1);
            render();
            window.MH.refreshNotifBadge?.();
            MH.toast?.(`Elle reviendra ${libelleReport(h)}`);
        });
    }
    async function archiverNotif(id, oui) {
        try { await API.notifications.archiver(id, oui); } catch (e) { MH.toastErreur?.(e); return; }
        if (oui) { items = items.filter(n => String(n.id) !== String(id)); total = Math.max(0, total - 1); }
        else { archives = archives.filter(n => String(n.id) !== String(id)); load(); }
        render();
        window.MH.refreshNotifBadge?.();
        MH.bandeau?.(oui ? 'Notification archivée : elle reste sous « Archivées »' : 'Notification remise dans la liste', {
            action: 'Annuler', duree: 6000,
            onAction: async () => {
                try { await API.notifications.archiver(id, !oui); } catch (e) { MH.toastErreur?.(e); return; }
                await load();
                if (filter === 'archives') await chargerArchives();
            },
        });
    }
    // UXD-63 : ce qu'on peut faire d'une notification. À la souris, trois icônes
    // au survol ; au doigt, un seul « ⋯ » qui ouvre les mêmes en toutes lettres.
    const GESTES = [['reporter', 'Me la rappeler plus tard', 'horloge'], ['taire', 'Ne plus me prévenir pour cette série', 'muet'], ['archiver', 'Archiver', 'archive']];
    const gestesDe = (n) => GESTES.filter(([quoi]) => quoi !== 'taire' || (n.type === 'new_chapter' && serieDe(n)));
    const trouver = (id) => items.find((n) => String(n.id) === String(id));
    function faire(quoi, id) {
        if (quoi === 'plus') return menuDe(id);
        if (quoi === 'reporter') return choisirReport(id);
        if (quoi === 'taire') return taire(id);
        return archiverNotif(id, quoi === 'archiver');
    }
    async function menuDe(id) {
        try { await MH.charger('assets/js/feuille.js'); } catch (e) { MH.toastErreur?.(e); return; }
        const n = trouver(id); if (!n) return;
        const boite = document.createElement('div');
        boite.className = 'actions-menu';
        boite.setAttribute('role', 'menu');
        boite.innerHTML = MH.html`${gestesDe(n).map(([quoi, nom, icone]) => MH.html`<button type="button" role="menuitem" data-quoi="${quoi}">${MH.brut(MH.icon(icone, 20))}<span>${nom}</span></button>`)}`;
        const f = MH.feuille({ titre: MH._motsNotif(n).titre, hauteur: 'rapide', contenu: boite });
        boite.addEventListener('click', (e) => { const b = e.target.closest('[data-quoi]'); if (b) { f.fermer(); setTimeout(() => faire(b.dataset.quoi, id), 240); } });
        MH.menuClavier?.(boite, null, () => f.fermer());
    }
    /** La série reste suivie ; elle n'annonce plus rien. */
    async function taire(id) {
        const n = trouver(id); if (!n) return;
        const serieId = serieDe(n), nom = MH._motsNotif(n).titre;
        try { await API.notifications.watch(serieId, false); } catch (e) { MH.toastErreur?.(e); return; }
        MH.bandeau?.(`« ${nom} » ne t’enverra plus de notification`, {
            action: 'Annuler', duree: 6000,
            onAction: () => API.notifications.watch(serieId, true).catch((e) => MH.toastErreur?.(e)),
        });
    }
    function ligne(n) {
        const geste = ([quoi, nom, icone]) => MH.html`<button type="button" class="${'nt-geste' + (quoi === 'plus' ? ' nt-plus' : '')}" data-geste="${quoi}" title="${nom}" aria-label="${nom}">${MH.brut(MH.icon(icone, 18))}</button>`;
        const gestes = filter === 'archives'
            ? MH.html`<button type="button" class="btn btn-secondary btn-sm" data-geste="desarchiver">Remettre</button>`
            : MH.html`${[...gestesDe(n), ['plus', 'Plus d’actions', 'points']].map(geste)}`;
        return MH.html`<div class="${'nt-ligne' + (n.read ? '' : ' unread')}" data-ligne="${n.id}">${MH.brut(MH.notifItemHTML(n, { timeAgo }))}<div class="${'nt-gestes' + (filter === 'archives' ? ' fixes' : '')}">${gestes}</div></div>`;
    }
    /** Le jour d'une notification, tel qu'on le dirait. */
    function jourDe(at) {
        const debut = new Date(); debut.setHours(0, 0, 0, 0);
        const t = new Date(at).getTime();
        return t >= debut.getTime() ? 'Aujourd’hui' : t >= debut.getTime() - 864e5 ? 'Hier' : 'Plus tôt';
    }
    function parJour(liste) {
        let jour = '';
        return liste.map((n) => {
            const j = jourDe(n.at);
            const titre = j === jour ? '' : MH.html`<h2 class="nt-jour">${j}</h2>`;
            jour = j;
            return MH.html`${titre}${MH.brut(ligne(n))}`;
        }).join('');
    }
    MH._notifs = { libelleReport };

    // ── Fréquence de vérification (audit AMEL-54) ────────────
    // Le scan tournait toutes les 4 h pour tout le monde, sans réglage : le
    // seul moyen de l'espacer était de se désabonner du push — ce qui laissait
    // la cloche in-app continuer à se remplir.
    async function chargerPreferences() {
        const bloc = document.getElementById('ntPrefs');
        const sel  = document.getElementById('ntFreq');
        if (!bloc || !sel) return;
        let p;
        try { p = await API.notifications.prefs(); } catch (e) { return; }   // bloc masqué : mieux qu'un réglage inopérant
        if (!p || !Number.isFinite(p.everyHours)) return;   // ROB-03 : réponse vide = pas de réglage
        sel.value = String(p.everyHours);
        bloc.hidden = false;
        // MOB-28 : seul, le téléphone cherche, mais ni résumé du jour ni heures calmes.
        if (p.local) bloc.querySelectorAll('.nt-prefs-champ').forEach((x) => { /** @type {HTMLElement} */ (x).hidden = !x.contains(sel); });

        // MAJ-02 : résumé quotidien et heures calmes.
        const resume = document.getElementById('ntResume'), calme = document.getElementById('ntCalme'),
            de = document.getElementById('ntCalmeDe'), a = document.getElementById('ntCalmeA');
        const heures = Array.from({ length: 24 }, (_, h) => MH.html`<option value="${h}">${h} h</option>`);
        resume.insertAdjacentHTML('beforeend', MH.html`${Array.from({ length: 24 }, (_, h) => MH.html`<option value="${h}">une fois par jour, à ${h} h</option>`)}`);
        de.innerHTML = a.innerHTML = MH.html`${heures}`;
        resume.value = p.resume == null ? '' : String(p.resume);
        [de.value, a.value] = (p.calme || '22-7').split('-').map(h => String(+h));
        calme.checked = !!p.calme;
        const griser = () => { de.disabled = a.disabled = !calme.checked; };
        griser();
        const poser = async (corps) => {
            try { await API.notifications.setPrefs(corps); MH.toast?.('Enregistré'); } catch (e) { MH.toastErreur(e); }
        };
        resume.addEventListener('change', () => poser({ resume: resume.value === '' ? null : +resume.value }));
        for (const x of [calme, de, a]) x.addEventListener('change', () => { griser(); poser({ calme: calme.checked ? `${de.value}-${a.value}` : null }); });

        const note = document.getElementById('ntWatched');
        if (note && Number.isFinite(p.followed) && Number.isFinite(p.watched)) {
            const horsSuivi = p.followed - p.watched;
            note.textContent = [
                p.watched === p.followed
                    ? `${p.followed} série${p.followed > 1 ? 's' : ''} surveillée${p.followed > 1 ? 's' : ''}`
                    : `${p.watched} série${p.watched > 1 ? 's' : ''} surveillée${p.watched > 1 ? 's' : ''} sur ${p.followed} (${horsSuivi} en sourdine)`,
                Number.isFinite(p.retentionDays) && `les notifications lues sont effacées après ${p.retentionDays} jours`,
            ].filter(Boolean).join(' · ');
        }

        sel.addEventListener('change', async () => {
            const h = parseInt(sel.value, 10);
            sel.disabled = true;
            try {
                await API.notifications.setPrefs(h);
                MH.toast?.(h === 0 ? 'Notifications de nouveaux chapitres coupées'
                    : `Vérification ${h === 24 ? 'une fois par jour' : `toutes les ${h} heures`}`);
            } catch (e) { MH.toastErreur(e, { quoi: 'Réglage non enregistré.' }); }
            finally { sel.disabled = false; }
        });
    }

    async function load() {
        const btn = document.getElementById('ntRefresh');
        if (btn) { btn.disabled = true; btn.textContent = '…'; }
        try {
            const data = await API.notifications.list(PAGE_SIZE);
            items = data.items || [];
            total = data.total ?? items.length;
            loadError = false;
            loadedAt = Date.now();
        } catch (e) {
            loadError = true;   // on garde les items déjà affichés le cas échéant
        }
        if (btn) { btn.disabled = false; btn.textContent = 'Actualiser'; }
        render();
        window.MH.refreshNotifBadge?.();
    }

    // Audit N3 : « charger plus » — l'historique au-delà des 100 plus
    // récentes était invisible sans aucun indicateur.
    async function loadMore() {
        try {
            const data = await API.notifications.list(PAGE_SIZE, items.length);
            items = items.concat(data.items || []);
            total = data.total ?? total;
            render();
        } catch (e) { MH.toastErreur(e, { quoi: 'La suite n’a pas pu être chargée.' }); }
    }

    function renderFreshness() {
        const el = document.getElementById('ntFreshness');
        if (!el) return;
        const n = items.filter((x) => !x.read).length;
        el.textContent = loadError || !loadedAt ? '' : n ? `${n} non lue${n > 1 ? 's' : ''}` : 'Tout est lu';
        document.getElementById('ntMarkAll').disabled = !n;
    }

    function timeAgo(d) {
        const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
        if (s < 60) return "à l'instant";
        const m = Math.floor(s / 60); if (m < 60) return `il y a ${m} min`;
        const h = Math.floor(m / 60); if (h < 24) return `il y a ${h} h`;
        const j = Math.floor(h / 24); if (j < 30) return `il y a ${j} j`;
        return MH.date(d);
    }

    // L'identité est dans le lien, le titre en tête du texte (« Titre · Chap. 12 »).
    const serieDe = (n) => { try { return new URL(n.link, location.origin).searchParams.get('manga') || ''; } catch (e) { return ''; } };
    function peindreSeries() {
        const el = document.getElementById('ntSerie'), noms = new Map();
        items.forEach(n => { const id = serieDe(n); if (id && !noms.has(id)) noms.set(id, String(n.body || id).split(' · ')[0]); });
        if (serie && !noms.has(serie)) serie = '';
        el.hidden = noms.size < 2;
        el.replaceChildren(new window.Option('Toutes les séries', ''), ...[...noms].sort((a, b) => a[1].localeCompare(b[1])).map(([id, nom]) => new window.Option(nom, id)));
        el.value = serie;
    }

    function render() {
        peindreSeries();
        renderFreshness();
        const list = document.getElementById('ntList');
        // Erreur réseau ≠ « aucune notification » (audit G.3)
        if (loadError && !items.length) {
            list.innerHTML = `<div class="nt-empty">
                <div class="nt-panne">Impossible de charger les notifications</div>
                <button class="btn btn-primary btn-sm" id="ntRetry">Réessayer</button></div>`;
            list.querySelector('#ntRetry')?.addEventListener('click', () => load());
            return;
        }
        // Audit BUG-08 : la pastille « Chapitres » filtrait sur type === 'chapter'
        // alors que lib/updates.js écrit 'new_chapter' — le filtre renvoyait donc
        // toujours 0, sur 52 notifications qui étaient TOUTES des nouveaux
        // chapitres. global.js:notifIconName connaissait déjà les deux
        // orthographes ; on aligne le filtre sur le même principe.
        const TYPE_ALIASES = {
            chapter: ['chapter', 'new_chapter', 'rappel_serie', 'recherche_alerte'],   // BIB-21 rappels, DEC-08 recherches
            reply:   ['reply'],
            mention: ['mention'],
            badge:   ['badge'],
            system:  ['system', 'disque_plein', 'cle_acces'],   // HUB-08, CPT-13
        };
        let shown = items;
        if (filter === 'unread') shown = items.filter(n => !n.read);
        else if (filter === 'archives') shown = archives;
        else if (filter !== 'all') {
            const accepted = TYPE_ALIASES[filter] || [filter];
            shown = items.filter(n => accepted.includes(n.type));
        }
        if (serie) shown = shown.filter(n => serieDe(n) === serie);
        if (!shown.length) {
            const toutVide = filter === 'all' && !serie;
            MH.poserEtatVide(list, {
                signe: toutVide ? ['鈴', 72] : undefined,
                titre: filter === 'archives' ? 'Aucune notification archivée' : filter !== 'all' || serie ? 'Aucune notification dans ce filtre' : 'Aucune notification',
                texte: toutVide ? 'Les nouveaux chapitres de tes séries s’annonceront ici.' : '',
                densite: toutVide ? undefined : 'compact',
            });
            return;
        }
        // Gabarit partagé avec la cloche du header (audit N2)
        list.innerHTML = parJour(shown);
        // Pagination (audit N3) : bouton « charger plus » tant que le serveur
        // a plus de notifications que ce qui est chargé, avec compteur honnête.
        if (filter === 'all' && !serie && items.length < total) {
            list.innerHTML += `<div class="nt-suite"><span>${items.length} sur ${total}</span>
                <button class="btn btn-secondary btn-sm" id="ntMore">Charger plus</button></div>`;
            list.querySelector('#ntMore')?.addEventListener('click', loadMore);
        }
        list.querySelectorAll('[data-nid]').forEach(a => {
            a.addEventListener('click', () => { API.notifications.markRead(a.dataset.nid).catch(() => {}); });
        });
    }
})();
