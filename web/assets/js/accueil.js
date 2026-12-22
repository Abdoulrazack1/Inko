// accueil.js — Page d'accueil : ce que je lis, ce qui est sorti, puis la découverte
// ------------------------------------------------------------
// L'accueil répond d'abord à « qu'est-ce que je lis maintenant ? » :
//   1. la lecture la plus récente, en grand, et les suivantes ;
//   2. les nouveaux chapitres des séries suivies (non-lus exacts, migration 22) ;
//   3. « À lire ensuite » (local, sans réseau) ;
//   4. une recommandation dont on comprend l'origine ;
//   5. populaire et dernières sorties de la source, en rayons.
//
// Chaque section se remplit seule et indépendamment : une source lente ne
// retarde plus la reprise de lecture, qui ne dépend que du hub.
(function () {
    'use strict';

    const STATUTS = { ongoing: 'En cours', completed: 'Terminé', hiatus: 'En pause', cancelled: 'Annulé' };
    let favoris = [];
    let favorisPret = Promise.resolve();
    let favSet = new Set();

    document.addEventListener('DOMContentLoaded', async () => {
        // PER-03 : la place de « Reprendre » est tenue par un squelette écrit
        // dans la page, celle de « Découvrir » dès maintenant. Les attendre
        // poussait tout le reste au moment où la session s'ouvrait.
        squelette('shelfPopularTrack');
        MH.initPage('accueil');
        await (window.API?.ready || Promise.resolve());
        await MH.loadSourceTypes();
        saluer();
        loadFile();                      // local : immédiat
        brancherRayons();

        const connecte = API.isLoggedIn();
        // Tout part en même temps : la reprise ne doit pas attendre la liste
        // complète des favoris (491 séries) avant de demander la progression.
        favorisPret = connecte
            ? API.me.favorites().then(f => { favoris = f; favSet = new Set(f.map(x => String(x.mangaId))); }).catch(() => {})
            : Promise.resolve();
        chargerReprise();
        chargerDecouverte();
        if (connecte) favorisPret.then(() => { rendreNouveautes(); rendreStats(); rendreRayons(); });
        verifierSauvegarde();
        window.addEventListener('updates:checked', () => rechargerFavorisPuisNouveautes());
    });

    // ── SAU-05 : aucune copie récente ──
    // Seul l'administrateur peut y remédier : les autres ne voient rien.
    async function verifierSauvegarde() {
        const el = document.getElementById('homeSauvegarde');
        if (!el || API.user?.role !== 'admin') return;
        let r;
        try { r = (await API.me.backups())?.retard; } catch (e) { return; }   // téléphone, hors ligne : rien à dire ici
        if (!r) return;
        el.innerHTML = MH.html`<span>${r.jours === null ? 'Ta bibliothèque n’a encore aucune sauvegarde.' : `Dernière sauvegarde il y a ${r.jours} jours.`}</span>
            <button type="button" class="btn btn-secondary btn-sm">Sauvegarder maintenant</button>`;
        el.hidden = false;
        el.querySelector('button').addEventListener('click', async (e) => {
            e.currentTarget.disabled = true;
            try { await API.me.backupCreer(); el.hidden = true; MH.toast?.('Sauvegarde faite'); } catch (err) { e.target.disabled = false; MH.toastErreur(err); }
        });
    }

    // ── En-tête ────────────────────────────────────────────
    function saluer() {
        const h = new Date().getHours();
        const moment = h < 5 ? 'Bonne nuit' : h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir';
        const nom = API.user?.username || '';
        const el = document.getElementById('homeHello');
        if (el) el.textContent = nom ? `${moment}, ${nom}` : moment;
    }

    async function rendreStats() {
        const el = document.getElementById('homeStats');
        if (!el) return;
        try {
            const st = await API.me.stats();
            const t = st.totals || {};
            const serie = st.streak?.current || 0;
            // Une phrase, pas trois tuiles encadrées : on ne vient jamais sur
            // l’accueil pour ces chiffres, et ils pesaient autant que la série
            // qu’on est en train de lire.
            const bloc = (n, l, href) => `<li><a href="${href}"><b>${MH.nombre(n || 0)}</b> ${l}</a></li>`;
            // Une série de lecture à ZÉRO n'est pas une statistique, c'est un
            // reproche. Elle occupait le même poids visuel que « 495 séries
            // suivies », en tête de l'accueil, et ne disait qu'une chose : tu
            // as laissé tomber.
            //
            // « Chapitres ce mois » est un fait, pas un constat d'échec — et
            // le serveur le calcule déjà (`chapters_this_month`). La série ne
            // s'affiche donc que lorsqu'elle existe vraiment, c'est-à-dire
            // quand elle encourage au lieu d'accuser.
            const milieu = serie > 0
                ? bloc(serie, serie > 1 ? 'jours d’affilée' : 'jour d’affilée', 'stats.html')
                // « 1 chapitres ce mois » : l’accord manquait, et le cas se
                // produit tous les premiers du mois.
                : bloc(t.chapters_this_month,
                    (t.chapters_this_month === 1 ? 'chapitre' : 'chapitres') + ' ce mois', 'stats.html');
            el.className = 'home-chiffres';
            el.innerHTML = bloc(t.chapters_read, 'chapitres lus', 'stats.html')
                + milieu
                + bloc(favoris.length, 'séries suivies', 'bibliotheque.html');
        } catch (e) { el.innerHTML = ''; }
    }

    // ── 1. Reprendre ───────────────────────────────────────
    async function chargerReprise() {
        const zone = document.getElementById('homeContinue');
        if (!zone) return;
        if (!API.isLoggedIn()) { zone.innerHTML = MH.guestNotice({ compact: true }); return; }
        zone.innerHTML = `<div class="cont-skel"></div>`;
        let entrees = [];
        try {
            const [prog] = await Promise.all([API.me.progress(), favorisPret]);
            // CPT-10 : rien d'une catégorie cachée sur l'accueil.
            const cachee = new Set(favoris.filter(f => !(MH.cachees?.visible(f) ?? true)).map(f => String(f.mangaId)));
            entrees = Object.entries(prog).map(([id, p]) => ({ mangaId: id, ...p }))
                .filter(e => e.chapterId && !cachee.has(String(e.mangaId)))
                .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
                .slice(0, 7);
        } catch (e) {
            zone.innerHTML = '';
            MH.poserEtatErreur?.(zone, e, { onRetry: chargerReprise });
            return;
        }
        // L'etat vide EST le contenu utile pour qui n'a rien commence :
        // marquer seulement l'etagere ferait disparaitre la mesure
        // exactement pour les comptes neufs, les plus interessants a
        // mesurer. Verifie dans le navigateur : sans reprise, l'accueil
        // ne relevait rien du tout.
        if (!entrees.length) { rendreAccueilVide(zone); accueilPret(); return; }

        // Titre et couverture : d'abord ceux de la bibliothèque (aucun appel
        // réseau), la source seulement pour ce qui manque.
        const parId = new Map(favoris.map(f => [String(f.mangaId), f]));
        await Promise.allSettled(entrees.map(async e => {
            const f = parId.get(String(e.mangaId));
            e.title = e.title || f?.title;
            e.cover = e.cover || f?.cover;
            e.unread = f?.unreadCount;
            if (!e.title || !e.cover) {
                try {
                    const m = await API.mangas.getFrom(e.source, e.mangaId);
                    e.title = e.title || m.title; e.cover = e.cover || m.coverThumb || m.cover;
                } catch (er) { window.MH?.err?.('accueil.js', er); }
            }
        }));
        const visibles = entrees.filter(e => e.title);
        if (!visibles.length) { rendreAccueilVide(zone); return; }

        const [une] = visibles;
        const pct = (e) => MH.isNovelSource(e.source)
            ? Math.min(100, e.page || 0)
            : (e.totalPages > 0 ? Math.min(100, Math.round((e.page / e.totalPages) * 100)) : 0);
        const unite = (e) => MH.unitLabel(e.source, { short: true });
        const ou = (e) => MH.isNovelSource(e.source)
            ? `${unite(e)} ${MH.chapNum(e.chapter)} · ${pct(e)} %`
            : `${unite(e)} ${MH.chapNum(e.chapter)}${e.totalPages ? ` · page ${e.page} / ${e.totalPages}` : e.page ? ` · page ${e.page}` : ''}`;
        const lien = (e) => MH.readerHref(e.mangaId, e.chapterId, e.source);
        const fiche = (e) => `serie.html?id=${encodeURIComponent(e.mangaId)}&source=${encodeURIComponent(e.source || '')}`;
        const couv = (e) => MH.cover(e.cover, MH.placeholderCover(e.mangaId));

        zone.innerHTML = `
            <div class="etagere${visibles.length === 1 ? ' etagere--seule' : ''}" role="list">
                ${visibles.map((e, i) => `
                <a class="latte${i === 0 ? ' latte--ouverte' : ''}" role="listitem"
                   href="${lien(e)}" data-id="${MH.esc(e.mangaId)}"
                   data-titre="${MH.esc(e.title)}" data-fiche="${MH.esc(fiche(e))}"
                   aria-label="Reprendre ${MH.esc(e.title)}, ${MH.esc(ou(e))}">
                    ${e.cover ? `<img class="latte-couv" src="${couv(e)}" alt="" loading="${i === 0 ? 'eager' : 'lazy'}" data-repli="cacher">` : ''}
                    <span class="latte-dos">
                        <span class="latte-titre">${MH.esc(e.title)}</span>
                        <span class="latte-ou">${i === 0 ? `Tu t\u2019es arr\u00eat\u00e9 ${MH.esc(MH.relTime(e.updatedAt))} \u00b7 ` : ''}${MH.esc(ou(e))}</span>
                    </span>
                    <span class="latte-jauge" aria-hidden="true"><span style="width:${pct(e)}%"></span></span>
                </a>`).join('')}
            </div>
            <div class="etagere-pied">
                <a class="btn btn-primary etagere-cta" href="${lien(une)}">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
                    <span class="etagere-cta-texte">Reprendre ${MH.esc(une.title)}</span></a>
                <a class="btn btn-ghost etagere-fiche" href="${fiche(une)}">Voir la fiche</a>
                <button class="etagere-retirer" type="button" data-terminer="${MH.esc(une.mangaId)}" ${parId.has(String(une.mangaId)) ? '' : 'hidden'}
                    title="Classer la série comme terminée">Terminée</button>
                <button class="etagere-retirer" type="button" data-retirer="${MH.esc(une.mangaId)}"
                    title="Retirer de \u00ab\u00a0Reprendre\u00a0\u00bb" aria-label="Retirer \u00ab\u00a0${MH.esc(une.title)}\u00a0\u00bb de \u00ab\u00a0Reprendre\u00a0\u00bb">Retirer</button>
            </div>`;
        // UXD-09 : sur PC, chaque bandeau reprend la teinte de sa couverture.
        zone.querySelectorAll('.latte').forEach((l) => window.MHCouleur?.teinter(l, l.querySelector('.latte-couv')));
        accueilPret();

        /* \u2500\u2500 Le pied suit la latte qu'on regarde \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
         * Les trois contr\u00f4les pointaient la PREMI\u00c8RE latte, quelle que
         * soit celle qu'on survolait. Or survoler une latte l'ouvre
         * d\u00e9j\u00e0 \u2014 elle s'\u00e9largit, son titre et sa position apparaissent.
         * L'\u00e9tag\u00e8re disait donc \u00ab voici One Piece \u00bb pendant que le
         * bouton en dessous proposait de reprendre Blue Lock.
         *
         * `pointerenter` filtr\u00e9 sur la souris : au doigt, cet \u00e9v\u00e9nement
         * part au premier contact, et le pied changerait sous le pouce
         * pendant le tap. Sans survol, il garde l'\u0153uvre en cours \u2014 ce
         * qui est le bon d\u00e9faut quand on ne d\u00e9signe rien.
         *
         * `focusin` aussi, et c'est le m\u00eame geste au clavier : la latte
         * qu'on atteint par Tab est celle qu'on regarde. On ne remet le
         * d\u00e9faut que si le focus quitte l'\u00e9tag\u00e8re ENTI\u00c8RE, sinon passer
         * d'une latte \u00e0 l'autre le ferait clignoter.
         */
        const etagere = zone.querySelector('.etagere');
        const pied = {
            cta:     zone.querySelector('.etagere-cta'),
            texte:   zone.querySelector('.etagere-cta-texte'),
            fiche:   zone.querySelector('.etagere-fiche'),
            retirer: zone.querySelector('[data-retirer]'),
            terminer: zone.querySelector('[data-terminer]'),
        };
        let vise = null;
        function viser(latte) {
            if (!latte || !pied.cta || vise === latte) return;
            vise = latte;
            const titre = latte.dataset.titre || '';
            pied.cta.href = latte.getAttribute('href') || pied.cta.href;
            pied.texte.textContent = `Reprendre ${titre}`;
            pied.fiche.href = latte.dataset.fiche || pied.fiche.href;
            pied.retirer.dataset.retirer = latte.dataset.id || '';
            // PAGE-02 : un statut se pose sur une série de la bibliothèque.
            pied.terminer.dataset.terminer = latte.dataset.id || '';
            pied.terminer.hidden = !parId.has(latte.dataset.id || '');
            pied.retirer.setAttribute('aria-label',
                `Retirer \u00ab\u00a0${titre}\u00a0\u00bb de \u00ab\u00a0Reprendre\u00a0\u00bb`);
        }
        const defaut = () => viser(etagere?.querySelector('.latte--ouverte') || etagere?.querySelector('.latte'));

        etagere?.querySelectorAll('.latte').forEach((latte) => {
            latte.addEventListener('pointerenter', (ev) => {
                if (ev.pointerType === 'mouse') viser(latte);
            });
            latte.addEventListener('focusin', () => viser(latte));
        });
        etagere?.addEventListener('pointerleave', (ev) => {
            if (ev.pointerType === 'mouse') defaut();
        });
        etagere?.addEventListener('focusout', (ev) => {
            if (!etagere.contains(ev.relatedTarget)) defaut();
        });

        pied.terminer.addEventListener('click', async () => {
            const id = pied.terminer.dataset.terminer;
            try {
                await API.me.setLibrary(id, 'completed');
                await API.me.removeProgress(id);
                MH.toast('Série classée comme terminée');
                chargerReprise();
            } catch (e) { MH.toastErreur(e); }
        });

        zone.querySelectorAll('[data-retirer]').forEach(b => b.addEventListener('click', async (ev) => {
            ev.preventDefault();
            try {
                await API.me.removeProgress(b.dataset.retirer);
                // L’étagère est une composition : retirer une latte change la
                // largeur de toutes les autres. On la redessine au lieu d’ôter
                // un nœud dans un rang qui ne s’en remettrait pas.
                MH.toast('Retiré de « Reprendre »');
                chargerReprise();
                return;
            } catch (e) { MH.toastErreur(e); }
        }));
    }

    // Premier lancement, rien de lu : on dit par où commencer.
    function rendreAccueilVide(zone) {
        zone.innerHTML = `
            <div class="cont-empty">
                <div class="cont-empty-kanji" aria-hidden="true">愛</div>
                <div>
                    <h2>Par où commencer ?</h2>
                    <p>Cherche une série que tu connais, parcours le catalogue de tes sources, ou ouvre tes propres fichiers EPUB, CBZ ou PDF.</p>
                    <div class="cont-empty-actions">
                        <a class="btn btn-primary" href="catalogue.html">Parcourir le catalogue</a>
                        <a class="btn btn-ghost" href="recherche.html">Rechercher</a>
                        <a class="btn btn-ghost" href="import.html">Importer un fichier</a>
                    </div>
                </div>
            </div>`;
    }

    // ── 2. Nouveaux chapitres des séries suivies ───────────
    async function rechargerFavorisPuisNouveautes() {
        try { favoris = await API.me.favorites(); } catch (e) { return; }
        rendreNouveautes();
    }

    // Seulement les séries COMMENCÉES (une progression, ou le statut « en
    // cours ») : 1 167 chapitres d'une série jamais ouverte ne sont pas des
    // « nouveaux chapitres », c'est une série à découvrir.
    let commencees = null;
    async function rendreNouveautes() {
        const section = document.getElementById('shelfNew');
        const track = document.getElementById('shelfNewTrack');
        if (!section || !track) return;
        if (!commencees) {
            try { commencees = new Set(Object.keys(await API.me.progress()).map(String)); }
            catch (e) { commencees = new Set(); }
        }
        const avec = favoris
            .filter(f => MH.cachees?.visible(f) ?? true)
            .filter(f => commencees.has(String(f.mangaId)) || f.status === 'reading')
            .filter(f => typeof f.unreadCount === 'number' && f.unreadCount > 0)
            .sort((a, b) => (new Date(b.latestAt || 0) - new Date(a.latestAt || 0)) || (b.unreadCount - a.unreadCount))
            .slice(0, 24);
        const jamais = favoris.filter(f => typeof f.unreadCount !== 'number').length;
        section.hidden = !favoris.length;
        const sub = document.getElementById('shelfNewSub');
        if (sub) {
            const total = avec.reduce((n, f) => n + f.unreadCount, 0);
            sub.textContent = avec.length
                ? `${avec.length} série${avec.length > 1 ? 's' : ''} · ${total.toLocaleString((typeof MH !== 'undefined' && MH.locale ? MH.locale() : 'fr-FR'))} chapitre${total > 1 ? 's' : ''} à lire`
                : jamais ? 'Pas encore vérifié — lance une vérification pour voir ce qui est sorti' : 'Tout est lu. Rien de nouveau pour l’instant.';
        }
        section.classList.toggle('shelf--rien', !avec.length);
        if (!avec.length) { track.innerHTML = ''; track.hidden = true; return; }
        track.hidden = false;
        track.innerHTML = avec.map(f => carte({
            id: f.mangaId, source: f.source, title: f.title, cover: f.cover,
            // Le compte était une pastille orange posée SUR la couverture.
            // C'est une donnée, donc il reste coloré — mais il descend dans
            // la ligne de méta, où il se lit au lieu de masquer l'œuvre.
            nonLus: f.unreadCount,
            sous: f.latestAt ? MH.relTime(new Date(f.latestAt).toISOString()) : '',
        })).join('');
        MH.markFavorites?.(track);
    }

    function brancherVerification() {
        const b = document.getElementById('homeCheck');
        if (!b || b.dataset.ok) return;
        b.dataset.ok = '1';
        b.addEventListener('click', async () => {
            b.disabled = true;
            b.textContent = 'Vérification…';
            const suivi = (ev) => { const d = ev.detail || {}; if (d.total) b.textContent = `Vérification… ${d.faits} / ${d.total}`; };
            window.addEventListener('updates:progress', suivi);
            try { await MH.checkUpdates({ force: true }); }
            finally {
                window.removeEventListener('updates:progress', suivi);
                b.disabled = false; b.textContent = 'Vérifier maintenant';
            }
        });
    }

    // ── DEC-09 : rayons composés à partir de la bibliothèque ──
    // accueil-blocs.js pose les sections ; on les remplit ici, avec les mêmes
    // cartes que les autres rayons. Un rayon vide reste caché.
    if (window.MHAccueilBlocs) window.MHAccueilBlocs.favoris = () => favoris;
    let progresRayons = null;
    async function rendreRayons() {
        const blocs = window.MHAccueilBlocs;
        const rayons = blocs?.rayons?.() || [];
        if (!rayons.length || !API.isLoggedIn()) return;
        await favorisPret;
        if (rayons.some((r) => r.type === 'cote') && !progresRayons) {
            try { progresRayons = await API.me.progress(); } catch (e) { progresRayons = {}; }
        }
        for (const r of rayons) {
            const section = document.getElementById(r.id);
            const track = section?.querySelector('.shelf-track');
            if (!track) continue;
            const liste = blocs.contenuRayon(favoris, r, progresRayons || {});
            section.hidden = !liste.length;
            section.querySelector('.shelf-sub').textContent = liste.length ? `${liste.length} série${liste.length > 1 ? 's' : ''}` : '';
            track.innerHTML = liste.slice(0, 20).map((f) => carte({
                id: f.mangaId, source: f.source, title: f.perso?.title || f.title || f.mangaId, cover: f.perso?.cover || f.cover,
                nonLus: Number(f.unreadCount) || 0, sous: MH.sourceName?.(f.source) || f.source || '',
            })).join('');
        }
    }
    document.addEventListener('accueil:rayons', () => { rendreRayons(); });

    // ── 3. À lire ensuite (local) ──────────────────────────
    function loadFile() {
        const section = document.getElementById('shelfFile');
        const track = document.getElementById('shelfFileTrack');
        if (!section || !track) return;
        const entrees = window.UserData?.file?.() || [];
        // Une section vide sur l'accueil est du bruit, pas une invitation.
        section.hidden = entrees.length === 0;
        if (!entrees.length) { track.innerHTML = ''; return; }
        track.innerHTML = entrees.slice(0, 20).map(e => carte({
            id: e.id, source: e.source, title: e.title || e.id, cover: e.cover,
            sous: MH.sourceName?.(e.source) || e.source || '',
            retirer: `data-defile="${MH.esc(e.id)}" data-src="${MH.esc(e.source || '')}"`,
        })).join('');
        track.querySelectorAll('[data-defile]').forEach(b => b.addEventListener('click', (ev) => {
            ev.preventDefault(); ev.stopPropagation();
            window.UserData?.retirerDeLaFile?.(b.dataset.defile, b.dataset.src);
            loadFile();
            MH.toast?.('Retiré de « À lire ensuite »');
        }));
    }

    // ── Découvrir : trois entrées, une seule section ─────────────
    // Trois rangées de couvertures qui se suivaient, de même taille et au
    // même rythme, sous trois titres : la page en comptait cinq et on ne
    // les distinguait plus. Elles n’appelaient pas trois sections.
    const LEGENDES = { pourToi: '', populaire: '', dernieres: '' };
    const ONGLETS = [
        ['ongletReco', 'shelfRecoTrack', 'pourToi'],
        ['ongletPopular', 'shelfPopularTrack', 'populaire'],
        ['ongletLatest', 'shelfLatestTrack', 'dernieres'],
    ];
    function majLegende() {
        const actif = ONGLETS.find(([id]) => document.getElementById(id)?.classList.contains('on'));
        const sub = document.getElementById('shelfDecouvrirSub');
        if (sub && actif) sub.textContent = LEGENDES[actif[2]] || '';
    }
    function choisirOnglet(cible) {
        for (const [id, trackId] of ONGLETS) {
            const b = document.getElementById(id), t = document.getElementById(trackId);
            if (!b || !t) continue;
            const actif = id === cible;
            b.classList.toggle('on', actif);
            b.setAttribute('aria-selected', String(actif));
            t.hidden = !actif;
        }
        majLegende();
    }
    function ouvrirOngletReco(legende) {
        const b = document.getElementById('ongletReco');
        if (!b) return;
        LEGENDES.pourToi = legende;
        b.hidden = false;
        // Une recommandation nommée vaut mieux qu’un classement : dès qu’elle
        // existe, c’est elle qu’on montre en premier.
        choisirOnglet('ongletReco');
    }
    ONGLETS.forEach(([id]) => document.getElementById(id)?.addEventListener('click', () => choisirOnglet(id)));

    // ── 4 & 5. Découverte : populaire, dernières sorties, recommandation ──
    async function chargerDecouverte() {
        const nomSrc = MH.sourceName?.(API.sources.current) || API.sources.current || '';
        // Les trois entrées partagent un titre : c’est l’onglet actif qui dit
        // laquelle on regarde, et la phrase sous le titre le répète en clair.
        LEGENDES.populaire = `Les séries les plus suivies sur ${nomSrc}`;
        LEGENDES.dernieres = `Chapitres fraîchement publiés sur ${nomSrc}`;
        majLegende();
        squelette('shelfPopularTrack'); squelette('shelfLatestTrack');

        const [pop, lat] = await Promise.allSettled([
            API.mangas.popular({ limit: 20 }),
            API.mangas.latest({ limit: 20 }),
        ]);
        const rendre = (id, r, secours) => {
            const track = document.getElementById(id);
            if (!track) return [];
            if (r.status !== 'fulfilled') { showError(track, `${nomSrc} ne répond pas`, chargerDecouverte); return []; }
            const items = (r.value.results || []).filter(visible);
            track.innerHTML = items.map(m => carte({
                id: m.id, source: API.sources.current, title: m.title, cover: m.cover || m.coverThumb, manga: m,
                sous: secours(m),
            })).join('');
            MH.markFavorites?.(track);
            return items;
        };
        const populaires = rendre('shelfPopularTrack', pop, m => [m.year, STATUTS[m.status]].filter(Boolean).join(' · '));
        rendre('shelfLatestTrack', lat, m => m.updatedAt ? MH.relTime(m.updatedAt) : (STATUTS[m.status] || ''));
        rendreReco(populaires);
    }

    // Recommandation par tags croisés (reco-tags.js) : un profil tiré de TOUT
    // l'historique, des candidats qui croisent deux genres forts. Rend false
    // quand l'historique est trop mince — on retombe alors sur « Parce que tu
    // as lu X », qui n'a besoin que d'une série.
    async function rendreRecoCroisee(prog, section, track, sub) {
        const R = window.MH?.recoTags;
        if (!R) return false;
        const lectures = Object.entries(prog || {}).map(([id, p]) => ({ mangaId: id, ...p }))
            .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
            .slice(0, 60);
        if (lectures.length < 3) return false;
        // Les genres des dix lectures les plus récentes qu'on ne connaît pas
        // encore : une fiche chacune, en fond, mise en cache par api.js.
        await Promise.allSettled(lectures.filter(l => l.source && !R.tagsDe(l.source, l.mangaId)).slice(0, 10)
            .map(l => API.mangas.getFrom(l.source, l.mangaId)));
        const notes = {};
        try { (await API.me.myRatings() || []).forEach(n => { notes[n.mangaId] = Number(n.rating); }); } catch (e) { /* sans notes */ }
        const maintenant = Date.now();
        const avecTags = lectures.map(l => ({
            tags: R.tagsDe(l.source, l.mangaId),
            note: Number.isFinite(notes[l.mangaId]) ? notes[l.mangaId] : null,
            chapitre: parseFloat(l.chapter) || 0,
            joursDepuis: l.updatedAt ? (maintenant - new Date(l.updatedAt)) / 86400000 : 0,
        })).filter(l => l.tags);
        const profil = R.profilTags(avecTags);
        if (avecTags.length < 3 || profil.length < 3) return false;

        const source = API.sources.current;
        const dejaLus = new Set(lectures.map(l => String(l.mangaId)));
        const reponses = await Promise.allSettled(R.pairesCroisees(profil)
            .map(paire => API.mangas.searchFor(source, { includedTags: paire, limit: 24, sort: 'popularity' })));
        const vus = new Map();
        for (const r of reponses) {
            if (r.status !== 'fulfilled') continue;
            for (const m of r.value.results || []) {
                const id = String(m.id);
                if (vus.has(id) || favSet.has(id) || dejaLus.has(id) || !visible(m)) continue;
                const a = R.affinite(m.tags, profil);
                if (a.score > 0) vus.set(id, { m, ...a });
            }
        }
        // FEA-19 : les recommandations des lecteurs d'AniList pour les séries
        // aimées renforcent les candidats qu'elles désignent aussi.
        const idx = await recosAniList(lectures, notes);
        const picks = R.renforcer([...vus.values()], idx).slice(0, 16);
        if (picks.length < 4) return false;
        ouvrirOngletReco(`${profil[0].tag} + ${profil[1].tag}, d’après tes ${avecTags.length} dernières lectures`);
        track.innerHTML = picks.map(({ m, communs, anilist }) => carte({
            id: m.id, source, title: m.title, cover: m.cover || m.coverThumb, manga: m,
            // `sous` est échappé par carte() : pas de MH.esc ici. Court : la carte
            // coupe à une ligne, et c'est le nom de la série qui compte.
            sous: anilist ? `Fans de « ${anilist} »` : communs.slice(0, 2).join(' · '),
        })).join('');
        MH.markFavorites?.(track);
        return true;
    }

    /**
     * FEA-19 : les trois séries les plus aimées parmi les lectures récentes
     * (note ≥ 7, ou pas de note mais lue loin), et ce que les lecteurs
     * d'AniList recommandent pour chacune. Rend l'index de `reco-tags.js` ;
     * vide si AniList ne répond pas — les genres croisés suffisent alors.
     */
    async function recosAniList(lectures, notes) {
        const R = window.MH?.recoTags;
        if (!R?.indexAniList || !API.art?.similar) return new Map();
        const aimees = lectures
            .filter(l => !Number.isFinite(notes[l.mangaId]) || notes[l.mangaId] >= 7)
            .sort((a, b) => (notes[b.mangaId] || 0) - (notes[a.mangaId] || 0)
                || (parseFloat(b.chapter) || 0) - (parseFloat(a.chapter) || 0))
            .slice(0, 3);
        const parId = new Map(favoris.map(f => [String(f.mangaId), f]));
        const recos = await Promise.allSettled(aimees.map(async l => {
            let titre = parId.get(String(l.mangaId))?.title;
            if (!titre && l.source) titre = (await API.mangas.getFrom(l.source, l.mangaId))?.title;
            if (!titre) return null;
            const r = await API.art.similar(titre);
            return { origine: titre, titres: (r?.items || []).filter(visible).flatMap(i => i.titres || [i.title]) };
        }));
        return R.indexAniList(recos.filter(r => r.status === 'fulfilled' && r.value).map(r => r.value));
    }

    // Recommandation nommée : « Parce que tu as lu X ». Même source que X,
    // pour que la recherche par genre porte sur le bon catalogue.
    async function rendreReco(populaires) {
        // FON-02 : « Pour toi » n'apparaissait jamais. La fonction cherchait
        // `#shelfReco`, une section qui n'existe plus depuis que les trois
        // rayons sont devenus les onglets de « Découvrir » : elle s'arrêtait
        // à la première ligne. L'onglet et sa piste suffisent.
        const section = document.getElementById('shelfDecouvrir');
        const track = document.getElementById('shelfRecoTrack');
        const sub = document.getElementById('shelfDecouvrirSub');
        if (!section || !track || !API.isLoggedIn()) return;
        try {
            const prog = await API.me.progress();
            if (await rendreRecoCroisee(prog, section, track, sub)) return;
            const derniere = Object.entries(prog).map(([id, p]) => ({ mangaId: id, ...p }))
                .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))[0];
            let origine = null, source = API.sources.current;
            if (derniere) {
                const m = await API.mangas.getFrom(derniere.source, derniere.mangaId);
                if (m?.title && (m.tags || []).length) { origine = m; source = derniere.source || source; }
            }
            if (!origine) return;
            const tags = origine.tags.slice(0, 2);
            const r = await API.mangas.searchFor(source, { includedTags: [tags[0]], limit: 24, sort: 'popularity' });
            const picks = (r.results || [])
                .filter(m => !favSet.has(String(m.id)) && String(m.id) !== String(origine.id) && visible(m))
                .slice(0, 16);
            if (picks.length < 4) return;
            ouvrirOngletReco(`Parce que tu as lu « ${origine.title} »`);
            track.innerHTML = picks.map(m => carte({
                id: m.id, source, title: m.title, cover: m.cover || m.coverThumb, manga: m,
                sous: (m.tags || []).find(t => tags.includes(t)) || m.year || '',
            })).join('');
            MH.markFavorites?.(track);
        } catch (e) { void populaires; window.MH?.err?.('accueil.js', e); }
    }

    /**
     * L'échec d'une section : on l'AFFICHE, avec une sortie. (L'ancienne
     * version de cette fonction ne peignait rien et laissait une section vide
     * sans un mot, sur le premier écran de l'application.)
     */
    function showError(el, titre, onRetry) {
        if (!el) return;
        MH.poserEtatVide?.(el, {
            icone: 'alerte',
            titre,
            texte: 'Réessaie dans un instant, ou change de source depuis le catalogue. Ta bibliothèque, elle, reste disponible.',
            actions: [
                ...(onRetry ? [{ libelle: 'Réessayer', onClick: onRetry }] : []),
                { libelle: 'Sources', href: 'sources.html' },
            ],
        });
    }

    // ── Rayons ─────────────────────────────────────────────
    // Contenu adulte : exclu de l'accueil tant qu'il n'est pas autorisé
    // (flouté ailleurs, mais une page d'accueil ne se floute pas à moitié).
    // DEC-05 : ni les œuvres écartées, ni les genres masqués.
    const visible = (m) => (MH.nsfwAllowed?.() || !MH.isAdultManga?.(m)) && !MH.masquage?.masque(m);

    function carte({ id, source, title, cover, sous, nonLus, retirer, manga }) {
        const href = `serie.html?id=${encodeURIComponent(id)}&source=${encodeURIComponent(source || '')}`;
        return `
        <div class="shelf-card manga-card" data-manga-id="${MH.esc(id)}">
            <a href="${href}" class="manga-card-link" aria-label="${MH.esc(title || '')}"${manga ? MH.nsfwCardAttrs?.(manga) || '' : ''}></a>
            <div class="shelf-cover">
                <img src="${MH.cover(cover, MH.placeholderCover(id))}" alt="" loading="lazy" decoding="async">
            </div>
            <div class="shelf-nom">
                <span class="shelf-name">${MH.esc(title || '')}</span>
                ${retirer
                    ? `<button class="shelf-x" type="button" ${retirer} title="Retirer de « À lire ensuite »" aria-label="Retirer « ${MH.esc(title || '')} » de « À lire ensuite »">×</button>`
                    : `<button class="card-fav-btn" data-fav="${MH.esc(id)}" title="Ajouter à ma bibliothèque" aria-label="Ajouter « ${MH.esc(title || '')} » à ma bibliothèque">${MH.heartIcon(favSet.has(String(id)))}</button>`}
            </div>
            ${nonLus || sous ? `<div class="shelf-meta">`
                + (nonLus ? `<b class="shelf-nonlus">${nonLus} à lire</b>` : '')
                + (nonLus && sous ? ' · ' : '')
                + (sous ? MH.esc(String(sous)) : '') + `</div>` : ''}
        </div>`;
    }

    // Le squelette d'un rayon passe par le système : il y gagne l'`aria-busy`
    // et sa levée automatique, qu'une copie locale n'avait pas.
    function squelette(id) { MH.squelette(id, { n: 8, type: 'rayon' }); }

    // Le contenu utile de l'accueil, c'est l'étagère de reprise — pas la
    // ligne de chiffres du salut, qui arrive avant et ne fait pas la page.
    // `largest-contentful-paint` aurait désigné une couverture ; ce n'est
    // pas la même question.
    function accueilPret() { window.MH?.contenuPret?.('accueil'); }

    // Flèches de défilement : ajoutées à chaque rayon, visibles au survol, et
    // masquées aux extrémités.
    function brancherRayons() {
        brancherVerification();
        document.querySelectorAll('.shelf').forEach(sec => {
            const track = sec.querySelector('.shelf-track');
            if (!track || sec.querySelector('.shelf-arrow')) return;
            const fl = (sens) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = `shelf-arrow shelf-arrow--${sens < 0 ? 'prev' : 'next'}`;
                b.setAttribute('aria-label', sens < 0 ? 'Précédents' : 'Suivants');
                b.textContent = sens < 0 ? '‹' : '›';
                b.addEventListener('click', () => track.scrollBy({ left: sens * track.clientWidth * 0.85, behavior: 'smooth' }));
                sec.appendChild(b);
                return b;
            };
            const prev = fl(-1), next = fl(1);
            const maj = () => {
                prev.hidden = track.scrollLeft < 8;
                next.hidden = track.scrollLeft + track.clientWidth >= track.scrollWidth - 8;
            };
            track.addEventListener('scroll', maj, { passive: true });
            new MutationObserver(maj).observe(track, { childList: true });
            window.addEventListener('resize', maj);
            maj();
        });
    }
})();
