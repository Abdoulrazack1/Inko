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
        if (connecte) chargerParcours();
        verifierSauvegarde();
        window.addEventListener('updates:checked', () => rechargerFavorisPuisNouveautes());
    });

    // ── DEC-13 : la prochaine étape du parcours suivi ──
    // Sa place est tenue dès maintenant : on sait sur l'appareil s'il y en a un.
    async function chargerParcours() {
        const zone = document.getElementById('shelfParcours'), suivi = () => window.UserData?.getParcours?.().suivi;
        if (!zone) return;
        zone.hidden = !suivi();
        await Promise.all([favorisPret, window.UserData?.ready?.()]);
        const id = suivi();
        zone.hidden = !id;
        if (!id) return;
        try { await MH.charger('assets/js/accueil-parcours.js'); await window.MHAccueilParcours.poser(zone, id, favoris); } catch (e) { zone.hidden = true; }
    }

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
            document.dispatchEvent(new CustomEvent('accueil:stats', { detail: st }));
            const t = st.totals || {};
            const serie = st.streak?.current || 0;
            // Rien de lu : des zéros en tête de page n'apprennent rien.
            if (!t.chapters_read) { el.innerHTML = ''; return; }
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
            el.innerHTML = bloc(t.chapters_read, t.chapters_read === 1 ? 'chapitre lu' : 'chapitres lus', 'stats.html')
                + milieu
                + bloc(favoris.length, favoris.length === 1 ? 'série suivie' : 'séries suivies', 'bibliotheque.html');
        } catch (e) { el.innerHTML = ''; }
    }

    // ── 1. Reprendre ───────────────────────────────────────
    async function chargerReprise() {
        const zone = document.getElementById('homeContinue');
        if (!zone) return;
        if (!API.isLoggedIn()) { zone.innerHTML = MH.guestNotice({ compact: true }); return; }
        // La place des lectures suivantes est gardée si la dernière visite en avait :
        // sans elle, tout le bas de la page descendait à leur arrivée.
        const plusieurs = (() => { try { return localStorage.getItem('mh_reprises') === '1'; } catch (e) { return false; } })();
        // L'estampe seulement si rien n'était commencé : elle passait devant la lecture en cours.
        const lisait = (() => { try { return localStorage.getItem('mh_lecture') === '1'; } catch (e) { return false; } })();
        zone.innerHTML = MH.html`<div class="cont-skel${lisait ? '' : ' cont-skel--oeuvre'}"></div>${plusieurs ? MH.html`<div class="cont-skel cont-skel--suite"></div>` : ''}`.toString();
        let entrees = [], progres = {};
        try {
            const [prog] = await Promise.all([API.me.progress(), favorisPret]);
            // CPT-10 : rien d'une catégorie cachée sur l'accueil.
            const cachee = new Set(favoris.filter(f => !(MH.cachees?.visible(f) ?? true)).map(f => String(f.mangaId)));
            progres = prog;
            entrees = Object.entries(prog).map(([id, p]) => ({ mangaId: id, ...p }))
                .filter(e => e.chapterId && !cachee.has(String(e.mangaId)))
                .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
                .slice(0, 5);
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
        try { localStorage.setItem('mh_lecture', entrees.length ? '1' : '0'); } catch (e) { /* stockage interdit : l'estampe, comme la première fois */ }
        if (!entrees.length) { await rendreAccueilVide(zone); accueilPret(); return; }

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
        if (!visibles.length) { await rendreAccueilVide(zone); accueilPret(); return; }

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
        const couv = (e) => MH.html`<span class="rep-couv">${e.cover ? MH.html`<img src="${MH.brut(MH.cover(e.cover, MH.placeholderCover(e.mangaId)))}" alt="" loading="lazy" data-repli="cacher">` : ''}</span>`;
        // Sans nombre de pages, pas de jauge : vide, elle dirait « rien de lu ».
        const jauge = (e) => (MH.isNovelSource(e.source) || e.totalPages > 0 ? MH.html`<span class="rep-jauge" aria-hidden="true"><span style="--part:${pct(e)}%"></span></span>` : '');
        const plus = (e) => MH.html`<button class="df-plus" type="button" data-plus="${e.mangaId}" aria-haspopup="menu" aria-label="Autres actions pour « ${e.title} »">${MH.brut(MH.icon('points', 20))}</button>`;

        // Ce que la grande carte dit d'une série : où on en est, ou pourquoi elle est là.
        const dit = (e) => (e.chapterId ? MH.html`<div class="rep-texte">
                        <h2 class="rep-titre">${e.title}</h2>
                        <p class="rep-ou">${ou(e)}</p>
                        ${e.updatedAt ? MH.html`<p class="rep-quand">Tu t’es arrêté ${MH.relTime(e.updatedAt)}</p>` : ''}
                        ${jauge(e)}
                    </div>
                    <div class="rep-gestes">
                        <a class="btn btn-primary rep-lire" href="${lien(e)}" aria-label="Reprendre ${e.title}, ${ou(e)}">${MH.brut(MH.icon('play', 16))}<span>Reprendre</span></a>
                        <a class="btn btn-ghost rep-fiche" href="${fiche(e)}">Voir la fiche</a>
                        ${parReprise.has(String(e.mangaId)) ? plus(e) : ''}
                    </div>` : MH.html`<div class="rep-texte">
                        <h2 class="rep-titre">${e.title}</h2>
                        <p class="rep-ou">${parId.has(String(e.mangaId)) ? 'Dans ta bibliothèque' : `Populaire sur ${MH.sourceName?.(e.source) || e.source}`}</p>
                        ${e.author ? MH.html`<p class="rep-quand">${e.author}</p>` : ''}
                    </div>
                    <div class="rep-gestes"><a class="btn btn-primary rep-lire" href="${fiche(e)}" aria-label="Voir la fiche de ${e.title}"><span>Voir la fiche</span></a></div>`);
        const parReprise = new Map(visibles.map((e) => [String(e.mangaId), e]));

        // La lecture en cours en grand, les suivantes en cartes dessous. Chaque
        // carte ouvre SA lecture et porte SES gestes : plus de bouton commun
        // qui changeait de série selon l'endroit où passait la souris.
        const suite = visibles.slice(1);
        try { localStorage.setItem('mh_reprises', suite.length ? '1' : '0'); } catch (e) { /* stockage plein ou interdit : le bas de page bougera un peu */ }
        zone.innerHTML = MH.html`
            <div class="reprise">
                <article class="rep-une">
                    <div class="eventail" aria-hidden="true"></div>
                    ${dit(une)}
                </article>
                ${suite.length ? MH.html`<ul class="rep-suite">${suite.map((e) => MH.html`<li class="rep-ligne">
                    <a class="rep-lien" href="${lien(e)}"><span class="sr-only">Reprendre</span>${couv(e)}
                        <span class="rep-texte"><span class="rep-titre">${e.title}</span><span class="rep-ou">${ou(e)}</span>${jauge(e)}</span></a>${plus(e)}</li>`)}</ul>` : ''}
            </div>`.toString();
        const brancherPlus = (dans) => dans.querySelectorAll('[data-plus]').forEach((b) => b.addEventListener('click', () => {
            const e = parReprise.get(b.dataset.plus);
            gestesReprise(b, e, fiche(e), parId.has(String(e.mangaId)));
        }));
        brancherPlus(zone);
        const bloc = zone.querySelector('.rep-une');
        // Une série de la bibliothèque déjà commencée se reprend, même loin dans le passé.
        const enCours = (f) => { const p = progres[f.mangaId]; return p?.chapterId ? { ...f, ...p, mangaId: f.mangaId, title: f.title, cover: f.cover } : f; };
        entourer(bloc, visibles, { enCours, href: (e) => (e.chapterId ? lien(e) : fiche(e)), dire: (e) => {
            // Au clavier, un bouton ne disparaît pas sous le doigt.
            if (bloc.querySelector('.rep-gestes :focus-visible')) return false;
            bloc.querySelectorAll('.rep-texte, .rep-gestes').forEach((x) => x.remove());
            bloc.insertAdjacentHTML('beforeend', dit(e).toString());
            brancherPlus(bloc);
            return true;
        } });
        accueilPret();
    }

    /**
     * La lecture en cours au milieu d'un éventail. Autour d'elle, dans l'ordre :
     * les autres lectures, la bibliothèque, ce qui se lit le plus sur la source ;
     * des œuvres anciennes seulement s'il n'y a aucun autre livre.
     */
    async function entourer(bloc, enLecture, { enCours, href, dire }) {
        const [une, ...lectures] = enLecture;
        try { await MH.charger('assets/js/eventail.js'); } catch (e) { return; }   // le texte et ses boutons suffisent
        const vus = new Set([String(une.mangaId)]);
        const autres = [...lectures, ...favoris.filter((f) => (MH.cachees?.visible(f) ?? true) && visible(f)).map(enCours)]
            .filter((s) => (s.cover || s.coverThumb) && !vus.has(String(s.mangaId)) && vus.add(String(s.mangaId)));
        const connues = new Map();
        const poser = (l) => {
            const lot = (une.cover ? [l[2], l[0], une, l[1], l[3]].filter(Boolean) : l).map((s) => (s.mangaId ? { ...s, href: href(s) } : s));
            lot.forEach((s) => { if (s.mangaId) connues.set(String(s.mangaId), s); });
            MH.eventail(bloc, lot, 1);
        };
        MH.eventailSuivre(bloc, (id) => { const s = id === null ? une : connues.get(id); return !!s && dire(s); });
        if (autres.length > 1) { poser(autres.length > 3 ? autres : autres.slice(0, 2)); return; }
        poser([]);   // tout de suite la lecture en cours, le reste dès que la source répond
        const source = (await populaires).filter((m) => (m.cover || m.coverThumb) && !vus.has(String(m.id)))
            .map((m) => ({ ...m, mangaId: m.id, source: m.source || API.sources.current }));
        const tout = [...autres, ...source];
        poser(tout.length > 3 ? tout : [...tout, ...MH.oeuvresAnciennes].slice(0, 4));
    }

    // Les gestes rares d'une reprise, derrière « ⋯ ».
    async function gestesReprise(btn, e, fiche, suivie) {
        try { if (!MH.menuContexte) await MH.charger('assets/js/menu-contexte.js'); } catch (er) { MH.toastErreur(er); return; }
        const r = btn.getBoundingClientRect();
        MH.menuContexte({ x: r.right, y: r.bottom, declencheur: btn, titre: e.title, entrees: [
            { ico: 'book', libelle: 'Voir la fiche', act: () => { location.href = fiche; } },
            // PAGE-02 : un statut se pose sur une série de la bibliothèque.
            ...(suivie ? [{ ico: 'check', libelle: 'Classer comme terminée', act: () => sortir(e, true) }] : []),
            null,
            { ico: 'corbeille', libelle: 'Retirer de « Reprendre »', act: () => sortir(e, false) },
        ] });
    }
    // Retirer efface la position : le geste se reprend, à sa date d'origine.
    async function sortir(e, terminee) {
        try {
            if (terminee) await API.me.setLibrary(e.mangaId, 'completed');
            await API.me.removeProgress(e.mangaId);
        } catch (er) { MH.toastErreur(er); return; }
        chargerReprise();
        if (terminee) { MH.toast('Série classée comme terminée'); return; }
        MH.annuler('Retiré de « Reprendre »', { surAnnulation: async () => {
            try {
                await API.me.setProgress(e.mangaId, { source: e.source, chapterId: e.chapterId, chapter: e.chapter, page: e.page, totalPages: e.totalPages, clientAt: e.updatedAt });
                chargerReprise();
            } catch (er) { MH.toastErreur(er); }
        } });
    }

    // Rien de commencé : l'écran complet a son module (accueil-debut.js), que
    // quelqu'un qui lit déjà ne télécharge pas.
    async function rendreAccueilVide(zone) {
        try {
            if (!window.MHAccueilDebut) await MH.charger('assets/js/accueil-debut.js');
            await window.MHAccueilDebut.poser(zone, { favoris: favoris.filter((f) => MH.cachees?.visible(f) ?? true), populaires, source: MH.sourceName?.(API.sources.current) || '' });
        } catch (e) {
            MH.poserEtatVide(zone, { icone: 'book', titre: 'Rien en cours de lecture', actions: [{ libelle: 'Parcourir le catalogue', href: 'catalogue.html' }] });
        }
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
        // PLT-12 : l'écran d'accueil du téléphone montre la même liste (widgets.js).
        document.dispatchEvent(new CustomEvent('accueil:nouveautes', { detail: avec }));
        const jamais = favoris.filter(f => typeof f.unreadCount !== 'number').length;
        section.hidden = !favoris.length;
        const sub = document.getElementById('shelfNewSub');
        if (sub) {
            const total = avec.reduce((n, f) => n + f.unreadCount, 0);
            sub.textContent = avec.length
                ? `${avec.length} série${avec.length > 1 ? 's' : ''} · ${total.toLocaleString((typeof MH !== 'undefined' && MH.locale ? MH.locale() : 'fr-FR'))} chapitre${total > 1 ? 's' : ''} à lire`
                : jamais ? 'Lance une vérification pour voir ce qui est sorti.' : 'Tout est lu. Rien de nouveau pour l’instant.';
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
        b.insertAdjacentHTML('afterbegin', MH.icon('refresh', 16));
        b.addEventListener('click', async () => {
            b.disabled = true;
            const texte = document.getElementById('homeCheckTexte');
            b.classList.add('en-cours');
            texte.textContent = 'Vérification…';
            const suivi = (ev) => { const d = ev.detail || {}; if (d.total) texte.textContent = `Vérification… ${d.faits} / ${d.total}`; };
            window.addEventListener('updates:progress', suivi);
            try { await MH.checkUpdates({ force: true }); }
            finally {
                window.removeEventListener('updates:progress', suivi);
                b.disabled = false; b.classList.remove('en-cours'); texte.textContent = 'Vérifier maintenant';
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
    let populairesArrivees;
    const populaires = new Promise((ok) => { populairesArrivees = ok; });   // pour l'accueil d'un compte neuf
    async function chargerDecouverte() {
        const nomSrc = MH.sourceName?.(API.sources.current) || API.sources.current || '';
        // Les trois entrées partagent un titre : c’est l’onglet actif qui dit
        // laquelle on regarde, et la phrase sous le titre le répète en clair.
        LEGENDES.populaire = `Les séries les plus suivies sur ${nomSrc}`;
        LEGENDES.dernieres = `Chapitres fraîchement publiés sur ${nomSrc}`;
        majLegende();
        squelette('shelfPopularTrack'); squelette('shelfLatestTrack');

        const demande = API.mangas.popular({ limit: 20 });
        // L'accueil d'un compte neuf n'attend pas les dernières sorties.
        demande.then((r) => populairesArrivees((r.results || []).filter(visible)), () => populairesArrivees([]));
        const [pop, lat] = await Promise.allSettled([
            demande,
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
        const suivies = rendre('shelfPopularTrack', pop, m => [m.year, STATUTS[m.status]].filter(Boolean).join(' · '));
        rendre('shelfLatestTrack', lat, m => m.updatedAt ? MH.relTime(m.updatedAt) : (STATUTS[m.status] || ''));
        rendreReco(suivies);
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

    function carte(/** @type {any} */ { id, source, title, cover, sous, nonLus, retirer, manga }) {
        const href = `serie.html?id=${encodeURIComponent(id)}&source=${encodeURIComponent(source || '')}`;
        return `
        <div class="shelf-card manga-card" data-manga-id="${MH.esc(id)}">
            <a href="${href}" class="manga-card-link" aria-label="${MH.esc(title || '')}"${manga ? MH.nsfwCardAttrs?.(manga, source) || '' : ''}></a>
            <div class="shelf-cover">
                <img src="${MH.cover(cover, MH.placeholderCover(id))}" alt="" loading="lazy" decoding="async">
            </div>
            <div class="shelf-nom">
                <span class="shelf-name">${MH.esc(title || '')}</span>
                ${retirer
                    ? `<button class="shelf-x" type="button" ${retirer} title="Retirer de « À lire ensuite »" aria-label="Retirer « ${MH.esc(title || '')} » de « À lire ensuite »">${MH.icon('fermer', 14)}</button>`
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

    // Le contenu utile de l'accueil, c'est la lecture en cours — pas la
    // ligne de chiffres du salut, qui arrive avant et ne fait pas la page.
    // `largest-contentful-paint` aurait désigné une couverture ; ce n'est
    // pas la même question.
    function accueilPret() { window.MH?.contenuPret?.('accueil'); }

    // Flèches de défilement : ajoutées à chaque rayon, visibles au survol, et
    // masquées aux extrémités.
    function brancherRayons() {
        brancherVerification();
        document.querySelectorAll('.shelf').forEach(sec => {
            const rangees = /** @type {HTMLElement[]} */ ([...sec.querySelectorAll('.shelf-track')]);
            if (!rangees.length || sec.querySelector('.shelf-arrow')) return;
            // « Découvrir » a trois rangées, une par onglet : les flèches servent celle qu'on voit.
            const vue = () => rangees.find((r) => !r.hidden) || rangees[0];
            const fl = (sens) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = `shelf-arrow shelf-arrow--${sens < 0 ? 'prev' : 'next'}`;
                b.setAttribute('aria-label', sens < 0 ? 'Précédents' : 'Suivants');
                b.innerHTML = MH.icon(sens < 0 ? 'gauche' : 'droite', 26);
                b.addEventListener('click', () => vue().scrollBy({ left: sens * vue().clientWidth * 0.85, behavior: 'smooth' }));
                sec.appendChild(b);
                return b;
            };
            const prev = fl(-1), next = fl(1);
            const maj = () => {
                const track = vue();
                prev.hidden = track.scrollLeft < 8;
                next.hidden = track.scrollLeft + track.clientWidth >= track.scrollWidth - 8;
                // À la hauteur des couvertures, jamais sur le titre ni ses liens.
                const couv = /** @type {HTMLElement | null} */ (track.querySelector('.shelf-cover'));
                if (!couv || (prev.hidden && next.hidden)) return;
                sec.style.setProperty('--fleche-haut', `${Math.round(couv.getBoundingClientRect().top - sec.getBoundingClientRect().top)}px`);
                sec.style.setProperty('--fleche-taille', `${couv.offsetHeight}px`);
            };
            rangees.forEach((r) => {
                r.addEventListener('scroll', maj, { passive: true });
                new MutationObserver(maj).observe(r, { childList: true, attributes: true, attributeFilter: ['hidden'] });
            });
            window.addEventListener('resize', maj);
            maj();
        });
    }
})();
