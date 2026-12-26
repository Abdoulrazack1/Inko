// ============================================================
// confidentialite.js — « Ce qui sort de ta machine » (CNF-06)
// ------------------------------------------------------------
// Le relevé tenu par le hub (server/lib/sorties.js) : chaque hôte contacté,
// son rôle quand on le connaît, le dernier appel, et un interrupteur. Couper
// un hôte vaut pour toute l'instance : réservé à l'administrateur.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    const API = window.API;

    /** Le rôle d'un hôte : la source qui l'utilise, ou un service connu. */
    const SERVICES = [
        [/(^|\.)anilist\.co$/, 'AniList (notes, séries proches)'],
        [/(^|\.)github(usercontent)?\.com$/, 'Mises à jour d’Inko et des extensions'],
        [/(^|\.)myanimelist\.net$/, 'MyAnimeList'],
        [/(^|\.)mangaupdates\.com$/, 'MangaUpdates (titres, auteurs, édition)'],
        [/(^|\.)openlibrary\.org$/, 'Open Library (fiches des livres importés)'],
        [/(^|\.)mangadex\.org$/, 'MangaDex (couvertures des tomes)'],
        [/(^|\.)(kitsu\.app|shikimori\.io|bgm\.tv|mangabaka\.org)$/, 'Suivi de tes lectures'],
        [/(^|\.)(discord\.com|telegram\.org|ntfy\.sh)$/, 'Notifications'],
        [/(^|\.)readwise\.io$/, 'Journal (Readwise)'],
        [/(^|\.)googleapis\.com$/, 'Connexion avec Google'],
    ];
    const racineDe = (h) => h.split('.').slice(-2).join('.');
    function role(hote, sources) {
        for (const s of sources) {
            let h = '';
            try { h = new URL(s.baseUrl).hostname.toLowerCase(); } catch (e) { continue; }
            const racine = racineDe(h);
            // Ses images viennent souvent d'ailleurs : elle les annonce.
            const images = (s.imageHosts || []).some((x) => hote === String(x).toLowerCase() || hote.endsWith('.' + String(x).toLowerCase()));
            if (images || hote === h || hote.endsWith('.' + racine) || hote === racine) return `Source : ${s.name || s.id}`;
        }
        for (const [re, nom] of SERVICES) if (re.test(hote)) return nom;
        return '—';
    }
    const heure = (iso) => {
        const d = new Date(iso);
        return `${MH.date ? MH.date(iso) : d.toLocaleDateString()} ${d.toLocaleTimeString(MH.locale ? MH.locale() : 'fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    };

    /** « C'est ton cas » : le mode dans lequel cette page est ouverte. */
    function direLeMode() {
        const mode = window.INKO_AUTONOME && !window.INKO_HUB ? 'seul' : 'hub';
        const carte = document.querySelector(`.cf-mode[data-mode="${mode}"]`);
        if (!carte) return;
        carte.classList.add('cf-mode--ici');
        carte.querySelector('.cf-ici').hidden = false;
        // Sans PC, ces services-là sont interrogés par le téléphone lui-même.
        if (mode === 'seul') document.querySelectorAll('.cf-qui[data-seul]').forEach((q) => { q.setAttribute('data-qui', 'app'); q.textContent = 'Ton appareil'; });
    }

    const familleDe = (r) => (r.startsWith('Source') ? 'source' : r === '—' ? 'autre' : 'service');

    function ligne(h) {
        // La lettre et la teinte : celles de la source, sinon celles du site (pas de « api. » ni de « www. »).
        const connu = h.role !== '—', nom = h.role.startsWith('Source : ') ? h.role.slice(9) : racineDe(h.hote);
        const faits = h.appels
            ? MH.html`<b>${MH.nombre(h.appels)}</b> <span>${h.appels > 1 ? 'appels' : 'appel'}</span>`
            : MH.html`<span>pas depuis le démarrage</span>`;
        const suite = [h.dernier ? MH.relTime(h.dernier) : '', h.echecs ? `${MH.nombre(h.echecs)} en échec` : ''].filter(Boolean);
        return MH.html`<li class="${'cf-site' + (h.coupe ? ' cf-coupe' : '')}" data-famille="${familleDe(h.role)}">
            <span class="source-icon" style="${`--source-h:${window.MHSourceActuelle ? window.MHSourceActuelle.teinte(nom) : 60}`}" aria-hidden="true">${nom[0].toUpperCase()}</span>
            <div class="cf-site-nom"><b data-no-i18n>${h.hote}</b><small>${connu ? h.role : 'Rôle inconnu'}</small></div>
            <p class="cf-site-appels">${faits}<small>${suite.map((x) => MH.html`<span>${x}</span>`)}</small></p>
            <input type="checkbox" class="bascule" role="switch" ${MH.brut(h.coupe ? '' : 'checked')} aria-label="${`Contacter ${h.hote}`}" data-hote="${h.hote}">
        </li>`;
    }

    async function basculer(c) {
        const hote = c.dataset.hote, couper = !c.checked;
        if (couper) {
            // On demande avant : l'interrupteur ne bouge qu'une fois la réponse donnée.
            c.checked = true;
            const ok = await MH.confirm(`Le hub ne contactera plus ${hote}. Ce qui en dépend (une source, ses images) cessera de fonctionner jusqu’à ce que tu le rallumes.`,
                { title: `Couper ${hote} ?`, okText: 'Couper', danger: true });
            if (!ok) return;
        }
        c.disabled = true;
        try {
            const r = await API.couperHote(hote, couper);
            c.checked = !r.coupe;
            c.closest('.cf-site').classList.toggle('cf-coupe', r.coupe);
            MH.toast?.(r.coupe ? `${hote} coupé` : `${hote} rallumé`);
            compter(c.closest('.cf-sorties'));
        } catch (e) { c.checked = couper; MH.toastErreur?.(e); }
        finally { c.disabled = false; }
    }

    const FILTRES = [['tous', 'Tous', () => true], ['source', 'Sources', (l) => l.dataset.famille === 'source'],
        ['service', 'Services', (l) => l.dataset.famille === 'service'], ['autre', 'Autres', (l) => l.dataset.famille === 'autre'], ['coupes', 'Coupés', (l) => l.classList.contains('cf-coupe')]];

    /** Les comptes des puces. Une puce vide n'est pas montrée, sauf si on est dessus. */
    function compter(zone) {
        const lignes = [...zone.querySelectorAll('.cf-site')];
        for (const [cle, , garde] of FILTRES) {
            const puce = zone.querySelector(`[data-filtre="${cle}"]`);
            if (!puce) continue;
            const n = lignes.filter(garde).length;
            puce.querySelector('small').textContent = String(n);
            puce.hidden = !n && puce.getAttribute('aria-pressed') !== 'true';
        }
    }
    function filtrer(zone, cle) {
        const garde = FILTRES.find((f) => f[0] === cle)[2];
        zone.querySelectorAll('[data-filtre]').forEach((p) => p.setAttribute('aria-pressed', String(p.dataset.filtre === cle)));
        zone.querySelectorAll('.cf-site').forEach((l) => { l.hidden = !garde(l); });
        compter(zone);
    }

    const VISIBLES = 8;
    async function afficher() {
        const zone = document.getElementById('cfSorties');
        if (!zone) return;
        const filtre = zone.querySelector('[data-filtre][aria-pressed="true"]')?.dataset.filtre || 'tous';
        const deplie = !!zone.querySelector('.cf-sites') && !zone.querySelector('.cf-sites--court');
        if (!zone.querySelector('.cf-site')) MH.squelette(zone, { n: 5, type: 'ligne' });
        await (API?.ready || Promise.resolve());
        direLeMode();
        const fin = (el) => { zone.removeAttribute('aria-busy'); zone.replaceChildren(el); };
        const phrase = (texte) => { const p = document.createElement('p'); p.className = 'cf-note'; p.textContent = texte; fin(p); };
        if (window.INKO_AUTONOME && !window.INKO_HUB)
            return phrase('Sans hub, le téléphone contacte lui-même les sources. Ce relevé est tenu par le hub.');
        if (!API?.isLoggedIn?.() || API.user?.role !== 'admin')
            return phrase('Le relevé et les interrupteurs sont réservés à l’administrateur du hub : couper un site vaut pour tous ses comptes.');
        let donnees, sources = [];
        try {
            [donnees, sources] = await Promise.all([API.sorties(), API.sources.list().catch(() => [])]);
        } catch (e) {
            return fin(MH.etatVide({ icone: 'zap', titre: 'Relevé indisponible', texte: e.message, reference: e.rid || undefined, niveau: 3, densite: 'compact',
                actions: [{ libelle: 'Réessayer', onClick: () => { zone.setAttribute('aria-busy', 'true'); afficher(); } }] }));
        }
        // Coupés d'abord : ce sont les décisions prises. Puis les plus sollicités.
        const hotes = (donnees.hotes || []).map((h) => ({ ...h, role: role(h.hote, sources) }))
            .sort((a, b) => (b.coupe ? 1 : 0) - (a.coupe ? 1 : 0) || b.appels - a.appels || a.hote.localeCompare(b.hote));
        const appels = hotes.reduce((n, h) => n + h.appels, 0);
        const bloc = document.createElement('div');
        bloc.innerHTML = String(MH.html`<div class="cf-sorties-tete">
            <p class="cf-total"><b>${MH.nombre(hotes.length)}</b> <span>${hotes.length > 1 ? 'sites contactés' : 'site contacté'}</span><small>${`${MH.nombre(appels)} ${appels > 1 ? 'appels' : 'appel'} depuis le ${heure(donnees.depuis)}`}</small></p>
            <button type="button" class="btn btn-ghost btn-sm" data-actualiser>Actualiser</button></div>`);
        bloc.querySelector('[data-actualiser]').addEventListener('click', () => { zone.setAttribute('aria-busy', 'true'); afficher(); });
        if (!hotes.length) {
            bloc.append(MH.etatVide({ icone: 'zap', titre: 'Aucun site contacté depuis le démarrage', niveau: 3, densite: 'compact',
                texte: 'Ouvre le catalogue ou une série : les sites contactés apparaîtront ici.' }));
            return fin(bloc);
        }
        const long = hotes.length > VISIBLES + 2;
        bloc.insertAdjacentHTML('beforeend', String(MH.html`<div class="cf-filtres" role="group" aria-label="Filtrer les sites">${FILTRES.map(([cle, nom]) => MH.html`<button type="button" class="puce" data-filtre="${cle}" aria-pressed="false">${nom} <small></small></button>`)}</div>
            <ul class="${'cf-sites' + (long && !deplie ? ' cf-sites--court' : '')}" aria-label="Sites contactés par le hub">${hotes.map(ligne)}</ul>
            ${long && !deplie ? MH.html`<button type="button" class="btn btn-secondary btn-sm" data-tout>${`Voir les ${hotes.length} sites`}</button>` : ''}`));
        bloc.addEventListener('click', (e) => {
            const p = /** @type {Element} */ (e.target).closest('[data-filtre]');
            if (p) filtrer(bloc, /** @type {HTMLElement} */ (p).dataset.filtre);
        });
        bloc.querySelector('[data-tout]')?.addEventListener('click', (e) => {
            bloc.querySelector('.cf-sites').classList.remove('cf-sites--court');
            /** @type {HTMLElement} */ (bloc.querySelectorAll('.cf-site .bascule')[VISIBLES])?.focus();
            /** @type {Element} */ (e.currentTarget).remove();
        });
        bloc.addEventListener('change', (e) => { if (/** @type {Element} */ (e.target).matches('[data-hote]')) basculer(/** @type {HTMLInputElement} */ (e.target)); });
        fin(bloc);
        filtrer(bloc, filtre);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', afficher);
    else afficher();
    window.MHConfidentialite = { role };
})();
