// serie-tete.js — le haut d'une fiche : couverture, titre, boutons et leurs menus
window.MHSerie = window.MHSerie || {};
window.MHSerie.tete = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;

    // Menus déroulants de la fiche : un seul ouvert à la fois, fermés par un
    // clic ailleurs ou Échap, focus rendu au bouton qui les a ouverts.
    let menusBranches = false;
    // UX-10 : un menu ouvert est une surcouche — le bouton Retour du
    // téléphone le ferme au lieu de quitter la fiche. Une seule à la fois,
    // partagée par toutes les passes de `renderHero`.
    let rendreMenu = null;
    function brancherMenus(root) {
        // Partout dans la page : la barre des chapitres a son menu, comme l'en-tête.
        const masquerTout = (sauf) => document.querySelectorAll('.serie-pop').forEach(pop => {
            if (pop === sauf) return;
            pop.hidden = true;
            pop.closest('[data-pop-wrap]')?.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', 'false');
        });
        const fermerTout = (sauf) => {
            if (rendreMenu && !sauf) { const r = rendreMenu; rendreMenu = null; r(); }
            masquerTout(sauf);
        };
        const ouvrir = (btn, pop) => {
            if (!btn || !pop) return;
            const deja = !pop.hidden;
            fermerTout();
            if (deja) return;
            pop.hidden = false;
            // Un écran bas : le menu défile, il ne dépasse pas.
            pop.style.setProperty('--place', Math.max(200, window.innerHeight - pop.getBoundingClientRect().top - 12) + 'px');
            btn.setAttribute('aria-expanded', 'true');
            const fermerReel = () => { rendreMenu = null; masquerTout(); };
            rendreMenu = window.MH?.surcouche ? MH.surcouche(fermerReel) : fermerReel;
            // DS-05 : flèches, Début/Fin, une lettre ; Échap et Tab referment.
            if (MH.menuClavier) MH.menuClavier(pop, btn, () => fermerTout());
            else pop.querySelector('button:not([hidden])')?.focus({ preventScroll: true });
        };
        root.querySelector('#btnMore')?.addEventListener('click', (e) => { e.stopPropagation(); ouvrir(e.currentTarget, root.querySelector('#moreMenu')); });
        // Un choix dans « ⋯ » referme le menu ; ceux du menu bibliothèque le
        // laissent ouvert (on règle souvent statut puis catégorie d'affilée).
        root.querySelector('#moreMenu')?.addEventListener('click', (e) => { if (e.target.closest('.serie-pop-item')) fermerTout(); });
        if (!menusBranches) {
            menusBranches = true;
            document.addEventListener('click', (e) => { if (!e.target.closest('[data-pop-wrap]') && !e.target.closest('.modal, .mh-modal, [role="dialog"]')) fermerTout(); });
            document.addEventListener('keydown', (e) => {
                if (e.key !== 'Escape') return;
                const ouvert = document.querySelector('.serie-pop:not([hidden])');
                if (!ouvert) return;
                fermerTout();
                ouvert.closest('[data-pop-wrap]')?.querySelector('[aria-haspopup]')?.focus();
            });
        }
        return { ouvrir, fermerTout };
    }

    function renderHero() {
        const el = document.getElementById('serieHero');
        if (!el) return;
        // Le repli etait `|| manga.status`, c'est-a-dire la valeur BRUTE. Quand
        // la source ne renseigne pas le statut, elle vaut `null`, et le gabarit
        // ecrivait litteralement « null » a l'ecran — constate sur une fiche
        // dont l'identifiant n'existe pas. Sans statut, pas de pastille.
        const STATUTS = { ongoing: 'En cours', completed: 'Terminé', hiatus: 'En pause', cancelled: 'Annulé' };
        const statusLabel = STATUTS[L.manga.status] || (L.manga.status ? String(L.manga.status) : '');
        const enFile = !!window.UserData?.dansLaFile?.(L.manga.id, API.sources.current);
        const resumeChap = L.progress?.chapterId;
        // Libellé du bouton Reprendre : numéro de chapitre si connu, sinon générique
        const resumeLabel = (L.progress?.chapter != null && L.progress.chapter !== '')
            ? `Reprendre Ch.${L.progress.chapter}` : 'Reprendre la lecture';

        const fiche = L.vue();
        const arrivee = el.querySelector('.img-arrivee');
        el.classList.add('serie-hero--affiche');
        el.innerHTML = `
        <span class="decor" aria-hidden="true">${fiche.cover || fiche.coverLarge ? `<img src="${MH.cover(fiche.cover || fiche.coverLarge, MH.placeholderCover(L.manga.id))}" alt="" data-repli="cacher">` : ''}</span>
        <div class="serie-hero-inner">
            <div class="serie-cover-wrap">
                <!-- Le statut était dit DEUX FOIS dans ce hero : une pastille
                     posée sur la couverture, et le même mot dans la ligne de
                     méta à côté. Celle du dessus part : rien ne se pose sur
                     l’œuvre. -->
                <div class="serie-cover">
                    <!-- width/height : la place d'une couverture 2:3 avant qu'elle arrive, sa vraie forme ensuite. -->
                    <img width="2" height="3" src="${MH.cover(fiche.coverLarge, fiche.cover, MH.placeholderCover(L.manga.id))}" alt="${MH.esc(fiche.title)}"
                         data-repli="${MH.placeholderCover(L.manga.id)}">
                </div>
                ${L.manga.rating?.bayesian ? `<div class="serie-cover-rating">${L.manga.rating.bayesian.toFixed(2)}</div>` : ''}
            </div>
            <div class="serie-info">
                <div class="serie-title-tags">
                    ${(fiche.tags || []).slice(0, 4).map(g => `<a href="genre.html?nom=${encodeURIComponent(g)}" class="tag tag-link">${MH.esc(window.MHGenres.nom(g))}</a>`).join('')}
                </div>
                <h1 class="serie-title">${MH.esc(fiche.title)}</h1>
                ${fiche.titleAlt ? `<div class="serie-title-jp">${MH.esc(fiche.titleAlt)}</div>` : ''}
                <div class="serie-meta-row">
                    ${fiche.author ? `<a class="serie-meta-item serie-auteur" href="auteur.html?nom=${encodeURIComponent(L.manga.author || fiche.author)}">${MH.esc(fiche.author)}</a>` : ''}
                    <span class="serie-meta-item" id="chapCountMeta"><span class="serie-meta-icon"></span> <span class="spinner-inline petit"></span> chapitres</span>
                    <!-- La date de la DERNIERE parution répond à la seule
                         question qu'on se pose devant une fiche inconnue :
                         est-ce que ça sort encore ? Le statut annoncé par la
                         source ne le dit pas — « En cours » couvre aussi bien
                         une sortie hebdomadaire qu'un abandon de trois ans.
                         Remplie par updateTabsLabels(), avec les chapitres. -->
                    <span class="serie-meta-item" id="lastReleaseMeta" hidden></span>
                    ${L.manga.year ? `<span class="serie-meta-item"><span class="serie-meta-icon"></span> ${MH.esc(L.manga.year)}</span>` : ''}
                    ${!statusLabel ? '' : `<span class="serie-meta-item"><span class="status-badge status-${MH.esc(L.manga.status)}">${statusLabel}</span></span>`}
                    ${L.faits()}
                    ${(L.manga.langs || []).length ? `<span class="serie-meta-item">${L.manga.langs.slice(0, 6).map(l => `<span class="lang-badge">${MH.esc(String(l).toUpperCase())}</span>`).join('')}</span>` : ''}
                </div>
                <p class="serie-desc-short">${MH.esc((fiche.description || '').slice(0, 400))}${fiche.description?.length > 400 ? '…' : ''}</p>
                <div class="serie-actions">
                    <!-- Trois éléments, pas quinze. L'action principale est
                         unique et nommée d'après la situation (reprendre ou
                         commencer) ; le bouton de bibliothèque dit où en est la
                         série et range tout ce qui la concerne ; « ⋯ » regroupe
                         le reste. Les identifiants des anciens boutons sont
                         conservés : leurs gestionnaires n'ont pas changé. -->
                    ${resumeChap
                        ? `<button class="btn btn-primary btn-reprise" id="btnResume">
                               <span class="reprise-rond" aria-hidden="true">${MH.icon('play', 16)}</span>
                               <span class="reprise-label">${resumeLabel}</span>
                               <span class="reprise-sub">Reprendre où tu t'es arrêté·e</span>
                           </button>`
                        : `<button class="btn btn-primary btn-reprise" id="btnReadStart"${L.chapitresRecus && !L.chapters.length ? ' hidden' : ''}>
                               <span class="reprise-rond" aria-hidden="true">${MH.icon('play', 16)}</span>
                               <span class="reprise-label">Commencer la lecture</span>
                               <span class="reprise-sub">Premier chapitre disponible</span>
                           </button>`}
                    <div class="serie-lib" data-pop-wrap>
                        <button class="btn btn-lib ${L.favorited ? 'is-in' : ''}" id="btnFavorite" aria-haspopup="menu" aria-expanded="false">${L.libelleBiblio()}</button>
                        <div class="serie-pop" id="libMenu" role="menu" hidden>
                            <div class="serie-pop-title">Statut de lecture</div>
                            <div class="serie-status-grid" role="group" aria-label="Statut de lecture">
                                ${[['reading','En cours'],['planned','À lire'],['completed','Terminé'],['paused','En pause'],['dropped','Abandonné']]
                                    .map(([v, l]) => `<button type="button" class="serie-status-opt${L.libStatus === v ? ' on' : ''}" data-status="${v}" aria-pressed="${L.libStatus === v}">${l}</button>`).join('')}
                            </div>
                            <select id="serieStatus" hidden aria-hidden="true" tabindex="-1">
                                <option value="">Sans statut</option>
                                <option value="reading"   ${L.libStatus==='reading'  ?'selected':''}>En cours</option>
                                <option value="completed" ${L.libStatus==='completed'?'selected':''}>Terminé</option>
                                <option value="planned"   ${L.libStatus==='planned'  ?'selected':''}>À lire</option>
                                <option value="paused"    ${L.libStatus==='paused'   ?'selected':''}>En pause</option>
                                <option value="dropped"   ${L.libStatus==='dropped'  ?'selected':''}>Abandonné</option>
                            </select>
                            <div class="serie-pop-sep"></div>
                            <button class="serie-pop-item" id="btnCategory" role="menuitem">
                                <span>Catégorie</span><span class="serie-pop-val">${L.libCategory ? MH.esc(L.libCategory) : 'Aucune'}</span></button>
                            <button class="serie-pop-item" id="btnAddList" role="menuitem"><span>Ajouter à une liste…</span></button>
                            ${API.isLoggedIn() ? '<button class="serie-pop-item" id="btnNoter" role="menuitem"><span>Noter et donner mon avis…</span></button>' : ''}
                            ${L.favorited ? `<button class="serie-pop-item" id="btnNotify" role="menuitem" 
                                title="Immédiates, groupées dans le résumé du jour, ou en sourdine">
                                <span>Alertes nouveaux chapitres</span><span class="serie-pop-val">${L.libelleAlertes()}</span></button>` : ''}
                            ${L.favorited && !MH.isNovelSource(L.favSource || API.sources.current) ? `<button class="serie-pop-item" id="btnDlAuto" role="menuitem" aria-pressed="${!!window.MHDl?.serieAuto(L.manga.id)}"
                                title="Garder les prochains chapitres sur cet appareil"><span>Téléchargement automatique</span><span class="serie-pop-val">${window.MHDl?.serieAuto(L.manga.id) ? 'Activé' : 'Désactivé'}</span></button>` : ''}
                            ${L.favorited && window.MHRappelSerie ? `<button class="serie-pop-item" id="btnRappel" role="menuitem"
                                title="Reprendre à une date, ou quand assez de chapitres attendent"><span>Me le rappeler…</span><span class="serie-pop-val">${MH.esc(window.MHRappelSerie.libelle(L.rappelSerie))}</span></button>` : ''}
                            ${L.favorited ? `<button class="serie-pop-item" id="btnPerso" role="menuitem"><span>Modifier la fiche et la couverture…</span></button>
                                <button class="serie-pop-item" id="btnSaga" role="menuitem"><span>Saga et ordre de lecture…</span></button>` : ''}
                            ${L.favorited ? '<button class="serie-pop-item" id="btnSources" role="menuitem"><span>Sources de la série…</span></button>' : ''}
                            ${L.favorited ? `<button class="serie-pop-item" role="menuitem" data-migrer="${MH.esc(L.manga.id)}"
                                data-migrer-source="${MH.esc(L.favSource || API.sources.current || '')}" data-migrer-titre="${MH.esc(L.manga.title || '')}"
                                title="Suivre cette série depuis une autre source, en gardant ta progression"><span>Changer de source…</span></button>` : ''}
                            ${L.favorited ? `<div class="serie-pop-sep"></div>
                                <button class="serie-pop-item serie-pop-danger" id="btnUnfav" role="menuitem"><span>Retirer de la bibliothèque</span></button>` : ''}
                        </div>
                    </div>
                    <div class="serie-more" data-pop-wrap>
                        <button class="btn btn-ghost btn-icon" id="btnMore" aria-haspopup="menu" aria-expanded="false" title="Plus d'actions" aria-label="Plus d'actions">${MH.icon('points', 20)}</button>
                        <div class="serie-pop serie-pop--right" id="moreMenu" role="menu" hidden>
                            ${resumeChap ? `<button class="serie-pop-item" id="btnReadStart" role="menuitem"><span>Lire depuis le début</span></button>` : ''}
                            <button class="serie-pop-item" id="btnNextUnread" role="menuitem"><span>Premier chapitre non lu</span></button>
                            ${resumeChap ? '<button class="serie-pop-item" id="btnOuEnEtais" role="menuitem"><span>Où en étais-je ?</span></button>' : ''}
                            <button class="serie-pop-item" id="btnFile" role="menuitem"><span>${enFile ? 'Retirer de « À lire ensuite »' : 'Mettre dans « À lire ensuite »'}</span></button>
                            ${!L.favorited && window.MH.masquage ? `<button class="serie-pop-item" id="btnPasInteresse" role="menuitem"><span>${MH.esc(L.libellePasInteresse())}</span></button>` : ''}
                            <div class="serie-pop-sep"></div>
                            <button class="serie-pop-item" id="btnPrive" role="menuitemcheckbox" aria-checked="false"><span>Lire en privé</span></button>
                            ${L.favorited ? `<button class="serie-pop-item" id="btnPin" role="menuitemcheckbox" aria-checked="false"><span>Épingler sur mon profil</span></button>` : ''}
                            <button class="serie-pop-item" id="btnAniList" role="menuitem" title="Pousse ta progression, ton statut et ta note vers AniList (clic droit : changer la fiche liée)"><span>Synchroniser avec AniList</span></button>
                            <button class="serie-pop-item" id="btnSuivi" role="menuitem"><span>Suivi sur les services</span></button>
                            ${API.isLoggedIn() ? `<button class="serie-pop-item" id="btnRecommander" role="menuitem" title="Envoyer cette série, avec un mot, à un autre compte de ce hub"><span>Recommander à quelqu’un du foyer…</span></button>
                            <button class="serie-pop-item" id="btnClub" role="menuitem" title="Un rythme commun, et une discussion à la fin de chaque étape"><span>Lire à plusieurs…</span></button>` : ''}
                            <button class="serie-pop-item" id="btnShare" role="menuitem"><span>Partager le lien</span></button>
                        </div>
                    </div>
                </div>
            </div>
        </div>`;

        // La grande couverture remplace celle de la carte une fois chargée :
        // sans ça, l'image disparaissait le temps de la télécharger. On garde
        // l'image déjà affichée au lieu de recopier son adresse.
        const couv = el.querySelector('.serie-cover img');
        if (arrivee && couv && !couv.complete) {
            const poser = (e) => { arrivee.replaceWith(couv); if (e.type === 'error') couv.dispatchEvent(new Event('error')); };
            couv.addEventListener('load', poser, { once: true });
            couv.addEventListener('error', poser, { once: true });
            couv.replaceWith(arrivee);
        }
        L.avance = null;
        window.MHCouleur?.teinter(el, couv);   // UXD-09

        // Bouton "Lire depuis le début" — attendre le chargement des chapitres
        document.getElementById('btnReadStart')?.addEventListener('click', async () => {
            if (!L.chapters.length) {
                // Appui avant l'arrivée des chapitres : retenu, serie.js le rejoue.
                if (!L.chapitresRecus) el.dataset.lire = '1';
                MH.toast(L.chapitresRecus ? 'Aucun chapitre lisible ici. « Changer de source… » peut aider.' : 'Chargement des chapitres en cours…');
                return;
            }
            const first = [...L.chapters].sort((a, b) => a.chapter - b.chapter)[0];
            if (!first) return;
            window.location.href = MH.readerHref(L.manga.id, first.id, API.sources.current);
        });

        document.getElementById('btnResume')?.addEventListener('click', () => {
            if (L.progress?.chapterId) {
                window.location.href = MH.readerHref(L.manga.id, L.progress.chapterId, API.sources.current);
            }
        });

        document.getElementById('btnSources')?.addEventListener('click', () => MH.sourcesLiees.gerer({
            manga: L.manga, source: L.favSource || API.sources.current, titre: L.manga.title, liees: L.liees,
            surChangement: async (nouvelles) => {
                L.liees = nouvelles;
                await API.me.favorites().catch(() => {});   // le miroir local, où la liste des chapitres lit les liens
                renderHero();
                L.loadChapters();
            },
        }));
        document.getElementById('btnOuEnEtais')?.addEventListener('click', () => L.ouEnEtaisTu(true));
        document.getElementById('btnNextUnread')?.addEventListener('click', () => {
            if (!L.chapters.length) { MH.toast(L.chapitresRecus ? 'Aucun chapitre lisible ici. « Changer de source… » peut aider.' : 'Chargement des chapitres en cours…'); return; }
            const asc = [...L.chapters].sort((a, b) => a.chapter - b.chapter);
            const next = asc.find(c => !L.readChapsSet.has(c.id));
            if (!next) { MH.toast('Tous les chapitres sont lus'); return; }
            window.location.href = MH.readerHref(L.manga.id, next.id, API.sources.current);
        });

        document.getElementById('btnFile')?.addEventListener('click', () => {
            const b = document.getElementById('btnFile');
            const dedans = window.UserData?.basculerFile?.({
                id: L.manga.id, source: API.sources.current,
                title: L.manga.title, cover: L.manga.coverThumb || L.manga.cover,
            });
            b.innerHTML = `<span>${dedans ? 'Retirer de « À lire ensuite »' : 'Mettre dans « À lire ensuite »'}</span>`;
            MH.toast?.(dedans ? 'Ajouté à « À lire ensuite »' : 'Retiré de la file');
        });

        // DEC-05 : « Pas intéressé » retire la série des propositions
        // (catalogue, recherche, accueil) ; un second geste l'y remet.
        document.getElementById('btnPasInteresse')?.addEventListener('click', () => {
            const M = window.MH.masquage;
            const src = API.sources.current;
            const avant = M.oeuvreMasquee(src, L.manga.id);
            if (avant) M.retablirOeuvre(src, L.manga.id);
            else M.masquerOeuvre({ source: src, id: L.manga.id, titre: L.manga.title });
            const b = document.getElementById('btnPasInteresse');
            b.replaceChildren(Object.assign(document.createElement('span'), { textContent: L.libellePasInteresse() }));
            MH.toast?.(avant ? 'De nouveau proposée' : 'Elle ne sera plus proposée');
        });

        const menus = brancherMenus(el);

        // Pas encore suivie : un clic l'ajoute (statut « En cours ») et ouvre
        // le menu pour ajuster. Déjà suivie : un clic ouvre le menu. Retirer
        // n'est plus jamais un clic accidentel sur le même bouton.
        document.getElementById('btnFavorite')?.addEventListener('click', async (e) => {
            e.stopPropagation();
            const btn = e.currentTarget;
            if (L.favorited) { menus.ouvrir(btn, document.getElementById('libMenu')); return; }
            if (!API.isLoggedIn()) { MH.toast('Connecte-toi pour suivre une série'); return; }
            MH.vibrer?.('succes');
            const neuve = !L.libStatus;
            L.favorited = true;
            if (neuve) L.libStatus = 'reading';
            renderHero();   // fait apparaître alertes, épingle, changement de source
            const b2 = document.getElementById('btnFavorite');
            const m2 = document.getElementById('libMenu');
            if (b2 && m2) menus.ouvrir(b2, m2);   // UX-10 : même chemin, donc fermable par Retour
            try {
                await L.ecrire(async () => {
                    await API.me.addFavorite(L.manga.id, { title: L.manga.title, cover: L.manga.cover || L.manga.coverThumb });
                    if (neuve) await API.me.setLibrary(L.manga.id, 'reading').catch((er) => window.MH?.err?.('serie.js', er));
                }, () => { L.favorited = false; if (neuve) L.libStatus = null; renderHero(); });
                // FEA-22 : déjà suivie sur une autre source ? On le dit tout de suite.
                if (!MH.signalerDoublonAjout(L.manga.title, API.sources.current, L.manga.id)) MH.toast('Ajoutée à ta bibliothèque');
            } catch (err) { window.MH?.err?.('serie.js', err); }
        });

        document.getElementById('btnNoter')?.addEventListener('click', () => {
            const carte = document.getElementById('ratingCard');
            if (carte && !carte.offsetParent) document.querySelector('.serie-tab[data-tab="carnet"]')?.click();
            carte?.scrollIntoView({ block: 'center' });
            carte?.querySelector('.rate-hit-full')?.focus({ preventScroll: true });
        });
        document.getElementById('btnUnfav')?.addEventListener('click', async () => {
            const ok = await MH.confirm(`Retirer « ${L.manga.title} » de ta bibliothèque ? Ta progression et tes chapitres lus sont conservés.`,
                { okText: 'Retirer', title: 'Retirer de la bibliothèque' });
            if (!ok) return;
            try {
                const r = await API.me.removeFavorite(L.manga.id);
                const statutAvant = L.libStatus;
                L.favorited = false; L.libStatus = null;
                renderHero();
                // UX-09 : annulable, comme le retrait en lot de la bibliothèque.
                MH.annulerRetrait(r && r.lot, 'Retirée de ta bibliothèque', () => {
                    L.favorited = true; L.libStatus = statutAvant;
                    renderHero();
                });
            } catch (err) { MH.toastErreur(err); }
        });

        // Les pastilles de statut pilotent le <select> d'origine : son
        // gestionnaire (ajout aux favoris, AniList, notation) reste le seul.
        el.querySelectorAll('.serie-status-opt').forEach(b => b.addEventListener('click', () => {
            const sel = document.getElementById('serieStatus');
            if (!sel) return;
            sel.value = b.classList.contains('on') ? '' : b.dataset.status;
            sel.dispatchEvent(new Event('change'));
        }));

        function updateFavBtn() {
            const b = document.getElementById('btnFavorite');
            if (b) { b.classList.toggle('is-in', L.favorited); b.innerHTML = L.libelleBiblio(); }
            el.querySelectorAll('.serie-status-opt').forEach(o => {
                const on = o.dataset.status === L.libStatus;
                o.classList.toggle('on', on);
                o.setAttribute('aria-pressed', String(on));
            });
        }

        document.getElementById('serieStatus')?.addEventListener('change', async (e) => {
            if (!API.isLoggedIn()) { MH.toast('Connecte-toi pour suivre ta lecture'); e.target.value = L.libStatus || ''; return; }
            const status = e.target.value, libelle = e.target.options[e.target.selectedIndex].text;
            const avant = { favorited: L.favorited, libStatus: L.libStatus };
            if (status) L.favorited = true;
            L.libStatus = status || null;
            updateFavBtn();
            try {
                await L.ecrire(async () => {
                    if (status && !avant.favorited) await API.me.addFavorite(L.manga.id, { title: L.manga.title, cover: L.manga.cover || L.manga.coverThumb });
                    await API.me.setLibrary(L.manga.id, status || null);
                }, () => {
                    ({ favorited: L.favorited, libStatus: L.libStatus } = avant);
                    e.target.value = L.libStatus || '';
                    updateFavBtn();
                });
                if (status) MH.charger('assets/js/anilist.js').then(() => window.AniList.syncByTitle(L.manga.title, { status })).catch((e) => window.MH?.err?.('serie.js', e));
                MH.toast(status ? 'Statut : ' + libelle : 'Statut retiré');
                if (status === 'completed') L.proposerNotation();
            } catch (err) { window.MH?.err?.('serie.js', err); }
        });

        // Audit AMEL-54 : bascule de surveillance. On ne recharge pas la fiche
        // — seul le libellé du bouton change, et un rechargement complet ferait
        // perdre l'onglet et la position de lecture en cours.

        // Audit AMEL-108 : portee par serie, memorisee pour la session comme
        // le mode global. Aucun appel reseau : c'est un etat local qui change
        // seulement ce que les autres appels ont le droit d'enregistrer.
        const btnPrive = document.getElementById('btnPrive');
        if (btnPrive) {
            const majPrive = (on) => {
                btnPrive.innerHTML = `<span>Lire en privé</span><span class="serie-pop-val">${on ? 'Activé' : ''}</span>`;
                btnPrive.setAttribute('aria-checked', String(on));
                btnPrive.title = on
                    ? 'Cette série ne laisse aucune trace — cliquer pour réactiver le suivi'
                    : 'Lire cette série sans laisser de trace';
            };
            majPrive(!!MH.isSeriePrivee?.(L.manga.id));
            btnPrive.addEventListener('click', () => {
                const on = MH.toggleSeriePrivee(L.manga.id);
                majPrive(on);
                MH.toast(on
                    ? 'Lecture privée pour cette série — ni progression, ni activité'
                    : 'Suivi réactivé pour cette série');
            });
        }

        // Épingle : purement locale (UserData se synchronise tout seul), donc
        // aucun appel réseau et un retour immédiat.
        const btnPin = document.getElementById('btnPin');
        if (btnPin) {
            const src = API.sources.current;
            const majPin = (on) => {
                btnPin.innerHTML = `<span>Épingler sur mon profil</span><span class="serie-pop-val">${on ? 'Épinglée' : ''}</span>`;
                btnPin.setAttribute('aria-checked', String(on));
                btnPin.title = on ? 'Retirer de la vitrine de ton profil' : 'Mettre en avant sur ton profil public';
            };
            window.UserData?.ready?.().then(() => majPin(!!UserData.isPinned(L.manga.id, src)));
            btnPin.addEventListener('click', () => {
                const on = UserData.togglePin(L.manga.id, src);
                majPin(on);
                MH.toast(on ? 'Épinglée sur ton profil' : 'Retirée de ta vitrine');
            });
        }

        document.getElementById('btnNotify')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true;
            try {
                // MAJ-03 : immédiates → groupées → en sourdine. Sans hub, pas de résumé.
                const suivant = L.libNotify === true ? (window.INKO_AUTONOME ? false : 'groupee') : L.libNotify === false;
                await API.notifications.watch(L.manga.id, suivant);
                L.libNotify = suivant;
                btn.querySelector('.serie-pop-val').textContent = L.libelleAlertes();
                MH.toast(suivant === 'groupee' ? 'Annoncés une fois par jour, dans le résumé' : (suivant ? 'Tu seras averti des nouveaux chapitres' : 'Série mise en sourdine'));
            } catch (err) { MH.toastErreur(err); }
            finally { btn.disabled = false; }
        });

        document.getElementById('btnDlAuto')?.addEventListener('click', async (e) => {
            const b = e.currentTarget, actif = window.MHDl.basculerSerie(L.manga.id);
            b.setAttribute('aria-pressed', String(actif));
            b.querySelector('.serie-pop-val').textContent = actif ? 'Activé' : 'Désactivé';
            if (!actif) { MH.toast('Téléchargement automatique désactivé'); return; }
            const r = await MH.prechauffe?.lancer({ force: true }).catch(() => null);
            MH.toast(r?.ajoutes ? `${r.ajoutes} chapitre(s) mis en file` : 'Les prochains chapitres seront gardés sur cet appareil');
        });

        document.getElementById('btnRappel')?.addEventListener('click', () => {
            const peindre = () => {
                const v = document.querySelector('#btnRappel .serie-pop-val');
                if (v) v.textContent = window.MHRappelSerie.libelle(L.rappelSerie);
            };
            window.MHRappelSerie.ouvrir({
                rappel: L.rappelSerie, titre: L.vue().title,
                enregistrer: async (choix) => {
                    L.rappelSerie = (await API.me.definirRappel(L.manga.id, choix)).rappel || null;
                    peindre();
                    MH.toast(`Rappel posé : ${window.MHRappelSerie.libelle(L.rappelSerie).toLowerCase()}`);
                },
                retirer: async () => {
                    await API.me.retirerRappel(L.manga.id);
                    L.rappelSerie = null;
                    peindre();
                    MH.toast('Rappel retiré');
                },
            });
        });

        document.getElementById('btnSaga')?.addEventListener('click', L.ouvrirSaga);
        document.getElementById('btnPerso')?.addEventListener('click', () => window.MHPerso.ouvrir({
            manga: L.manga, perso: L.persoFiche, couvertures: L.couverturesConnues,
            enregistrer: async (f) => {
                await L.poserPerso(f);
                L.renderTab('apercu');
                MH.toast(L.persoFiche ? 'Fiche enregistrée' : 'Fiche de la source rétablie');
            },
        }));

        document.getElementById('btnCategory')?.addEventListener('click', async () => {
            if (!API.isLoggedIn()) { MH.toast('Connecte-toi'); return; }
            const name = await MH.prompt('Catégorie', { message: 'Laisse vide pour aucune.', value: L.libCategory || '', okText: 'Enregistrer' });
            if (name === null) return;
            const cat = name.trim();
            try {
                await API.me.setCategory(L.manga.id, { category: cat || null, title: L.manga.title, cover: L.manga.cover || L.manga.coverThumb, source: API.sources.current });
                L.libCategory = cat || null; L.favorited = true; updateFavBtn();
                const v = document.querySelector('#btnCategory .serie-pop-val'); if (v) v.textContent = L.libCategory || 'Aucune';
                MH.toast(L.libCategory ? 'Catégorie : ' + L.libCategory : 'Catégorie retirée');
            } catch (err) { MH.toastErreur(err); }
        });

        document.getElementById('btnRecommander')?.addEventListener('click', async () => {
            try { await MH.charger('assets/js/serie-recommander.js'); } catch (e) { MH.toastErreur(e); return; }
            window.MHRecommander.ouvrir({ mangaId: L.manga.id, source: L.favSource || API.sources.current, titre: L.vue().title, cover: L.manga.cover || L.manga.coverThumb || '' });
        });
        // SOC-09 : un club de lecture sur cette série.
        document.getElementById('btnClub')?.addEventListener('click', async () => {
            let lu = 0;
            for (const c of L.chapters) if (L.readChapsSet.has(c.id) && Number.isFinite(+c.chapter)) lu = Math.max(lu, +c.chapter);
            try { if (!window.MHClubFeuille) await MH.charger('assets/js/clubs-creer.js'); } catch (e) { MH.toastErreur(e); return; }
            window.MHClubFeuille.creer({ mangaId: L.manga.id, source: L.favSource || API.sources.current, titre: L.vue().title, cover: L.manga.cover || L.manga.coverThumb || '', chapitres: L.chapters, lu });
        });
        document.getElementById('btnShare')?.addEventListener('click', async () => {
            const url = API.lien(), title = L.manga.title;
            try {
                if (navigator.share) { await navigator.share(url ? { title, url } : { title, text: title }); return; }
                await navigator.clipboard.writeText(url || title);
                MH.toast(url ? 'Lien copié !' : 'Titre copié');
            } catch(e) { MH.toast(url || title); }
        });

        document.getElementById('btnAddList')?.addEventListener('click', L.openListPicker);

        // SUI-03 : la fenêtre de suivi, pour chaque service connecté.
        document.getElementById('btnSuivi')?.addEventListener('click', async () => {
            let chapitre = null;
            for (const c of L.chapters) if (L.readChapsSet.has(c.id) && Number.isFinite(+c.chapter)) chapitre = Math.max(chapitre ?? 0, +c.chapter);
            let note = null;
            try { const r = await API.ratings.get(L.manga.id); if (r?.mine?.rating) note = Number(r.mine.rating); } catch (e) { /* sans note : notes sur 10 depuis AMEL-47 */ }
            try { await MH.charger('assets/js/suivi-fiche.js'); } catch (e) { MH.toastErreur(e); return; }
            MH.suiviFiche.ouvrir({ manga: L.manga, source: API.sources.current || '', inko: { statut: L.libStatus || null, chapitre, note } });
        });

        // ── Suivi AniList (façon Mihon) : lie le compte au besoin puis pousse
        //    progression (dernier chapitre lu) + statut + note vers AniList ──
        const alBtn = document.getElementById('btnAniList');

        alBtn?.addEventListener('click', async () => {
            try { await MH.charger('assets/js/anilist.js'); } catch (e) { MH.toastErreur(e); return; }
            const label = alBtn.innerHTML;
            try {
                if (!AniList.isLinked()) {
                    alBtn.textContent = 'Redirection vers AniList…';
                    await AniList.connect();   // redirige la page ; au retour, re-cliquer synchronise
                    return;
                }
                alBtn.disabled = true;
                alBtn.textContent = 'Synchronisation…';
                let mid = await AniList.mediaId(L.manga.title);
                if (!mid) throw new Error('œuvre introuvable sur AniList');
                // Audit N56 : si le rattachement vient d'une correspondance
                // APPROXIMATIVE (pas de titre exact), on le fait valider une fois
                // — sinon la progression peut partir vers la mauvaise fiche sans
                // que rien ne le signale.
                const link = await AniList.getLink(L.manga.title);
                if (link && link.exact === false) {
                    const info = await AniList.mediaInfo(mid);
                    const name = info?.title?.romaji || info?.title?.english || ('fiche #' + mid);
                    const ok = await MH.confirm(
                        `Inko a lié cette série à « ${MH.esc(name)} » sur AniList (correspondance approximative). Est-ce la bonne fiche ?`,
                        { okText: 'Oui, c\'est elle', cancelText: 'Choisir la bonne', title: 'Rattachement AniList' });
                    if (ok) {
                        await AniList.setLink(L.manga.title, mid);   // confirme le lien
                    } else {
                        const chosen = await pickAniListMedia();
                        if (!chosen) { MH.toast('Synchronisation annulée'); return; }
                        mid = chosen;
                    }
                }
                let prog = null;
                for (const c of L.chapters) {
                    if (L.readChapsSet.has(c.id) && Number.isFinite(+c.chapter)) prog = Math.max(prog ?? 0, +c.chapter);
                }
                let score = null;
                try { const r = await API.ratings.get(L.manga.id); if (r.mine?.rating) score = r.mine.rating * 20; } catch (e) { window.MH?.err?.('serie.js', e); }
                const payload = { status: L.libStatus || 'reading' };
                if (prog != null) payload.progress = prog;
                if (score != null) payload.score = score;
                await AniList.syncEntry(mid, payload);
                MH.toast('Synchronisé avec AniList');
            } catch (err) {
                MH.toastErreur(err, { quoi: 'AniList n’a pas été mis à jour.' });
            } finally {
                alBtn.disabled = false;
                alBtn.innerHTML = label;
            }
        });
        // Clic droit sur le bouton AniList : voir / corriger le rattachement (audit N56)
        alBtn?.addEventListener('contextmenu', async (e) => {
            e.preventDefault();
            if (!window.AniList) return;
            const link = await AniList.getLink(L.manga.title);
            if (!link) { MH.toast('Pas encore de fiche AniList liée — lance une synchro d\'abord.'); return; }
            const info = await AniList.mediaInfo(link.id);
            const name = info?.title?.romaji || info?.title?.english || ('fiche #' + link.id);
            const keep = await MH.confirm(
                `Cette série est liée à « ${MH.esc(name)} » sur AniList${link.exact === false ? ' (correspondance approximative)' : ''}. Garder ce rattachement ?`,
                { okText: 'Garder', cancelText: 'Changer de fiche', title: 'Rattachement AniList' });
            if (!keep) await pickAniListMedia();
        });
    }

    // Sélecteur de fiche AniList (audit N56) : liste les meilleurs résultats,
    // l'utilisateur choisit, le lien est persisté pour toutes les synchros à venir.
    async function pickAniListMedia() {
        const media = await AniList.searchMedia(L.manga.title);
        if (!media.length) { MH.toast('Aucun résultat AniList pour ce titre'); return null; }
        const lines = media.map((m, i) => `${i + 1}. ${m.title?.romaji || m.title?.english || ('#' + m.id)}`).join('\n');
        const ans = await MH.prompt('Quelle est la bonne fiche AniList ?', {
            message: lines, placeholder: `Numéro 1-${media.length}`, okText: 'Lier' });
        const idx = parseInt(ans, 10) - 1;
        if (isNaN(idx) || idx < 0 || idx >= media.length) return null;
        await AniList.setLink(L.manga.title, media[idx].id);
        MH.toast(`Liée à « ${media[idx].title?.romaji || media[idx].title?.english} »`);
        return media[idx].id;
    }

    return { brancherMenus, renderHero };
};
